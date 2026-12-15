import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { Button, buttonClass, linkClass as baseLinkClass, pageContainerClass } from "@/components/ui/presentation";
import { LanguageMenu, LogoMark } from "@/components/site-shell";
import { logout } from "@/features/provider-account/actions";
import { currentAccount } from "@/lib/api/identity";
import { incomingSession, sessionCookieName } from "@/lib/api/session-cookie";
import { getServerEnvironment } from "@/lib/config/server";
import { translator, type Locale } from "@/lib/i18n";

const linkClass = `${baseLinkClass} min-h-11 rounded`;
const signInClass = buttonClass("secondary");

// Only the authenticated state is shown; any identity failure falls back to the signed-out entry.
async function signedIn(): Promise<boolean> {
  try {
    const name = sessionCookieName(getServerEnvironment().publicOrigin);
    return (await currentAccount(incomingSession((await cookies()).getAll(), name))).state === "authenticated";
  } catch (error) {
    // Never swallow Next.js dynamic-rendering signals into a static signed-out header.
    unstable_rethrow(error);
    return false;
  }
}

// One full-width row: the wordmark (also the link to the directory, the default page), then the doctor entry,
// the language menu and the account button.
// Without a path (the not-found page) there is no page to switch language on, so no language menu.
export async function SiteHeader({ locale, path, current }: { locale: Locale; path?: string; current?: "directory" | "workspace" }) {
  const t = translator(locale);
  const authenticated = await signedIn();
  const provider = `/${locale}/provider`;
  return <header className="border-b border-border bg-surface">
    <div className={`${pageContainerClass} flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3`}>
      <a href={`/${locale}/doctors`} aria-current={current === "directory" ? "page" : undefined}
        className="inline-flex min-h-11 items-center gap-2 rounded text-xl font-semibold tracking-tight text-ink">
        <LogoMark />{t("app.title")}</a>
      {/* On narrow screens the items wrap as one row group, which keeps the language menu beside the account button. */}
      <div className="contents sm:flex sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-2">
        <nav aria-label={t("navigation.primary")}>
          <a href={provider} aria-current={current === "workspace" ? "page" : undefined} className={linkClass}>
            {t(authenticated ? "navigation.workspace" : "navigation.doctors")}</a>
        </nav>
        {path && <LanguageMenu locale={locale} path={path} />}
        {authenticated
          ? <form action={logout.bind(null, locale)}><Button type="submit" variant="secondary">{t("account.logout")}</Button></form>
          : <a href={provider} className={signInClass}>{t("account.signIn")}</a>}
      </div>
    </div>
  </header>;
}
