import { expect, test } from "vitest";
import type { VisitorRequestResponse } from "@dadzhioski/professional-services-api-client";
import { localeCodes, translator } from "@/lib/i18n";
import { requestStates } from "./status-panel";
import { clockTime, requestDetails, requestState } from "./visitor-request";

const request: VisitorRequestResponse = { state: "PENDING", version: 1, allowedActions: ["CANCEL"], doctorName: "Dr. Synthetic", doctorSlug: "dr-synthetic",
  serviceName: "Synthetic consultation", locationAddress: "Street 1", timeZone: "America/New_York",
  preferences: [{ date: new Date(2027, 0, 4), period: "MORNING" }, { date: new Date(2027, 0, 5), period: "EVENING" }] };

test("the clock time is shown as sent, whatever the zone, and names the zone", () => {
  // 02:30 does not exist in New York on this day; converting between zones would change it.
  expect(clockTime("2027-03-14T02:30", "America/New_York", "en")).toMatch(/^Sunday, March 14, 2027 at 2:30\sAM \(America\/New_York\)$/);
  for (const locale of localeCodes) expect(clockTime("2027-01-15T14:30", "Europe/Skopje", locale)).toMatch(/2027.*30.*\(Europe\/Skopje\)$/);
  expect(clockTime("2027-13-45T99:99", "Europe/Skopje", "en")).toBeUndefined();
});
test("every API state has its own text, and an unknown one is not guessed", () => {
  const known = ["PENDING", "PROPOSED", "CONFIRMED", "DECLINED", "DECLINED_BY_VISITOR", "CANCELLED", "EXPIRED"] as const;
  const mapped = known.map(state => requestState({ ...request, state }));
  expect(new Set(mapped).size).toBe(known.length);
  for (const state of mapped) expect(requestStates).toContain(state);
  for (const state of ["OTHER", "constructor"]) expect(requestState({ ...request, state: state as "PENDING" })).toBe("unknown");
});
test("only a waiting request lists the preferred times, in the visitor's order and language", () => {
  expect(requestDetails(request, "en")).toEqual({ doctor: "Dr. Synthetic", service: "Synthetic consultation", location: "Street 1", time: undefined,
    preferred: ["Monday, January 4, 2027 – Morning", "Tuesday, January 5, 2027 – Evening"] });
  for (const locale of localeCodes) expect(requestDetails(request, locale).preferred?.[0]).toContain(translator(locale)("request.period.morning"));
  expect(requestDetails({ ...request, state: "DECLINED" }, "en").preferred).toBeUndefined();
});
test("a proposal shows the proposed time, a confirmed or cancelled appointment its own", () => {
  const times = { proposedTime: "2027-01-06T09:00", appointmentTime: "2027-01-07T10:00" };
  expect(requestDetails({ ...request, ...times, state: "PROPOSED" }, "en").time).toContain("January 6");
  for (const state of ["CONFIRMED", "CANCELLED"] as const) expect(requestDetails({ ...request, ...times, state }, "en").time).toContain("January 7");
  expect(requestDetails({ ...request, proposedTime: times.proposedTime, state: "CANCELLED" }, "en").time).toBeUndefined();
});
