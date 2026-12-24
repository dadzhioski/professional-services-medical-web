import axe from "axe-core";
import { render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/components/site-header", () => ({ SiteHeader: ({ path }: { path: string }) => <header data-language-path={path} /> }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not-found"); } }));
vi.mock("@/features/appointment-request/link-actions", () => ({ confirmEmail: vi.fn() }));
import { confirmEmail } from "@/features/appointment-request/link-actions";
import { localeCodes, translator } from "@/lib/i18n";
import Page, { dynamic, generateMetadata } from "./page";

const token = "synthetic-token_0123456789-ABCDEFGHIJKLMNOP";
const props = (locale = "en", result?: string | string[], value = token) =>
  ({ params: Promise.resolve({ locale, token: value }), searchParams: Promise.resolve({ result }) });
const html = async (...input: Parameters<typeof props>) => renderToStaticMarkup(await Page(props(...input)));
const fetchMock = vi.fn();
beforeEach(() => { vi.stubGlobal("fetch", fetchMock); });

test("the page is rendered per request", () => expect(dynamic).toBe("force-dynamic"));
for (const locale of localeCodes) {
  test(`${locale}: every outcome, without the token and without an API call`, async () => {
    const t = translator(locale);
    for (const [result, state, button] of [[undefined, "confirmEmail", true], ["limited", "confirmEmail", true], ["unavailable", "confirmEmail", true],
      ["anything", "confirmEmail", true], ["confirmed", "emailConfirmed", false], ["invalid", "linkInvalid", false]] as const) {
      const markup = await html(locale, result);
      expect(markup).toContain(`>${t(`request.status.${state}.title`)}</h1>`);
      expect(markup.includes("<form")).toBe(button);
      expect(markup.includes('role="alert"')).toBe(result === "limited" || result === "unavailable");
      expect(markup).not.toContain(token);
      expect(markup).toContain('data-language-path="/doctors"');
      expect(await generateMetadata(props(locale, result))).toEqual({ title: t(`request.status.${state}.title`), robots: { index: false, follow: false } });
    }
    expect(await html(locale, "limited")).toContain(t("request.link.limited"));
    expect(await html(locale, "unavailable")).toContain(t("request.link.unavailable"));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(confirmEmail).not.toHaveBeenCalled();
  });
}
test("a malformed token looks like an unknown one, whatever the address claims", async () => {
  for (const result of [undefined, "confirmed"]) expect(await html("en", result, "synthetic")).toBe(await html("en", "invalid"));
});
test("other languages do not exist", async () => {
  await expect(Page(props("fr"))).rejects.toThrow("not-found");
  await expect(generateMetadata(props("fr"))).rejects.toThrow("not-found");
});
test.each([undefined, "confirmed", "invalid", "limited"])("outcome %s passes accessibility checks", async result => {
  const { container } = render(await Page(props("en", result)));
  expect((await axe.run(container)).violations).toEqual([]);
});
