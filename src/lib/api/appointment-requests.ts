import "server-only";
import { isIP } from "node:net";
import { cache } from "react";
import { Configuration, PublicApi, ResponseError, type SubmitAppointmentRequest, type VisitorRequestResponse } from "@dadzhioski/professional-services-api-client";
import { getServerEnvironment } from "@/lib/config/server";
import { text } from "./public-profile";

export type SubmissionProblem = { field: string; code: string };
export type SubmissionResult = { state: "accepted" | "missing" | "keyReused" | "limited" | "unavailable" } |
  { state: "invalid"; problems: SubmissionProblem[] };

// Caddy replaces X-Forwarded-For with the one address it saw (WEB-ADR-0007). Anything else, such as a list, is dropped.
export function visitorAddress(incoming: Headers): string | undefined {
  const value = incoming.get("x-forwarded-for");
  return value && isIP(value) && !value.includes("%") ? value : undefined;
}

// Anonymous visitor calls: only the named headers leave the web, never a cookie. Ends inside Caddy's 10 s limit for web pages.
function visitorConfiguration(address: string | undefined) {
  return new Configuration({
    basePath: getServerEnvironment().apiInternalUrl,
    fetchApi: async (url, init) => {
      const generated = new Headers(init?.headers);
      const headers = new Headers();
      for (const name of ["Content-Type", "Idempotency-Key"]) {
        const value = generated.get(name);
        if (value) headers.set(name, value);
      }
      if (address) headers.set("X-Visitor-IP", address);
      const response = await fetch(url, { ...init, headers, cache: "no-store", credentials: "omit", redirect: "error",
        signal: AbortSignal.timeout(4_000) });
      if (response.headers.getSetCookie().length) throw new Error("Unexpected cookie");
      return response;
    },
  });
}

// The generated problem type drops `errors`, so it is read from the response and shape-checked here.
export async function problems(response: Response): Promise<SubmissionProblem[]> {
  try {
    const body: unknown = await response.json();
    const errors = body && typeof body === "object" && "errors" in body ? body.errors : undefined;
    return Array.isArray(errors) ? errors.filter((item): item is SubmissionProblem =>
      !!item && typeof item.field === "string" && typeof item.code === "string") : [];
  } catch { return []; }
}

export async function submitAppointmentRequest(slug: string, request: SubmitAppointmentRequest, idempotencyKey: string,
  address: string | undefined): Promise<SubmissionResult> {
  try {
    const { raw } = await new PublicApi(visitorConfiguration(address))
      .submitAppointmentRequestRaw({ slug, submitAppointmentRequest: request, idempotencyKey });
    return { state: raw.status === 202 ? "accepted" : "unavailable" };
  } catch (error) {
    if (!(error instanceof ResponseError)) return { state: "unavailable" };
    switch (error.response.status) {
      case 400: return { state: "invalid", problems: await problems(error.response) };
      case 404: return { state: "missing" };
      case 422: return { state: "keyReused" };
      case 429: return { state: "limited" };
      default: return { state: "unavailable" };
    }
  }
}

type LinkFailure = "invalid" | "limited" | "unavailable";
export type VerificationResult = "confirmed" | LinkFailure;
export type ViewResult = { state: "ready"; request: VisitorRequestResponse } | { state: LinkFailure };
export type CancellationResult = "cancelled" | "changed" | LinkFailure;

// The API issues 32 random bytes as base64url. Anything else gets the answer of an unknown token without a call.
export const isLinkToken = (token: string) => /^[A-Za-z0-9_-]{43}$/.test(token);

function linkFailure(error: unknown): LinkFailure {
  const status = error instanceof ResponseError ? error.response.status : undefined;
  return status === 404 ? "invalid" : status === 429 ? "limited" : "unavailable";
}

// The token is a credential: it travels only in the bodies of these calls.
export async function verifyAppointmentRequest(token: string, address: string | undefined): Promise<VerificationResult> {
  if (!isLinkToken(token)) return "invalid";
  try {
    const { raw } = await new PublicApi(visitorConfiguration(address)).verifyAppointmentRequestRaw({ verifyAppointmentRequest: { token } });
    return raw.status === 204 ? "confirmed" : "unavailable";
  } catch (error) { return linkFailure(error); }
}

export const localTime = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value);
export const optionalTime = (value: unknown) => value === undefined || value === null || localTime(value);

// A state this version does not know is kept; the page then says that it cannot be shown.
function valid(request: VisitorRequestResponse | undefined): request is VisitorRequestResponse {
  return !!request && text(request.state) && text(request.doctorName) && text(request.serviceName) && text(request.locationAddress) &&
    text(request.timeZone) && Number.isSafeInteger(request.version) && request.version >= 0 &&
    Array.isArray(request.allowedActions) && optionalTime(request.appointmentTime) && optionalTime(request.proposedTime) &&
    (request.state !== "CONFIRMED" || localTime(request.appointmentTime)) && (request.state !== "PROPOSED" || localTime(request.proposedTime)) &&
    request.preferences.every(item => item.date instanceof Date && !isNaN(item.date.getTime()) && text(item.period));
}

// Every view counts against the API's rate limit. React's cache lets the title and the page of one request share it.
export const viewAppointmentRequest = cache(async (token: string, address: string | undefined): Promise<ViewResult> => {
  if (!isLinkToken(token)) return { state: "invalid" };
  try {
    const request = await new PublicApi(visitorConfiguration(address)).viewVisitorAppointmentRequest({ viewVisitorRequest: { token } });
    return valid(request) ? { state: "ready", request } : { state: "unavailable" };
  } catch (error) { return { state: linkFailure(error) }; }
});

// Repeating a cancellation is harmless: the API returns the cancelled request again.
export async function cancelAppointmentRequest(token: string, version: number, address: string | undefined): Promise<CancellationResult> {
  if (!isLinkToken(token)) return "invalid";
  try {
    const request = await new PublicApi(visitorConfiguration(address)).cancelVisitorAppointmentRequest({ visitorActionRequest: { token, version } });
    return request?.state === "CANCELLED" ? "cancelled" : "unavailable";
  } catch (error) {
    // Stale version, already closed or appointment passed: the page reads the request again and shows what is true now.
    return error instanceof ResponseError && error.response.status === 409 ? "changed" : linkFailure(error);
  }
}

export type ProposalAnswer = "accept" | "decline";
export type ProposalResult = "accepted" | "declined" | "changed" | LinkFailure;

// Repeating an answer is harmless: the API returns the answered request again.
export async function answerProposal(token: string, version: number, answer: ProposalAnswer, address: string | undefined): Promise<ProposalResult> {
  if (!isLinkToken(token)) return "invalid";
  const api = new PublicApi(visitorConfiguration(address));
  const visitorActionRequest = { token, version };
  try {
    if (answer === "accept") {
      const request = await api.acceptAppointmentProposal({ visitorActionRequest });
      return request?.state === "CONFIRMED" ? "accepted" : "unavailable";
    }
    const request = await api.declineAppointmentProposal({ visitorActionRequest });
    return request?.state === "DECLINED_BY_VISITOR" ? "declined" : "unavailable";
  } catch (error) {
    // Stale version, no longer proposed, time passed or doctor unavailable: the page shows the request as it is now.
    return error instanceof ResponseError && error.response.status === 409 ? "changed" : linkFailure(error);
  }
}
