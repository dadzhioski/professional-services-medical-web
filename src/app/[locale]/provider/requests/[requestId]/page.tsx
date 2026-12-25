import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { buttonClass, ChoiceGroup, Choice, Heading, linkClass, Notice } from "@/components/ui/presentation";
import { Surface } from "@/components/ui/surface";
import { preferredTimes } from "@/features/appointment-request/visitor-request";
import { outcomeMessage } from "@/features/media/form";
import { LoginView } from "@/features/provider-account/login-view";
import { DecisionConfirmation } from "@/features/provider-records/decision-confirmation";
import { actionLinkClass, ProviderFrame, providerGate } from "@/features/provider-records/page-frame";
import { cancelAction, declineAction, decideTime } from "@/features/provider-requests/actions";
import { availableDecisions, declineCodes, declineKey, inboxOutcomes, isDecision, stateKey, timeErrors, type Decision } from "@/features/provider-requests/labels";
import { inboxPath, requestPagePath } from "@/features/provider-requests/query";
import { answeredTime, firstPreferredDay, receivedAt } from "@/features/provider-requests/request-parts";
import { TimeForm, type TimeFormMessages } from "@/features/provider-requests/time-form";
import { readRequest } from "@/lib/api/provider-requests";
import { isLocale, locales, translator } from "@/lib/i18n";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ locale: string; requestId: string }>; searchParams: Promise<{ decide?: string | string[]; outcome?: string | string[] }> };

export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  // The visitor's name and contact data never reach the title or metadata.
  return { title: translator(locale)("inbox.request.heading"), robots: { index: false, follow: false } };
}

const actionLabels = { confirm: "inbox.action.confirm", propose: "inbox.action.propose", decline: "inbox.action.decline",
  cancel: "inbox.action.cancel" } as const satisfies Record<Decision, string>;

export default async function RequestPage({ params, searchParams }: Props) {
  const { locale, requestId } = await params;
  if (!isLocale(locale)) notFound();
  const t = translator(locale);
  const path = requestPagePath(locale, requestId);
  const gate = await providerGate(locale);
  if (gate.state !== "authenticated") return <LoginView locale={locale} path={path} state={gate.state} loginHref={gate.loginHref} />;
  const { session, workspace } = gate;
  const back = <a className={linkClass} href={inboxPath(locale)}>{t("inbox.back")}</a>;
  if (workspace.state !== "ready") {
    return <ProviderFrame locale={locale} path={path} current="requests"><Surface className="space-y-6">
      {back}<Heading>{t("inbox.request.heading")}</Heading>
      {workspace.state === "notOnboarded" ? <div className="space-y-4"><p>{t("workspace.missing")}</p>
        <a className={actionLinkClass} href={`/${locale}/provider/onboarding`}>{t("workspace.start")}</a></div>
        : <Notice role="alert">{t(`account.${workspace.state}`)}</Notice>}
    </Surface></ProviderFrame>;
  }
  // Another doctor's request reads exactly like one that does not exist.
  const result = await readRequest(session, requestId);
  if (result.state === "notFound") notFound();
  if (result.state === "signedOut" || result.state === "expired") {
    return <LoginView locale={locale} path={path} state={result.state} loginHref={gate.loginHref} />;
  }
  if (result.state !== "ready") {
    return <ProviderFrame locale={locale} path={path} current="requests"><Surface className="space-y-6">
      {back}<Heading>{t("inbox.request.heading")}</Heading><Notice role="alert">{t(`account.${result.state}`)}</Notice>
    </Surface></ProviderFrame>;
  }
  const { request } = result;
  const suspended = workspace.context.suspended;
  const available = availableDecisions(request, suspended);
  const query = await searchParams;
  const deciding = isDecision(query.decide) && available.includes(query.decide) ? query.decide : undefined;
  // A missing decline reason is shown once, next to the reasons.
  const message = deciding === "decline" && query.outcome === "reasonRequired" ? undefined : outcomeMessage(inboxOutcomes, query.outcome);
  const time = answeredTime(request, locale);
  const decline = request.state === "DECLINED" && request.declineCode ? declineKey(request.declineCode) : undefined;
  const language = isLocale(request.locale) ? locales[request.locale].name : request.locale;
  const preferred = preferredTimes(request.preferences, locale);
  const timeMessages = (kind: "confirm" | "propose"): TimeFormMessages => ({
    heading: t(`inbox.${kind}.heading`), note: `${t(`inbox.${kind}.note`)} ${t("inbox.time.zone")} ${request.timeZone}.`,
    date: t("inbox.time.date"), time: t("inbox.time.time"), outside: t("inbox.time.outside"), submit: t(actionLabels[kind]),
    pending: t("inbox.deciding"), cancel: t("records.cancel"),
    errors: Object.fromEntries(Object.entries(timeErrors).map(([code, key]) => [code, t(key)])) as TimeFormMessages["errors"] });
  return <ProviderFrame locale={locale} path={path} current="requests">
    <Surface className="space-y-6">
      {back}
      <Heading>{t("inbox.request.heading")}</Heading>
      {message && <div id="outcome"><Notice role={message.success ? "status" : "alert"}>{t(message.key)}</Notice></div>}
      {suspended && <Notice>{t("inbox.suspended")}</Notice>}
      <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)] [overflow-wrap:anywhere]">
        <dt className="font-semibold">{t("inbox.status")}</dt><dd>{t(stateKey(request.state))}</dd>
        {decline && <><dt className="font-semibold">{t("inbox.declineReason")}</dt><dd>{t(decline)}</dd></>}
        {time && <><dt className="font-semibold">{t(time.label)}</dt><dd>{time.value}</dd></>}
        <dt className="font-semibold">{t("request.details.service")}</dt><dd>{request.serviceName}</dd>
        <dt className="font-semibold">{t("request.details.location")}</dt><dd>{request.locationAddress}</dd>
        <dt className="font-semibold">{t("request.details.preferredTimes")}</dt>
        <dd><ol>{preferred.map(item => <li key={item}>{item}</li>)}</ol></dd>
        {(request.state === "PENDING" || request.state === "PROPOSED") && <>
          <dt className="font-semibold">{t("inbox.remainingProposals")}</dt><dd>{request.remainingProposals}</dd></>}
        <dt className="font-semibold">{t("inbox.received")}</dt><dd>{receivedAt(request, locale)}</dd>
      </dl>
    </Surface>
    <Surface>
      {/* Contact data is plain text: never a mailto: or tel: link, so it stays out of addresses (requirement 8). */}
      <section aria-labelledby="visitor" className="space-y-4 [overflow-wrap:anywhere]">
        <h2 id="visitor" className="text-xl font-semibold text-ink">{t("inbox.visitor")}</h2>
        <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]">
          <dt className="font-semibold">{t("request.name")}</dt><dd>{request.visitorName}</dd>
          <dt className="font-semibold">{t("request.email")}</dt><dd>{request.visitorEmail}</dd>
          <dt className="font-semibold">{t("request.phone")}</dt><dd>{request.visitorPhone || t("inbox.notGiven")}</dd>
          <dt className="font-semibold">{t("inbox.language")}</dt><dd>{language}</dd>
        </dl>
      </section>
    </Surface>
    {deciding === "confirm" || deciding === "propose" ? <TimeForm id="decision" action={decideTime.bind(null, locale, request.requestId, deciding)}
      version={request.version} cancelHref={path} messages={timeMessages(deciding)}
      initial={{ status: "idle", values: { date: deciding === "confirm" ? firstPreferredDay(request) : "", time: "" }, outside: false }} />
      : deciding === "decline" ? <DecisionConfirmation id="decision" destructive heading={t("inbox.decline.heading")}
        notes={[t("inbox.decline.note")]} field="version" value={request.version} confirmLabel={t("inbox.action.decline")}
        pendingLabel={t("inbox.deciding")} cancelLabel={t("records.cancel")} cancelHref={path}
        action={declineAction.bind(null, locale, request.requestId)}>
        <ChoiceGroup id="decision-code" legend={t("inbox.decline.reason")} required
          error={query.outcome === "reasonRequired" ? t("inbox.outcome.reasonRequired") : undefined}>
          {declineCodes.map(code => <Choice key={code} id={`decision-code-${code}`} name="code" value={code} required
            label={t(declineKey(code)!)} />)}
        </ChoiceGroup>
      </DecisionConfirmation>
      : deciding === "cancel" ? <DecisionConfirmation id="decision" destructive heading={t("inbox.cancel.heading")}
        notes={[t("inbox.cancel.note")]} field="version" value={request.version} confirmLabel={t("inbox.action.cancel")}
        pendingLabel={t("inbox.deciding")} cancelLabel={t("inbox.cancel.keep")} cancelHref={path}
        action={cancelAction.bind(null, locale, request.requestId)} />
      : <Surface>
        <section aria-labelledby="decide" className="space-y-4">
          <h2 id="decide" className="text-xl font-semibold text-ink">{t("inbox.decide")}</h2>
          {available.length ? <p className="flex flex-wrap gap-4">{available.map(decision =>
            <a key={decision} className={buttonClass(decision === "confirm" ? "primary" : "secondary")}
              href={`${path}?decide=${decision}#decision`}>{t(actionLabels[decision])}</a>)}</p>
            : !suspended && <p>{t("inbox.noActions")}</p>}
        </section>
      </Surface>}
  </ProviderFrame>;
}
