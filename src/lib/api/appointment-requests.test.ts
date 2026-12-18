import { afterEach, beforeEach, expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { submitAppointmentRequest, visitorAddress } from "./appointment-requests";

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
