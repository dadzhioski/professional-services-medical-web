import axe from "axe-core";
import { render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/components/site-header", () => ({ SiteHeader: ({ path }: { path: string }) => <header data-language-path={path} /> }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not-found"); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }) }));
vi.mock("@/features/appointment-request/link-actions", () => ({ cancelRequest: vi.fn(), acceptProposal: vi.fn(), declineProposal: vi.fn() }));
vi.mock("@/lib/api/appointment-requests", async original => ({ ...await original<object>(), viewAppointmentRequest: vi.fn() }));
import type { VisitorRequestResponse } from "@dadzhioski/professional-services-api-client";
import { acceptProposal, cancelRequest, declineProposal } from "@/features/appointment-request/link-actions";
import { viewAppointmentRequest } from "@/lib/api/appointment-requests";
import { localeCodes, translator } from "@/lib/i18n";
import Page, { dynamic, generateMetadata } from "./page";

const token = "synthetic-token_0123456789-ABCDEFGHIJKLMNOP";
const request: VisitorRequestResponse = { state: "PENDING", version: 7, allowedActions: ["CANCEL"], doctorName: "Dr. <b>Synthetic</b>",
  doctorSlug: "dr-synthetic", serviceName: "Synthetic consultation", locationAddress: "Street 1", timeZone: "Europe/Skopje",
  preferences: [{ date: new Date(2027, 0, 4), period: "MORNING" }] };
type Query = { cancel?: string; decline?: string; notice?: string | string[] };
const props = (locale = "en", query: Query = {}) => ({ params: Promise.resolve({ locale, token }), searchParams: Promise.resolve(query) });
const html = async (locale?: string, query?: Query) => renderToStaticMarkup(await Page(props(locale, query)));
const heading = (markup: string) => new DOMParser().parseFromString(markup, "text/html").querySelector("h1")?.textContent;
const view = vi.mocked(viewAppointmentRequest);
const ready = (change: Partial<VisitorRequestResponse> = {}) => view.mockResolvedValue({ state: "ready", request: { ...request, ...change } });
beforeEach(() => { ready(); });

test("the page is rendered per request and passes on the visitor's address", async () => {
  expect(dynamic).toBe("force-dynamic");
  await html();
  expect(view).toHaveBeenCalledExactlyOnceWith(token, "203.0.113.7");
});
for (const locale of localeCodes) {
  test(`${locale}: every state, without the token`, async () => {
    const t = translator(locale);
    for (const [state, name, cancellable] of [["PENDING", "pending", true], ["PROPOSED", "proposed", true], ["CONFIRMED", "confirmed", true],
      ["CONFIRMED", "confirmed", false], ["DECLINED", "declined", false], ["DECLINED_BY_VISITOR", "declinedByVisitor", false],
      ["CANCELLED", "cancelled", false], ["EXPIRED", "expired", false], ["OTHER", "unknown", false]] as const) {
      ready({ state: state as "PENDING", allowedActions: cancellable ? ["CANCEL"] : [],
        proposedTime: "2027-01-06T09:00", appointmentTime: state === "CONFIRMED" ? "2027-01-07T10:00" : null });
      const markup = await html(locale);
      expect(heading(markup)).toBe(t(`request.status.${name}.title`));
      expect(markup.includes('href="?cancel=1"')).toBe(cancellable);
      expect(markup.includes("Dr. &lt;b&gt;Synthetic")).toBe(name !== "unknown");
      expect(markup).not.toContain("<form");
      expect(markup).not.toContain(token);
      expect(markup).toContain('data-language-path="/doctors"');
      expect(await generateMetadata(props(locale))).toEqual({ title: t(`request.status.${name}.title`), robots: { index: false, follow: false } });
    }
  });
  test(`${locale}: failures are safe and distinct`, async () => {
    const t = translator(locale);
    for (const [state, name, alert] of [["invalid", "linkInvalid", false], ["unavailable", "unavailable", false], ["limited", "unavailable", true]] as const) {
      view.mockResolvedValue({ state });
      // The outcome of an earlier attempt says nothing useful when the request cannot be shown.
      const markup = await html(locale, { cancel: "1", notice: "changed" });
      expect(heading(markup)).toBe(t(`request.status.${name}.title`));
      expect(markup.includes(t("request.link.limited"))).toBe(alert);
      expect(markup).not.toContain(t("request.link.changed"));
      expect(markup).not.toMatch(/<form|cancel=1/);
      // A cancellation that worked is confirmed even when the request cannot be read again.
      const received = await html(locale, { notice: "cancelled" });
      expect(received.includes(t("request.link.cancelled"))).toBe(state !== "invalid");
      expect(received).not.toContain(t("request.link.limited"));
    }
  });
  test(`${locale}: cancelling is a separate step that returns the version on screen`, async () => {
    const t = translator(locale);
    const page = new DOMParser().parseFromString(await html(locale, { cancel: "1" }), "text/html");
    expect(page.querySelector("form [name=version]")?.getAttribute("value")).toBe("7");
    expect(page.querySelector("form button")?.textContent).toBe(t("request.cancel.submit"));
    expect(page.querySelector("form a")?.getAttribute("href")).toBe("?");
    expect((await generateMetadata(props(locale, { cancel: "1" }))).title).toBe(t("request.cancel.heading"));
    expect(cancelRequest).not.toHaveBeenCalled();
  });
}
test("the cancel step does not exist when the API does not allow it", async () => {
  ready({ allowedActions: [] });
  expect(await html("en", { cancel: "1" })).toBe(await html("en"));
});
test("a state the page cannot describe cannot be cancelled", async () => {
  ready({ state: "OTHER" as "PENDING" });
  expect(await html("en", { cancel: "1" })).not.toMatch(/<form|cancel=1/);
});
test("known outcomes are shown above the current state, unless that state contradicts them", async () => {
  const t = translator("en");
  for (const notice of ["changed", "limited", "unavailable"] as const) expect(await html("en", { notice })).toContain(t(`request.link.${notice}`));
  for (const notice of ["other", "cancelled", ["changed", "limited"]]) expect(await html("en", { notice })).not.toContain('role="alert"');
  // Trying again is suggested only while it is possible.
  ready({ state: "DECLINED", allowedActions: [] });
  for (const notice of ["limited", "unavailable"]) expect(await html("en", { notice })).not.toContain('role="alert"');
  expect(await html("en", { notice: "changed" })).toContain(t("request.link.changed"));
  ready({ state: "CANCELLED", allowedActions: [] });
  for (const notice of ["changed", "limited", "unavailable"]) expect(await html("en", { notice })).not.toContain('role="alert"');
});
test("other languages do not exist", async () => {
  await expect(Page(props("fr"))).rejects.toThrow("not-found");
  await expect(generateMetadata(props("fr"))).rejects.toThrow("not-found");
  expect(view).not.toHaveBeenCalled();
});
test.each<Query>([{}, { cancel: "1" }, { notice: "changed" }])("%o passes accessibility checks", async query => {
  const { container } = render(await Page(props("en", query)));
  expect((await axe.run(container)).violations).toEqual([]);
});

const proposed: Partial<VisitorRequestResponse> = { state: "PROPOSED", proposedTime: "2027-01-06T09:00",
  allowedActions: ["CANCEL", "ACCEPT_PROPOSAL", "DECLINE_PROPOSAL"] };
const parse = (markup: string) => new DOMParser().parseFromString(markup, "text/html");
for (const locale of localeCodes) {
  test(`${locale}: a proposal shows its time with the zone, and is accepted in one step or declined in two`, async () => {
    const t = translator(locale);
    ready(proposed);
    const markup = await html(locale);
    const page = parse(markup);
    expect(heading(markup)).toBe(t("request.status.proposed.title"));
    expect(page.querySelector("dl")?.textContent).toContain(t("request.details.proposedTime"));
    expect(markup).toContain("(Europe/Skopje)");
    // One form, to accept; declining and cancelling are links to their second step.
    expect(page.querySelectorAll("form")).toHaveLength(1);
    expect(page.querySelector("form [name=version]")?.getAttribute("value")).toBe("7");
    expect(page.querySelector("form button")?.textContent).toBe(t("request.proposal.accept"));
    expect([...page.querySelectorAll("main a")].map(link => [link.getAttribute("href"), link.textContent])).toEqual([
      ["?decline=1", t("request.proposal.decline.open")], ["?cancel=1", t("request.cancel.open")]]);

    const declining = parse(await html(locale, { decline: "1" }));
    expect(declining.querySelectorAll("form")).toHaveLength(1);
    expect(declining.querySelector("form [name=version]")?.getAttribute("value")).toBe("7");
    expect(declining.querySelector("form button")?.textContent).toBe(t("request.proposal.decline.submit"));
    expect(declining.querySelector("form a")?.getAttribute("href")).toBe("?");
    expect(declining.querySelector("h2")?.textContent).toBe(t("request.proposal.decline.heading"));
    expect((await generateMetadata(props(locale, { decline: "1" }))).title).toBe(t("request.proposal.decline.heading"));
    for (const action of [acceptProposal, declineProposal, cancelRequest]) expect(action).not.toHaveBeenCalled();
  });
  test(`${locale}: an answered proposal shows its outcome and offers no answer`, async () => {
    const t = translator(locale);
    for (const [state, name, time] of [["CONFIRMED", "confirmed", "2027-01-06T09:00"], ["DECLINED_BY_VISITOR", "declinedByVisitor", null]] as const) {
      ready({ state, appointmentTime: time, proposedTime: null, allowedActions: state === "CONFIRMED" ? ["CANCEL"] : [] });
      for (const query of [{}, { decline: "1" }, { notice: state === "CONFIRMED" ? "accepted" : "declined" }]) {
        const markup = await html(locale, query);
        expect(heading(markup)).toBe(t(`request.status.${name}.title`));
        expect(markup).not.toMatch(/decline=1|<form/);
        expect(markup).not.toContain(t("request.proposal.accept"));
        // The state itself is the confirmation.
        expect(markup).not.toContain('role="alert"');
      }
    }
  });
}
test("each answer is offered only when the API allows it, and only for a proposal", async () => {
  const t = translator("en");
  ready({ ...proposed, allowedActions: ["DECLINE_PROPOSAL"] });
  expect(await html("en")).not.toContain(t("request.proposal.accept"));
  expect(await html("en")).toContain("?decline=1");
  ready({ ...proposed, allowedActions: ["ACCEPT_PROPOSAL"] });
  expect(await html("en")).not.toContain("decline=1");
  expect(await html("en", { decline: "1" })).toBe(await html("en"));
  ready({ state: "PENDING", allowedActions: ["CANCEL", "ACCEPT_PROPOSAL", "DECLINE_PROPOSAL"] });
  expect(await html("en", { decline: "1" })).not.toMatch(/decline=1|<form/);
  ready({ ...proposed, state: "OTHER" as "PROPOSED" });
  expect(await html("en", { decline: "1" })).not.toMatch(/decline=1|<form/);
});
test("only one second step is open at a time", async () => {
  ready(proposed);
  const page = parse(await html("en", { cancel: "1", decline: "1" }));
  expect(page.querySelectorAll("form")).toHaveLength(1);
  expect(page.querySelector("h2")?.textContent).toBe(translator("en")("request.cancel.heading"));
});
test("outcomes of an answer are shown as the current state allows", async () => {
  const t = translator("en");
  ready(proposed);
  for (const notice of ["proposalChanged", "limited", "unavailable"] as const) expect(await html("en", { notice })).toContain(t(`request.link.${notice}`));
  // A refused answer is explained whatever the request has become.
  ready({ state: "CANCELLED", allowedActions: [] });
  expect(await html("en", { notice: "proposalChanged" })).toContain(t("request.link.proposalChanged"));
  for (const notice of ["limited", "unavailable", "accepted"]) expect(await html("en", { notice })).not.toContain('role="alert"');
  // An answer that worked is confirmed when only the read afterwards fails; never for an unknown link.
  for (const [state, shown] of [["unavailable", true], ["limited", true], ["invalid", false]] as const) {
    view.mockResolvedValue({ state });
    for (const notice of ["accepted", "declined"] as const) expect((await html("en", { notice })).includes(t(`request.link.${notice}`))).toBe(shown);
    expect(await html("en", { notice: "proposalChanged" })).not.toContain(t("request.link.proposalChanged"));
  }
});
test.each(localeCodes.flatMap(locale => ([{}, { decline: "1" }, { notice: "proposalChanged" }] as Query[]).map(query => [locale, query] as const)))(
  "%s: a proposal with %o passes accessibility checks", async (locale, query) => {
  ready(proposed);
  const { container } = render(await Page(props(locale, query)));
  expect((await axe.run(container)).violations).toEqual([]);
});
