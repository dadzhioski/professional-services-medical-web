import type { AppointmentRequestSummary } from "@dadzhioski/professional-services-api-client";
import { clockTime, preferredTimes } from "@/features/appointment-request/visitor-request";
import { translator, type Locale } from "@/lib/i18n";
import type { TranslationKey } from "@/lib/i18n/en";
import { stateKey } from "./labels";

// When the request was received, at the practice, so it reads the same as every other time of the request.
export const receivedAt = (request: Pick<AppointmentRequestSummary, "createdAt" | "timeZone">, locale: Locale) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: request.timeZone }).format(request.createdAt);

// The open proposal, or the agreed time (kept when an appointment is cancelled).
export function answeredTime(request: AppointmentRequestSummary, locale: Locale): { label: TranslationKey; value: string } | undefined {
  const [label, time] = request.state === "PROPOSED" ? ["inbox.proposedTime", request.proposedTime] as const
    : ["inbox.appointmentTime", request.appointmentTime] as const;
  const value = time ? clockTime(time, request.timeZone, locale) : undefined;
  return value ? { label, value } : undefined;
}

// The value of a date input for the visitor's first preferred day. The client reads calendar days as local midnight.
export function firstPreferredDay(request: AppointmentRequestSummary): string {
  const date = request.preferences[0]?.date;
  if (!date) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

// One request in the list: only what the doctor needs to triage, never the visitor's phone or email (decision 10).
// Visitor-supplied text is rendered as text.
export function RequestCard({ locale, request, href }: { locale: Locale; request: AppointmentRequestSummary; href: string }) {
  const t = translator(locale);
  const time = answeredTime(request, locale);
  const preferred = request.state === "PENDING" ? preferredTimes(request.preferences, locale) : [];
  return <article className="space-y-3 rounded-card border border-border bg-surface p-4 shadow-card [overflow-wrap:anywhere]">
    <h3 className="text-lg font-semibold leading-snug">
      <a className="rounded text-primary underline underline-offset-4 hover:text-primary-strong" href={href}>{request.visitorName}</a>
    </h3>
    <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]">
      <dt className="font-semibold">{t("inbox.status")}</dt><dd>{t(stateKey(request.state))}</dd>
      <dt className="font-semibold">{t("request.details.service")}</dt><dd>{request.serviceName}</dd>
      <dt className="font-semibold">{t("request.details.location")}</dt><dd>{request.locationAddress}</dd>
      {time && <><dt className="font-semibold">{t(time.label)}</dt><dd>{time.value}</dd></>}
      {preferred.length > 0 && <><dt className="font-semibold">{t("request.details.preferredTimes")}</dt>
        <dd><ol>{preferred.map(item => <li key={item}>{item}</li>)}</ol></dd></>}
      <dt className="font-semibold">{t("inbox.received")}</dt><dd>{receivedAt(request, locale)}</dd>
    </dl>
  </article>;
}
