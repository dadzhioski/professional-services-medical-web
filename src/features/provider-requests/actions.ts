"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formVersion } from "@/features/media/form";
import { checklistPath } from "@/features/provider-onboarding/workspace";
import { text } from "@/features/provider-records/form";
import { actionSession } from "@/features/provider-records/session";
import { isUuid } from "@/lib/api/media";
import { cancelRequest, confirmRequest, declineRequest, proposeTime, type DecisionResult } from "@/lib/api/provider-requests";
import { isLocale, type Locale } from "@/lib/i18n";
import { decidedOutcome, isDeclineCode, timeError } from "./labels";
import { inboxPath, requestPagePath } from "./query";
import { localDateTime, type TimeFormState } from "./time-fields";

// Every outcome reloads the server-rendered request, so the doctor always sees what the API now holds: a lost answer,
// a decision made in another tab or a stale version is never resubmitted. Visitor data never enters the address.
function reload(locale: Locale, requestId: string, outcome: string): never {
  revalidatePath(requestPagePath(locale, requestId));
  revalidatePath(inboxPath(locale));
  revalidatePath(checklistPath(locale));
  return redirect(`${requestPagePath(locale, requestId)}?outcome=${outcome}#outcome`);
}
const outcome = (result: DecisionResult, decision: keyof typeof decidedOutcome) =>
  result.state === "decided" ? decidedOutcome[decision] : result.state;

// Confirm and propose. The locale, request and decision are bound by the page but return from the browser, so all are
// checked again; the API alone decides whether the doctor may act on this request.
export async function decideTime(locale: string, requestId: string, decision: string, previous: TimeFormState,
  form: FormData): Promise<TimeFormState> {
  if (!isLocale(locale) || !isUuid(requestId) || (decision !== "confirm" && decision !== "propose")) return previous;
  const values = { date: text(form, "date").trim(), time: text(form, "time").trim() };
  // Once shown, the checkbox stays until the decision is made.
  const outside = decision === "confirm" && (previous.outside || form.get("outsidePreferences") !== null);
  const version = formVersion(form);
  if (version === undefined) return reload(locale, requestId, "invalid");
  const time = localDateTime(values);
  if (!time) return { status: "invalid", values, error: "required", outside };
  const { session, origin, apply } = await actionSession();
  const result = decision === "confirm"
    ? await confirmRequest(origin, session, apply, requestId, version, time, form.get("outsidePreferences") === "yes")
    : await proposeTime(origin, session, apply, requestId, version, time);
  if (result.state === "invalid") {
    const error = timeError(result.code);
    return { status: "invalid", values, error, outside: outside || error === "outsidePreferences" };
  }
  return reload(locale, requestId, outcome(result, decision));
}

export async function declineAction(locale: string, requestId: string, form: FormData): Promise<void> {
  if (!isLocale(locale) || !isUuid(requestId)) return;
  const version = formVersion(form);
  if (version === undefined) return reload(locale, requestId, "invalid");
  const code = form.get("code");
  if (!isDeclineCode(code)) redirect(`${requestPagePath(locale, requestId)}?decide=decline&outcome=reasonRequired#decision`);
  const { session, origin, apply } = await actionSession();
  reload(locale, requestId, outcome(await declineRequest(origin, session, apply, requestId, version, code), "decline"));
}

export async function cancelAction(locale: string, requestId: string, form: FormData): Promise<void> {
  if (!isLocale(locale) || !isUuid(requestId)) return;
  const version = formVersion(form);
  if (version === undefined) return reload(locale, requestId, "invalid");
  const { session, origin, apply } = await actionSession();
  reload(locale, requestId, outcome(await cancelRequest(origin, session, apply, requestId, version), "cancel"));
}
