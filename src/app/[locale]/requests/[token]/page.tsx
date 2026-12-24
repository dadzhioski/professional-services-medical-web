import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { SiteHeader } from "@/components/site-header";
import { buttonClass, Notice, pageContainerClass } from "@/components/ui/presentation";
import { cancelRequest } from "@/features/appointment-request/link-actions";
import { StatusPanel } from "@/features/appointment-request/status-panel";
import { requestDetails, requestState } from "@/features/appointment-request/visitor-request";
import { DecisionConfirmation } from "@/features/provider-records/decision-confirmation";
import { viewAppointmentRequest, visitorAddress } from "@/lib/api/appointment-requests";
import { isLocale, translator } from "@/lib/i18n";

export const dynamic = "force-dynamic";
type Query = { cancel?: string | string[]; notice?: string | string[] };
type Props = { params: Promise<{ locale: string; token: string }>; searchParams: Promise<Query> };

// One decision for the page and its title. The changed title is also what announces the outcome to screen readers.
async function load({ params, searchParams }: Props) {
  const { locale, token } = await params;
  if (!isLocale(locale)) notFound();
  const { cancel, notice } = await searchParams;
  const result = await viewAppointmentRequest(token, visitorAddress(await headers()));
  const shared = { locale, token, t: translator(locale) };
  if (result.state !== "ready") return { ...shared, request: undefined, cancelling: false, cancellable: false,
    state: result.state === "invalid" ? "linkInvalid" as const : "unavailable" as const,
    // A cancellation that worked must not look like a failure when only this read fails.
    notice: result.state !== "invalid" && notice === "cancelled" ? "cancelled" as const
      : result.state === "limited" ? "limited" as const : undefined };
  const { request } = result;
  const state = requestState(request);
  // Nobody should cancel something this page cannot describe.
  const cancellable = state !== "unknown" && request.allowedActions.includes("CANCEL");
  return { ...shared, request, cancellable, cancelling: cancellable && cancel === "1", state,
    // The notice comes from the address, so the state that was read always wins: an attempt whose answer was lost may
    // have worked, and "try again" makes sense only while cancelling is possible.
    notice: notice === "changed" && state !== "cancelled" ? "changed" as const
      : cancellable ? (["limited", "unavailable"] as const).find(item => item === notice) : undefined };
}

// The address is a credential, so there is no canonical or language-alternate link.
export async function generateMetadata(props: Props): Promise<Metadata> {
  const { cancelling, state, t } = await load(props);
  return { title: t(cancelling ? "request.cancel.heading" : `request.status.${state}.title`), robots: { index: false, follow: false } };
}

// Opening the page only reads. Cancelling is a second step, posted from its own form with the version shown here.
export default async function RequestPage(props: Props) {
  const { locale, token, t, state, request, notice, cancellable, cancelling } = await load(props);
  // Query-only links keep the token out of the markup.
  return <><SiteHeader locale={locale} path="/doctors" /><main id="main-content" tabIndex={-1} className={`${pageContainerClass} space-y-6 pt-8`}>
    {notice && <Notice role="alert">{t(`request.link.${notice}`)}</Notice>}
    <StatusPanel locale={locale} state={state} details={request && requestDetails(request, locale)}>
      {cancelling && request && <DecisionConfirmation id="cancel-request" destructive heading={t("request.cancel.heading")}
        notes={[t("request.cancel.text")]} field="version" value={request.version} confirmLabel={t("request.cancel.submit")}
        pendingLabel={t("request.cancel.pending")} cancelLabel={t("request.cancel.keep")} cancelHref="?"
        action={cancelRequest.bind(null, locale, token)} />}
      {cancellable && !cancelling && <a className={buttonClass("secondary")} href="?cancel=1">{t("request.cancel.open")}</a>}
    </StatusPanel>
  </main></>;
}
