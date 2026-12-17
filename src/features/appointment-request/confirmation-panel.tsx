import { buttonClass, cardClass, Heading, Notice } from "@/components/ui/presentation";
import { translator, type Locale } from "@/lib/i18n";

// Never repeats what the visitor entered. The retention text is owner-supplied.
export function ConfirmationPanel({ locale, profileHref, retentionText }: { locale: Locale; profileHref: string; retentionText: string }) {
  const t = translator(locale);
  return <div className={`min-w-0 max-w-3xl space-y-4 p-6 [overflow-wrap:anywhere] sm:p-8 ${cardClass}`}>
    <Heading>{t("request.confirmation.title")}</Heading>
    <p>{t("request.confirmation.text")}</p>
    <p>{t("request.confirmation.spam")}</p>
    {locale === "sq" && <p>{t("request.emailsInMacedonian")}</p>}
    <Notice>{t("request.notice")}</Notice>
    <p className="text-sm text-muted">{retentionText}</p>
    <a href={profileHref} className={buttonClass("secondary")}>{t("request.backToProfile")}</a>
  </div>;
}
