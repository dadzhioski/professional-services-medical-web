import { test, expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { localeCodes, translator, type Locale } from "../../src/lib/i18n";

const fixture = "http://127.0.0.1:4311";
const origin = "http://127.0.0.1:4310";
const require = createRequire(resolve("package.json"));
const t = translator("en");
const contact = { name: "Synthetic Visitor", email: "visitor@example.test", phone: "+389 70 000 000" };
const personal = /visitor(?:@|%40)example|70(?:%20| |\+)000/;
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

const control = (request: APIRequestContext, path: string) => request.post(`${fixture}/control/${path}`);
const mode = (request: APIRequestContext, value: string) => control(request, `identity/${value}`);
const stored = async (request: APIRequestContext) => (await request.get(`${fixture}/control/inbox`)).json() as Promise<Array<{
  requestId: string; state: string; version: number; declineCode: string | null; appointmentTime: string | null; proposedTime: string | null }>>;
let slug: string;

// Stand in for the existing Caddy /api/* routing, only in the browser fixture.
async function navigation(context: BrowserContext) {
  await context.route(new RegExp(`^${origin}/api/auth/login\\?`), async route => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: fixture + url.pathname + url.search, maxRedirects: 0 });
    await route.fulfill({ response });
  });
}
async function signIn(page: Page, locale: Locale = "en") {
  await page.goto(`${origin}/${locale}/provider`);
  await page.getByRole("link", { name: translator(locale)("account.login") }).click();
  await expect(page.getByText(translator(locale)("account.authenticated"))).toBeVisible();
}
// A verified request to the seeded doctor, sent the way the public form sends it.
async function submit(request: APIRequestContext, key: string, preferences = [{ date: day(10), period: "MORNING" }]) {
  const profile = await (await request.get(`${fixture}/api/v1/public/profiles/${slug}`)).json();
  const response = await request.post(`${fixture}/api/v1/public/profiles/${slug}/appointment-requests`, {
    headers: { "Idempotency-Key": `synthetic-key-${key}-0123456789` },
    data: { ...contact, locale: "en", serviceId: profile.services[0].id, locationId: profile.locations[0].id, preferences,
      consentNoticeVersion: "synthetic-en" } });
  expect(response.status()).toBe(202);
}
// Signs in as the seeded doctor, whose waiting request has a confirmed email address.
async function doctor(page: Page, request: APIRequestContext, locale: Locale = "en") {
  await submit(request, "first");
  await signIn(page, locale);
  await control(request, "inbox/assign");
  await control(request, "inbox/verify");
}
const requestUrl = async (request: APIRequestContext, locale: Locale = "en") => `${origin}/${locale}/provider/requests/${(await stored(request))[0].requestId}`;
async function expectAccessible(page: Page) {
  await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  // After a decision Next.js swaps the <title> element, so for a few milliseconds the page has none. Retrying lets that
  // pass; a lasting violation still fails.
  await expect(async () => expect(await page.evaluate(async () =>
    (await (window as unknown as { axe: { run: () => Promise<{ violations: unknown[] }> } }).axe.run()).violations)).toEqual([]))
    .toPass({ timeout: 5_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}
// Contact data stays on the detail page: never in an address, a title, or a link target.
function watchAddresses(page: Page) {
  const seen: string[] = [];
  page.on("request", item => seen.push(item.url()));
  return async () => {
    expect(seen.filter(url => personal.test(url))).toEqual([]);
    expect(await page.title()).not.toMatch(/Synthetic Visitor|example\.test/);
    expect(await page.locator("a[href^='mailto:'], a[href^='tel:']").count()).toBe(0);
  };
}
const outcome = (page: Page, key: Parameters<typeof t>[0]) => expect(page.locator("#outcome")).toContainText(t(key));
const decision = (page: Page, name: string) => page.locator("section[aria-labelledby=decision]").getByRole("button", { name });

test.beforeEach(async ({ context, request }) => {
  await control(request, "identity/reset");
  slug = (await (await control(request, "public/seed?accepting")).json()).slug;
  await navigation(context);
});

test("a request sent from the public form reaches the doctor's inbox and the waiting count", async ({ page, browser, request }) => {
  const visitor = await browser.newContext();
  try {
    const form = await visitor.newPage();
    await form.goto(`${origin}/en/doctors/${slug}/request`);
    await form.locator("#request-service").check();
    await form.locator("#request-date0").fill(day(10));
    await form.locator("#request-period0").selectOption("morning");
    for (const field of ["name", "email", "phone"] as const) await form.locator(`#request-${field}`).fill(contact[field]);
    await form.locator("#request-consent").check();
    await form.waitForTimeout(3_100);
    await form.getByRole("button", { name: t("request.submit") }).click();
    await expect(form).toHaveURL(/\?sent=1$/);
  } finally { await visitor.close(); }
  const check = watchAddresses(page);
  await signIn(page);
  await control(request, "inbox/assign");
  await control(request, "inbox/verify");
  await page.goto(`${origin}/en/provider/onboarding`);
  await expect(page.locator("section[aria-labelledby=waiting-requests]")).toContainText("1");
  await page.getByRole("link", { name: t("inbox.openWaiting") }).click();
  await expect(page).toHaveURL(`${origin}/en/provider/requests?state=pending`);
  await expect(page.getByRole("link", { name: contact.name })).toBeVisible();
  // The list shows no contact details.
  await expect(page.locator("main")).not.toContainText(contact.email);
  await expect(page.locator("main")).not.toContainText(contact.phone);
  await expectAccessible(page);
  await page.getByRole("link", { name: contact.name }).click();
  await expect(page.locator("main")).toContainText(contact.email);
  await expect(page.locator("main")).toContainText(contact.phone);
  await expectAccessible(page);
  await check();
});

for (const locale of localeCodes) {
  test(`${locale}: a doctor confirms a waiting request on one of the visitor's days`, async ({ page, request }) => {
    const tr = translator(locale);
    await doctor(page, request, locale);
    await page.goto(await requestUrl(request, locale));
    await page.getByRole("link", { name: tr("inbox.action.confirm") }).click();
    // The visitor's first preferred day is filled in; the time is the doctor's choice.
    await expect(page.locator("#decision-date")).toHaveValue(day(10));
    await page.locator("#decision-time").fill("10:30");
    await expectAccessible(page);
    await page.locator("section[aria-labelledby=decision]").getByRole("button", { name: tr("inbox.action.confirm") }).click();
    await expect(page.locator("#outcome")).toContainText(tr("inbox.outcome.confirmed"));
    await expect(page.locator("main")).toContainText(tr("inbox.state.confirmed"));
    expect((await stored(request))[0]).toMatchObject({ state: "CONFIRMED", appointmentTime: `${day(10)}T10:30` });
    await expectAccessible(page);
  });
}

test("confirming another day asks the doctor to say they agreed it with the visitor", async ({ page, request }) => {
  await doctor(page, request);
  await page.goto(`${await requestUrl(request)}?decide=confirm#decision`);
  await expect(page.getByLabel(t("inbox.time.outside"))).toHaveCount(0);
  await page.locator("#decision-date").fill(day(12));
  await page.locator("#decision-time").fill("09:00");
  await decision(page, t("inbox.action.confirm")).click();
  await expect(page.locator("section[aria-labelledby=decision]")).toContainText(t("inbox.time.error.outsidePreferences"));
  // The entered values stay, and focus moves to the field with the problem.
  await expect(page.locator("#decision-date")).toHaveValue(day(12));
  await expect(page.locator("#decision-date")).toBeFocused();
  expect((await stored(request))[0].state).toBe("PENDING");
  await expectAccessible(page);
  await page.getByLabel(t("inbox.time.outside")).check();
  await decision(page, t("inbox.action.confirm")).click();
  await outcome(page, "inbox.outcome.confirmed");
  expect((await stored(request))[0]).toMatchObject({ state: "CONFIRMED", appointmentTime: `${day(12)}T09:00` });
});

test("a time in the past is refused next to the date", async ({ page, request }) => {
  await doctor(page, request);
  await page.goto(`${await requestUrl(request)}?decide=propose#decision`);
  await page.locator("#decision-date").fill(day(-1));
  await page.locator("#decision-time").fill("09:00");
  await decision(page, t("inbox.action.propose")).click();
  await expect(page.locator("section[aria-labelledby=decision]")).toContainText(t("inbox.time.error.notInFuture"));
  expect((await stored(request))[0].state).toBe("PENDING");
});

test("a doctor proposes another time, then cancels it, without JavaScript", async ({ browser, request }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  await navigation(context);
  try {
    const page = await context.newPage();
    await doctor(page, request);
    await page.goto(await requestUrl(request));
    await page.getByRole("link", { name: t("inbox.action.propose") }).click();
    await page.locator("#decision-date").fill(day(14));
    await page.locator("#decision-time").fill("16:00");
    await decision(page, t("inbox.action.propose")).click();
    await outcome(page, "inbox.outcome.proposed");
    await expect(page.locator("main")).toContainText(t("inbox.state.proposed"));
    expect((await stored(request))[0]).toMatchObject({ state: "PROPOSED", proposedTime: `${day(14)}T16:00` });
    // Waiting for the visitor, the doctor can propose once more or cancel, but not confirm or decline.
    await expect(page.getByRole("link", { name: t("inbox.action.confirm") })).toHaveCount(0);
    await expect(page.getByRole("link", { name: t("inbox.action.decline"), exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: t("inbox.action.cancel") }).click();
    await decision(page, t("inbox.action.cancel")).click();
    await outcome(page, "inbox.outcome.cancelled");
    await expect(page.locator("main")).toContainText(t("inbox.noActions"));
    expect((await stored(request))[0].state).toBe("CANCELLED");
  } finally { await context.close(); }
});

test("a doctor declines with a reason using only the keyboard", async ({ page, request }) => {
  await doctor(page, request);
  await page.goto(await requestUrl(request));
  const focus = async (name: string) => {
    for (let step = 0; step < 80; step += 1) {
      await page.keyboard.press("Tab");
      if (await page.evaluate(label => document.activeElement?.textContent?.trim() === label ||
        document.activeElement?.getAttribute("aria-label") === label, name)) return;
    }
    throw new Error(`${name} is not reachable with the keyboard`);
  };
  await focus(t("inbox.action.decline"));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/decide=decline/);
  // Without a reason the browser keeps the form; the first reason is reachable with Tab.
  await focus(t("inbox.action.decline"));
  await page.keyboard.press("Enter");
  expect((await stored(request))[0].state).toBe("PENDING");
  await page.getByLabel(t("inbox.decline.notAcceptingNewPatients")).focus();
  await page.keyboard.press("Space");
  await focus(t("inbox.action.decline"));
  await page.keyboard.press("Enter");
  await outcome(page, "inbox.outcome.declined");
  await expect(page.locator("main")).toContainText(t("inbox.decline.notAcceptingNewPatients"));
  expect((await stored(request))[0]).toMatchObject({ state: "DECLINED", declineCode: "NOT_ACCEPTING_NEW_PATIENTS" });
});

test("the inbox and a request fit a 320 px screen", async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await doctor(page, request);
  await page.goto(`${origin}/en/provider/requests`);
  await expect(page.getByRole("link", { name: contact.name })).toBeVisible();
  await expectAccessible(page);
  await page.goto(`${await requestUrl(request)}?decide=confirm#decision`);
  await expect(page.locator("#decision-time")).toBeVisible();
  await expectAccessible(page);
});

test("the list filters by status and says when nothing matches", async ({ page, request }) => {
  await doctor(page, request);
  await page.goto(`${origin}/en/provider/requests`);
  await page.getByLabel(t("inbox.filter")).selectOption({ label: t("inbox.state.confirmed") });
  await page.getByRole("button", { name: t("inbox.filter.apply") }).click();
  await expect(page).toHaveURL(`${origin}/en/provider/requests?state=confirmed`);
  await expect(page.getByText(t("inbox.noMatch"))).toBeVisible();
  await expectAccessible(page);
});

test("a decision on a request that changed meanwhile changes nothing and shows the current state", async ({ page, request }) => {
  await doctor(page, request);
  await page.goto(`${await requestUrl(request)}?decide=decline#decision`);
  await control(request, "inbox/bump");
  await page.getByLabel(t("inbox.decline.noAvailability")).check();
  await decision(page, t("inbox.action.decline")).click();
  await outcome(page, "inbox.outcome.changed");
  expect((await stored(request))[0].state).toBe("PENDING");
  // The reloaded page carries the new version, so the next answer goes through.
  await page.getByRole("link", { name: t("inbox.action.decline"), exact: true }).click();
  await page.getByLabel(t("inbox.decline.noAvailability")).check();
  await decision(page, t("inbox.action.decline")).click();
  await outcome(page, "inbox.outcome.declined");
});

test("an expired session asks the doctor to sign in again and changes nothing", async ({ page, request }) => {
  await doctor(page, request);
  await page.goto(`${await requestUrl(request)}?decide=decline#decision`);
  await page.getByLabel(t("inbox.decline.other")).check();
  await mode(request, "expired");
  await decision(page, t("inbox.action.decline")).click();
  await expect(page.getByRole("link", { name: t("account.login") })).toBeVisible();
  await mode(request, "up");
  expect((await stored(request))[0].state).toBe("PENDING");
});

test("an outage leaves the request unchanged and says the state could not be read", async ({ page, request }) => {
  await doctor(page, request);
  await page.goto(`${await requestUrl(request)}?decide=confirm#decision`);
  await page.locator("#decision-time").fill("11:00");
  await mode(request, "inbox-down");
  await decision(page, t("inbox.action.confirm")).click();
  await expect(page.locator("main").getByRole("alert")).toContainText(t("account.unavailable"));
  await mode(request, "up");
  await page.reload();
  await expect(page.locator("main")).toContainText(t("inbox.state.pending"));
  expect((await stored(request))[0].state).toBe("PENDING");
});

test("a suspended doctor can read requests but not answer them", async ({ page, request }) => {
  await doctor(page, request);
  await control(request, "public/suspend");
  await page.goto(await requestUrl(request));
  await expect(page.getByText(t("inbox.suspended"))).toBeVisible();
  await expect(page.locator("main")).toContainText(contact.email);
  await expect(page.getByRole("link", { name: t("inbox.action.confirm") })).toHaveCount(0);
  // An opened form is refused by the API even if the link was kept from before.
  await page.goto(`${await requestUrl(request)}?decide=confirm#decision`);
  await expect(page.locator("#decision-time")).toHaveCount(0);
});

async function otherDoctor(browser: Browser) {
  const context = await browser.newContext();
  await navigation(context);
  const page = await context.newPage();
  await signIn(page);
  await page.goto(`${origin}/en/provider/onboarding`);
  await page.getByRole("button", { name: t("onboarding.create") }).click();
  await expect(page.getByText(t("workspace.ready"))).toBeVisible();
  return { context, page };
}

test("another doctor cannot see or answer the request", async ({ page, browser, request }) => {
  await doctor(page, request);
  const address = await requestUrl(request);
  const other = await otherDoctor(browser);
  try {
    await other.page.goto(`${origin}/en/provider/requests`);
    await expect(other.page.getByText(t("inbox.empty"))).toBeVisible();
    await expect(other.page.locator("main")).not.toContainText(contact.name);
    for (const path of [address, `${address}?decide=decline#decision`, `${address}?decide=cancel#decision`]) {
      const response = await other.page.goto(path);
      expect(response?.status()).toBe(404);
      await expect(other.page.locator("body")).not.toContainText(contact.name);
    }
  } finally { await other.context.close(); }
  expect((await stored(request))[0]).toMatchObject({ state: "PENDING", version: 0 });
});

test("the bare inbox path from the doctor's email opens the inbox", async ({ page, request }) => {
  await doctor(page, request);
  await page.goto(`${origin}/provider/requests`);
  await expect(page).toHaveURL(/\/(mk|en|bg|sq)\/provider\/requests$/);
});
