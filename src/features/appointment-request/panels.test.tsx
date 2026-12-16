import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { localeCodes, translator } from "@/lib/i18n";
import { ConfirmationPanel } from "./confirmation-panel";
import { requestStates, StatusPanel } from "./status-panel";

const details = { doctor: "Synthetic doctor", service: "Synthetic examination", location: "Synthetic clinic", time: "Synthetic time (Europe/Skopje)" };

for (const locale of localeCodes) {
  const t = translator(locale);
  test(`${locale}: the confirmation asks for email confirmation and states retention`, () => {
    const page = new DOMParser().parseFromString(renderToStaticMarkup(
      <ConfirmationPanel locale={locale} profileHref={`/${locale}/doctors/synthetic`} retentionText="Synthetic retention text" />), "text/html");
    expect(page.querySelector("h1")?.textContent).toBe(t("request.confirmation.title"));
    for (const text of [t("request.confirmation.text"), t("request.notice"), "Synthetic retention text"]) expect(page.body.textContent).toContain(text);
    expect(page.body.textContent!.includes(t("request.emailsInMacedonian"))).toBe(locale === "sq");
    // The only way on is back to the profile; cancelling needs the signed link.
    expect([...page.querySelectorAll("a, button, form")].map(item => item.getAttribute("href"))).toEqual([`/${locale}/doctors/synthetic`]);
  });
  test(`${locale}: every state has its own heading and explanation`, () => {
    const headings = requestStates.map(state => {
      const page = new DOMParser().parseFromString(renderToStaticMarkup(<StatusPanel locale={locale} state={state} />), "text/html");
      expect(page.body.textContent).toBe(t(`request.status.${state}.title`) + t(`request.status.${state}.text`));
      return page.querySelector("h1")?.textContent;
    });
    expect(new Set(headings).size).toBe(requestStates.length);
  });
}

test.each(requestStates)("%s shows details only when a request is behind it", state => {
  const { container } = render(<StatusPanel locale="en" state={state} details={details} />);
  const shown = !["linkInvalid", "unavailable", "unknown"].includes(state);
  for (const value of Object.values(details)) expect(container.textContent!.includes(value)).toBe(shown);
  expect(container.textContent!.includes(translator("en")("request.details.proposedTime"))).toBe(state === "proposed");
});

test("missing details disappear, actions render and supplied text stays inert", () => {
  const { container } = render(<StatusPanel locale="en" state="pending" details={{ doctor: "<b>Synthetic</b>", time: " " }}>
    <button>Synthetic action</button></StatusPanel>);
  expect(screen.getAllByRole("term")).toHaveLength(1);
  expect(screen.getByRole("definition")).toHaveTextContent("<b>Synthetic</b>");
  expect(container.querySelector("b")).toBeNull();
  expect(screen.getByRole("button", { name: "Synthetic action" })).toBeVisible();
});
