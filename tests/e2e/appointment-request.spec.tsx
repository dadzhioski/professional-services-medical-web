/* eslint-disable @next/next/no-head-element -- Standalone test document, not a Next route. */
import React, { type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pageContainerClass } from "../../src/components/ui/presentation";
import { SiteShell } from "../../src/components/site-shell";
import { ConfirmationPanel } from "../../src/features/appointment-request/confirmation-panel";
import { initialRequestState, requestFields, requestFormMessageKeys, type RequestFormMessages, type RequestFormState } from "../../src/features/appointment-request/fields";
import { RequestForm } from "../../src/features/appointment-request/request-form";
import { requestStates, StatusPanel } from "../../src/features/appointment-request/status-panel";
import { localeCodes, translator, type Locale } from "../../src/lib/i18n";

// Component states as static markup with the built stylesheet; public-request.spec.ts covers the routed journey.
const require = createRequire(resolve("package.json"));
const path = "/appointment-request-fixture";
const long = "SyntheticLongContent".repeat(12);
const failed: RequestFormState = { status: "invalid",
  values: { ...initialRequestState.values, service: "s1", date0: "2027-01-04", name: "Synthetic Visitor", email: "not-an-address" },
  errors: { location: "locationRequired", period0: "periodRequired", email: "emailFormat", consent: "consentRequired" } };

function requestForm(locale: Locale, state = initialRequestState) {
  const messages = Object.fromEntries(requestFormMessageKeys.map(key => [key, translator(locale)(key)])) as RequestFormMessages;
  return <RequestForm locale={locale} action="/synthetic-submit" state={state} messages={messages} earliestDate="2027-01-02"
    services={[{ value: "s1", label: "Synthetic examination", detail: "MKD 1,500.00" }, { value: "s2", label: long }]}
    locations={[{ value: "l1", label: "Synthetic clinic", detail: "Synthetic street 1" }, { value: "l2", label: "Synthetic practice" }]}
    consentStatement="Synthetic consent statement for testing only." privacyHref={`/${locale}/privacy`} />;
}
async function documentFor(request: APIRequestContext, locale: Locale, content: ReactNode) {
  const styles = (await (await request.get(`/${locale}/doctors`)).text()).match(/<link[^>]+rel="stylesheet"[^>]*>/g) ?? [];
  expect(styles.length).toBeGreaterThan(0);
  return "<!doctype html>" + renderToStaticMarkup(<html lang={locale}><head><meta charSet="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" /><title>{translator(locale)("app.title")}</title></head>
    <body className="flex min-h-screen flex-col bg-canvas text-text antialiased"><SiteShell locale={locale}>
      <main id="main-content" tabIndex={-1} className={`${pageContainerClass} space-y-6 pt-8`}>{content}</main>
    </SiteShell></body></html>).replace("</head>", styles.join("") + "</head>");
}
async function show(page: Page, html: string) {
  await page.route(`**${path}`, route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto(`http://127.0.0.1:4310${path}`);
}
async function expectAccessible(page: Page) {
  await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: () => Promise<{ violations: unknown[] }> } }).axe.run()).violations)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // A radio or checkbox is as large as the label that wraps it.
  const small = await page.getByRole("main").evaluate(main => [...main.querySelectorAll("a, button, select, input")]
    .map(item => item.closest("label") ?? item).filter(item => item.getBoundingClientRect().height < 44).map(item => item.outerHTML));
  expect(small).toEqual([]);
}

for (const locale of localeCodes) {
  for (const [name, state] of [["empty", initialRequestState], ["with errors", failed]] as const) {
    test(`request form ${locale}: ${name}`, async ({ page, request }) => {
      await show(page, await documentFor(request, locale, requestForm(locale, state)));
      await expectAccessible(page);
      await page.setViewportSize({ width: 320, height: 800 });
      await expectAccessible(page);
    });
  }
  test(`confirmation and request states ${locale}`, async ({ page, request }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    const panels = [<ConfirmationPanel key="confirmation" locale={locale} profileHref={`/${locale}/doctors/synthetic`} retentionText="Synthetic retention text." />,
      ...requestStates.map(state => <StatusPanel key={state} locale={locale} state={state}
        details={{ doctor: long, service: "Synthetic examination", location: "Synthetic clinic", time: "Synthetic time (Europe/Skopje)" }} />)];
    for (const panel of panels) {
      await page.unroute(`**${path}`);
      await show(page, await documentFor(request, locale, panel));
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectAccessible(page);
    }
  });
}

test("keyboard focus is visible on every kind of control", async ({ page, request }) => {
  await show(page, await documentFor(request, "en", requestForm("en")));
  for (const id of ["service", "date0", "period0", "name", "consent"]) {
    await page.locator(`#request-${id}`).focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle), id).toBe("solid");
  }
});

test("the form is completed and posted without JavaScript", async ({ browser, request }) => {
  const t = translator("en");
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    let posted = "";
    await page.route("**/synthetic-submit", route => {
      posted = route.request().postData() ?? "";
      return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Synthetic</title><p>Synthetic result</p>" });
    });
    await show(page, await documentFor(request, "en", requestForm("en", failed)));
    await page.getByRole("link", { name: t("request.error.emailFormat") }).click();
    await expect(page).toHaveURL(/#request-email$/);
    await page.getByRole("radio", { name: /Synthetic clinic/ }).check();
    await page.locator("#request-period0").selectOption("morning");
    await page.locator("#request-email").fill("visitor@example.com");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: t("request.submit") }).click();
    await expect(page.getByText("Synthetic result")).toBeVisible();
    // Nothing the visitor entered reaches the address.
    expect(new URL(page.url()).search).toBe("");
    const fields = new URLSearchParams(posted);
    expect([...fields.keys()]).toEqual([...requestFields]);
    expect(Object.fromEntries(fields)).toMatchObject({ service: "s1", location: "l1", date0: "2027-01-04", period0: "morning", date1: "",
      name: "Synthetic Visitor", email: "visitor@example.com", phone: "", consent: "yes" });
  } finally { await context.close(); }
});
