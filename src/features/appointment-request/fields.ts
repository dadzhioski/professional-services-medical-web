import type { TranslationKey } from "@/lib/i18n/en";

// View types owned by this feature, not API shapes. The API wrapper maps the generated types to them.
export const slots = [0, 1, 2] as const;
export const periods = ["morning", "afternoon", "evening"] as const;
// In the order shown, so the error summary lists problems from top to bottom.
export const requestFields = ["service", "location", "date0", "period0", "date1", "period1", "date2", "period2",
  "name", "email", "phone", "consent"] as const;
export type RequestField = (typeof requestFields)[number];
export type RequestValues = Record<Exclude<RequestField, "consent">, string> & { consent: boolean };
export const emptyRequestValues: RequestValues = { service: "", location: "", date0: "", period0: "", date1: "", period1: "",
  date2: "", period2: "", name: "", email: "", phone: "", consent: false };

export type RequestError = "serviceRequired" | "locationRequired" | "notAtLocation" | "noLongerOffered" | "dateRequired"
  | "dateNotFuture" | "dateTooFar" | "dateRepeated" | "periodRequired" | "nameRequired" | "emailRequired" | "emailFormat" | "phoneFormat"
  | "tooLong" | "consentRequired" | "notAccepted";
export type RequestFailure = "invalid" | "tooFast" | "limited" | "unavailable";
export type RequestFormState = { status: "idle" | RequestFailure; values: RequestValues; errors: Partial<Record<RequestField, RequestError>> };
export const initialRequestState: RequestFormState = { status: "idle", values: emptyRequestValues, errors: {} };

// What a submission hands back: the hidden fields travel with the state, so a retry keeps its key.
export type RequestEditorState = { form: RequestFormState; key: string; startedAt: number; notice: { version: string; consentStatement: string } };
// Deliberately not a name that browsers autofill.
export const honeypotField = "extraDetail";

// Already translated and formatted text; the value is opaque to the form.
export type RequestOption = { value: string; label: string; detail?: string };
export const fieldId = (field: RequestField) => `request-${field}`;

export const requestFormMessageKeys = [
  "request.heading", "request.notice", "request.emailsInMacedonian", "request.required", "request.optional", "request.service",
  "request.location", "request.when", "request.whenHint", "request.slot0", "request.slot1", "request.slot2", "request.date",
  "request.period", "request.periodChoose", "request.period.morning", "request.period.afternoon", "request.period.evening",
  "request.contact", "request.name", "request.email", "request.emailHint", "request.phone", "request.privacyLink",
  "request.submit", "request.submitting", "request.problem", "request.keptInput", "request.failure.invalid",
  "request.failure.tooFast", "request.failure.limited", "request.failure.unavailable", "request.error.serviceRequired",
  "request.error.locationRequired", "request.error.notAtLocation", "request.error.noLongerOffered", "request.error.dateRequired",
  "request.error.dateNotFuture", "request.error.dateTooFar", "request.error.dateRepeated", "request.error.periodRequired", "request.error.nameRequired",
  "request.error.emailRequired", "request.error.emailFormat", "request.error.phoneFormat", "request.error.tooLong",
  "request.error.consentRequired", "request.error.notAccepted",
] as const satisfies readonly TranslationKey[];
export type RequestFormMessages = Record<(typeof requestFormMessageKeys)[number], string>;
