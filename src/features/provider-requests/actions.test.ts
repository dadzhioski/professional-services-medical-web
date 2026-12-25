import { beforeEach, expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ getAll: vi.fn(), set: vi.fn(), get: vi.fn(),
  redirect: vi.fn((url: string) => { throw new Error(`redirect:${url}`); }), revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => mocks, headers: async () => mocks }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/api/provider-requests", () => ({ confirmRequest: vi.fn(), proposeTime: vi.fn(), declineRequest: vi.fn(), cancelRequest: vi.fn() }));
import { cancelRequest, confirmRequest, declineRequest, proposeTime } from "@/lib/api/provider-requests";
import { cancelAction, declineAction, decideTime } from "./actions";
import type { TimeFormState } from "./time-fields";

const requestId = "0b3f9c2e-6a1d-4c58-9e7f-2d4a8b1c5e60";
const form = (entries: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
};
const target = (action: Promise<unknown>) => action.then(value => value, (error: Error) => error.message.replace("redirect:", ""));
const page = (outcome: string) => `/en/provider/requests/${requestId}?outcome=${outcome}#outcome`;
const idle: TimeFormState = { status: "idle", values: { date: "", time: "" }, outside: false };
const filled = { version: "3", date: "2027-01-04", time: "09:30" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getAll.mockReturnValue([{ name: "platform-session-local", value: "synthetic" }]);
  mocks.get.mockReturnValue("http://localhost:3000");
});

test("confirming sends the version, the local time and the request Origin, then reloads every affected page", async () => {
  vi.mocked(confirmRequest).mockResolvedValue({ state: "decided" });
  expect(await target(decideTime("en", requestId, "confirm", idle, form(filled)))).toBe(page("confirmed"));
  const [origin, session, , id, version, time, outside] = vi.mocked(confirmRequest).mock.calls[0];
  expect([origin, session, id, version, time, outside]).toEqual(["http://localhost:3000", "synthetic", requestId, 3, "2027-01-04T09:30", false]);
  for (const path of [`/en/provider/requests/${requestId}`, "/en/provider/requests", "/en/provider/onboarding"]) {
    expect(mocks.revalidatePath).toHaveBeenCalledWith(path);
  }
});
test("proposing sends the version and the local time", async () => {
  vi.mocked(proposeTime).mockResolvedValue({ state: "decided" });
  expect(await target(decideTime("en", requestId, "propose", idle, form({ ...filled, outsidePreferences: "yes" })))).toBe(page("proposed"));
  expect(vi.mocked(proposeTime).mock.calls[0].slice(3)).toEqual([requestId, 3, "2027-01-04T09:30"]);
});
test("a day the visitor did not choose shows the checkbox, keeps the values and is confirmed only when ticked", async () => {
  vi.mocked(confirmRequest).mockResolvedValueOnce({ state: "invalid", code: "OUTSIDE_PREFERENCES" });
  const refused = await decideTime("en", requestId, "confirm", idle, form(filled));
  expect(refused).toEqual({ status: "invalid", values: { date: "2027-01-04", time: "09:30" }, error: "outsidePreferences", outside: true });
  vi.mocked(confirmRequest).mockResolvedValueOnce({ state: "decided" });
  expect(await target(decideTime("en", requestId, "confirm", refused, form({ ...filled, outsidePreferences: "yes" })))).toBe(page("confirmed"));
  expect(vi.mocked(confirmRequest).mock.calls[1][6]).toBe(true);
});
test("the checkbox stays once shown, even after another problem", async () => {
  vi.mocked(confirmRequest).mockResolvedValue({ state: "invalid", code: "NOT_IN_FUTURE" });
  vi.mocked(proposeTime).mockResolvedValue({ state: "invalid", code: "NOT_IN_FUTURE" });
  expect(await decideTime("en", requestId, "confirm", { ...idle, outside: true }, form(filled)))
    .toMatchObject({ error: "notInFuture", outside: true });
  expect(await decideTime("en", requestId, "propose", idle, form(filled))).toMatchObject({ outside: false });
});
test.each([[{ ...filled, time: "" }], [{ ...filled, date: "" }], [{ ...filled, date: "tomorrow" }]])(
  "an incomplete time %j stays in the form without a call", async entries => {
    expect(await decideTime("en", requestId, "confirm", idle, form(entries))).toMatchObject({ status: "invalid", error: "required" });
    expect(confirmRequest).not.toHaveBeenCalled();
  });
test.each([
  [{ state: "changed" }, "changed"], [{ state: "proposalLimit" }, "proposalLimit"], [{ state: "notFound" }, "notFound"],
  [{ state: "expired" }, "expired"], [{ state: "signedOut" }, "signedOut"], [{ state: "forbidden" }, "forbidden"],
  [{ state: "unavailable" }, "unavailable"],
] as const)("%j reloads the request, never retries", async (result, outcome) => {
  vi.mocked(proposeTime).mockResolvedValue(result);
  expect(await target(decideTime("en", requestId, "propose", idle, form(filled)))).toBe(page(outcome));
  expect(proposeTime).toHaveBeenCalledTimes(1);
});
test("declining sends a fixed reason code", async () => {
  vi.mocked(declineRequest).mockResolvedValue({ state: "decided" });
  expect(await target(declineAction("en", requestId, form({ version: "3", code: "NOT_ACCEPTING_NEW_PATIENTS" })))).toBe(page("declined"));
  expect(vi.mocked(declineRequest).mock.calls[0].slice(3)).toEqual([requestId, 3, "NOT_ACCEPTING_NEW_PATIENTS"]);
});
test.each([[{ version: "3" }], [{ version: "3", code: "Free text about symptoms" }], [{ version: "3", code: "constructor" }]])(
  "declining without a known reason %j keeps the step open", async entries => {
    expect(await target(declineAction("en", requestId, form(entries))))
      .toBe(`/en/provider/requests/${requestId}?decide=decline&outcome=reasonRequired#decision`);
    expect(declineRequest).not.toHaveBeenCalled();
  });
test("cancelling sends the version and reports a passed appointment", async () => {
  vi.mocked(cancelRequest).mockResolvedValue({ state: "appointmentPassed" });
  expect(await target(cancelAction("en", requestId, form({ version: "5" })))).toBe(page("appointmentPassed"));
  expect(vi.mocked(cancelRequest).mock.calls[0].slice(3)).toEqual([requestId, 5]);
});
test.each<[{ version?: string }]>([[{}], [{ version: "x" }], [{ version: "-1" }], [{ version: "1".repeat(16) }]])("a missing version %j is never sent", async entries => {
  expect(await target(cancelAction("en", requestId, form(entries)))).toBe(page("invalid"));
  expect(await target(decideTime("en", requestId, "confirm", idle, form({ ...filled, ...entries, version: entries.version ?? "" })))).toBe(page("invalid"));
  expect(cancelRequest).not.toHaveBeenCalled();
  expect(confirmRequest).not.toHaveBeenCalled();
});
test.each([["xx", requestId, "confirm"], ["en", "../admin", "confirm"], ["en", requestId, "decline"], ["en", requestId, "toString"]])(
  "a time decision ignores tampered bound arguments %s %s %s", async (locale, id, decision) => {
    expect(await decideTime(locale, id, decision, idle, form(filled))).toBe(idle);
    expect(confirmRequest).not.toHaveBeenCalled();
    expect(proposeTime).not.toHaveBeenCalled();
  });
test.each([["xx", requestId], ["en", "../admin"], ["en", requestId.toUpperCase() + "0"]])(
  "decline and cancel ignore tampered bound arguments %s %s", async (locale, id) => {
    expect(await declineAction(locale, id, form({ version: "3", code: "OTHER" }))).toBeUndefined();
    expect(await cancelAction(locale, id, form({ version: "3" }))).toBeUndefined();
    expect(declineRequest).not.toHaveBeenCalled();
    expect(cancelRequest).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
