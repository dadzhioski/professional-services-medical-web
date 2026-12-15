import { LanguageMenu, LogoMark } from "@/components/site-shell";
import type { IdentityState } from "@/lib/api/session-transport";
import { translator, type Locale } from "@/lib/i18n";

const buttonClass = "flex min-h-11 w-full items-center justify-center rounded-pill px-4 py-2 font-semibold focus-visible:outline-white!";

// Google's own mark; its four brand colours are fixed by Google and are not design tokens.
function GoogleMark() {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 48 48" className="size-5 shrink-0">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24s.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>;
}

// Decorative shapes fixed behind the page, including its footer. Text over them stays above 4.5:1 (white on primary is 6.07:1).
function Backdrop() {
  return <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
    <svg focusable="false" viewBox="0 0 400 600" className="absolute -left-24 top-[18%] hidden h-[65vh] md:block">
      <defs><linearGradient id="login-shape-left" x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="var(--color-primary)" /><stop offset="1" stopColor="var(--color-primary-strong)" /></linearGradient></defs>
      <path fill="url(#login-shape-left)" d="M150 12c38-24 88-6 98 40 22 104 48 190 112 264 84 98 22 262-126 252C96 558 0 478 0 330 0 190 60 70 150 12z" />
    </svg>
    <svg focusable="false" viewBox="0 0 600 600" className="absolute -bottom-40 -right-40 h-[80vh] md:-right-24">
      <defs><linearGradient id="login-shape-right" x1="0" y1="1" x2="1" y2="0">
 
         <stop stopColor="var(--color-primary)" /><stop offset="1" stopColor="var(--color-ink)" /></linearGradient></defs>
      <path fill="url(#login-shape-right)" d="M48 440c150-52 270-118 342-248C436 108 480 40 600 0v600H180C40 588-34 474 48 440z" />
    </svg>
  </div>;
}

// The sign-in screen shown wherever a provider or administrator page needs an account. Google is the only sign-in
// method and it also creates the account, so "Get started" follows the same link.
export function LoginView({ locale, path, state, loginHref }: {
  locale: Locale; path: string; state: IdentityState; loginHref: string;
}) {
  const t = translator(locale);
  return <div data-login className="flex flex-1 flex-col text-white">
    <Backdrop />
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-6 sm:px-6 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:px-10">
      <a href={`/${locale}/doctors`} className="inline-flex min-h-11 items-center gap-2 justify-self-start rounded text-xl font-semibold tracking-tight focus-visible:outline-white!">
        <LogoMark />{t("app.title")}</a>
      <div className="ml-auto"><LanguageMenu locale={locale} path={path} onInk /></div>
    </header>
    <main id="main-content" tabIndex={-1} className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-12 text-center outline-none!">
      <div className="w-full max-w-80 space-y-6">
        <h1 className="text-[2rem] font-semibold leading-tight text-white">{t("account.welcome")}</h1>
        {state !== "signedOut" && <p className="rounded-input bg-tint p-4 text-ink">{t(`account.${state}`)}</p>}
        <a href={loginHref} className={`${buttonClass} gap-3 bg-surface text-ink hover:bg-tint`}><GoogleMark />{t("account.login")}</a>
        <div className="space-y-4 pt-4">
          <p className="font-semibold">{t("account.noAccount")}</p>
          <a href={loginHref} className={`${buttonClass} border border-white hover:bg-white/15`}>{t("account.getStarted")}</a>
        </div>
      </div>
      <p className="text-2xl">{t("account.tagline")}</p>
    </main>
  </div>;
}
