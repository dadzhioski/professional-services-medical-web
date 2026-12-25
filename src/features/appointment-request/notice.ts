import "server-only";
import { getServerEnvironment } from "@/lib/config/server";
import type { Locale } from "@/lib/i18n";

// Legal copy is one versioned unit per language, supplied by the owner (WEB-M2-001 decision 3), so it is kept out of the dictionaries.
type NoticeText = { consentStatement: string; paragraphs: readonly string[]; retentionText: string };
export type OwnerNotice = { id: string; texts: Record<Locale, NoticeText> };
export type RequestNotice = NoticeText & { version: string };

// Undefined until the owner supplies every language and the retention period. Change the id with every text change.
const ownerNotice: OwnerNotice | undefined = undefined;

const synthetic = (locale: Locale): NoticeText => ({
  consentStatement: `SYNTHETIC TEST COPY (${locale}): I agree that this test request is sent.`,
  paragraphs: [`SYNTHETIC TEST COPY (${locale}): this is not a real privacy notice. Do not enter real personal data.`],
  retentionText: `SYNTHETIC TEST COPY (${locale}): no retention period has been decided.`,
});

// Without a notice nobody can consent, so callers hide the link and the form. The owner's notice always wins. The
// synthetic copy exists only where the origin is plain HTTP, which the configuration allows on loopback alone, or where
// the deployment sets REQUEST_NOTICE=synthetic, which the deploy workflow does for non-production only (WEB-M2-012).
export function requestNotice(locale: Locale, owner: OwnerNotice | undefined = ownerNotice): RequestNotice | undefined {
  // The API records `mk` for Albanian pages, so the version itself names the language shown.
  if (owner) return { ...owner.texts[locale], version: `${owner.id}-${locale}` };
  const { publicOrigin, syntheticRequestNotice } = getServerEnvironment();
  if (publicOrigin.startsWith("http:") || syntheticRequestNotice) return { ...synthetic(locale), version: `synthetic-${locale}` };
  return undefined;
}
