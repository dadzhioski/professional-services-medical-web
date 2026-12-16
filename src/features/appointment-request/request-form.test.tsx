import { render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentProps } from "react";
import { expect, test } from "vitest";
import { localeCodes, translator, type Locale } from "@/lib/i18n";
import { emptyRequestValues, fieldId, initialRequestState, requestFields, requestFormMessageKeys, type RequestFailure,
  type RequestFormMessages, type RequestFormState } from "./fields";
import { RequestForm } from "./request-form";

const messages = (locale: Locale) =>
  Object.fromEntries(requestFormMessageKeys.map(key => [key, translator(locale)(key)])) as RequestFormMessages;
const services = [{ value: "s1", label: "Synthetic examination", detail: "MKD 1,500.00" }, { value: "s2", label: "Synthetic follow-up" }];
const locations = [{ value: "l1", label: "Synthetic clinic", detail: "Synthetic street 1" }, { value: "l2", label: "Synthetic practice" }];
const form = (locale: Locale = "en", props: Partial<ComponentProps<typeof RequestForm>> = {}) => <RequestForm locale={locale}
  action="/synthetic-submit" state={initialRequestState} messages={messages(locale)} services={services} locations={locations}
  earliestDate="2027-01-02" consentStatement="Synthetic consent statement" privacyHref={`/${locale}/privacy`} {...props} />;
const t = translator("en");
const filled = { service: "s2", location: "l2", date0: "2027-01-04", period0: "morning", date1: "2027-01-05", period1: "evening",
  date2: "", period2: "", name: "Synthetic Visitor", email: "visitor@example.com", phone: "070000000", consent: true };
const failed: RequestFormState = { status: "invalid", values: filled, errors: { service: "noLongerOffered", location: "notAtLocation",
  date0: "dateNotFuture", period0: "periodRequired", date1: "dateRepeated", period1: "notAccepted", date2: "dateRequired",
  period2: "periodRequired", name: "nameRequired", email: "emailFormat", phone: "phoneFormat", consent: "consentRequired" } };

for (const locale of localeCodes) {
  test(`${locale}: the server renders a plain translated form with the notice and nothing preselected`, () => {
    const tr = translator(locale);
    const page = new DOMParser().parseFromString(renderToStaticMarkup(form(locale)), "text/html");
    const element = page.querySelector("form")!;
    expect(element.getAttribute("action")).toBe("/synthetic-submit");
    expect(element.getAttribute("method")).toBe("post");
    expect(page.querySelector("h1")?.textContent).toBe(tr("request.heading"));
    expect(page.body.textContent).toContain(tr("request.notice"));
    expect(page.querySelectorAll("[checked]")).toHaveLength(0);
    expect(page.querySelector("#request-problem")).toBeNull();
    // Albanian pages send Macedonian emails, and only they say so.
    expect(page.body.textContent!.includes(tr("request.emailsInMacedonian"))).toBe(locale === "sq");
    expect([...new Set([...page.querySelectorAll("[name]")].map(control => control.getAttribute("name")))]).toEqual([...requestFields]);
    expect(page.querySelector("textarea")).toBeNull();
  });
  test(`${locale}: every failure has a summary and every field error is translated`, () => {
    const tr = translator(locale);
    for (const status of ["invalid", "tooFast", "limited", "unavailable"] as RequestFailure[]) {
      const html = renderToStaticMarkup(form(locale, { state: { ...initialRequestState, status } }));
      expect(html).toContain(tr("request.problem"));
      expect(html).toContain(tr(`request.failure.${status}`));
    }
    const page = new DOMParser().parseFromString(renderToStaticMarkup(form(locale, { state: failed })), "text/html");
    for (const field of requestFields) {
      const text = tr(`request.error.${failed.errors[field]!}`);
      expect(page.querySelector(`a[href="#${fieldId(field)}"]`)?.textContent, field).toContain(text);
      expect(page.getElementById(fieldId(field)), field).not.toBeNull();
    }
  });
}

test("controls are labelled, marked as required or optional in text, and use the right input hints", () => {
  render(form());
  const name = screen.getByLabelText(`${t("request.name")} (${t("request.required")})`);
  expect(name).toBeRequired();
  expect(name).toHaveAttribute("autocomplete", "name");
  const email = screen.getByLabelText(`${t("request.email")} (${t("request.required")})`);
  expect(email).toBeRequired();
  for (const [attribute, value] of [["type", "email"], ["autocomplete", "email"], ["inputmode", "email"]]) expect(email).toHaveAttribute(attribute, value);
  expect(email).toHaveAccessibleDescription(t("request.emailHint"));
  const phone = screen.getByLabelText(`${t("request.phone")} (${t("request.optional")})`);
  expect(phone).not.toBeRequired();
  for (const [attribute, value] of [["type", "tel"], ["autocomplete", "tel"], ["inputmode", "tel"]]) expect(phone).toHaveAttribute(attribute, value);
  const service = screen.getByRole("radiogroup", { name: `${t("request.service")} (${t("request.required")})` });
  expect(service).toBeRequired();
  expect(within(service).getAllByRole("radio")).toHaveLength(2);
  const first = within(screen.getByRole("group", { name: `${t("request.slot0")} (${t("request.required")})` }));
  expect(first.getByLabelText(t("request.date"))).toBeRequired();
  expect(first.getByLabelText(t("request.date"))).toHaveAttribute("min", "2027-01-02");
  const second = within(screen.getByRole("group", { name: `${t("request.slot1")} (${t("request.optional")})` }));
  expect(second.getByLabelText(t("request.date"))).not.toBeRequired();
  expect(second.getAllByRole("option").map(option => option.textContent)).toEqual([t("request.periodChoose"),
    t("request.period.morning"), t("request.period.afternoon"), t("request.period.evening")]);
  const consent = screen.getByRole("checkbox", { name: `Synthetic consent statement (${t("request.required")})` });
  expect(consent).toBeRequired();
  expect(consent).not.toBeChecked();
  expect(screen.getByRole("link", { name: t("request.privacyLink") })).toHaveAttribute("href", "/en/privacy");
});

test("a single location is preselected", () => {
  render(form("en", { locations: locations.slice(0, 1) }));
  expect(screen.getByRole("radio", { name: /Synthetic clinic/ })).toBeChecked();
});

test("a failed submission keeps every value, links each error and takes focus", () => {
  render(form("en", { state: failed }));
  const summary = screen.getByRole("region", { name: t("request.problem") });
  expect(summary).toHaveFocus();
  expect(summary).toHaveTextContent(`${t("request.failure.invalid")} ${t("request.keptInput")}`);
  expect(within(summary).getAllByRole("link").map(link => link.getAttribute("href"))).toEqual(requestFields.map(field => `#${fieldId(field)}`));
  expect(within(summary).getByRole("link", { name: `${t("request.slot1")}: ${t("request.error.dateRepeated")}` })).toBeVisible();

  expect(screen.getByRole("radio", { name: /follow-up/ })).toBeChecked();
  expect(screen.getByRole("radio", { name: /Synthetic practice/ })).toBeChecked();
  for (const field of ["date0", "period0", "date1", "period1", "name", "email", "phone"] as const) {
    expect(document.getElementById(fieldId(field)), field).toHaveValue(filled[field]);
  }
  expect(screen.getByRole("checkbox")).toBeChecked();
  for (const field of requestFields.filter(item => item !== "service" && item !== "location")) {
    const control = document.getElementById(fieldId(field))!;
    expect(control, field).toHaveAttribute("aria-invalid", "true");
    expect(control, field).toHaveAccessibleDescription(expect.stringContaining(t(`request.error.${failed.errors[field]!}`)));
  }
  const location = screen.getByRole("radiogroup", { name: new RegExp(t("request.location").replace("?", "\\?")) });
  expect(location).toHaveAttribute("aria-invalid", "true");
  expect(location).toHaveAccessibleDescription(t("request.error.notAtLocation"));
});

test("a summary link moves focus to its field", () => {
  render(form("en", { state: failed }));
  screen.getByRole("link", { name: t("request.error.emailFormat") }).click();
  expect(document.getElementById(fieldId("email"))).toHaveFocus();
  screen.getByRole("link", { name: t("request.error.noLongerOffered") }).click();
  expect(document.getElementById(fieldId("service"))).toHaveFocus();
});

test("a function action and the caller's hidden fields are supported", () => {
  const { container } = render(form("en", { action: () => {}, children: <input type="hidden" name="synthetic" value="1" /> }));
  expect(container.querySelector("form")).not.toHaveAttribute("method");
  expect(container.querySelector('form input[type="hidden"][name="synthetic"]')).toHaveValue("1");
});

test("supplied text stays inert", () => {
  const hostile = '<script>alert("synthetic")</script>';
  const html = renderToStaticMarkup(form("en", { services: [{ value: hostile, label: hostile, detail: hostile }],
    locations: [{ value: '"><img src=x>', label: hostile }], consentStatement: hostile,
    state: { status: "invalid", values: { ...emptyRequestValues, name: `"${hostile}`, email: '"><img src=x>' }, errors: {} } }));
  expect(html).toContain("&lt;script&gt;");
  expect(html).not.toMatch(/<script|<img/);
});
