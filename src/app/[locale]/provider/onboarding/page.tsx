import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { SiteHeader } from "@/components/site-header";
import { Heading, linkClass, Notice, readableMainClass } from "@/components/ui/presentation";
import { Surface } from "@/components/ui/surface";
import { LoginView } from "@/features/provider-account/login-view";
import { outcomeMessage } from "@/features/media/form";
import { startOnboarding } from "@/features/provider-onboarding/actions";
import { OnboardingChecklist } from "@/features/provider-onboarding/checklist";
import { onboardingProgress } from "@/features/provider-onboarding/progress";
import { ProviderNavigation } from "@/features/provider-onboarding/workspace";
import { inboxHref } from "@/features/provider-requests/query";
import { resubmitApplication } from "@/features/provider-publication/actions";
import { approvalOutcomes } from "@/features/provider-publication/labels";
import { currentAccount, googleLoginHref } from "@/lib/api/identity";
import { currentContext } from "@/lib/api/organization";
import { readProfile, readPublication } from "@/lib/api/profile";
import { countWaiting } from "@/lib/api/provider-requests";
import { incomingSession, sessionCookieName } from "@/lib/api/session-cookie";
import { getServerEnvironment } from "@/lib/config/server";
import { isLocale, translator } from "@/lib/i18n";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ notice?: string; approval?: string }> };

export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return { title: translator(locale)("onboarding.heading"), description: translator(locale)("onboarding.description"),
    robots: { index: false, follow: false } };
}

export default async function OnboardingPage({ params, searchParams }: Props) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = translator(locale);
  const name = sessionCookieName(getServerEnvironment().publicOrigin);
  const session = incomingSession((await cookies()).getAll(), name);
  const account = await currentAccount(session);
  const { notice, approval } = await searchParams;
  const safeNotice = notice === "forbidden" || notice === "unavailable" || notice === "expired" ? notice : undefined;
  const path = `/${locale}/provider/onboarding`;
  if (account.state !== "authenticated") {
    const loginHref = await googleLoginHref(locale);
    return <LoginView locale={locale} path={path} state={safeNotice ?? account.state} loginHref={loginHref} />;
  }
  // Progress comes only from the API, read in parallel with the visitor's own session and never cached.
  // Record reads are ignored until the context confirms a workspace.
  const [workspace, publication, profile, waiting] = await Promise.all([currentContext(session), readPublication(session),
    readProfile(session), countWaiting(session)]);
  const ready = workspace.state === "ready";
  const steps = onboardingProgress(ready ? { context: workspace, publication, profile } : { context: workspace });
  const failedRead = ready ? [publication, profile].find(read => read.state !== "ready" && read.state !== "missing") : undefined;
  // API failures win over the notice of the last action (workspace creation or sign-out), which wins over the signed-in state.
  const failure = workspace.state !== "ready" && workspace.state !== "notOnboarded" ? workspace.state :
    failedRead?.state ?? safeNotice;
  const approvalMessage = outcomeMessage(approvalOutcomes, approval);
  // The preview link uses data already read above and appears only while the API reports the profile as published.
  const published = ready && publication.state === "ready" && publication.publication.publicationState === "PUBLISHED";
  const slug = profile.state === "ready" ? profile.profile.slug : undefined;
  const previewHref = published && slug ? `/${locale}/doctors/${encodeURIComponent(slug)}` : undefined;
  return <><SiteHeader locale={locale} path={path} current="workspace" /><main id="main-content" tabIndex={-1} className={readableMainClass}>
    <ProviderNavigation locale={locale} current="onboarding" />
    <Surface className="space-y-6">
      <Heading>{t("onboarding.heading")}</Heading>
      <p>{t("onboarding.description")}</p>
      <Notice role={failure ? "alert" : undefined}>{t(`account.${failure ?? "authenticated"}`)}</Notice>
      {approvalMessage && <div id="approval-outcome">
        <Notice role={approvalMessage.success ? "status" : "alert"}>{t(approvalMessage.key)}</Notice></div>}
      {ready && workspace.context.suspended && <Notice>{t("workspace.suspended")}</Notice>}
      {/* The waiting count is the doctor's only in-app notice of new requests (WEB-M2-001 decision 11). A failed count
          never blocks the checklist. */}
      {ready && <section aria-labelledby="waiting-requests" className="space-y-1">
        <h2 id="waiting-requests" className="text-xl font-semibold text-ink">{t("inbox.heading")}</h2>
        <p>{waiting.state === "ready" ? `${t("inbox.waiting")}: ${waiting.count}` : t("inbox.waitingUnavailable")}</p>
        <a className={linkClass} href={inboxHref(locale, { state: "PENDING" })}>{t("inbox.openWaiting")}</a>
      </section>}
      <OnboardingChecklist locale={locale} steps={steps} context={ready ? workspace.context : undefined}
        create={startOnboarding.bind(null, locale)} resubmit={resubmitApplication.bind(null, locale)} previewHref={previewHref} />
    </Surface>
  </main></>;
}
