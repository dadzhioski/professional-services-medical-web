import { render } from "@testing-library/react";
import axe from "axe-core";
import { expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/components/site-header", () => ({ SiteHeader: () => <header /> }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not-found"); } }));
import { localeCodes, translator } from "@/lib/i18n";
import Page, { generateMetadata } from "./page";

const props = (locale: string) => ({ params: Promise.resolve({ locale }) });
test.each(localeCodes)("%s: shows the notice and the retention period", async locale => {
  const { container } = render(await Page(props(locale)));
  expect(container.querySelector("h1")).toHaveTextContent(translator(locale)("privacy.title"));
  expect(container).toHaveTextContent(`SYNTHETIC TEST COPY (${locale}): this is not a real privacy notice`);
  expect(container).toHaveTextContent(`SYNTHETIC TEST COPY (${locale}): no retention period`);
  expect(await generateMetadata(props(locale))).toEqual({ title: translator(locale)("privacy.title"), robots: { index: false, follow: true } });
  expect((await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } })).violations).toEqual([]);
});
test("does not exist without a notice or in another language", async () => {
  await expect(Page(props("fr"))).rejects.toThrow("not-found");
  vi.stubEnv("PUBLIC_ORIGIN", "https://medical.example.test");
  await expect(Page(props("en"))).rejects.toThrow("not-found");
  await expect(generateMetadata(props("en"))).rejects.toThrow("not-found");
});
test("an HTTPS host with REQUEST_NOTICE=synthetic shows the marked synthetic notice and stays unindexed (WEB-M2-012)", async () => {
  vi.stubEnv("PUBLIC_ORIGIN", "https://non-prod.example.test");
  vi.stubEnv("REQUEST_NOTICE", "synthetic");
  const { container } = render(await Page(props("mk")));
  expect(container).toHaveTextContent("SYNTHETIC TEST COPY (mk): this is not a real privacy notice");
  expect(await generateMetadata(props("mk"))).toMatchObject({ robots: { index: false } });
});
