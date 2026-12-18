import { act, fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/components/site-header", () => ({ SiteHeader: ({ path }: { path: string }) => <header data-language-path={path} /> }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not-found"); } }));
vi.mock("@/lib/api/public-profile", () => ({ readPublicProfile: vi.fn() }));
vi.mock("@/features/appointment-request/actions", () => ({ submitRequest: vi.fn() }));
import type { PublicProfileResponse } from "@dadzhioski/professional-services-api-client";
import { submitRequest } from "@/features/appointment-request/actions";
import { honeypotField } from "@/features/appointment-request/fields";
import { readPublicProfile } from "@/lib/api/public-profile";
import { localeCodes, translator } from "@/lib/i18n";
import Page, { dynamic, generateMetadata } from "./page";

const profile: PublicProfileResponse = { slug: "dr-synthetic", displayName: "Synthetic Doctor", acceptsAppointmentRequests: true,
  services: [{ id: "s1", name: "Synthetic consultation" }, { id: "s2", name: "<script>alert(1)</script>" }],
  locations: [{ id: "l1", label: "Synthetic clinic", displayAddress: "Street 1", timeZone: "Europe/Skopje" }] };
const props = (locale = "en", sent?: string) => ({ params: Promise.resolve({ locale, slug: "dr-synthetic" }), searchParams: Promise.resolve({ sent }) });
const ready = (change: PublicProfileResponse = {}) => vi.mocked(readPublicProfile).mockResolvedValue({ state: "ready", profile: { ...profile, ...change } });
const html = async (locale?: string, sent?: string) => renderToStaticMarkup(await Page(props(locale, sent)));
const parse = (markup: string) => new DOMParser().parseFromString(markup, "text/html");
beforeEach(() => { ready(); });

test("the page is rendered per request", () => expect(dynamic).toBe("force-dynamic"));
for (const locale of localeCodes) {
  test(`${locale}: the form, its hidden fields and metadata`, async () => {
    const t = translator(locale);
    const markup = await html(locale), page = parse(markup);
    expect(page.querySelector("h1")?.textContent).toBe(t("request.heading"));
    expect(markup).not.toContain("<script>alert");
    expect([...page.querySelectorAll('[name="service"]')].map(item => item.getAttribute("value"))).toEqual(["s1", "s2"]);
    expect(page.querySelector('[name="location"]')?.hasAttribute("checked")).toBe(true);
    expect(page.querySelector('[name="consent"]')?.hasAttribute("checked")).toBe(false);
    expect(page.querySelector('[name="noticeVersion"]')?.getAttribute("value")).toBe(`synthetic-${locale}`);
    expect(page.querySelector('[name="submissionKey"]')?.getAttribute("value")).toMatch(/^[0-9a-f-]{36}$/);
    expect(Number(page.querySelector('[name="startedAt"]')?.getAttribute("value"))).toBeGreaterThan(0);
    expect(page.querySelector(`[name="${honeypotField}"]`)?.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(page.querySelector(`a[href="/${locale}/privacy"]`)?.textContent).toBe(t("request.privacyLink"));
    expect(markup).toContain(`data-language-path="/${locale}/doctors/dr-synthetic/request"`);
    expect(await generateMetadata(props(locale))).toEqual({ title: `${t("request.heading")} – Synthetic Doctor`,
      alternates: { canonical: `http://localhost:3000/${locale}/doctors/dr-synthetic` }, robots: { index: false, follow: true } });
  });
  test(`${locale}: the confirmation and the unavailable state`, async () => {
    const t = translator(locale);
    const sent = await html(locale, "1");
    expect(sent).toContain(t("request.confirmation.text"));
    expect(sent).toContain(`SYNTHETIC TEST COPY (${locale}): no retention period`);
    expect(sent).not.toContain("<form");
    expect((await generateMetadata(props(locale, "1"))).title).toBe(t("request.confirmation.title"));
    vi.mocked(readPublicProfile).mockResolvedValue({ state: "unavailable" });
    const unavailable = await html(locale);
    expect(unavailable).toContain(t("request.failure.unavailable"));
    expect(unavailable).not.toContain("<form");
    expect(await generateMetadata(props(locale))).toEqual({ title: t("publicProfile.unavailableTitle"), robots: { index: false, follow: false } });
    // An accepted request is still confirmed when the profile cannot be read.
    expect(await html(locale, "1")).toContain(t("request.confirmation.text"));
  });
}
test("each rendering has its own key", async () => {
  const key = (markup: string) => parse(markup).querySelector('[name="submissionKey"]')?.getAttribute("value");
  expect(key(await html())).not.toBe(key(await html()));
});
test("the form does not exist for other languages, hidden doctors, doctors without requests or without a notice", async () => {
  const gone = async (locale?: string, sent?: string) => {
    await expect(Page(props(locale, sent))).rejects.toThrow("not-found");
    await expect(generateMetadata(props(locale, sent))).rejects.toThrow("not-found");
  };
  await gone("fr");
  ready({ acceptsAppointmentRequests: false }); await gone();
  ready({ services: [] }); await gone();
  vi.mocked(readPublicProfile).mockResolvedValue({ state: "missing" }); await gone(); await gone("en", "1");
  ready(); vi.stubEnv("PUBLIC_ORIGIN", "https://medical.example.test"); await gone(); await gone("en", "1");
});
test("a failed submission shows the returned values, key and consent text", async () => {
  vi.mocked(submitRequest).mockImplementation(async (_locale, _slug, previous) => ({ ...previous, key: "synthetic-key-0002",
    notice: { version: "new-en", consentStatement: "Synthetic new consent" },
    form: { status: "limited", errors: {}, values: { ...previous.form.values, name: "Synthetic Visitor" } } }));
  const { container } = render(await Page(props()));
  await act(async () => { fireEvent.submit(container.querySelector("form")!); });
  expect(screen.getByRole("region", { name: translator("en")("request.problem") })).toHaveFocus();
  expect(container.querySelector('[name="name"]')).toHaveValue("Synthetic Visitor");
  expect(container.querySelector('[name="submissionKey"]')).toHaveValue("synthetic-key-0002");
  expect(container.querySelector('[name="noticeVersion"]')).toHaveValue("new-en");
  expect(screen.getByRole("checkbox", { name: /Synthetic new consent/ })).not.toBeChecked();
  expect(vi.mocked(submitRequest).mock.calls[0].slice(0, 2)).toEqual(["en", "dr-synthetic"]);
});
test.each(["form", "sent", "unavailable"])("the %s view passes accessibility checks", async view => {
  if (view === "unavailable") vi.mocked(readPublicProfile).mockResolvedValue({ state: "unavailable" });
  render(await Page(props("en", view === "sent" ? "1" : undefined)));
  expect((await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } })).violations).toEqual([]);
});
