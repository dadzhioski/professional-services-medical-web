import type { Locale } from "@/lib/i18n";
import { inboxStateCodes, type InboxStateCode } from "./labels";

export type InboxQuery = { state?: InboxStateCode; page: number };
type SearchParams = Record<string, string | string[] | undefined>;

// Addresses use the view's own names for states, not the API's codes.
const stateNames = { PENDING: "pending", PROPOSED: "proposed", CONFIRMED: "confirmed", DECLINED: "declined",
  DECLINED_BY_VISITOR: "declinedByVisitor", CANCELLED: "cancelled", EXPIRED: "expired" } as const satisfies Record<InboxStateCode, string>;
export const stateName = (state: InboxStateCode) => stateNames[state];
const stateOf = (name: string | undefined) => inboxStateCodes.find(state => stateNames[state] === name);

// Only a known state and a positive 1-based page reach the API; anything else is ignored. An empty state is "all".
export function parseInboxQuery(params: SearchParams): InboxQuery {
  const one = (name: string) => { const value = params[name]; return typeof value === "string" ? value : undefined; };
  const state = one("state");
  const page = one("page");
  return { state: stateOf(state), page: page && /^[1-9]\d{0,5}$/.test(page) ? Number(page) : 1 };
}

export const inboxPath = (locale: Locale) => `/${locale}/provider/requests`;
// Request IDs are opaque UUIDs, never personal data, so they may appear in the address.
export const requestPagePath = (locale: Locale, requestId: string) => `${inboxPath(locale)}/${encodeURIComponent(requestId)}`;

export function inboxHref(locale: Locale, { state, page = 1 }: Partial<InboxQuery> = {}) {
  const query = new URLSearchParams();
  if (state) query.set("state", stateNames[state]);
  if (page > 1) query.set("page", String(page));
  const search = query.toString();
  return `${inboxPath(locale)}${search ? `?${search}` : ""}`;
}
