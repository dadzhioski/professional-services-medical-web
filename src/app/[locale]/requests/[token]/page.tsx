import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { SiteHeader } from "@/components/site-header";
import { buttonClass, Notice, pageContainerClass } from "@/components/ui/presentation";
import { acceptProposal, cancelRequest, declineProposal } from "@/features/appointment-request/link-actions";
import { StatusPanel } from "@/features/appointment-request/status-panel";
import { requestDetails, requestState } from "@/features/appointment-request/visitor-request";
import { SubmitButton } from "@/features/provider-onboarding/submit-button";
import { DecisionConfirmation } from "@/features/provider-records/decision-confirmation";
import { viewAppointmentRequest, visitorAddress } from "@/lib/api/appointment-requests";
import { isLocale, translator } from "@/lib/i18n";

export const dynamic = "force-dynamic";
type Query = { cancel?: string | string[]; decline?: string | string[]; notice?: string | string[] };
type Props = { params: Promise<{ locale: string; token: string }>; searchParams: Promise<Query> };
// Answers that worked are confirmed even when the request cannot be read again.
const received = ["cancelled", "accepted", "declined"] as const;

// One decision for the page and its title. The changed title is also what announces the outcome to screen readers.
async function load({ params, searchParams }: Props) {
  const { locale, token } = await params;
  if (!isLocale(locale)) notFound();
  const { cancel, decline, notice } = await searchParams;
  const result = await viewAppointmentRequest(token, visitorAddress(await headers()));
  const shared = { locale, token, t: translator(locale) };
  if (result.state !== "ready") return { ...shared, request: undefined, cancelling: false, cancellable: false, acceptable: false,
    declinable: false, declining: false, state: result.state === "invalid" ? "linkInvalid" as const : "unavailable" as const,
    notice: result.state !== "invalid" && received.find(item => item === notice)
      || (result.state === "limited" ? "limited" as const : undefined) };
  const { request } = result;
  const state = requestState(request);
  // Nobody should act on something this page cannot describe, and a proposal is answered only while it is shown as one.
  const cancellable = state !== "unknown" && request.allowedActions.includes("CANCEL");
  const acceptable = state === "proposed" && request.allowedActions.includes("ACCEPT_PROPOSAL");
  const declinable = state === "proposed" && request.allowedActions.includes("DECLINE_PROPOSAL");
  const cancelling = cancellable && cancel === "1";
  return { ...shared, request, cancellable, cancelling, acceptable, declinable, declining: declinable && !cancelling && decline === "1", state,
    // The notice comes from the address, so the state that was read always wins: an attempt whose answer was lost may
    // have worked, and "try again" makes sense only while acting is possible.
    notice: notice === "changed" && state !== "cancelled" ? "changed" as const
      : notice === "proposalChanged" ? "proposalChanged" as const
      : cancellable || acceptable || declinable ? (["limited", "unavailable"] as const).find(item => item === notice) : undefined };
}

// The address is a credential, so there is no canonical or language-alternate link.
export async function generateMetadata(props: Props): Promise<Metadata> {
  const { cancelling, declining, state, t } = await load(props);
  const title = cancelling ? "request.cancel.heading" : declining ? "request.proposal.decline.heading" : `request.status.${state}.title` as const;
  return { title: t(title), robots: { index: false, follow: false } };
}

// Opening the page only reads. Every change is posted from its own form with the version shown here; cancelling and
// declining a proposal are second steps, accepting is not, because it is what the doctor asked for and can be cancelled.
export default async function RequestPage(props: Props) {
  const { locale, token, t, state, request, notice, cancellable, cancelling, acceptable, declinable, declining } = await load(props);
  const confirming = cancelling || declining;
  // Query-only links keep the token out of the markup.
  return <><SiteHeader locale={locale} path="/doctors" /><main id="main-content" tabIndex={-1} className={`${pageContainerClass} space-y-6 pt-8`}>
    {notice && <Notice role="alert">{t(`request.link.${notice}`)}</Notice>}
    <StatusPanel locale={locale} state={state} details={request && requestDetails(request, locale)}>
      {cancelling && request && <DecisionConfirmation id="cancel-request" destructive heading={t("request.cancel.heading")}
        notes={[t("request.cancel.text")]} field="version" value={request.version} confirmLabel={t("request.cancel.submit")}
        pendingLabel={t("request.cancel.pending")} cancelLabel={t("request.cancel.keep")} cancelHref="?"
        action={cancelRequest.bind(null, locale, token)} />}
      {declining && request && <DecisionConfirmation id="decline-proposal" destructive heading={t("request.proposal.decline.heading")}
        notes={[t("request.proposal.decline.text")]} field="version" value={request.version} confirmLabel={t("request.proposal.decline.submit")}
        pendingLabel={t("request.proposal.decline.pending")} cancelLabel={t("request.proposal.decline.keep")} cancelHref="?"
        action={declineProposal.bind(null, locale, token)} />}
      {!confirming && (acceptable || declinable || cancellable) && <div className="flex flex-wrap items-center gap-4">
        {acceptable && request && <form action={acceptProposal.bind(null, locale, token)}>
          <input type="hidden" name="version" value={request.version} />
          <SubmitButton label={t("request.proposal.accept")} pendingLabel={t("request.proposal.accepting")} />
        </form>}
        {declinable && <a className={buttonClass("secondary")} href="?decline=1">{t("request.proposal.decline.open")}</a>}
        {cancellable && <a className={buttonClass("secondary")} href="?cancel=1">{t("request.cancel.open")}</a>}
      </div>}
    </StatusPanel>
  </main></>;
}
