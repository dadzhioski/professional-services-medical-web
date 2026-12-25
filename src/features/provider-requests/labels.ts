import { DeclineAppointmentRequestCodeEnum, ListAppointmentRequestsStateEnum } from "@dadzhioski/professional-services-api-client";
import type { TranslationKey } from "@/lib/i18n/en";

// View rules for the doctor's inbox. The API decides every transition; these only choose what to offer.
export type InboxStateCode = (typeof ListAppointmentRequestsStateEnum)[keyof typeof ListAppointmentRequestsStateEnum];
export const inboxStateCodes: readonly InboxStateCode[] = Object.values(ListAppointmentRequestsStateEnum);
export type DeclineCodeValue = (typeof DeclineAppointmentRequestCodeEnum)[keyof typeof DeclineAppointmentRequestCodeEnum];
export const declineCodes: readonly DeclineCodeValue[] = Object.values(DeclineAppointmentRequestCodeEnum);

const stateKeys = { PENDING: "inbox.state.pending", PROPOSED: "inbox.state.proposed", CONFIRMED: "inbox.state.confirmed",
  DECLINED: "inbox.state.declined", DECLINED_BY_VISITOR: "inbox.state.declinedByVisitor", CANCELLED: "inbox.state.cancelled",
  EXPIRED: "inbox.state.expired" } as const satisfies Record<InboxStateCode, TranslationKey>;
// States arrive from the API and the query string; an unknown one is never guessed.
export const stateKey = (state: string): TranslationKey =>
  Object.hasOwn(stateKeys, state) ? stateKeys[state as InboxStateCode] : "inbox.state.unknown";

const declineKeys = { NO_AVAILABILITY: "inbox.decline.noAvailability", SERVICE_NOT_AVAILABLE: "inbox.decline.serviceNotAvailable",
  NOT_ACCEPTING_NEW_PATIENTS: "inbox.decline.notAcceptingNewPatients", OTHER: "inbox.decline.other" } as const satisfies
  Record<DeclineCodeValue, TranslationKey>;
export const declineKey = (code: string): TranslationKey | undefined =>
  Object.hasOwn(declineKeys, code) ? declineKeys[code as DeclineCodeValue] : undefined;
export const isDeclineCode = (value: unknown): value is DeclineCodeValue =>
  typeof value === "string" && (declineCodes as readonly string[]).includes(value);

export const decisions = ["confirm", "propose", "decline", "cancel"] as const;
export type Decision = (typeof decisions)[number];
export const isDecision = (value: unknown): value is Decision =>
  typeof value === "string" && (decisions as readonly string[]).includes(value);

// A waiting request is declined, never cancelled: one way to say no, with a reason the visitor is told (owner, 2026-12-21).
export function availableDecisions(request: { state: string; remainingProposals: number }, suspended: boolean): Decision[] {
  if (suspended) return [];
  const propose = request.remainingProposals > 0 ? ["propose"] as const : [];
  if (request.state === "PENDING") return ["confirm", ...propose, "decline"];
  if (request.state === "PROPOSED") return [...propose, "cancel"];
  if (request.state === "CONFIRMED") return ["cancel"];
  return [];
}

export const decidedOutcome = { confirm: "confirmed", propose: "proposed", decline: "declined", cancel: "cancelled" } as const;

export const inboxOutcomes = { confirmed: "inbox.outcome.confirmed", proposed: "inbox.outcome.proposed",
  declined: "inbox.outcome.declined", cancelled: "inbox.outcome.cancelled", changed: "inbox.outcome.changed",
  proposalLimit: "inbox.outcome.proposalLimit", appointmentPassed: "inbox.outcome.appointmentPassed",
  invalid: "inbox.outcome.invalid", reasonRequired: "inbox.outcome.reasonRequired", signedOut: "account.signedOut",
  expired: "account.expired", forbidden: "inbox.outcome.forbidden", unavailable: "inbox.outcome.unavailable",
} as const satisfies Record<string, TranslationKey>;

// Problems with a chosen time, shown in the time form.
export const timeErrors = { required: "inbox.time.error.required", notInFuture: "inbox.time.error.notInFuture",
  tooFarAhead: "inbox.time.error.tooFarAhead", nonexistent: "inbox.time.error.nonexistent",
  outsidePreferences: "inbox.time.error.outsidePreferences", invalid: "inbox.time.error.invalid" } as const satisfies
  Record<string, TranslationKey>;
export type TimeError = keyof typeof timeErrors;
const apiTimeCodes: Record<string, TimeError> = { NOT_IN_FUTURE: "notInFuture", TOO_FAR_AHEAD: "tooFarAhead",
  NONEXISTENT_TIME: "nonexistent", OUTSIDE_PREFERENCES: "outsidePreferences" };
export const timeError = (code: string | undefined): TimeError =>
  code !== undefined && Object.hasOwn(apiTimeCodes, code) ? apiTimeCodes[code] : "invalid";
