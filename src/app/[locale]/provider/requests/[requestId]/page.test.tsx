import { renderToStaticMarkup } from "react-dom/server";
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/components/site-header", () => ({ SiteHeader: ({ current }: { current?: string }) => <header data-current={current ?? "none"} /> }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [{ name: "platform-session-local", value: "synthetic" }] }) }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/features/provider-requests/actions", () => ({ decideTime: vi.fn(), declineAction: vi.fn(), cancelAction: vi.fn() }));
vi.mock("@/lib/api/identity", () => ({ currentAccount: vi.fn(), googleLoginHref: async (locale: string) => `/api/auth/login?returnTo=%2F${locale}%2Fprovider` }));
vi.mock("@/lib/api/organization", () => ({ currentContext: vi.fn() }));
vi.mock("@/lib/api/provider-requests", () => ({ readRequest: vi.fn() }));
import type { AppointmentRequestResponse } from "@dadzhioski/professional-services-api-client";
import { currentAccount } from "@/lib/api/identity";
import { currentContext } from "@/lib/api/organization";
import { readRequest } from "@/lib/api/provider-requests";
import { localeCodes, translator } from "@/lib/i18n";
import Page, { dynamic, generateMetadata } from "./page";

const t = translator("en");
const requestId = "0b3f9c2e-6a1d-4c58-9e7f-2d4a8b1c5e60";
const authenticated = { state: "authenticated", account: { accountId: "synthetic-private-id", emailVerified: true, sessionExpiresAt: new Date("2099-01-01") } } as const;
const ready = (suspended = false) => ({ state: "ready", context: { organizationId: "synthetic-private-org", approvalState: "APPROVED", approvalRevision: 1, suspended } }) as const;
const request = (extra: Partial<AppointmentRequestResponse> = {}): AppointmentRequestResponse => ({
  requestId, createdAt: new Date("2026-12-20T08:00:00Z"), visitorName: "Synthetic <script>Visitor</script>", visitorEmail: "visitor@example.test",
  visitorPhone: "+389 70 000 000", locale: "mk", serviceName: "Synthetic consultation", locationAddress: "Synthetic street 1",
  timeZone: "Europe/Skopje", state: "PENDING", version: 3, remainingProposals: 3,
  preferences: [{ date: new Date(2027, 0, 4), period: "MORNING" }, { date: new Date(2027, 0, 5), period: "EVENING" }], ...extra });
const render = async (query: Record<string, string> = {}, locale = "en", id = requestId) =>
  renderToStaticMarkup(await Page({ params: Promise.resolve({ locale, requestId: id }), searchParams: Promise.resolve(query) }));
const show = (html: string) => { document.body.innerHTML = html; return document; };
const axeClean = async (html: string) => {
  show(html);
  expect((await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } })).violations).toEqual([]);
};
const decisionLinks = (html: string) => [...show(html).querySelectorAll("section[aria-labelledby=decide] a")].map(link => link.getAttribute("href"));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(currentAccount).mockResolvedValue(authenticated);
  vi.mocked(currentContext).mockResolvedValue(ready());
  vi.mocked(readRequest).mockResolvedValue({ state: "ready", request: request() });
});
afterEach(() => { document.body.innerHTML = ""; });

for (const locale of localeCodes) {
  test(`${locale} shows the visitor's contact data as text, with a generic title and no index`, async () => {
    const tl = translator(locale);
    const html = await render({}, locale);
    expect(html).toContain("visitor@example.test");
    expect(html).toContain("+389 70 000 000");
    expect(html).toContain("Македонски");
    expect(html).toContain(tl("request.period.evening"));
    expect(html).not.toMatch(/mailto:|tel:|synthetic-private|<script>/);
    expect(html).toContain("Synthetic &lt;script&gt;Visitor&lt;/script&gt;");
    expect(html.match(/<h1/g)).toHaveLength(1);
    const metadata = await generateMetadata({ params: Promise.resolve({ locale, requestId }) });
    expect(metadata).toEqual({ title: tl("inbox.request.heading"), robots: { index: false, follow: false } });
    expect(JSON.stringify(metadata)).not.toMatch(/Visitor|example\.test/);
    await axeClean(html);
  });
}

test("the page is never cached", () => { expect(dynamic).toBe("force-dynamic"); });
test("a missing phone number is said, not left blank", async () => {
  vi.mocked(readRequest).mockResolvedValue({ state: "ready", request: request({ visitorPhone: null }) });
  expect(await render()).toContain(t("inbox.notGiven"));
});
test.each([
  ["PENDING", {}, ["confirm", "propose", "decline"]], ["PENDING", { remainingProposals: 0 }, ["confirm", "decline"]],
  ["PROPOSED", { proposedTime: "2027-01-06T10:00", remainingProposals: 2 }, ["propose", "cancel"]],
  ["CONFIRMED", { appointmentTime: "2027-01-07T11:00", remainingProposals: 3 }, ["cancel"]],
  ["DECLINED", { declineCode: "NO_AVAILABILITY" }, []], ["EXPIRED", {}, []], ["ON_HOLD", {}, []],
] as const)("%s offers only its decisions", async (state, extra, expected) => {
  vi.mocked(readRequest).mockResolvedValue({ state: "ready", request: request({ state: state as "PENDING", ...extra }) });
  const html = await render();
  expect(decisionLinks(html)).toEqual(expected.map(decision => `/en/provider/requests/${requestId}?decide=${decision}#decision`));
  if (!expected.length) expect(html).toContain(t("inbox.noActions"));
  await axeClean(html);
});
test("each state shows what the doctor needs to know", async () => {
  vi.mocked(readRequest).mockResolvedValue({ state: "ready", request: request({ state: "DECLINED", declineCode: "NOT_ACCEPTING_NEW_PATIENTS" }) });
  expect(await render()).toContain(t("inbox.decline.notAcceptingNewPatients"));
  vi.mocked(readRequest).mockResolvedValue({ state: "ready", request: request({ state: "CONFIRMED", appointmentTime: "2027-01-07T11:00" }) });
  const confirmed = await render();
  expect(confirmed).toContain(t("inbox.appointmentTime"));
  expect(confirmed).not.toContain(t("inbox.remainingProposals"));
  vi.mocked(readRequest).mockResolvedValue({ state: "ready", request: request({ state: "ON_HOLD" as "PENDING" }) });
  expect(await render()).toContain(t("inbox.state.unknown"));
});
test("confirming opens a time form with the visitor's first day, the version on screen and the practice zone", async () => {
  const html = await render({ decide: "confirm" });
  const form = show(html).querySelector("section[aria-labelledby=decision] form")!;
  expect(form.querySelector<HTMLInputElement>("input[name=version]")?.value).toBe("3");
  expect(form.querySelector<HTMLInputElement>("input[name=date]")?.getAttribute("value")).toBe("2027-01-04");
  expect(form.querySelector<HTMLInputElement>("input[name=time]")?.getAttribute("value")).toBe("");
  expect(form.querySelector("input[name=outsidePreferences]")).toBeNull();
  expect(html).toContain("Europe/Skopje");
  await axeClean(html);
});
test("proposing starts with an empty date", async () => {
  const html = await render({ decide: "propose" });
  expect(show(html).querySelector("input[name=date]")?.getAttribute("value")).toBe("");
});
test("declining asks for one fixed reason, and says when it is missing", async () => {
  const html = await render({ decide: "decline", outcome: "reasonRequired" });
  const radios = [...show(html).querySelectorAll<HTMLInputElement>("input[type=radio][name=code]")].map(radio => radio.value);
  expect(radios).toEqual(["NO_AVAILABILITY", "SERVICE_NOT_AVAILABLE", "NOT_ACCEPTING_NEW_PATIENTS", "OTHER"]);
  expect(html).not.toMatch(/<textarea/);
  expect(show(html).querySelector("#decision-code-error")?.textContent).toBe(t("inbox.outcome.reasonRequired"));
  // Said once, next to the reasons, not again at the top.
  expect(show(html).querySelector("#outcome")).toBeNull();
  await axeClean(html);
});
test("cancelling a confirmed appointment is a separate step with a distinct way back", async () => {
  vi.mocked(readRequest).mockResolvedValue({ state: "ready", request: request({ state: "CONFIRMED", appointmentTime: "2027-01-07T11:00" }) });
  const html = await render({ decide: "cancel" });
  expect(html).toContain(t("inbox.cancel.heading"));
  expect(show(html).querySelector("a[href='/en/provider/requests/" + requestId + "']")?.textContent).toBe(t("inbox.cancel.keep"));
  await axeClean(html);
});
test("a decision the request does not allow is not opened", async () => {
  vi.mocked(readRequest).mockResolvedValue({ state: "ready", request: request({ state: "PENDING" }) });
  const html = await render({ decide: "cancel" });
  expect(html).not.toContain(t("inbox.cancel.heading"));
  expect(decisionLinks(html)).toHaveLength(3);
});
test("a suspended doctor reads the request but cannot decide", async () => {
  vi.mocked(currentContext).mockResolvedValue(ready(true));
  const html = await render({ decide: "confirm" });
  expect(html).toContain(t("inbox.suspended"));
  expect(html).toContain("visitor@example.test");
  expect(html).not.toMatch(/<form/);
});
test.each([["confirmed", "status"], ["changed", "alert"], ["unavailable", "alert"], ["proposalLimit", "alert"]] as const)(
  "the %s outcome is announced", async (outcome, role) => {
    const html = await render({ outcome });
    expect(show(html).querySelector(`#outcome [role=${role}]`)?.textContent).toBe(t(`inbox.outcome.${outcome}`));
  });
test("an unknown outcome is ignored", async () => {
  expect(show(await render({ outcome: "<script>" })).querySelector("#outcome")).toBeNull();
});
test("an unknown, malformed or foreign request is not found, like any other missing page", async () => {
  vi.mocked(readRequest).mockResolvedValue({ state: "notFound" });
  await expect(render()).rejects.toThrow("NOT_FOUND");
});
test.each(["forbidden", "unavailable"] as const)("a %s read shows only a safe notice", async state => {
  vi.mocked(readRequest).mockResolvedValue({ state });
  const html = await render();
  expect(html).toContain(t(`account.${state}`));
  expect(html).not.toMatch(/Synthetic|<form/);
  await axeClean(html);
});
test.each(["signedOut", "expired"] as const)("%s, also discovered while reading, shows sign-in", async state => {
  vi.mocked(currentAccount).mockResolvedValue({ state });
  expect(await render()).toContain("returnTo=%2Fen%2Fprovider");
  expect(readRequest).not.toHaveBeenCalled();
  vi.mocked(currentAccount).mockResolvedValue(authenticated);
  vi.mocked(readRequest).mockResolvedValue({ state });
  expect(await render()).toContain(t("account.login"));
});
test("without a workspace the request is never read", async () => {
  vi.mocked(currentContext).mockResolvedValue({ state: "notOnboarded" });
  expect(await render()).toContain(t("workspace.missing"));
  expect(readRequest).not.toHaveBeenCalled();
});
