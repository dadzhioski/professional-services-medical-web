import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteHeader } from "@/components/site-header";
import { Heading, readableMainClass } from "@/components/ui/presentation";
import { requestNotice } from "@/features/appointment-request/notice";
import { isLocale, translator } from "@/lib/i18n";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ locale: string }> };

async function load({ params }: Props) {
  const { locale } = await params;
  const notice = isLocale(locale) ? requestNotice(locale) : undefined;
  if (!isLocale(locale) || !notice) notFound();
  return { locale, notice, t: translator(locale) };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  return { title: (await load(props)).t("privacy.title"), robots: { index: false, follow: true } };
}

export default async function PrivacyPage(props: Props) {
  const { locale, notice, t } = await load(props);
  return <><SiteHeader locale={locale} path={`/${locale}/privacy`} /><main id="main-content" tabIndex={-1} className={readableMainClass}>
    <Heading>{t("privacy.title")}</Heading>
    {notice.paragraphs.map((paragraph, index) => <p key={index} className="leading-relaxed">{paragraph}</p>)}
    <p className="leading-relaxed">{notice.retentionText}</p>
  </main></>;
}
