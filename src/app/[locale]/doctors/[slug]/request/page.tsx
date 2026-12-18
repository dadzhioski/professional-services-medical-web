import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteHeader } from "@/components/site-header";
import { Heading, Notice, pageContainerClass } from "@/components/ui/presentation";
import { submitRequest } from "@/features/appointment-request/actions";
import { ConfirmationPanel } from "@/features/appointment-request/confirmation-panel";
import { initialRequestState, requestFormMessageKeys, type RequestFormMessages } from "@/features/appointment-request/fields";
import { requestNotice } from "@/features/appointment-request/notice";
import { RequestEditor } from "@/features/appointment-request/request-editor";
import { requestChoices, requestLimits, requestPath } from "@/features/appointment-request/submission";
import { publicLinkClass } from "@/features/public-directory/results";
import { readPublicProfile } from "@/lib/api/public-profile";
import { isLocale, translator } from "@/lib/i18n";
import { canonicalUrl } from "@/lib/seo/canonical";

// The doctor's publication and intake state are read again on every request; nothing is cached.
export const dynamic = "force-dynamic";
type Props = { params: Promise<{ locale: string; slug: string }>; searchParams: Promise<{ sent?: string | string[] }> };

// One decision for the page and its metadata. Without a consent notice the route does not exist.
async function load({ params, searchParams }: Props) {
  const { locale, slug } = await params;
  const notice = isLocale(locale) ? requestNotice(locale) : undefined;
  if (!isLocale(locale) || !notice) notFound();
  const result = await readPublicProfile(slug);
  if (result.state === "missing") notFound();
  const shared = { locale, slug, notice, t: translator(locale), profilePath: `/doctors/${encodeURIComponent(slug)}` };
  // The request is already accepted, so an outage or a doctor who has since stopped taking requests changes nothing here.
  if ((await searchParams).sent === "1") return { ...shared, view: "sent" as const };
  if (result.state !== "ready") return { ...shared, view: "unavailable" as const };
  const choices = requestChoices(result.profile, locale);
  if (!choices) notFound();
  return { ...shared, view: "form" as const, choices, name: result.profile.displayName! };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const page = await load(props);
  const { t } = page;
  if (page.view === "unavailable") return { title: t("publicProfile.unavailableTitle"), robots: { index: false, follow: false } };
  return {
    title: page.view === "sent" ? t("request.confirmation.title") : `${t("request.heading")} – ${page.name}`,
    alternates: { canonical: canonicalUrl(page.locale, page.profilePath) },
    robots: { index: false, follow: true },
  };
}

export default async function AppointmentRequestPage(props: Props) {
  const page = await load(props);
  const { locale, slug, notice, t } = page;
  const profileHref = `/${locale}${page.profilePath}`;
  return <><SiteHeader locale={locale} path={requestPath(locale, slug)} /><main id="main-content" tabIndex={-1} className={`${pageContainerClass} space-y-6 pt-8`}>
    {page.view === "sent" && <ConfirmationPanel locale={locale} profileHref={profileHref} retentionText={notice.retentionText} />}
    {page.view === "unavailable" && <>
      <a className={publicLinkClass} href={`/${locale}/doctors`}>{t("publicProfile.backToDirectory")}</a>
      <Heading>{t("publicProfile.unavailableTitle")}</Heading>
      <Notice role="alert">{t("request.failure.unavailable")}</Notice>
    </>}
    {page.view === "form" && <>
      <div className="[overflow-wrap:anywhere]">
        <a className={publicLinkClass} href={profileHref}>{t("request.backToProfile")}</a>
        <p className="text-lg font-semibold text-ink">{page.name}</p>
      </div>
      <RequestEditor {...page.choices} locale={locale} action={submitRequest.bind(null, locale, slug)}
        initial={{ form: initialRequestState, key: randomUUID(), startedAt: new Date().getTime(),
          notice: { version: notice.version, consentStatement: notice.consentStatement } }}
        messages={Object.fromEntries(requestFormMessageKeys.map(key => [key, t(key)])) as RequestFormMessages}
        honeypotLabel={t("request.honeypot")} privacyHref={`/${locale}/privacy`} limits={requestLimits} />
    </>}
  </main></>;
}
