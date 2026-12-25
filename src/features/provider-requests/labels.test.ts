import { expect, test } from "vitest";
import { localeCodes, translator } from "@/lib/i18n";
import { availableDecisions, declineCodes, declineKey, inboxStateCodes, isDeclineCode, isDecision, stateKey, timeError } from "./labels";
import { inboxHref, parseInboxQuery, requestPagePath } from "./query";
import { localDateTime } from "./time-fields";

test("every API state and decline code has its own label in every language, and unknown ones are not guessed", () => {
  for (const locale of localeCodes) {
    const t = translator(locale);
    expect(new Set(inboxStateCodes.map(state => t(stateKey(state)))).size).toBe(inboxStateCodes.length);
    expect(new Set(declineCodes.map(code => t(declineKey(code)!))).size).toBe(declineCodes.length);
  }
  for (const value of ["ON_HOLD", "constructor", "toString"]) {
    expect(stateKey(value)).toBe("inbox.state.unknown");
    expect(declineKey(value)).toBeUndefined();
    expect(isDeclineCode(value)).toBe(false);
    expect(isDecision(value)).toBe(false);
  }
});

test.each([
  ["PENDING", 3, false, ["confirm", "propose", "decline"]], ["PENDING", 0, false, ["confirm", "decline"]],
  ["PROPOSED", 2, false, ["propose", "cancel"]], ["PROPOSED", 0, false, ["cancel"]], ["CONFIRMED", 0, false, ["cancel"]],
  ...["DECLINED", "DECLINED_BY_VISITOR", "CANCELLED", "EXPIRED", "ON_HOLD"].map(state => [state, 3, false, []] as const),
  ["PENDING", 3, true, []], ["CONFIRMED", 0, true, []],
] as const)("%s with %s proposals left (suspended %s) offers %j", (state, remainingProposals, suspended, expected) => {
  expect(availableDecisions({ state, remainingProposals }, suspended)).toEqual(expected);
});

test("API time problems map to their own messages; anything else is general", () => {
  expect([timeError("NOT_IN_FUTURE"), timeError("TOO_FAR_AHEAD"), timeError("NONEXISTENT_TIME"), timeError("OUTSIDE_PREFERENCES")])
    .toEqual(["notInFuture", "tooFarAhead", "nonexistent", "outsidePreferences"]);
  for (const code of [undefined, "", "constructor", "NEW_CODE"]) expect(timeError(code)).toBe("invalid");
});

test("the inbox address carries only a known state name and a positive page", () => {
  expect(parseInboxQuery({})).toEqual({ page: 1 });
  expect(parseInboxQuery({ state: "declinedByVisitor", page: "3" })).toEqual({ state: "DECLINED_BY_VISITOR", page: 3 });
  for (const params of [{ state: "PENDING" }, { state: "toString" }, { state: ["pending", "proposed"] }, { page: "0" }, { page: "-1" },
    { page: "1e3" }, { page: "9999999" }, { page: ["2"] }]) expect(parseInboxQuery(params)).toEqual({ page: 1 });
  expect(inboxHref("en")).toBe("/en/provider/requests");
  expect(inboxHref("mk", { state: "PENDING", page: 2 })).toBe("/mk/provider/requests?state=pending&page=2");
  expect(requestPagePath("sq", "0b3f9c2e-6a1d-4c58-9e7f-2d4a8b1c5e60")).toBe("/sq/provider/requests/0b3f9c2e-6a1d-4c58-9e7f-2d4a8b1c5e60");
});

test("a chosen date and time become one local date-time without an offset", () => {
  expect(localDateTime({ date: "2027-01-04", time: "09:30" })).toBe("2027-01-04T09:30");
  expect(localDateTime({ date: "2027-01-04", time: "09:30:00" })).toBe("2027-01-04T09:30");
  for (const values of [{ date: "", time: "09:30" }, { date: "2027-01-04", time: "" }, { date: "04.01.2027", time: "09:30" },
    { date: "2027-01-04", time: "9:30" }, { date: "2027-01-04", time: "09:30:15" }, { date: "2027-01-04T", time: "09:30" }]) {
    expect(localDateTime(values)).toBeUndefined();
  }
});
