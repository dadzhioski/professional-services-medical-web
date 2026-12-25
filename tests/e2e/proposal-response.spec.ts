import { test, expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { translator, type Locale } from "../../src/lib/i18n";

const fixture = "http://127.0.0.1:4311";
const origin = "http://127.0.0.1:4310";
const require = createRequire(resolve("package.json"));
const t = translator("en");
// The fixture's one manage link; once linked it shows the doctor's first inbox request.
const manageToken = "synthetic-manage-token_0123456789-ABCDEFGHI";
const manageUrl = (locale: Locale = "en") => `${origin}/${locale}/requests/${manageToken}`;
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

const control = (request: APIRequestContext, path: string) => request.post(`${fixture}/control/${path}`);
const links = async (request: APIRequestContext) => (await request.get(`${fixture}/control/links`)).json();
const stored = async (request: APIRequestContext) => (await request.get(`${fixture}/control/inbox`)).json() as Promise<Array<{
  requestId: string; state: string; appointmentTime: string | null; proposedTime: string | null }>>;
const heading = (page: Page) => page.getByRole("heading", { level: 1 });
let slug: string;

// Stand in for the existing Caddy /api/* routing, only in the browser fixture.
async function noScript(browser: Browser): Promise<BrowserContext> {
  const context = await browser.newContext({ javaScriptEnabled: false });
  await context.route(new RegExp(`^${origin}/api/auth/login\\?`), async route => {
    const url = new URL(route.request().url());
    await route.fulfill({ response: await route.fetch({ url: fixture + url.pathname + url.search, maxRedirects: 0 }) });
  });
  return context;
}
// axe needs JavaScript, so the address the visitor is on is checked again in a page that has it. Opening it only reads.
async function expectAccessible(page: Page) {
  const scanner = await page.context().browser()!.newContext({ viewport: page.viewportSize() });
  try {
    const copy = await scanner.newPage();
    await copy.goto(page.url());
    await copy.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
    expect(await copy.evaluate(async () => (await (window as unknown as { axe: { run: () => Promise<{ violations: unknown[] }> } }).axe.run()).violations)).toEqual([]);
    expect(await copy.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally { await scanner.close(); }
}

// The seeded doctor signs in, receives one verified request whose manage link the visitor holds, and proposes a time.
async function doctorProposes(page: Page, request: APIRequestContext, offset = 14, time = "16:00") {
  const profile = await (await request.get(`${fixture}/api/v1/public/profiles/${slug}`)).json();
  expect((await request.post(`${fixture}/api/v1/public/profiles/${slug}/appointment-requests`, {
    headers: { "Idempotency-Key": `synthetic-key-${"proposal"}-0123456789` },
    data: { name: "Synthetic Visitor", email: "visitor@example.test", locale: "en", serviceId: profile.services[0].id,
      locationId: profile.locations[0].id, preferences: [{ date: day(10), period: "MORNING" }], consentNoticeVersion: "synthetic-en" } })).status()).toBe(202);
  await page.goto(`${origin}/en/provider`);
  await page.getByRole("link", { name: t("account.login") }).click();
  await expect(page.getByText(t("account.authenticated"))).toBeVisible();
  for (const path of ["inbox/assign", "inbox/verify", "inbox/link"]) expect((await control(request, path)).status()).toBe(204);
  await page.goto(`${origin}/en/provider/requests/${(await stored(request))[0].requestId}`);
  await propose(page, offset, time);
}
async function propose(page: Page, offset: number, time: string) {
  await page.getByRole("link", { name: t("inbox.action.propose") }).click();
  await page.locator("#decision-date").fill(day(offset));
  await page.locator("#decision-time").fill(time);
  await page.locator("section[aria-labelledby=decision]").getByRole("button", { name: t("inbox.action.propose") }).click();
  await expect(page.locator("#outcome")).toContainText(t("inbox.outcome.proposed"));
}

test.beforeEach(async ({ request }) => {
  await control(request, "identity/reset");
  slug = (await (await control(request, "public/seed?accepting")).json()).slug;
});

for (const locale of ["en", "mk"] as const) {
  test(`${locale}: the visitor accepts a proposed time without JavaScript, and the doctor sees it`, async ({ browser, request }) => {
    const l = translator(locale);
    const doctor = await noScript(browser), visitor = await noScript(browser);
    try {
      const desk = await doctor.newPage();
      await doctorProposes(desk, request);
      const page = await visitor.newPage();
      for (let visit = 0; visit < 2; visit++) await page.goto(manageUrl(locale));
      await expect(heading(page)).toHaveText(l("request.status.proposed.title"));
      await expect(page.getByRole("main")).toContainText(l("request.details.proposedTime"));
      await expect(page.getByRole("main")).toContainText("(Europe/Skopje)");
      if (locale === "en") await expect(page.getByRole("main")).toContainText(/4:00\sPM/);
      // Opening the link, twice, answered nothing.
      expect(await links(request)).toMatchObject({ state: "PROPOSED", calls: ["view", "view"] });
      await expectAccessible(page);

      await page.getByRole("button", { name: l("request.proposal.accept") }).click();
      await expect(heading(page)).toHaveText(l("request.status.confirmed.title"));
      await expect(page).toHaveURL(`${manageUrl(locale)}?notice=accepted`);
      await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
      await expect(page.getByRole("button", { name: l("request.proposal.accept") })).toHaveCount(0);
      await expectAccessible(page);
      expect((await stored(request))[0]).toMatchObject({ state: "CONFIRMED", appointmentTime: `${day(14)}T16:00`, proposedTime: null });

      await desk.reload();
      await expect(desk.locator("main")).toContainText(t("inbox.state.confirmed"));
    } finally { await doctor.close(); await visitor.close(); }
  });
}

test("the visitor declines a proposed time in two steps, and the doctor sees it", async ({ browser, request }) => {
  const doctor = await noScript(browser), visitor = await noScript(browser);
  try {
    const desk = await doctor.newPage();
    await doctorProposes(desk, request);
    const page = await visitor.newPage();
    await page.goto(manageUrl());
    await page.getByRole("link", { name: t("request.proposal.decline.open") }).click();
    await expect(page.getByRole("heading", { name: t("request.proposal.decline.heading") })).toBeVisible();
    await expect(page).toHaveTitle(t("request.proposal.decline.heading"));
    await expectAccessible(page);
    // Going back changes nothing.
    await page.getByRole("link", { name: t("request.proposal.decline.keep") }).click();
    await expect(heading(page)).toHaveText(t("request.status.proposed.title"));
    expect((await links(request)).state).toBe("PROPOSED");

    await page.getByRole("link", { name: t("request.proposal.decline.open") }).click();
    await page.getByRole("button", { name: t("request.proposal.decline.submit") }).click();
    await expect(heading(page)).toHaveText(t("request.status.declinedByVisitor.title"));
    await expect(page.getByRole("link", { name: t("request.cancel.open") })).toHaveCount(0);
    expect((await stored(request))[0]).toMatchObject({ state: "DECLINED_BY_VISITOR", proposedTime: null });

    await desk.reload();
    await expect(desk.locator("main")).toContainText(t("inbox.state.declinedByVisitor"));
  } finally { await doctor.close(); await visitor.close(); }
});

test("an answer to a proposal the doctor replaced changes nothing and shows the new time", async ({ browser, request }) => {
  const doctor = await noScript(browser), visitor = await noScript(browser);
  try {
    const desk = await doctor.newPage();
    await doctorProposes(desk, request);
    const page = await visitor.newPage();
    await page.goto(manageUrl());
    await propose(desk, 15, "09:30");
    await page.getByRole("button", { name: t("request.proposal.accept") }).click();
    await expect(page.getByRole("main").getByRole("alert")).toHaveText(t("request.link.proposalChanged"));
    await expect(heading(page)).toHaveText(t("request.status.proposed.title"));
    await expect(page.getByRole("main")).toContainText(/9:30\sAM/);
    expect((await stored(request))[0]).toMatchObject({ state: "PROPOSED", proposedTime: `${day(15)}T09:30` });
    await expectAccessible(page);
    // The new time is what is accepted now.
    await page.getByRole("button", { name: t("request.proposal.accept") }).click();
    await expect(heading(page)).toHaveText(t("request.status.confirmed.title"));
    expect((await stored(request))[0]).toMatchObject({ state: "CONFIRMED", appointmentTime: `${day(15)}T09:30` });
  } finally { await doctor.close(); await visitor.close(); }
});

test("accepting twice from two tabs is harmless, and declining afterwards is refused", async ({ browser, request }) => {
  const doctor = await noScript(browser), visitor = await noScript(browser);
  try {
    await doctorProposes(await doctor.newPage(), request);
    const [first, second, third] = [await visitor.newPage(), await visitor.newPage(), await visitor.newPage()];
    for (const tab of [first, second]) await tab.goto(manageUrl());
    await third.goto(`${manageUrl()}?decline=1`);
    for (const tab of [first, second]) {
      await tab.getByRole("button", { name: t("request.proposal.accept") }).click();
      await expect(heading(tab)).toHaveText(t("request.status.confirmed.title"));
      await expect(tab.getByRole("main").getByRole("alert")).toHaveCount(0);
    }
    await third.getByRole("button", { name: t("request.proposal.decline.submit") }).click();
    await expect(third.getByRole("main").getByRole("alert")).toHaveText(t("request.link.proposalChanged"));
    await expect(heading(third)).toHaveText(t("request.status.confirmed.title"));
    expect((await stored(request))[0].state).toBe("CONFIRMED");
  } finally { await doctor.close(); await visitor.close(); }
});

test("an answer posted from another site changes nothing", async ({ browser, request }) => {
  const doctor = await noScript(browser);
  try {
    await doctorProposes(await doctor.newPage(), request);
    const page = await doctor.newPage();
    await page.goto(manageUrl());
    const fields = await page.locator("main form input[type=hidden]").evaluateAll(items => items.map(item => [(item as HTMLInputElement).name, (item as HTMLInputElement).value]));
    const post = (from: string) => request.post(manageUrl(), { headers: { Origin: from }, multipart: Object.fromEntries(fields), maxRedirects: 0 });
    // Refused before our action runs; what matters is that nothing was answered.
    for (const from of ["https://evil.test", "null"]) expect((await post(from)).status()).not.toBe(303);
    expect((await stored(request))[0].state).toBe("PROPOSED");
    expect((await post(origin)).status()).toBe(303);
    expect((await stored(request))[0].state).toBe("CONFIRMED");
  } finally { await doctor.close(); }
});
