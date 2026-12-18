import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { localeCodes, translator, type Locale } from "../../src/lib/i18n";

const fixture = "http://127.0.0.1:4311";
const origin = "http://127.0.0.1:4310";
const require = createRequire(resolve("package.json"));
const contact = { name: "Synthetic Visitor", email: "visitor@example.test", phone: "+389 70 000 000" };
const personal = /Synthetic Visitor|visitor(?:@|%40)example|70 000 000/;
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

const control = (request: APIRequestContext, path: string) => request.post(`${fixture}/control/${path}`);
const received = async (request: APIRequestContext) => (await request.get(`${fixture}/control/requests`)).json();
let slug: string;
const formUrl = (locale: Locale = "en") => `${origin}/${locale}/doctors/${slug}/request`;
const submitButton = (page: Page, locale: Locale = "en") => page.getByRole("button", { name: translator(locale)("request.submit") });
// People take longer than the three seconds the server asks for.
const fillTime = (page: Page) => page.waitForTimeout(3_100);

async function fill(page: Page, changes: { consent?: boolean; date?: string } = {}) {
  await page.locator("#request-service").check();
  await page.locator("#request-date0").fill(changes.date ?? day(10));
  await page.locator("#request-period0").selectOption("morning");
  for (const field of ["name", "email", "phone"] as const) await page.locator(`#request-${field}`).fill(contact[field]);
  if (changes.consent !== false) await page.locator("#request-consent").check();
}
async function expectAccessible(page: Page) {
  await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: () => Promise<{ violations: unknown[] }> } }).axe.run()).violations)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test.beforeEach(async ({ request }) => {
  await control(request, "identity/reset");
  slug = (await (await control(request, "public/seed?accepting")).json()).slug;
});

for (const locale of localeCodes) {
  test(`${locale}: a visitor sends a request from the profile without JavaScript`, async ({ browser, request }) => {
    const t = translator(locale);
    const context = await browser.newContext({ javaScriptEnabled: false });
    try {
      const page = await context.newPage();
      const addresses: string[] = [];
      page.on("request", sent => addresses.push(sent.url()));
      await page.goto(`${origin}/${locale}/doctors/${slug}`);
      await page.getByRole("link", { name: t("request.heading"), exact: true }).click();
      await expect(page).toHaveURL(formUrl(locale));
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, follow");
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${origin}/${locale}/doctors/${slug}`);

      await fill(page, { consent: false });
      await fillTime(page);
      await submitButton(page, locale).click();
      await expect(page.getByRole("heading", { name: t("request.problem") })).toBeVisible();
      await expect(page.locator("#request-consent-error")).toHaveText(t("request.error.consentRequired"));
      await expect(page.locator("#request-email")).toHaveValue(contact.email);
      expect(await received(request)).toEqual([]);

      await page.locator("#request-consent").check();
      await submitButton(page, locale).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t("request.confirmation.title"));
      await expect(page).toHaveURL(`${formUrl(locale)}?sent=1`);
      expect(await page.content()).not.toMatch(personal);
      for (const address of addresses) expect(address).not.toMatch(personal);

      const sent = await received(request);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ slug, body: { ...contact, locale: locale === "sq" ? "mk" : locale, consentNoticeVersion: `synthetic-${locale}`,
        preferences: [{ date: day(10), period: "MORNING" }] } });
      // A refresh only shows the confirmation again.
      await page.reload();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t("request.confirmation.title"));
      expect(await received(request)).toHaveLength(1);
    } finally { await context.close(); }
  });
}

test("with JavaScript the confirmation replaces the form, and going back cannot send the same request twice", async ({ page, request }) => {
  const t = translator("en");
  await page.goto(`${origin}/en/doctors/${slug}`);
  await page.getByRole("link", { name: t("request.heading"), exact: true }).click();
  await fill(page);
  await fillTime(page);
  await submitButton(page).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(t("request.confirmation.title"));
  await expect(page).toHaveTitle(t("request.confirmation.title"));
  expect(await page.content()).not.toMatch(personal);
  await expectAccessible(page);
  await page.goBack();
  await page.goForward();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(t("request.confirmation.title"));
  expect(await received(request)).toHaveLength(1);
});

test("the form can be completed with the keyboard only", async ({ page, request }) => {
  await page.goto(formUrl());
  await page.locator("#request-service").focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await expect(page.locator("#request-location")).toBeFocused();
  // The date picker's segments are typed in the browser's own format, so the value is set and Tab moves on from the next control.
  await page.locator("#request-date0").fill(day(10));
  await page.locator("#request-period0").focus();
  await page.keyboard.press("m");
  await expect(page.locator("#request-period0")).toHaveValue("morning");
  await page.locator("#request-name").focus();
  await page.keyboard.type(contact.name);
  await page.keyboard.press("Tab");
  await page.keyboard.type(contact.email);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.locator("#request-consent")).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(submitButton(page)).toBeFocused();
  await fillTime(page);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(translator("en")("request.confirmation.title"));
  expect(await received(request)).toHaveLength(1);
});

for (const [name, mode, key] of [["a rate limit", "limited", "request.failure.limited"], ["an outage", "down", "request.failure.unavailable"]] as const) {
  for (const javaScriptEnabled of [true, false]) {
    test(`${name} keeps the entered values ${javaScriptEnabled ? "with" : "without"} JavaScript, and a retry works`, async ({ browser, request }) => {
      const t = translator("en");
      const context = await browser.newContext({ javaScriptEnabled });
      try {
        const page = await context.newPage();
        await page.goto(formUrl());
        await fill(page);
        await fillTime(page);
        await control(request, `requests/${mode}`);
        await submitButton(page).click();
        await expect(page.getByRole("region", { name: t("request.problem") })).toContainText(t(key));
        for (const field of ["name", "email", "phone"] as const) await expect(page.locator(`#request-${field}`)).toHaveValue(contact[field]);
        await expect(page.locator("#request-date0")).toHaveValue(day(10));
        expect(await page.content()).not.toContain("synthetic-private-error");
        expect(page.url()).not.toMatch(personal);
        await control(request, "requests/up");
        await submitButton(page).click();
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(t("request.confirmation.title"));
        expect(await received(request)).toHaveLength(1);
      } finally { await context.close(); }
    });
  }
}

test("a date the API refuses is explained at its field", async ({ page, request }) => {
  const t = translator("en");
  await page.goto(formUrl());
  await fill(page, { date: day(-3) });
  await fillTime(page);
  await submitButton(page).click();
  await expect(page.locator("#request-date0-error")).toHaveText(t("request.error.dateNotFuture"));
  await expect(page.getByRole("region", { name: t("request.problem") })).toBeFocused();
  await expectAccessible(page);
  expect(await received(request)).toEqual([]);
});

test("a very fast submission is asked to try again", async ({ browser, request }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto(formUrl());
    await fill(page);
    // The render time is set to now, so the result does not depend on how fast the form is filled.
    await page.locator('[name="startedAt"]').evaluate(input => { (input as HTMLInputElement).value = String(Date.now()); });
    await submitButton(page).click();
    await expect(page.getByRole("region", { name: translator("en")("request.problem") })).toContainText(translator("en")("request.failure.tooFast"));
    await expect(page.locator("#request-email")).toHaveValue(contact.email);
    expect(await received(request)).toEqual([]);
  } finally { await context.close(); }
});

test("a filled honeypot looks like success and sends nothing", async ({ page, request }) => {
  await page.goto(formUrl());
  await fill(page);
  await page.locator('[name="extraDetail"]').evaluate(input => { (input as HTMLInputElement).value = "synthetic"; });
  await submitButton(page).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(translator("en")("request.confirmation.title"));
  expect(await received(request)).toEqual([]);
});

// The browser stands in for Caddy, which sets the header itself and replaces whatever a visitor sends.
for (const [value, expected] of [["203.0.113.7", "203.0.113.7"], ["198.51.100.9, 203.0.113.7", null]] as const) {
  test(`the address header "${value}" reaches the API as ${expected}`, async ({ page, request }) => {
    await page.setExtraHTTPHeaders({ "X-Forwarded-For": value, "X-Visitor-IP": "198.51.100.1" });
    await page.goto(formUrl());
    await fill(page);
    await fillTime(page);
    await submitButton(page).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(translator("en")("request.confirmation.title"));
    expect((await received(request))[0].visitorAddress).toBe(expected);
  });
}

test("a visitor session cookie never reaches the submission", async ({ context, page, request }) => {
  await context.addCookies([{ name: "platform-session-local", value: "synthetic-session-visitor", url: origin }]);
  await page.goto(formUrl());
  await fill(page);
  await fillTime(page);
  await submitButton(page).click();
  // The fixture refuses a submission that carries a cookie.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(translator("en")("request.confirmation.title"));
  expect(await received(request)).toHaveLength(1);
});

test("the form exists only for a published doctor who accepts requests", async ({ page, request }) => {
  const closed = (await (await control(request, "public/seed?name=Dr.%20Closed")).json()).slug;
  await page.goto(`${origin}/en/doctors/${closed}`);
  await expect(page.locator('a[href$="/request"]')).toHaveCount(0);
  expect((await page.goto(`${origin}/en/doctors/${closed}/request`))?.status()).toBe(404);
  expect((await page.goto(`${origin}/en/doctors/dr-unknown/request`))?.status()).toBe(404);
  expect((await page.goto(`${origin}/doctors/${slug}/request`))?.url()).toBe(formUrl("mk"));
  expect((await page.goto(`${origin}/doctors/${slug}/other`))?.status()).toBe(404);
  await control(request, "identity/down");
  const response = await page.goto(formUrl());
  expect(response?.headers()["cache-control"]).toContain("no-store");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(translator("en")("request.failure.unavailable"));
  await control(request, "identity/up");
  await control(request, "public/unpublish");
  expect((await page.goto(formUrl()))?.status()).toBe(404);
});

test("the form, its errors and the privacy notice fit 320 px in every language", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  for (const locale of localeCodes) {
    const response = await page.goto(formUrl(locale));
    expect(response?.headers()["cache-control"]).toContain("no-store");
    await expectAccessible(page);
    await page.getByRole("link", { name: translator(locale)("request.privacyLink") }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(translator(locale)("privacy.title"));
    await expectAccessible(page);
  }
});
