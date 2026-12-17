import type { ReactNode } from "react";
import { pageContainerClass } from "@/components/ui/presentation";
import { languagePath, localeCodes, locales, translator, type Locale } from "@/lib/i18n";

// An expandable list of plain hreflang links. Native <details> keeps it server-rendered and working without JavaScript.
export function LanguageMenu({ locale, path, onInk = false }: { locale: Locale; path: string; onInk?: boolean }) {
  const label = translator(locale)("navigation.language");
  return <nav aria-label={label}>
    <details className="group relative">
      <summary className={`flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-pill border px-4 font-semibold [&::-webkit-details-marker]:hidden ${
        onInk ? "border-canvas bg-white/15 text-white hover:bg-white/25 focus-visible:outline-white! sm:min-w-64" : "border-control bg-surface text-ink hover:bg-tint"}`}>
        <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="size-5 shrink-0">
          <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18" /></svg>
        <span className="sr-only">{`${label}: `}</span>{locales[locale].name}
        <ChevronIcon className="ml-auto size-4 group-open:rotate-180" />
      </summary>
      <ul className={`absolute z-20 mt-2 w-full min-w-48 rounded-card border border-border bg-surface p-2 shadow-hero ${
        onInk ? "right-0" : "left-0 sm:left-auto sm:right-0"}`}>
        {localeCodes.map(code => <li key={code}><a href={languagePath(code, path)} hrefLang={code} lang={code}
          aria-current={code === locale ? "page" : undefined}
          className="flex min-h-11 items-center rounded-input px-3 text-ink hover:bg-tint aria-[current=page]:bg-tint aria-[current=page]:font-semibold">
          {locales[code].name}</a></li>)}
      </ul>
    </details>
  </nav>;
}

export function ChevronIcon({ className = "" }: { className?: string }) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}><path d="m3 6 5 5 5-5" /></svg>;
}

export function SkipLink({ locale }: { locale: Locale }) {
  return <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10 focus:rounded-input focus:bg-surface focus:p-4 focus:text-ink focus:shadow-card">
    {translator(locale)("navigation.skipToContent")}</a>;
}

// Decorative "+" mark beside the wordmark (WEB-M2-009 decision 3); the wordmark text stays the accessible name.
export function LogoMark() {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 32 32" className="size-8 shrink-0">
    <rect width="32" height="32" rx="9" className="fill-primary" />
    <path d="M16 9v14M9 16h14" strokeWidth="3.5" strokeLinecap="round" className="stroke-white" />
  </svg>;
}

// Canvas text on the ink band is 11.51:1. The band has no focusable content (see globals.css).
// On the login page the whole screen is ink, so the band is transparent and the background shapes show through.
export function SiteFooter({ locale }: { locale: Locale }) {
  return <footer className="mt-auto pt-16"><div className="bg-ink text-canvas group-has-[[data-login]]/body:bg-transparent">
    <div className={`${pageContainerClass} py-10 text-sm leading-relaxed`}><p>{translator(locale)("footer.notice")}</p></div>
  </div></footer>;
}

// Operational routes keep the plain title header; localized pages render SiteHeader themselves.
export function SiteShell({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <>
    <SkipLink locale={locale} />
    <header className="border-b border-border bg-surface"><div className={`${pageContainerClass} py-5`}>
      <p className="flex items-center gap-2 text-xl font-semibold tracking-tight text-ink"><LogoMark />{translator(locale)("app.title")}</p>
    </div></header>
    {children}
    <SiteFooter locale={locale} />
  </>;
}
