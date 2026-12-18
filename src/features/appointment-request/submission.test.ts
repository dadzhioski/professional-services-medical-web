import type { PublicProfileResponse } from "@dadzhioski/professional-services-api-client";
import { expect, test } from "vitest";
import { apiErrors, readRequestForm, requestChoices } from "./submission";

const complete = { service: "s1", location: "l1", date0: "2027-01-04", period0: "morning", name: " Synthetic Visitor ",
  email: " visitor@example.test ", phone: "", consent: "yes" };
const read = (changes: Record<string, string> = {}) => {
  const form = new FormData();
  for (const [name, value] of Object.entries({ ...complete, ...changes })) form.set(name, value);
  return readRequestForm(form);
};

test("a complete form is trimmed and becomes a draft", () => {
  const { errors, draft, slotOf } = read({ date2: "2027-03-28", period2: "evening" });
  expect(errors).toEqual({});
  expect(draft).toEqual({ name: "Synthetic Visitor", email: "visitor@example.test", phone: undefined, serviceId: "s1", locationId: "l1",
    preferences: [{ date: new Date(2027, 0, 4), period: "MORNING" }, { date: new Date(2027, 2, 28), period: "EVENING" }] });
  expect(slotOf).toEqual([0, 2]);
});
test.each<[Record<string, string>, object]>([
  [{ service: "" }, { service: "serviceRequired" }], [{ location: "" }, { location: "locationRequired" }],
  [{ service: "<script>" }, { service: "noLongerOffered" }],
  [{ date0: "" }, { date0: "dateRequired" }], [{ period0: "" }, { period0: "periodRequired" }], [{ period0: "night" }, { period0: "periodRequired" }],
  [{ date0: "2027-02-30" }, { date0: "dateRequired" }], [{ date0: "04.01.2027" }, { date0: "dateRequired" }],
  [{ date1: "2027-01-05" }, { period1: "periodRequired" }], [{ period2: "evening" }, { date2: "dateRequired" }],
  [{ date1: "2027-01-04", period1: "morning" }, { date1: "dateRepeated" }], [{ date1: "2027-01-04", period1: "evening" }, {}],
  [{ name: "  " }, { name: "nameRequired" }], [{ name: "a\u0000b" }, { name: "notAccepted" }], [{ name: "x".repeat(121) }, { name: "tooLong" }],
  [{ email: "" }, { email: "emailRequired" }], [{ email: "visitor" }, { email: "emailFormat" }],
  [{ email: `${"x".repeat(250)}@example.test` }, { email: "tooLong" }],
  [{ phone: "call me" }, { phone: "phoneFormat" }], [{ phone: "+389 70 000 000" }, {}], [{ phone: "0".repeat(33) }, { phone: "tooLong" }],
  [{ consent: "" }, { consent: "consentRequired" }], [{ consent: "no" }, { consent: "consentRequired" }],
])("validates %j", (changes, errors) => expect(read(changes).errors).toEqual(errors));
test("an empty form reports every required field", () => {
  expect(Object.keys(readRequestForm(new FormData()).errors).sort()).toEqual(["consent", "date0", "email", "location", "name", "period0", "service"]);
});

test.each<[string, string, object]>([
  ["serviceId", "REQUIRED", { service: "serviceRequired" }], ["serviceId", "NOT_OFFERED", { service: "noLongerOffered" }],
  ["locationId", "NOT_AVAILABLE_FOR_SERVICE", { location: "notAtLocation" }], ["name", "INVALID_LENGTH", { name: "tooLong" }],
  ["name", "INVALID_FORMAT", { name: "notAccepted" }], ["email", "INVALID_FORMAT", { email: "emailFormat" }],
  ["phone", "INVALID_FORMAT", { phone: "phoneFormat" }], ["phone", "REQUIRED", { phone: "notAccepted" }],
  // The second preference sent came from the third row.
  ["preferences[1].date", "NOT_IN_FUTURE", { date2: "dateNotFuture" }], ["preferences[1].date", "TOO_FAR_AHEAD", { date2: "dateTooFar" }],
  ["preferences[1]", "DUPLICATE", { date2: "dateRepeated" }], ["preferences[0].period", "REQUIRED", { period0: "periodRequired" }],
  ["preferences", "REQUIRED", { date0: "dateRequired" }], ["email", "SOMETHING_NEW", { email: "notAccepted" }], ["email", "constructor", { email: "notAccepted" }],
  ["preferences[7].date", "NOT_IN_FUTURE", {}], ["consentNoticeVersion", "INVALID_FORMAT", {}], ["constructor", "REQUIRED", {}],
])("API problem %s %s", (field, code, errors) => expect(apiErrors([{ field, code }], [0, 2])).toEqual(errors));

const profile: PublicProfileResponse = { slug: "dr-synthetic", displayName: "Synthetic Doctor", acceptsAppointmentRequests: true,
  services: [{ name: "Without an ID" }, { id: "s1", name: "Synthetic consultation", price: { amount: "25.00", currency: "EUR" } }],
  locations: [{ id: "l1", label: "Synthetic clinic", displayAddress: "Street 1", timeZone: "Europe/Skopje" },
    { id: "l2", displayAddress: "Street 2", timeZone: "Pacific/Kiritimati" }] };
test("choices come only from identified published services and locations", () => {
  expect(requestChoices(profile, "en", new Date("2026-12-31T23:30:00Z"))).toEqual({
    services: [{ value: "s1", label: "Synthetic consultation", detail: "€25.00" }],
    locations: [{ value: "l1", label: "Synthetic clinic", detail: "Street 1" }, { value: "l2", label: "Street 2", detail: undefined }],
    earliestDate: "2027-01-02" });
  // Skopje is still on 30 December, Kiritimati already on the 31st: the earlier day wins.
  expect(requestChoices(profile, "en", new Date("2026-12-30T12:00:00Z"))?.earliestDate).toBe("2026-12-31");
  expect(requestChoices({ ...profile, locations: [{ id: "l1", displayAddress: "Street 1", timeZone: "Not/AZone" }] }, "en")?.earliestDate).toBeUndefined();
});
test.each<PublicProfileResponse>([{ acceptsAppointmentRequests: false }, { acceptsAppointmentRequests: undefined }, { services: [] }, { services: undefined },
  { services: [{ name: "Without an ID" }] }, { locations: [] }])("no choices when requests are impossible %#", change => {
  expect(requestChoices({ ...profile, ...change }, "en")).toBeUndefined();
});
