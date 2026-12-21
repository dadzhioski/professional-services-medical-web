import type { Locale } from "@/lib/i18n";

// Email links in the API's configuration point to these addresses (WEB-M2-001 decision 4). Use them only for the page's
// own redirects, never in links, metadata or logs.
export const managePath = (locale: Locale, token: string) => `/${locale}/requests/${encodeURIComponent(token)}`;
export const verifyPath = (locale: Locale, token: string) => `/${locale}/requests/verify/${encodeURIComponent(token)}`;
