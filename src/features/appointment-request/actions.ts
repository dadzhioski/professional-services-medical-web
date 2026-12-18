"use server";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { integer, text } from "@/features/provider-records/form";
import { submitAppointmentRequest, visitorAddress } from "@/lib/api/appointment-requests";
import { getServerEnvironment } from "@/lib/config/server";
import { isLocale } from "@/lib/i18n";
import { honeypotField, type RequestEditorState, type RequestFormState } from "./fields";
import { requestNotice } from "./notice";
import { apiErrors, readRequestForm, requestPath } from "./submission";

const minimumFillTime = 3_000;

// Everything here comes from the browser and is untrusted, including the bound locale and slug and the previous state.
// Nothing entered is logged, and the address after a submission carries no personal data.
export async function submitRequest(locale: string, slug: string, previous: RequestEditorState, form: FormData): Promise<RequestEditorState> {
  const incoming = await headers();
  const parsed = readRequestForm(form);
  const now = Date.now();
  const sentKey = text(form, "submissionKey");
  const key = /^[A-Za-z0-9_-]{16,128}$/.test(sentKey) ? sentKey : randomUUID();
  const started = integer(form.get("startedAt"));
  const startedAt = started !== undefined && started <= now ? started : now;
  const notice = isLocale(locale) ? requestNotice(locale) : undefined;
  const failed = (status: RequestFormState["status"], errors: RequestFormState["errors"] = {}): RequestEditorState => ({
    form: { status, values: parsed.values, errors }, key, startedAt,
    notice: notice ? { version: notice.version, consentStatement: notice.consentStatement } : previous.notice });

  if (incoming.get("origin") !== getServerEnvironment().publicOrigin) return failed("unavailable");
  if (!isLocale(locale) || !notice || !slug || slug.length > 200) return failed("unavailable");
  const path = requestPath(locale, slug);
  // A bot that fills the hidden field sees the normal result, and the API is never called.
  if (text(form, honeypotField)) redirect(`${path}?sent=1`);
  if (now - startedAt < minimumFillTime) return failed("tooFast");
  // Consent counts only for the text that was shown. The new text is returned with the box cleared.
  if (text(form, "noticeVersion") !== notice.version) {
    parsed.values.consent = false;
    parsed.errors.consent = "consentRequired";
  }
  if (Object.keys(parsed.errors).length) return failed("invalid", parsed.errors);

  const result = await submitAppointmentRequest(slug, { ...parsed.draft, consentNoticeVersion: notice.version,
    // The API has no Albanian emails; the owner chose Macedonian (WEB-M2-001 decision 6).
    locale: locale === "sq" ? "mk" : locale }, key, visitorAddress(incoming));
  switch (result.state) {
    case "accepted": redirect(`${path}?sent=1`);
    // The form page reads the profile again and shows not-found.
    case "missing": redirect(path);
    case "invalid": return failed("invalid", apiErrors(result.problems, parsed.slotOf));
    // An earlier attempt with other details was accepted. The changed request needs its own key.
    case "keyReused": return { ...failed("invalid"), key: randomUUID() };
    // The key is kept, so a retry after an unclear failure cannot create a second request.
    default: return failed(result.state);
  }
}
