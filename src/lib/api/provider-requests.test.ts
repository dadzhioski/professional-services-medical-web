import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { cancelRequest, confirmRequest, countWaiting, declineRequest, listRequests, proposeTime, readRequest } from "./provider-requests";

const fetchMock = vi.fn<typeof fetch>();
const origin = "http://localhost:3000";
const requestId = "0b3f9c2e-6a1d-4c58-9e7f-2d4a8b1c5e60";
const summary = { requestId, createdAt: "2026-12-20T08:00:00Z", visitorName: "Synthetic Visitor", serviceName: "Synthetic consultation",
  locationAddress: "Synthetic street 1", timeZone: "Europe/Skopje", state: "PENDING", version: 3,
  preferences: [{ date: "2027-01-04", period: "MORNING" }] };
const full = { ...summary, visitorEmail: "visitor@example.test", visitorPhone: "+389 70 000 000", locale: "mk", remainingProposals: 3 };
const csrf = (token = "synthetic-csrf") => Response.json({ token, headerName: "X-CSRF-TOKEN" });
const problem = (status: number, extra: object = {}) => new Response(JSON.stringify({ detail: "synthetic-private-error", ...extra }),
  { status, headers: { "Content-Type": "application/problem+json" } });
const calls = () => fetchMock.mock.calls.map(([url, init]) => `${init?.method} ${String(url).replace("http://localhost:8080", "")}`);
const body = (index: number) => JSON.parse(String(fetchMock.mock.calls[index][1]?.body));
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => vi.unstubAllGlobals());

describe("inbox reads", () => {
  test("signed-out reads never call the API", async () => {
    expect(await listRequests(undefined, undefined, 0)).toEqual({ state: "signedOut" });
    expect(await countWaiting(undefined)).toEqual({ state: "signedOut" });
    expect(await readRequest(undefined, requestId)).toEqual({ state: "signedOut" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  test("lists one page with the session cookie only, and drops contact data the API might add", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ content: [{ ...summary, visitorEmail: "visitor@example.test", visitorPhone: "1" }],
      page: 1, size: 20, totalElements: 21, totalPages: 2 }));
    const result = await listRequests("synthetic-session", "PROPOSED", 1);
    expect(result.state).toBe("ready");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:8080/api/v1/appointment-requests?state=PROPOSED&page=1&size=20");
    expect(init).toMatchObject({ method: "GET", cache: "no-store", credentials: "omit", redirect: "error" });
    expect(Object.fromEntries(new Headers(init?.headers))).toEqual({ cookie: "platform-session-local=synthetic-session" });
    expect(JSON.stringify(result)).not.toMatch(/example\.test|visitorPhone/);
  });
  test("lists every state without a filter", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }));
    expect(await listRequests("synthetic-session", undefined, 0)).toMatchObject({ state: "ready" });
    expect(String(fetchMock.mock.calls[0][0])).toBe("http://localhost:8080/api/v1/appointment-requests?page=0&size=20");
  });
  test.each([null, { content: "x" }, { content: [{ ...summary, requestId: "../x" }], page: 0, totalElements: 1, totalPages: 1 },
    { content: [{ ...summary, timeZone: "Mars/Olympus" }], page: 0, totalElements: 1, totalPages: 1 },
    { content: [{ ...summary, state: "CONFIRMED" }], page: 0, totalElements: 1, totalPages: 1 },
    { content: [{ ...summary, version: -1 }], page: 0, totalElements: 1, totalPages: 1 },
    { content: [], page: 0, totalElements: "1", totalPages: 1 }])("rejects a malformed page %#", async payload => {
    fetchMock.mockResolvedValueOnce(Response.json(payload));
    expect(await listRequests("synthetic-session", undefined, 0)).toEqual({ state: "unavailable" });
  });
  test("an unknown future state is kept", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ content: [{ ...summary, state: "ON_HOLD" }], page: 0, size: 20, totalElements: 1, totalPages: 1 }));
    expect(await listRequests("synthetic-session", undefined, 0)).toMatchObject({ state: "ready", page: { content: [{ state: "ON_HOLD" }] } });
  });
  test.each([[401, "expired"], [403, "forbidden"], [409, "unavailable"], [500, "unavailable"]] as const)("maps HTTP %s", async (status, state) => {
    fetchMock.mockResolvedValueOnce(problem(status));
    expect(await listRequests("synthetic-session", undefined, 0)).toEqual({ state });
  });
  test("counts waiting requests with the smallest page", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ content: [summary], page: 0, size: 1, totalElements: 4, totalPages: 4 }));
    expect(await countWaiting("synthetic-session")).toEqual({ state: "ready", count: 4 });
    expect(String(fetchMock.mock.calls[0][0])).toBe("http://localhost:8080/api/v1/appointment-requests?state=PENDING&page=0&size=1");
  });
  test("reads one request with the visitor's contact data", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(full));
    expect(await readRequest("synthetic-session", requestId)).toMatchObject({ state: "ready",
      request: { visitorEmail: "visitor@example.test", visitorPhone: "+389 70 000 000", remainingProposals: 3 } });
    expect(calls()).toEqual([`GET /api/v1/appointment-requests/${requestId}`]);
  });
  test("a malformed, unknown or foreign request is not found, and a malformed id is never sent", async () => {
    expect(await readRequest("synthetic-session", "../admin")).toEqual({ state: "notFound" });
    expect(fetchMock).not.toHaveBeenCalled();
    for (const status of [400, 404]) {
      fetchMock.mockResolvedValueOnce(problem(status));
      expect(await readRequest("synthetic-session", requestId)).toEqual({ state: "notFound" });
    }
  });
  test.each([{ ...full, visitorEmail: "" }, { ...full, remainingProposals: -1 }, { ...full, visitorPhone: 7 }, { ...full, createdAt: "never" }])(
    "rejects a malformed request %#", async payload => {
      fetchMock.mockResolvedValueOnce(Response.json(payload));
      expect(await readRequest("synthetic-session", requestId)).toEqual({ state: "unavailable" });
    });
  test("a timed-out read is unavailable", async () => {
    fetchMock.mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"));
    expect(await readRequest("synthetic-session", requestId)).toEqual({ state: "unavailable" });
  });
});

describe("decisions", () => {
  const decisions = [
    ["confirm", "confirmation", () => confirmRequest(origin, "synthetic-session", vi.fn(), requestId, 3, "2027-01-04T09:30", false),
      { version: 3, appointmentTime: "2027-01-04T09:30", outsidePreferences: false }],
    ["propose", "proposal", () => proposeTime(origin, "synthetic-session", vi.fn(), requestId, 3, "2027-01-06T10:00"),
      { version: 3, proposedTime: "2027-01-06T10:00" }],
    ["decline", "decline", () => declineRequest(origin, "synthetic-session", vi.fn(), requestId, 3, "NO_AVAILABILITY"),
      { version: 3, code: "NO_AVAILABILITY" }],
    ["cancel", "cancellation", () => cancelRequest(origin, "synthetic-session", vi.fn(), requestId, 3), { version: 3 }],
  ] as const;
  test.each(decisions)("%s sends the version on screen with a fresh CSRF token", async (_name, path, run, sent) => {
    fetchMock.mockResolvedValueOnce(csrf("fresh-token")).mockResolvedValueOnce(Response.json(full));
    expect(await run()).toEqual({ state: "decided" });
    expect(calls()).toEqual(["GET /api/auth/csrf", `POST /api/v1/appointment-requests/${requestId}/${path}`]);
    expect(body(1)).toEqual(sent);
    const headers = new Headers(fetchMock.mock.calls[1][1]?.headers);
    expect(headers.get("x-csrf-token")).toBe("fresh-token");
    expect(headers.get("cookie")).toBe("platform-session-local=synthetic-session");
    expect(headers.get("content-type")).toBe("application/json");
  });
  test("confirming another day than the visitor chose is sent only when asked for", async () => {
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(Response.json(full));
    await confirmRequest(origin, "synthetic-session", vi.fn(), requestId, 3, "2027-01-09T09:30", true);
    expect(body(1)).toMatchObject({ outsidePreferences: true });
  });
  test.each([
    [problem(409, { code: "STALE_VERSION" }), { state: "changed" }], [problem(409, { code: "INVALID_STATE" }), { state: "changed" }],
    [problem(409), { state: "changed" }], [problem(409, { code: "PROPOSAL_LIMIT_REACHED" }), { state: "proposalLimit" }],
    [problem(409, { code: "APPOINTMENT_PASSED" }), { state: "appointmentPassed" }],
    [problem(422, { errors: [{ field: "appointmentTime", code: "OUTSIDE_PREFERENCES" }] }), { state: "invalid", code: "OUTSIDE_PREFERENCES" }],
    [problem(422), { state: "invalid" }], [problem(400), { state: "invalid" }], [problem(404), { state: "notFound" }],
    [problem(401), { state: "expired" }], [problem(403), { state: "forbidden" }], [problem(500), { state: "unavailable" }],
    [Response.json({ ...full, version: "x" }), { state: "unavailable" }],
  ])("maps answer %# without retrying", async (answer, result) => {
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(answer);
    expect(await confirmRequest(origin, "synthetic-session", vi.fn(), requestId, 3, "2027-01-04T09:30", false)).toEqual(result);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  test("a refused CSRF token ends before the decision", async () => {
    fetchMock.mockResolvedValueOnce(csrf("bad token"));
    expect(await cancelRequest(origin, "synthetic-session", vi.fn(), requestId, 3)).toEqual({ state: "unavailable" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  test.each([["https://evil.test", "synthetic-session", requestId, "forbidden"], [origin, undefined, requestId, "signedOut"],
    [origin, "synthetic-session", "../x", "notFound"]] as const)("refuses origin %s, session %s or id %s before any call",
    async (from, session, id, state) => {
      expect(await cancelRequest(from, session, vi.fn(), id, 3)).toEqual({ state });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  test("a decision is bounded by one 8 s budget over the CSRF bootstrap and the call, and a timeout is unavailable", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    try {
      fetchMock.mockResolvedValueOnce(csrf()).mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"));
      expect(await cancelRequest(origin, "synthetic-session", vi.fn(), requestId, 3)).toEqual({ state: "unavailable" });
      expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([8_000, 5_000, 5_000]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally { timeout.mockRestore(); }
  });
});
