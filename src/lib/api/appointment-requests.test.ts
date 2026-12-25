import { afterEach, beforeEach, expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { answerProposal, cancelAppointmentRequest, submitAppointmentRequest, viewAppointmentRequest, verifyAppointmentRequest, visitorAddress } from "./appointment-requests";

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => vi.unstubAllGlobals());
const key = "synthetic-key-0001";
const submit = (address?: string) => submitAppointmentRequest("dr/synthetic", { name: "Synthetic Visitor", email: "visitor@example.test",
  serviceId: "s1", locationId: "l1", locale: "en", consentNoticeVersion: "v1-en",
  preferences: [{ date: new Date(2027, 0, 4), period: "MORNING" }] }, key, address);

test("sends exactly the request and the allowed headers", async () => {
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 202 }));
  expect(await submit("203.0.113.7")).toEqual({ state: "accepted" });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe("http://localhost:8080/api/v1/public/profiles/dr%2Fsynthetic/appointment-requests");
  expect(init).toMatchObject({ method: "POST", cache: "no-store", credentials: "omit", redirect: "error" });
  expect(Object.fromEntries(new Headers(init?.headers))).toEqual({ "content-type": "application/json", "idempotency-key": key,
    "x-visitor-ip": "203.0.113.7" });
  // The calendar day is sent as chosen, whatever the server's time zone.
  expect(JSON.parse(init?.body as string)).toEqual({ name: "Synthetic Visitor", email: "visitor@example.test", serviceId: "s1",
    locationId: "l1", locale: "en", consentNoticeVersion: "v1-en", preferences: [{ date: "2027-01-04", period: "MORNING" }] });
});
test("without a usable address no address header is sent", async () => {
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 202 }));
  await submit();
  expect(new Headers(fetchMock.mock.calls[0][1]?.headers).has("x-visitor-ip")).toBe(false);
});
test.each([[404, "missing"], [422, "keyReused"], [429, "limited"], [403, "unavailable"], [500, "unavailable"], [503, "unavailable"],
  [200, "unavailable"]])("status %i is %s", async (status, state) => {
  fetchMock.mockResolvedValueOnce(Response.json({ detail: "synthetic-private-error" }, { status }));
  expect(await submit()).toEqual({ state });
});
test.each([
  [JSON.stringify({ detail: "synthetic-private-error", errors: [{ field: "email", code: "INVALID_FORMAT" }, null, { field: 1, code: "REQUIRED" }] }),
    [{ field: "email", code: "INVALID_FORMAT" }]],
  [JSON.stringify({ errors: "synthetic" }), []], [JSON.stringify(null), []], ["<html>", []], ["", []],
])("a 400 keeps only well-formed problems %#", async (body, problems) => {
  fetchMock.mockResolvedValueOnce(new Response(body, { status: 400 }));
  expect(await submit()).toEqual({ state: "invalid", problems });
});
test.each([() => { throw new TypeError("network"); }, () => { throw new DOMException("timeout", "TimeoutError"); }])(
  "network failures and timeouts are unavailable %#", async respond => {
    fetchMock.mockImplementationOnce(async () => respond());
    expect(await submit()).toEqual({ state: "unavailable" });
  });
test("a slow API is abandoned after four seconds", async () => {
  const timeout = vi.spyOn(AbortSignal, "timeout");
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 202 }));
  await submit();
  expect(timeout).toHaveBeenCalledWith(4_000);
});
test("any attempt to set a cookie is refused", async () => {
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 202, headers: { "Set-Cookie": "platform-session-local=x; Path=/; HttpOnly; SameSite=Lax" } }));
  expect(await submit()).toEqual({ state: "unavailable" });
});

test.each(["203.0.113.7", "2001:db8::1"])("a single address is used: %s", value => {
  expect(visitorAddress(new Headers({ "X-Forwarded-For": value }))).toBe(value);
});
test.each(["", "203.0.113.7, 198.51.100.9", "203.0.113.7:443", "999.1.1.1", "fe80::1%eth0", "evil.test", "unknown"])(
  "an unusable address is dropped: %s", value => {
    expect(visitorAddress(new Headers({ "X-Forwarded-For": value }))).toBeUndefined();
  });
test("repeated and client-chosen headers are never used", () => {
  const repeated = new Headers([["X-Forwarded-For", "203.0.113.7"], ["X-Forwarded-For", "198.51.100.9"]]);
  expect(visitorAddress(repeated)).toBeUndefined();
  expect(visitorAddress(new Headers({ "X-Visitor-IP": "198.51.100.9", "X-Real-IP": "198.51.100.9", Forwarded: "for=198.51.100.9" }))).toBeUndefined();
});

const token = "synthetic-token_0123456789-ABCDEFGHIJKLMNOP";
test("confirming an email sends the token only in the body, without a cookie", async () => {
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
  expect(await verifyAppointmentRequest(token, "203.0.113.7")).toBe("confirmed");
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe("http://localhost:8080/api/v1/public/appointment-requests/verification");
  expect(init).toMatchObject({ method: "POST", cache: "no-store", credentials: "omit", redirect: "error" });
  expect(Object.fromEntries(new Headers(init?.headers))).toEqual({ "content-type": "application/json", "x-visitor-ip": "203.0.113.7" });
  expect(JSON.parse(init?.body as string)).toEqual({ token });
});
test.each([[404, "invalid"], [429, "limited"], [400, "unavailable"], [403, "unavailable"], [500, "unavailable"], [200, "unavailable"]])(
  "a confirmation answered with %i is %s", async (status, result) => {
    fetchMock.mockResolvedValueOnce(Response.json({ detail: "synthetic-private-error" }, { status }));
    expect(await verifyAppointmentRequest(token, undefined)).toBe(result);
  });
test("a confirmation that times out is unavailable", async () => {
  fetchMock.mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"));
  expect(await verifyAppointmentRequest(token, undefined)).toBe("unavailable");
});
test.each(["", "short", token.slice(1), `${token}A`, `${token.slice(1)}%`, `${token.slice(1)}/`, `${token}\n`])(
  "a malformed token %# is answered like an unknown one, without a call", async value => {
    expect(await verifyAppointmentRequest(value, undefined)).toBe("invalid");
    expect(fetchMock).not.toHaveBeenCalled();
  });

const answer = { doctorName: "Dr. Synthetic", doctorSlug: "dr-synthetic", serviceName: "Synthetic consultation", locationAddress: "Street 1",
  timeZone: "Europe/Skopje", state: "PENDING", version: 3, allowedActions: ["CANCEL"], appointmentTime: null, proposedTime: null,
  preferences: [{ date: "2027-01-04", period: "MORNING" }] };
test.each([["view", { token }, () => viewAppointmentRequest(token, "203.0.113.7")],
  ["cancellation", { token, version: 3 }, () => cancelAppointmentRequest(token, 3, "203.0.113.7")]] as const)(
  "%s sends the token only in the body, without a cookie", async (path, body, call) => {
    fetchMock.mockResolvedValueOnce(Response.json({ ...answer, state: "CANCELLED" }));
    await call();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`http://localhost:8080/api/v1/public/appointment-requests/${path}`);
    expect(init).toMatchObject({ method: "POST", cache: "no-store", credentials: "omit", redirect: "error" });
    expect(Object.fromEntries(new Headers(init?.headers))).toEqual({ "content-type": "application/json", "x-visitor-ip": "203.0.113.7" });
    expect(JSON.parse(init?.body as string)).toEqual(body);
  });
test("a request is read as sent, also in a state this version does not know", async () => {
  for (const state of ["PENDING", "SYNTHETIC_FUTURE_STATE"]) {
    fetchMock.mockResolvedValueOnce(Response.json({ ...answer, state }));
    expect(await viewAppointmentRequest(token, undefined)).toEqual({ state: "ready",
      request: { ...answer, state, preferences: [{ date: new Date(2027, 0, 4), period: "MORNING" }] } });
  }
});
test.each([null, {}, "text", { ...answer, doctorName: "" }, { ...answer, version: "3" }, { ...answer, version: undefined }, { ...answer, allowedActions: null },
  { ...answer, preferences: null }, { ...answer, preferences: [null] }, { ...answer, preferences: [{ date: "soon", period: "MORNING" }] },
  { ...answer, appointmentTime: "2027-01-04T10:00:00Z" }, { ...answer, state: "CONFIRMED" }, { ...answer, state: "PROPOSED" }])(
  "a malformed request %# is unavailable", async body => {
    fetchMock.mockResolvedValueOnce(Response.json(body));
    expect(await viewAppointmentRequest(token, undefined)).toEqual({ state: "unavailable" });
  });
test.each([[404, "invalid", "invalid"], [429, "limited", "limited"], [409, "unavailable", "changed"], [400, "unavailable", "unavailable"],
  [403, "unavailable", "unavailable"], [500, "unavailable", "unavailable"]] as const)("status %i is %s for a view and %s for a cancellation", async (status, viewed, cancelled) => {
  fetchMock.mockImplementation(async () => Response.json({ detail: "synthetic-private-error", code: "STALE_VERSION" }, { status }));
  expect(await viewAppointmentRequest(token, undefined)).toEqual({ state: viewed });
  expect(await cancelAppointmentRequest(token, 3, undefined)).toBe(cancelled);
});
test("a cancellation counts only when the API says so", async () => {
  fetchMock.mockResolvedValueOnce(Response.json({ ...answer, state: "CANCELLED" }));
  expect(await cancelAppointmentRequest(token, 0, undefined)).toBe("cancelled");
  for (const body of [answer, null]) {
    fetchMock.mockResolvedValueOnce(Response.json(body));
    expect(await cancelAppointmentRequest(token, 3, undefined)).toBe("unavailable");
  }
});
test("views and cancellations that time out are unavailable, and malformed tokens are never sent", async () => {
  fetchMock.mockRejectedValue(new DOMException("timeout", "TimeoutError"));
  expect(await viewAppointmentRequest(token, undefined)).toEqual({ state: "unavailable" });
  expect(await cancelAppointmentRequest(token, 3, undefined)).toBe("unavailable");
  fetchMock.mockClear();
  expect(await viewAppointmentRequest("short", undefined)).toEqual({ state: "invalid" });
  expect(await cancelAppointmentRequest("short", 3, undefined)).toBe("invalid");
  expect(fetchMock).not.toHaveBeenCalled();
});

const answers = [["accept", "proposal-acceptance", "CONFIRMED", "accepted"], ["decline", "proposal-decline", "DECLINED_BY_VISITOR", "declined"]] as const;
test.each(answers)("answering %s posts the token and version only in the body, without a cookie", async (kind, path, state, result) => {
  fetchMock.mockResolvedValueOnce(Response.json({ ...answer, state, appointmentTime: state === "CONFIRMED" ? "2027-01-06T09:00" : null }));
  expect(await answerProposal(token, 3, kind, "203.0.113.7")).toBe(result);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe(`http://localhost:8080/api/v1/public/appointment-requests/${path}`);
  expect(init).toMatchObject({ method: "POST", cache: "no-store", credentials: "omit", redirect: "error" });
  expect(Object.fromEntries(new Headers(init?.headers))).toEqual({ "content-type": "application/json", "x-visitor-ip": "203.0.113.7" });
  expect(JSON.parse(init?.body as string)).toEqual({ token, version: 3 });
});
test.each(answers)("answering %s counts only when the API returns the answered state", async kind => {
  for (const body of [{ ...answer, state: "PROPOSED", proposedTime: "2027-01-06T09:00" }, { ...answer, state: "CANCELLED" }, null]) {
    fetchMock.mockResolvedValueOnce(Response.json(body));
    expect(await answerProposal(token, 3, kind, undefined)).toBe("unavailable");
  }
});
test.each(["STALE_VERSION", "INVALID_STATE", "APPOINTMENT_PASSED", "DOCTOR_UNAVAILABLE", undefined])("a refused answer (%s) means the request changed", async code => {
  fetchMock.mockImplementation(async () => Response.json({ detail: "synthetic-private-error", code }, { status: 409 }));
  for (const [kind] of answers) expect(await answerProposal(token, 3, kind, undefined)).toBe("changed");
});
test.each([[404, "invalid"], [429, "limited"], [400, "unavailable"], [403, "unavailable"], [503, "unavailable"]] as const)(
  "an answer refused with %i is %s", async (status, result) => {
    fetchMock.mockImplementation(async () => Response.json({ detail: "synthetic-private-error" }, { status }));
    for (const [kind] of answers) expect(await answerProposal(token, 3, kind, undefined)).toBe(result);
  });
test("answers that time out are unavailable, and malformed tokens are never sent", async () => {
  fetchMock.mockRejectedValue(new DOMException("timeout", "TimeoutError"));
  for (const [kind] of answers) expect(await answerProposal(token, 3, kind, undefined)).toBe("unavailable");
  fetchMock.mockClear();
  for (const [kind] of answers) expect(await answerProposal("short", 3, kind, undefined)).toBe("invalid");
  expect(fetchMock).not.toHaveBeenCalled();
});
