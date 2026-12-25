import { afterEach, beforeEach, expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
const incoming = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({ headers: async () => incoming.headers }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`redirect ${path}`); } }));
vi.mock("@/lib/api/appointment-requests", async original => ({ ...await original<object>(), verifyAppointmentRequest: vi.fn(),
  cancelAppointmentRequest: vi.fn(), answerProposal: vi.fn() }));
import { answerProposal, cancelAppointmentRequest, verifyAppointmentRequest } from "@/lib/api/appointment-requests";
import { acceptProposal, cancelRequest, confirmEmail, declineProposal } from "./link-actions";

const verify = vi.mocked(verifyAppointmentRequest), cancel = vi.mocked(cancelAppointmentRequest), answer = vi.mocked(answerProposal);
const versionForm = (version?: string) => { const form = new FormData(); if (version !== undefined) form.set("version", version); return form; };
const token = "synthetic-token_0123456789-ABCDEFGHIJKLMNOP";
const logs = ["log", "info", "warn", "error", "debug"] as const;
beforeEach(() => {
  incoming.headers = new Headers({ origin: "http://localhost:3000", "x-forwarded-for": "203.0.113.7" });
  verify.mockResolvedValue("confirmed");
  for (const name of logs) vi.spyOn(console, name);
});
afterEach(() => { for (const name of logs) expect(console[name]).not.toHaveBeenCalled(); });

test.each(["confirmed", "invalid", "limited", "unavailable"] as const)("the outcome %s is shown after a redirect", async result => {
  verify.mockResolvedValue(result);
  await expect(confirmEmail("bg", token)).rejects.toThrow(`redirect /bg/requests/verify/${token}?result=${result}`);
  expect(verify).toHaveBeenCalledExactlyOnceWith(token, "203.0.113.7");
});
test.each([undefined, "null", "https://evil.test", "http://localhost:3000.evil.test"])("origin %s confirms nothing", async origin => {
  if (origin) incoming.headers.set("origin", origin); else incoming.headers.delete("origin");
  await expect(confirmEmail("en", token)).rejects.toThrow(`redirect /en/requests/verify/${token}?result=unavailable`);
  expect(verify).not.toHaveBeenCalled();
});
test("an untrusted language or token cannot change where the redirect leads", async () => {
  await expect(confirmEmail("//evil.test", "../../x?y#z")).rejects.toThrow("redirect /mk/requests/verify/..%2F..%2Fx%3Fy%23z?result=confirmed");
});

test.each([["cancelled", "?notice=cancelled"], ["invalid", ""], ["changed", "?notice=changed"], ["limited", "?notice=limited"], ["unavailable", "?notice=unavailable"]] as const)(
  "a cancellation that is %s leads back to the request", async (result, query) => {
    cancel.mockResolvedValue(result);
    await expect(cancelRequest("bg", token, versionForm("0"))).rejects.toThrow(new Error(`redirect /bg/requests/${token}${query}`));
    expect(cancel).toHaveBeenCalledExactlyOnceWith(token, 0, "203.0.113.7");
  });
test.each([undefined, "null", "https://evil.test", "http://localhost:3000.evil.test"])("origin %s cancels nothing", async origin => {
  if (origin) incoming.headers.set("origin", origin); else incoming.headers.delete("origin");
  await expect(cancelRequest("en", token, versionForm("3"))).rejects.toThrow(`redirect /en/requests/${token}?notice=unavailable`);
  expect(cancel).not.toHaveBeenCalled();
});
test.each([undefined, "", "-1", "abc"])("version %s cancels nothing", async version => {
  await expect(cancelRequest("en", token, versionForm(version))).rejects.toThrow("?notice=changed");
  expect(cancel).not.toHaveBeenCalled();
});

const answering = [["accept", acceptProposal], ["decline", declineProposal]] as const;
test.each(answering.flatMap(([kind, action]) => ([["accepted", "?notice=accepted"], ["declined", "?notice=declined"], ["invalid", ""],
  ["changed", "?notice=proposalChanged"], ["limited", "?notice=limited"], ["unavailable", "?notice=unavailable"]] as const)
  .map(([result, query]) => [kind, result, query, action] as const)))("answering %s with the outcome %s leads back to the request", async (kind, result, query, action) => {
  answer.mockResolvedValue(result);
  await expect(action("sq", token, versionForm("4"))).rejects.toThrow(new Error(`redirect /sq/requests/${token}${query}`));
  expect(answer).toHaveBeenCalledExactlyOnceWith(token, 4, kind, "203.0.113.7");
});
test.each(answering.flatMap(([kind, action]) => [undefined, "null", "https://evil.test", "http://localhost:3000.evil.test"].map(origin => [kind, origin, action] as const)))(
  "%s from origin %s answers nothing", async (_kind, origin, action) => {
    if (origin) incoming.headers.set("origin", origin); else incoming.headers.delete("origin");
    await expect(action("en", token, versionForm("4"))).rejects.toThrow(`redirect /en/requests/${token}?notice=unavailable`);
    expect(answer).not.toHaveBeenCalled();
  });
test.each(answering.flatMap(([kind, action]) => [undefined, "", "-1", "abc"].map(version => [kind, version, action] as const)))(
  "%s with version %s answers nothing", async (_kind, version, action) => {
    await expect(action("//evil.test", token, versionForm(version))).rejects.toThrow(`redirect /mk/requests/${token}?notice=proposalChanged`);
    expect(answer).not.toHaveBeenCalled();
  });
