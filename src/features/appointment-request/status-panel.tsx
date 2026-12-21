import type { ReactNode } from "react";
import { cardClass, Heading } from "@/components/ui/presentation";
import { translator, type Locale } from "@/lib/i18n";

export const requestStates = ["confirmEmail", "emailConfirmed", "pending", "proposed", "confirmed", "declined", "declinedByVisitor",
  "cancelled", "expired", "linkInvalid", "unavailable", "unknown"] as const;
export type RequestState = (typeof requestStates)[number];
// Already translated and formatted text; the time names its time zone.
export type RequestDetails = { doctor?: string; service?: string; location?: string; time?: string; preferred?: string[] };
// These states have no trustworthy request behind them, so supplied details are never shown.
const withoutDetails: readonly RequestState[] = ["linkInvalid", "unavailable", "unknown"];

export function StatusPanel({ locale, state, details = {}, children }: {
  locale: Locale; state: RequestState; details?: RequestDetails;
  // Action buttons of the signed-link pages.
  children?: ReactNode;
}) {
  const t = translator(locale);
  const rows = withoutDetails.includes(state) ? [] : ([
    [t("request.details.doctor"), details.doctor], [t("request.details.service"), details.service],
    [t("request.details.location"), details.location],
    [t(state === "proposed" ? "request.details.proposedTime" : "request.details.time"), details.time],
  ] as const).filter(([, value]) => value?.trim());
  const preferred = withoutDetails.includes(state) ? [] : details.preferred ?? [];
  return <div className={`min-w-0 max-w-3xl space-y-4 p-6 [overflow-wrap:anywhere] sm:p-8 ${cardClass}`}>
    <Heading>{t(`request.status.${state}.title`)}</Heading>
    <p>{t(`request.status.${state}.text`)}</p>
    {rows.length + preferred.length > 0 && <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]">
      {rows.map(([term, value]) => <div key={term} className="contents">
        <dt className="text-muted">{term}</dt><dd className="mb-2 font-semibold text-ink sm:mb-0">{value}</dd></div>)}
      {preferred.length > 0 && <div className="contents"><dt className="text-muted">{t("request.details.preferredTimes")}</dt>
        <dd className="mb-2 font-semibold text-ink sm:mb-0"><ol>{preferred.map(item => <li key={item}>{item}</li>)}</ol></dd></div>}
    </dl>}
    {children}
  </div>;
}
