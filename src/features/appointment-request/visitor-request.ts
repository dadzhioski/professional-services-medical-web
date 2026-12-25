import type { PreferredTime, VisitorRequestResponse } from "@dadzhioski/professional-services-api-client";
import { translator, type Locale } from "@/lib/i18n";
import type { RequestDetails, RequestState } from "./status-panel";

const states: Record<VisitorRequestResponse["state"], RequestState> = { PENDING: "pending", PROPOSED: "proposed", CONFIRMED: "confirmed",
  DECLINED: "declined", DECLINED_BY_VISITOR: "declinedByVisitor", CANCELLED: "cancelled", EXPIRED: "expired" };
export const requestState = (request: VisitorRequestResponse): RequestState =>
  Object.hasOwn(states, request.state) ? states[request.state] : "unknown";

// The API sends the clock time at the location. Formatting it as UTC keeps it as it is, and the zone is named beside it.
export function clockTime(value: string, timeZone: string, locale: Locale): string | undefined {
  const time = new Date(`${value}:00Z`);
  if (isNaN(time.getTime())) return undefined;
  return `${new Intl.DateTimeFormat(locale, { dateStyle: "full", timeStyle: "short", timeZone: "UTC" }).format(time)} (${timeZone})`;
}

// The generated client reads a calendar day as local midnight, so it is formatted in the server's own zone.
const day = (date: Date, locale: Locale) => new Intl.DateTimeFormat(locale, { dateStyle: "full" }).format(date);
const periods = { MORNING: "request.period.morning", AFTERNOON: "request.period.afternoon", EVENING: "request.period.evening" } as const satisfies
  Record<PreferredTime["period"], string>;

// In the visitor's order; also used by the doctor's inbox.
export function preferredTimes(preferences: readonly PreferredTime[], locale: Locale): string[] {
  const t = translator(locale);
  return preferences.map(({ date, period }) =>
    Object.hasOwn(periods, period) ? `${day(date, locale)} – ${t(periods[period])}` : day(date, locale));
}

export function requestDetails(request: VisitorRequestResponse, locale: Locale): RequestDetails {
  const time = request.state === "PROPOSED" ? request.proposedTime : request.appointmentTime;
  return { doctor: request.doctorName, service: request.serviceName, location: request.locationAddress,
    time: time ? clockTime(time, request.timeZone, locale) : undefined,
    // Once there is an answer, the wishes no longer matter.
    preferred: request.state !== "PENDING" ? undefined : preferredTimes(request.preferences, locale) };
}
