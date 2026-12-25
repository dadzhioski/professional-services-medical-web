import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { localeCodes, translator, type Locale } from "../../src/lib/i18n";

const fixture = "http://127.0.0.1:4311";
const origin = "http://127.0.0.1:4310";
const require = createRequire(resolve("package.json"));
// The one confirmation link and the one manage link the fixture knows.
const verifyToken = "synthetic-verify-token_0123456789-ABCDEFGHI";
const manageToken = "synthetic-manage-token_0123456789-ABCDEFGHI";
const manageUrl = (locale: Locale = "en", token = manageToken) => `${origin}/${locale}/requests/${token}`;
const verifyUrl = (locale: Locale = "en", token = verifyToken) => `${origin}/${locale}/requests/verify/${token}`;

const control = (request: APIRequestContext, path: string) => request.post(`${fixture}/control/${path}`);
const links = async (request: APIRequestContext) => (await request.get(`${fixture}/control/links`)).json();
const heading = (page: Page) => page.getByRole("heading", { level: 1 });

async function expectAccessible(page: Page) {
  await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: () => Promise<{ violations: unknown[] }> } }).axe.run()).violations)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}
// The token may appear only in the page's own form and in the copy of its own address that Next.js embeds.
async function expectPrivate(page: Page, token: string) {
  expect(await page.locator("a, link, meta, img, script[src], title").evaluateAll(items => items.map(item => item.outerHTML).join())).not.toContain(token);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  await expect(page.locator('link[rel="canonical"], link[rel="alternate"]')).toHaveCount(0);
  expect(await page.locator("[src], link[href]").evaluateAll(items => items
    .map(item => new URL(item.getAttribute("src") ?? item.getAttribute("href")!, location.href).origin).filter(item => item !== location.origin))).toEqual([]);
}

test.beforeEach(async ({ request }) => { await control(request, "identity/reset"); });

for (const locale of localeCodes) {
  test(`${locale}: an email address is confirmed without JavaScript, only by the button`, async ({ browser, request }) => {
    const t = translator(locale);
    const context = await browser.newContext({ javaScriptEnabled: false });
    try {
      const page = await context.newPage();
      for (let visit = 0; visit < 3; visit++) {
        const response = await page.goto(verifyUrl(locale));
        expect(response?.headers()).toMatchObject({ "referrer-policy": "same-origin", "cache-control": expect.stringContaining("no-store") });
      }
      await expect(heading(page)).toHaveText(t("request.status.confirmEmail.title"));
      await expectPrivate(page, verifyToken);
      expect(await links(request)).toMatchObject({ emailConfirmed: false, calls: [] });

      await page.getByRole("button", { name: t("request.verify.submit") }).click();
      await expect(heading(page)).toHaveText(t("request.status.emailConfirmed.title"));
      await expectPrivate(page, verifyToken);
      await page.reload();
      await expect(heading(page)).toHaveText(t("request.status.emailConfirmed.title"));
      expect(await links(request)).toMatchObject({ emailConfirmed: true, calls: ["verification"] });

      // A used link and an unknown one look the same.
      for (const token of [verifyToken, `X${verifyToken.slice(1)}`]) {
        await page.goto(verifyUrl(locale, token));
        await page.getByRole("button", { name: t("request.verify.submit") }).click();
        await expect(heading(page)).toHaveText(t("request.status.linkInvalid.title"));
      }
    } finally { await context.close(); }
  });
}

test("with JavaScript and the keyboard only, the confirmation works after a rate limit and an outage", async ({ page, request }) => {
  const t = translator("en");
  await page.goto(verifyUrl());
  const button = page.getByRole("button", { name: t("request.verify.submit") });
  for (const [mode, key] of [["limited", "request.link.limited"], ["down", "request.link.unavailable"]] as const) {
    await control(request, `requests/${mode}`);
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main").getByRole("alert")).toHaveText(t(key));
    expect(await page.content()).not.toContain("synthetic-private-error");
    await expectAccessible(page);
  }
  await control(request, "requests/up");
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(heading(page)).toHaveText(t("request.status.emailConfirmed.title"));
  await expect(page).toHaveTitle(t("request.status.emailConfirmed.title"));
  await expectAccessible(page);
});

test("links to other pages never carry the token", async ({ page }) => {
  await page.goto(verifyUrl());
  await page.getByRole("banner").locator("summary").click();
  await page.getByRole("link", { name: "Shqip" }).click();
  await expect(page).toHaveURL(`${origin}/sq/doctors`);
});

test("a form posted from another site confirms nothing", async ({ page, request }) => {
  await page.goto(verifyUrl());
  const fields = await page.locator("main form input[type=hidden]").evaluateAll(items => items.map(item => [(item as HTMLInputElement).name, (item as HTMLInputElement).value]));
  const post = (from: string) => request.post(verifyUrl(), { headers: { Origin: from }, multipart: Object.fromEntries(fields), maxRedirects: 0 });
  for (const from of ["https://evil.test", "null"]) expect((await post(from)).status()).toBe(500);
  expect(await links(request)).toMatchObject({ emailConfirmed: false, calls: [] });
  // The same post from our own origin works, so only the origin made the difference.
  expect((await post(origin)).status()).toBe(303);
  expect(await links(request)).toMatchObject({ emailConfirmed: true, calls: ["verification"] });
});

test("malformed links are explained, and links without a language do not exist", async ({ page, request }) => {
  await page.goto(verifyUrl("en", "synthetic"));
  await expect(heading(page)).toHaveText(translator("en")("request.status.linkInvalid.title"));
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
  expect((await page.goto(`${origin}/requests/verify/${verifyToken}`))?.status()).toBe(404);
  expect((await page.goto(`${origin}/fr/requests/verify/${verifyToken}`))?.status()).toBe(404);
  expect((await links(request)).calls).toEqual([]);
});

test("every outcome fits 320 px in every language", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  for (const locale of localeCodes) for (const result of ["", "confirmed", "invalid", "limited"]) {
    await page.goto(`${verifyUrl(locale)}?result=${result}`);
    await expectAccessible(page);
  }
});

// The doctor or the clock changes the request after the visitor opened it.
const change = async (request: APIRequestContext, data: object) => expect((await request.post(`${fixture}/control/links`, { data })).status()).toBe(204);

for (const locale of localeCodes) {
  test(`${locale}: a request is shown and cancelled without JavaScript, only by the second step`, async ({ browser, request }) => {
    const t = translator(locale);
    const context = await browser.newContext({ javaScriptEnabled: false });
    try {
      const page = await context.newPage();
      const response = await page.goto(manageUrl(locale));
      expect(response?.headers()).toMatchObject({ "referrer-policy": "same-origin", "cache-control": expect.stringContaining("no-store") });
      await expect(heading(page)).toHaveText(t("request.status.pending.title"));
      await expect(page).toHaveTitle(t("request.status.pending.title"));
      for (const text of ["Dr. Synthetic", "Synthetic consultation", "Synthetic street 1", t("request.period.evening")]) await expect(page.getByRole("main")).toContainText(text);
      await expectPrivate(page, manageToken);
      // Title and page share one read, which matters for the API's rate limit.
      expect((await links(request)).calls).toEqual(["view"]);

      await page.getByRole("link", { name: t("request.cancel.open") }).click();
      await expect(page.getByRole("heading", { name: t("request.cancel.heading") })).toBeVisible();
      await expectPrivate(page, manageToken);
      await page.getByRole("link", { name: t("request.cancel.keep") }).click();
      await page.goto(`${manageUrl(locale)}?cancel=1`);
      expect(await links(request)).toMatchObject({ state: "PENDING", calls: ["view", "view", "view", "view"] });

      await page.getByRole("button", { name: t("request.cancel.submit") }).click();
      await expect(heading(page)).toHaveText(t("request.status.cancelled.title"));
      await expect(page).toHaveURL(`${manageUrl(locale)}?notice=cancelled`);
      await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
      await page.reload();
      await expect(heading(page)).toHaveText(t("request.status.cancelled.title"));
      await expect(page.getByRole("link", { name: t("request.cancel.open") })).toHaveCount(0);
      const { state, calls } = await links(request);
      expect(state).toBe("CANCELLED");
      expect(calls.filter((call: string) => call === "cancellation")).toHaveLength(1);
    } finally { await context.close(); }
  });
}

test("with the keyboard only, cancelling works after a rate limit and an outage", async ({ page, request }) => {
  const t = translator("en");
  await page.goto(manageUrl());
  await page.getByRole("link", { name: t("request.cancel.open") }).focus();
  await page.keyboard.press("Enter");
  for (const [mode, alert] of [["limited", t("request.link.limited")], ["down", undefined]] as const) {
    const button = page.getByRole("button", { name: t("request.cancel.submit") });
    await button.focus();
    await control(request, `requests/${mode}`);
    await page.keyboard.press("Enter");
    await expect(heading(page)).toHaveText(t("request.status.unavailable.title"));
    // Next.js streams the title after the content; its change is what announces the outcome.
    await expect(page).toHaveTitle(t("request.status.unavailable.title"));
    await expect(page.getByRole("main").getByRole("alert")).toHaveText(alert ? [alert] : []);
    expect(await page.content()).not.toContain("synthetic-private-error");
    await expectAccessible(page);
    await control(request, "requests/up");
    await page.goto(`${manageUrl()}?cancel=1`);
    await expectAccessible(page);
  }
  await page.getByRole("button", { name: t("request.cancel.submit") }).focus();
  await page.keyboard.press("Enter");
  await expect(heading(page)).toHaveText(t("request.status.cancelled.title"));
  await expect(page).toHaveTitle(t("request.status.cancelled.title"));
});

test("with JavaScript, cancelling costs one action and one more view", async ({ page, request }) => {
  await page.goto(`${manageUrl()}?cancel=1`);
  await page.getByRole("button", { name: translator("en")("request.cancel.submit") }).click();
  await expect(page).toHaveTitle(translator("en")("request.status.cancelled.title"));
  expect((await links(request)).calls).toEqual(["view", "cancellation", "view"]);
});

test("a request the doctor changed in the meantime is not cancelled but shown again", async ({ page, request }) => {
  const t = translator("en");
  await page.goto(`${manageUrl()}?cancel=1`);
  await change(request, { state: "CONFIRMED", appointmentTime: "2027-01-05T18:30" });
  await page.getByRole("button", { name: t("request.cancel.submit") }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(t("request.link.changed"));
  await expect(heading(page)).toHaveText(t("request.status.confirmed.title"));
  await expect(page.getByRole("main")).toContainText(/Tuesday, January 5, 2027 at 6:30\sPM \(Europe\/Skopje\)/);
  expect((await links(request)).state).toBe("CONFIRMED");
});

test("a second cancellation from another tab is harmless", async ({ context, page, request }) => {
  const t = translator("en"), other = await context.newPage();
  for (const tab of [page, other]) await tab.goto(`${manageUrl()}?cancel=1`);
  for (const tab of [page, other]) {
    await tab.getByRole("button", { name: t("request.cancel.submit") }).click();
    await expect(heading(tab)).toHaveText(t("request.status.cancelled.title"));
    await expect(tab.getByRole("main").getByRole("alert")).toHaveCount(0);
  }
  expect((await links(request)).state).toBe("CANCELLED");
});

test("a cancellation posted from another site changes nothing", async ({ page, request }) => {
  await page.goto(`${manageUrl()}?cancel=1`);
  const fields = await page.locator("main form input[type=hidden]").evaluateAll(items => items.map(item => [(item as HTMLInputElement).name, (item as HTMLInputElement).value]));
  const post = (from: string) => request.post(manageUrl(), { headers: { Origin: from }, multipart: Object.fromEntries(fields), maxRedirects: 0 });
  for (const from of ["https://evil.test", "null"]) expect((await post(from)).status()).toBe(500);
  expect((await links(request)).state).toBe("PENDING");
  expect((await post(origin)).status()).toBe(303);
  expect((await links(request)).state).toBe("CANCELLED");
});

test("unknown and malformed manage links look the same, and a session cookie is never forwarded", async ({ context, page, request }) => {
  await context.addCookies([{ name: "platform-session-local", value: "synthetic-session-visitor", url: origin }]);
  for (const token of ["synthetic", `X${manageToken.slice(1)}`]) {
    await page.goto(manageUrl("en", token));
    await expect(heading(page)).toHaveText(translator("en")("request.status.linkInvalid.title"));
  }
  // The fixture refuses a call that carries a cookie.
  await page.goto(manageUrl());
  await expect(heading(page)).toHaveText(translator("en")("request.status.pending.title"));
  expect((await links(request)).calls).toEqual(["view", "view"]);
  expect((await page.goto(`${origin}/requests/${manageToken}`))?.status()).toBe(404);
});

test("the request and the cancel step fit 320 px in every language", async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await change(request, { state: "PROPOSED", proposedTime: "2027-01-06T09:00", doctorName: "SyntheticLongName".repeat(8) });
  for (const locale of localeCodes) for (const query of ["", "?cancel=1", "?notice=changed"]) {
    await page.goto(manageUrl(locale) + query);
    await expect(heading(page)).toHaveText(translator(locale)("request.status.proposed.title"));
    await expectAccessible(page);
  }
});
