import type { PreferredTime, PublicProfileResponse, SubmitAppointmentRequest } from "@dadzhioski/professional-services-api-client";
import { identifierPattern, text } from "@/features/provider-records/form";
import { publicContent } from "@/features/public-profile/content";
import type { SubmissionProblem } from "@/lib/api/appointment-requests";
import type { Locale } from "@/lib/i18n";
import { periods, requestFields, slots, type RequestError, type RequestField, type RequestFormState, type RequestOption,
  type RequestValues } from "./fields";

export const requestPath = (locale: Locale, slug: string) => `/${locale}/doctors/${encodeURIComponent(slug)}/request`;
// The API allows the same lengths. It stays the authority; these checks only give faster answers.
export const requestLimits = { name: 120, email: 254, phone: 32 } as const;

const periodCodes = { morning: "MORNING", afternoon: "AFTERNOON", evening: "EVENING" } as const satisfies
  Record<(typeof periods)[number], PreferredTime["period"]>;
type Errors = RequestFormState["errors"];
type Draft = Pick<SubmitAppointmentRequest, "name" | "email" | "phone" | "serviceId" | "locationId" | "preferences">;
export type ParsedRequest = { values: RequestValues; errors: Errors; draft: Draft; slotOf: number[] };

// Local midnight, because the generated client serializes dates with local getters.
function calendarDate(value: string): Date | undefined {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) ?? [];
  if (!year) return undefined;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  return date.getFullYear() === Number(year) && date.getMonth() === Number(month) - 1 && date.getDate() === Number(day) ? date : undefined;
}

export function readRequestForm(form: FormData): ParsedRequest {
  const values = Object.fromEntries(requestFields.map(field =>
    [field, field === "consent" ? form.get(field) === "yes" : text(form, field).trim()])) as RequestValues;
  const errors: Errors = {};
  for (const field of ["service", "location"] as const) {
    if (!values[field]) errors[field] = `${field}Required`;
    else if (!identifierPattern.test(values[field])) errors[field] = "noLongerOffered";
  }
  const preferences: PreferredTime[] = [];
  const slotOf: number[] = [];
  const seen = new Set<string>();
  for (const slot of slots) {
    const day = values[`date${slot}`], chosen = values[`period${slot}`];
    if (slot > 0 && !day && !chosen) continue;
    const date = calendarDate(day);
    const period = periods.find(item => item === chosen);
    if (!date) errors[`date${slot}`] = "dateRequired";
    if (!period) errors[`period${slot}`] = "periodRequired";
    if (!date || !period) continue;
    if (seen.has(day + period)) errors[`date${slot}`] = "dateRepeated";
    seen.add(day + period);
    preferences.push({ date, period: periodCodes[period] });
    slotOf.push(slot);
  }
  if (!values.name) errors.name = "nameRequired";
  else if (/[\x00-\x1f\x7f-\x9f]/.test(values.name)) errors.name = "notAccepted";
  if (!values.email) errors.email = "emailRequired";
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) errors.email = "emailFormat";
  if (values.phone && !/^\+?[0-9 ()./-]+$/.test(values.phone)) errors.phone = "phoneFormat";
  for (const field of ["name", "email", "phone"] as const) if (values[field].length > requestLimits[field]) errors[field] = "tooLong";
  if (!values.consent) errors.consent = "consentRequired";
  return { values, errors, slotOf, draft: { name: values.name, email: values.email, phone: values.phone || undefined,
    serviceId: values.service, locationId: values.location, preferences } };
}

const apiFields: Record<string, RequestField> = { serviceId: "service", locationId: "location", name: "name", email: "email",
  phone: "phone", preferences: "date0" };
const commonCodes: Record<string, RequestError> = { INVALID_LENGTH: "tooLong", NOT_OFFERED: "noLongerOffered",
  NOT_AVAILABLE_FOR_SERVICE: "notAtLocation", NOT_IN_FUTURE: "dateNotFuture", TOO_FAR_AHEAD: "dateTooFar", DUPLICATE: "dateRepeated" };

function apiError(field: RequestField, code: string): RequestError {
  if (code === "REQUIRED" && field !== "phone") return `${field.replace(/\d$/, "") as "service" | "location" | "date" | "period" | "name" | "email" | "consent"}Required`;
  if (code === "INVALID_FORMAT" && (field === "email" || field === "phone")) return `${field}Format`;
  return (Object.hasOwn(commonCodes, code) ? commonCodes[code] : undefined) ?? "notAccepted";
}

// The API numbers only the preferences it received; slotOf leads back to the row the visitor filled in.
// A problem in an unknown field has no place in the form and leaves only the general message.
export function apiErrors(problems: readonly SubmissionProblem[], slotOf: readonly number[]): Errors {
  const errors: Errors = {};
  for (const { field, code } of problems) {
    const row = /^preferences\[(\d)\](?:\.(date|period))?$/.exec(field);
    const slot = row ? slotOf[Number(row[1])] : undefined;
    const target = row ? slot !== undefined && `${(row[2] ?? "date") as "date" | "period"}${slot as 0 | 1 | 2}` as const
      : Object.hasOwn(apiFields, field) && apiFields[field];
    if (target) errors[target] ??= apiError(target, code);
  }
  return errors;
}

// Tomorrow at the location where the day starts last. Only a hint for the date picker; the API checks the chosen location.
function earliestDate(zones: readonly (string | undefined)[], now: Date): string | undefined {
  const days = zones.flatMap(timeZone => {
    if (!timeZone) return [];
    try {
      const parts = new Intl.DateTimeFormat("en", { timeZone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
      const part = (type: string) => Number(parts.find(item => item.type === type)!.value);
      return [new Date(Date.UTC(part("year"), part("month") - 1, part("day") + 1)).toISOString().slice(0, 10)];
    } catch { return []; }
  });
  return days.sort()[0];
}

export type RequestChoices = { services: RequestOption[]; locations: RequestOption[]; earliestDate?: string };

// Undefined when the doctor takes no requests or nothing can be chosen; the link and the form are then not shown.
export function requestChoices(profile: PublicProfileResponse, locale: Locale, now = new Date()): RequestChoices | undefined {
  if (profile.acceptsAppointmentRequests !== true) return undefined;
  const content = publicContent(profile, locale);
  const services = (profile.services ?? []).flatMap(({ id }, index) => id
    ? [{ value: id, label: content.services[index].name, detail: content.services[index].price }] : []);
  const locations = (profile.locations ?? []).flatMap(({ id }, index) => {
    const { label, address, city } = content.locations[index];
    return id ? [{ value: id, label: label ?? address, detail: [label && address, city].filter(Boolean).join(", ") || undefined }] : [];
  });
  if (!services.length || !locations.length) return undefined;
  return { services, locations, earliestDate: earliestDate((profile.locations ?? []).map(item => item.timeZone), now) };
}
