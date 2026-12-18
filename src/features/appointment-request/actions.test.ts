import { afterEach, beforeEach, expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
const incoming = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({ headers: async () => incoming.headers }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`redirect ${path}`); } }));
vi.mock("@/lib/api/appointment-requests", async original => ({ ...await original<object>(), submitAppointmentRequest: vi.fn() }));
import { submitAppointmentRequest } from "@/lib/api/appointment-requests";
import { submitRequest } from "./actions";
import { honeypotField, initialRequestState, type RequestEditorState } from "./fields";

const submit = vi.mocked(submitAppointmentRequest);
const key = "synthetic-key-0001", now = 1_800_000_000_000, startedAt = now - 60_000;
const previous: RequestEditorState = { form: initialRequestState, key: "untrusted", startedAt: 0, notice: { version: "untrusted", consentStatement: "untrusted" } };
const complete = { service: "s1", location: "l1", date0: "2027-03-04", period0: "morning", name: "Synthetic Visitor", email: "visitor@example.test",
  phone: "", consent: "yes", submissionKey: key, startedAt: String(startedAt), noticeVersion: "synthetic-en", [honeypotField]: "" };
const send = (changes: Record<string, string> = {}, locale = "en", slug = "dr-synthetic") => {
  const form = new FormData();
  for (const [name, value] of Object.entries({ ...complete, ...changes })) form.set(name, value);
  return submitRequest(locale, slug, previous, form);
};
const logs = ["log", "info", "warn", "error", "debug"] as const;
beforeEach(() => {
  vi.useFakeTimers({ now, toFake: ["Date"] });
  incoming.headers = new Headers({ origin: "http://localhost:3000", "x-forwarded-for": "203.0.113.7" });
  submit.mockResolvedValue({ state: "accepted" });
  for (const name of logs) vi.spyOn(console, name);
});
afterEach(() => {
  // Nothing the visitor entered is ever logged.
  for (const name of logs) expect(console[name]).not.toHaveBeenCalled();
  vi.useRealTimers();
});

test("an accepted request redirects to an address without personal data", async () => {
  await expect(send()).rejects.toThrow(/^redirect \/en\/doctors\/dr-synthetic\/request\?sent=1$/);
  expect(submit).toHaveBeenCalledExactlyOnceWith("dr-synthetic", { name: "Synthetic Visitor", email: "visitor@example.test", phone: undefined,
    serviceId: "s1", locationId: "l1", preferences: [{ date: new Date(2027, 2, 4), period: "MORNING" }], consentNoticeVersion: "synthetic-en",
    locale: "en" }, key, "203.0.113.7");
});
test.each([["mk", "mk"], ["en", "en"], ["bg", "bg"], ["sq", "mk"]])("%s pages send the %s email language and their own notice version", async (locale, sent) => {
  await expect(send({ noticeVersion: `synthetic-${locale}` }, locale)).rejects.toThrow("redirect");
  expect(submit.mock.calls[0][1]).toMatchObject({ locale: sent, consentNoticeVersion: `synthetic-${locale}` });
});
test("a forged address list is not passed on", async () => {
  incoming.headers.set("x-forwarded-for", "198.51.100.9, 203.0.113.7");
  await expect(send()).rejects.toThrow("redirect");
  expect(submit.mock.calls[0][3]).toBeUndefined();
});
test.each([undefined, "null", "https://evil.test", "http://localhost:3000.evil.test"])("origin %s is refused", async origin => {
  if (origin) incoming.headers.set("origin", origin); else incoming.headers.delete("origin");
  expect((await send()).form.status).toBe("unavailable");
  expect(submit).not.toHaveBeenCalled();
});
test("an unknown language, an unusable slug or a missing notice is refused", async () => {
  expect((await send({}, "fr")).form.status).toBe("unavailable");
  expect((await send({}, "en", "")).form.status).toBe("unavailable");
  expect((await send({}, "en", "x".repeat(201))).form.status).toBe("unavailable");
  vi.stubEnv("PUBLIC_ORIGIN", "https://medical.example.test");
  incoming.headers.set("origin", "https://medical.example.test");
  expect((await send()).form.status).toBe("unavailable");
  expect(submit).not.toHaveBeenCalled();
});
test("a filled honeypot gets the normal confirmation and sends nothing", async () => {
  await expect(send({ [honeypotField]: "synthetic" })).rejects.toThrow("redirect /en/doctors/dr-synthetic/request?sent=1");
  expect(submit).not.toHaveBeenCalled();
});
test("a very fast submission keeps its values and first render time", async () => {
  const state = await send({ startedAt: String(now - 2_999) });
  expect(state).toMatchObject({ key, startedAt: now - 2_999, form: { status: "tooFast", values: { name: "Synthetic Visitor", consent: true } } });
  expect(submit).not.toHaveBeenCalled();
});
test.each(["", "abc", String(now + 1), "-5"])("an unusable render time %s starts the wait again", async value => {
  expect(await send({ startedAt: value })).toMatchObject({ startedAt: now, form: { status: "tooFast" } });
  expect(submit).not.toHaveBeenCalled();
});
test("missing consent and invalid fields are refused with the values kept", async () => {
  expect(await send({ consent: "", email: "visitor" })).toMatchObject({ key, form: { status: "invalid",
    errors: { consent: "consentRequired", email: "emailFormat" }, values: { email: "visitor", consent: false } } });
  expect(submit).not.toHaveBeenCalled();
});
test("consent to another version of the notice is asked for again with the current text", async () => {
  const state = await send({ noticeVersion: "old-en" });
  expect(state.form).toMatchObject({ status: "invalid", errors: { consent: "consentRequired" }, values: { consent: false, name: "Synthetic Visitor" } });
  expect(state.notice.version).toBe("synthetic-en");
  expect(state.notice.consentStatement).toContain("SYNTHETIC TEST COPY (en)");
  expect(submit).not.toHaveBeenCalled();
});
test.each(["limited", "unavailable"] as const)("%s keeps the values and the key", async state => {
  submit.mockResolvedValue({ state });
  expect(await send()).toMatchObject({ key, form: { status: state, errors: {}, values: { name: "Synthetic Visitor", email: "visitor@example.test" } } });
});
test("API problems lead back to the right fields", async () => {
  submit.mockResolvedValue({ state: "invalid", problems: [{ field: "preferences[1].date", code: "NOT_IN_FUTURE" }, { field: "other", code: "OTHER" }] });
  expect((await send({ date2: "2027-03-05", period2: "evening" })).form).toMatchObject({ status: "invalid", errors: { date2: "dateNotFuture" } });
});
test("a reused key is replaced, as is a malformed one", async () => {
  submit.mockResolvedValue({ state: "keyReused" });
  const state = await send();
  expect(state.form.status).toBe("invalid");
  expect(state.key).toMatch(/^[0-9a-f-]{36}$/);
  submit.mockResolvedValue({ state: "limited" });
  expect((await send({ submissionKey: "short" })).key).toMatch(/^[0-9a-f-]{36}$/);
});
test("a doctor who stopped accepting requests leads to the page that says not found", async () => {
  submit.mockResolvedValue({ state: "missing" });
  await expect(send()).rejects.toThrow(/^redirect \/en\/doctors\/dr-synthetic\/request$/);
});
