import { renderToStaticMarkup } from "react-dom/server";
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/components/site-header", () => ({ SiteHeader: ({ current }: { current?: string }) => <header data-current={current ?? "none"} /> }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [{ name: "platform-session-local", value: "synthetic" }] }) }));
vi.mock("@/lib/api/identity", () => ({ currentAccount: vi.fn(), googleLoginHref: async (locale: string) => `/api/auth/login?returnTo=%2F${locale}%2Fprovider` }));
vi.mock("@/lib/api/organization", () => ({ currentContext: vi.fn() }));
vi.mock("@/lib/api/provider-requests", () => ({ listRequests: vi.fn() }));
import type { AppointmentRequestSummary } from "@dadzhioski/professional-services-api-client";
import { currentAccount } from "@/lib/api/identity";
import { currentContext } from "@/lib/api/organization";
import { listRequests } from "@/lib/api/provider-requests";
import { localeCodes, translator } from "@/lib/i18n";
import Page, { dynamic, generateMetadata } from "./page";

const t = translator("en");
const authenticated = { state: "authenticated", account: { accountId: "synthetic-private-id", emailVerified: true, sessionExpiresAt: new Date("2099-01-01") } } as const;
const ready = (suspended = false) => ({ state: "ready", context: { organizationId: "synthetic-private-org", approvalState: "APPROVED", approvalRevision: 1, suspended } }) as const;
const request = (extra: Partial<AppointmentRequestSummary> = {}): AppointmentRequestSummary => ({
  requestId: "0b3f9c2e-6a1d-4c58-9e7f-2d4a8b1c5e60", createdAt: new Date("2026-12-20T08:00:00Z"), visitorName: 'Synthetic <b>Visitor</b>',
  serviceName: "Synthetic consultation", locationAddress: "Synthetic street 1", timeZone: "Europe/Skopje", state: "PENDING", version: 3,
  preferences: [{ date: new Date(2027, 0, 4), period: "MORNING" }], ...extra });
const pageOf = (content: AppointmentRequestSummary[], extra = {}) =>
  ({ state: "ready", page: { content, page: 0, size: 20, totalElements: content.length, totalPages: content.length ? 1 : 0, ...extra } }) as const;
const render = async (query: Record<string, string> = {}, locale = "en") =>
  renderToStaticMarkup(await Page({ params: Promise.resolve({ locale }), searchParams: Promise.resolve(query) }));
const show = (html: string) => { document.body.innerHTML = html; return document; };
const axeClean = async (html: string) => {
  show(html);
  expect((await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } })).violations).toEqual([]);
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(currentAccount).mockResolvedValue(authenticated);
  vi.mocked(currentContext).mockResolvedValue(ready());
  vi.mocked(listRequests).mockResolvedValue(pageOf([request()]));
});
afterEach(() => { document.body.innerHTML = ""; });

for (const locale of localeCodes) {
  test(`${locale} lists requests for triage, with private metadata and no contact data`, async () => {
    const tl = translator(locale);
    const html = await render({}, locale);
    expect(html).toContain(tl("inbox.heading"));
    expect(html).toContain(tl("inbox.state.pending"));
    expect(html).toContain(tl("request.period.morning"));
    expect(html).toContain(`href="/${locale}/provider/requests/0b3f9c2e-6a1d-4c58-9e7f-2d4a8b1c5e60"`);
    expect(show(html).querySelector(`nav a[aria-current="page"]`)?.textContent).toBe(tl("provider.requests"));
    expect(html).not.toMatch(/synthetic-private|example\.test|mailto:|tel:/);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(await generateMetadata({ params: Promise.resolve({ locale }) }))
      .toEqual({ title: tl("inbox.heading"), robots: { index: false, follow: false } });
    await axeClean(html);
  });
}

test("the page is never cached and reads the first page of all requests by default", async () => {
  await render();
  expect(dynamic).toBe("force-dynamic");
  expect(listRequests).toHaveBeenCalledWith("synthetic", undefined, 0);
});
test("visitor text is inert", async () => {
  const html = await render();
  expect(html).toContain("Synthetic &lt;b&gt;Visitor&lt;/b&gt;");
  expect(html).not.toContain("<b>Visitor</b>");
});
test("the state filter is a plain GET form and the page number reaches the API zero-based", async () => {
  vi.mocked(listRequests).mockResolvedValue(pageOf([request()], { page: 1, totalElements: 41, totalPages: 3 }));
  const html = await render({ state: "pending", page: "2" });
  expect(listRequests).toHaveBeenCalledWith("synthetic", "PENDING", 1);
  const form = show(html).querySelector("form")!;
  expect([form.getAttribute("method"), form.getAttribute("action")]).toEqual(["get", "/en/provider/requests"]);
  expect(form.querySelector("option[selected]")?.getAttribute("value")).toBe("pending");
  const pages = show(html).querySelector(`nav[aria-label="${t("directory.pagination")}"]`)!;
  expect([...pages.querySelectorAll("a")].map(link => link.getAttribute("href"))).toEqual([
    "/en/provider/requests?state=pending", "/en/provider/requests?state=pending&page=2", "/en/provider/requests?state=pending&page=3"]);
  await axeClean(html);
});
test("an unknown filter or page is ignored", async () => {
  await render({ state: "PENDING", page: "0" });
  expect(listRequests).toHaveBeenCalledWith("synthetic", undefined, 0);
});
test("proposed and confirmed requests show their time instead of the wishes", async () => {
  vi.mocked(listRequests).mockResolvedValue(pageOf([request({ state: "PROPOSED", proposedTime: "2027-01-06T10:00" }),
    request({ requestId: "1c4fad3f-7b2e-4d69-8f80-3e5b9c2d6f71", state: "CONFIRMED", appointmentTime: "2027-01-07T11:00" })]));
  const html = await render();
  expect(html).toContain(t("inbox.proposedTime"));
  expect(html).toContain(t("inbox.appointmentTime"));
  expect(html).toContain("(Europe/Skopje)");
  expect(html).not.toContain(t("request.period.morning"));
});
test("empty, filtered-empty and beyond-the-end lists say so", async () => {
  vi.mocked(listRequests).mockResolvedValue(pageOf([]));
  expect(await render()).toContain(t("inbox.empty"));
  expect(await render({ state: "expired" })).toContain(t("inbox.noMatch"));
  vi.mocked(listRequests).mockResolvedValue(pageOf([], { totalElements: 3, totalPages: 1 }));
  expect(await render({ page: "4" })).toContain(t("directory.lastPage"));
  // Past the end there is no "page 4 of 1" navigation.
  vi.mocked(listRequests).mockResolvedValue(pageOf([], { totalElements: 41, totalPages: 3 }));
  const html = await render({ page: "7" });
  expect(html).toContain(t("directory.lastPage"));
  expect(html).not.toContain(t("directory.pagination"));
});
test("a suspended doctor can read but is told that answers are restricted", async () => {
  vi.mocked(currentContext).mockResolvedValue(ready(true));
  const html = await render();
  expect(html).toContain(t("inbox.suspended"));
  expect(html).toContain("Synthetic consultation");
});
test.each(["forbidden", "unavailable"] as const)("a %s list shows a safe notice and no list", async state => {
  vi.mocked(listRequests).mockResolvedValue({ state });
  const html = await render();
  expect(html).toContain(t(`account.${state}`));
  expect(html).not.toMatch(/<form|Synthetic consultation/);
});
test("without a workspace the list is never read", async () => {
  vi.mocked(currentContext).mockResolvedValue({ state: "notOnboarded" });
  const html = await render();
  expect(html).toContain(t("workspace.missing"));
  expect(listRequests).not.toHaveBeenCalled();
});
test.each(["signedOut", "expired"] as const)("%s shows sign-in that returns to the workspace", async state => {
  vi.mocked(currentAccount).mockResolvedValue({ state });
  const html = await render();
  expect(html).toContain("returnTo=%2Fen%2Fprovider");
  expect(listRequests).not.toHaveBeenCalled();
  // A session that ends between the check and the list also asks for sign-in.
  vi.mocked(currentAccount).mockResolvedValue(authenticated);
  vi.mocked(listRequests).mockResolvedValue({ state });
  expect(await render()).toContain(t("account.login"));
});
