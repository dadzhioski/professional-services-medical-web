"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { integer } from "@/features/provider-records/form";
import { cancelAppointmentRequest, verifyAppointmentRequest, visitorAddress } from "@/lib/api/appointment-requests";
import { getServerEnvironment } from "@/lib/config/server";
import { defaultLocale, isLocale } from "@/lib/i18n";
import { managePath, verifyPath } from "./links";

// The bound locale and token come from the browser and are untrusted. Neither is ever logged.
// The redirects mean that a refresh shows the outcome and never repeats the action.
export async function confirmEmail(locale: string, token: string): Promise<void> {
  const incoming = await headers();
  const path = verifyPath(isLocale(locale) ? locale : defaultLocale, token);
  if (incoming.get("origin") !== getServerEnvironment().publicOrigin) redirect(`${path}?result=unavailable`);
  redirect(`${path}?result=${await verifyAppointmentRequest(token, visitorAddress(incoming))}`);
}

export async function cancelRequest(locale: string, token: string, form: FormData): Promise<void> {
  const incoming = await headers();
  const path = managePath(isLocale(locale) ? locale : defaultLocale, token);
  if (incoming.get("origin") !== getServerEnvironment().publicOrigin) redirect(`${path}?notice=unavailable`);
  // The version the visitor saw; without it there is nothing to compare, so they are shown the request again.
  const version = integer(form.get("version"));
  const result = version === undefined ? "changed" : await cancelAppointmentRequest(token, version, visitorAddress(incoming));
  // The page itself recognizes an invalid link.
  redirect(result === "invalid" ? path : `${path}?notice=${result}`);
}
