import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteHeader } from "@/components/site-header";
import { Notice, pageContainerClass } from "@/components/ui/presentation";
import { confirmEmail } from "@/features/appointment-request/link-actions";
import { StatusPanel } from "@/features/appointment-request/status-panel";
import { SubmitButton } from "@/features/provider-onboarding/submit-button";
import { isLinkToken } from "@/lib/api/appointment-requests";
import { isLocale, translator } from "@/lib/i18n";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ locale: string; token: string }>; searchParams: Promise<{ result?: string | string[] }> };

// One decision for the page and its title. The changed title is also what announces the outcome to screen readers.
async function load({ params, searchParams }: Props) {
  const { locale, token } = await params;
  if (!isLocale(locale)) notFound();
  const { result } = await searchParams;
  const state = !isLinkToken(token) || result === "invalid" ? "linkInvalid" as const : result === "confirmed" ? "emailConfirmed" as const
    : "confirmEmail" as const;
  return { locale, token, result, state, t: translator(locale) };
}

// The address is a credential, so there is no canonical or language-alternate link.
export async function generateMetadata(props: Props): Promise<Metadata> {
  const { state, t } = await load(props);
  return { title: t(`request.status.${state}.title`), robots: { index: false, follow: false } };
}

// Email scanners open links too, so opening this page asks the API nothing. Only the button confirms.
export default async function ConfirmEmailPage(props: Props) {
  const { locale, token, result, state, t } = await load(props);
  // The language menu leads to the directory, so it never carries the token (WEB-ADR-0007).
  return <><SiteHeader locale={locale} path="/doctors" /><main id="main-content" tabIndex={-1} className={`${pageContainerClass} space-y-6 pt-8`}>
    {state === "confirmEmail" && (result === "limited" || result === "unavailable") &&
      <Notice role="alert">{t(`request.link.${result}`)}</Notice>}
    <StatusPanel locale={locale} state={state}>
      {state === "confirmEmail" && <form action={confirmEmail.bind(null, locale, token)}>
        <SubmitButton label={t("request.verify.submit")} pendingLabel={t("request.verify.pending")} />
      </form>}
    </StatusPanel>
  </main></>;
}
