import "server-only";
import { AppointmentRequestsApi, ListAppointmentRequestsStateEnum, ResponseError, type AppointmentRequestPage,
  type AppointmentRequestResponse, type AppointmentRequestSummary, type InitOverrideFunction } from "@dadzhioski/professional-services-api-client";
import { localTime, optionalTime, problems } from "./appointment-requests";
import { isUuid } from "./media";
import { text } from "./public-profile";
import { csrfHeader, csrfMutation, failure, sessionConfiguration, type ApplySession, type IdentityState } from "./session-transport";

// The doctor's inbox (API-M2-006). The API derives the organization from the session, so a request of another
// doctor is indistinguishable from one that does not exist.
export type InboxState = (typeof ListAppointmentRequestsStateEnum)[keyof typeof ListAppointmentRequestsStateEnum];
export const inboxStates: readonly InboxState[] = Object.values(ListAppointmentRequestsStateEnum);
export const inboxPageSize = 20;

export type InboxList = { state: "ready"; page: AppointmentRequestPage } | { state: IdentityState };
export type InboxRequest = { state: "ready"; request: AppointmentRequestResponse } | { state: "notFound" } | { state: IdentityState };
export type WaitingCount = { state: "ready"; count: number } | { state: IdentityState };
export type DecisionResult = { state: "decided" | "changed" | "proposalLimit" | "appointmentPassed" | "notFound" | IdentityState } |
  { state: "invalid"; code?: string };

const count = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0;
const validDate = (value: unknown) => value instanceof Date && !Number.isNaN(value.getTime());
const optionalText = (value: unknown) => value === undefined || value === null || typeof value === "string";
// Every local time is formatted in this zone, so an unknown one would make the page fail.
function timeZone(value: unknown) {
  if (!text(value)) return false;
  try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; }
}

// A state this version does not know is kept; the page then offers no action for it.
function validSummary(request: AppointmentRequestSummary | null | undefined): request is AppointmentRequestSummary {
  return !!request && isUuid(request.requestId) && text(request.state) && text(request.visitorName) && text(request.serviceName) &&
    text(request.locationAddress) && timeZone(request.timeZone) && count(request.version) && validDate(request.createdAt) &&
    optionalTime(request.appointmentTime) && optionalTime(request.proposedTime) && Array.isArray(request.preferences) &&
    request.preferences.every(item => !!item && validDate(item.date) && text(item.period)) &&
    (request.state !== "CONFIRMED" || localTime(request.appointmentTime)) && (request.state !== "PROPOSED" || localTime(request.proposedTime));
}

function validRequest(request: AppointmentRequestResponse | null | undefined): request is AppointmentRequestResponse {
  return validSummary(request) && text(request.visitorEmail) && optionalText(request.visitorPhone) && text(request.locale) &&
    count(request.remainingProposals) && optionalText(request.declineCode);
}

export async function listRequests(session: string | undefined, state: InboxState | undefined, page: number): Promise<InboxList> {
  if (!session) return { state: "signedOut" };
  try {
    const result = await new AppointmentRequestsApi(sessionConfiguration(session)).listAppointmentRequests({ state, page, size: inboxPageSize });
    // The generated model keeps only the summary fields, so contact data never reaches the list even if the API sent it.
    return result && Array.isArray(result.content) && result.content.every(validSummary) && count(result.page) &&
      count(result.totalElements) && count(result.totalPages) ? { state: "ready", page: result } : { state: "unavailable" };
  } catch (error) { return { state: failure(error, session) }; }
}

// Requests waiting for the doctor's answer, for the workspace page (WEB-M2-001 decision 11).
export async function countWaiting(session: string | undefined): Promise<WaitingCount> {
  if (!session) return { state: "signedOut" };
  try {
    const result = await new AppointmentRequestsApi(sessionConfiguration(session)).listAppointmentRequests({ state: "PENDING", page: 0, size: 1 });
    return result && count(result.totalElements) ? { state: "ready", count: result.totalElements } : { state: "unavailable" };
  } catch (error) { return { state: failure(error, session) }; }
}

export async function readRequest(session: string | undefined, requestId: string): Promise<InboxRequest> {
  if (!session) return { state: "signedOut" };
  if (!isUuid(requestId)) return { state: "notFound" };
  try {
    const request = await new AppointmentRequestsApi(sessionConfiguration(session)).getAppointmentRequest({ requestId });
    return validRequest(request) ? { state: "ready", request } : { state: "unavailable" };
  } catch (error) {
    if (error instanceof ResponseError && [400, 404].includes(error.response.status)) return { state: "notFound" };
    return { state: failure(error, session) };
  }
}

// The generated problem type drops `code`, so it is read from the response.
async function problemCode(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json();
    return body && typeof body === "object" && "code" in body && typeof body.code === "string" ? body.code : undefined;
  } catch { return undefined; }
}

// Each decision carries the version on screen and is never retried: whatever happens, the page reads the request again.
// The budget covers the CSRF bootstrap and the decision, inside Caddy's 10 s limit for web pages.
async function decide(origin: string | null, session: string | undefined, apply: ApplySession, requestId: string,
  call: (api: AppointmentRequestsApi, init: InitOverrideFunction) => Promise<AppointmentRequestResponse>): Promise<DecisionResult> {
  if (!isUuid(requestId)) return { state: "notFound" };
  const result = await csrfMutation(origin, session, apply, async (configuration, token): Promise<DecisionResult> => {
    try {
      return validRequest(await call(new AppointmentRequestsApi(configuration), csrfHeader(token))) ? { state: "decided" } : { state: "unavailable" };
    } catch (error) {
      // Timeouts and 401/403 are mapped by csrfMutation; a 403 here is also a suspended doctor.
      if (!(error instanceof ResponseError)) throw error;
      const status = error.response.status;
      if (status === 404) return { state: "notFound" };
      if (status === 409) {
        const code = await problemCode(error.response);
        return { state: code === "PROPOSAL_LIMIT_REACHED" ? "proposalLimit" : code === "APPOINTMENT_PASSED" ? "appointmentPassed" : "changed" };
      }
      if (status === 422) return { state: "invalid", code: (await problems(error.response))[0]?.code };
      if (status === 400) return { state: "invalid" };
      throw error;
    }
  }, 8_000);
  return result.ok ? result.value : { state: result.state };
}

export type DeclineCode = AppointmentRequestResponse["declineCode"] & string;

export const confirmRequest = (origin: string | null, session: string | undefined, apply: ApplySession, requestId: string,
  version: number, appointmentTime: string, outsidePreferences: boolean) =>
  decide(origin, session, apply, requestId, (api, init) => api.confirmAppointmentRequest(
    { requestId, confirmAppointmentRequest: { version, appointmentTime, outsidePreferences } }, init));

export const proposeTime = (origin: string | null, session: string | undefined, apply: ApplySession, requestId: string,
  version: number, proposedTime: string) =>
  decide(origin, session, apply, requestId, (api, init) => api.proposeAppointmentTime(
    { requestId, proposeAppointmentTimeRequest: { version, proposedTime } }, init));

export const declineRequest = (origin: string | null, session: string | undefined, apply: ApplySession, requestId: string,
  version: number, code: DeclineCode) =>
  decide(origin, session, apply, requestId, (api, init) => api.declineAppointmentRequest(
    { requestId, declineAppointmentRequest: { version, code } }, init));

export const cancelRequest = (origin: string | null, session: string | undefined, apply: ApplySession, requestId: string, version: number) =>
  decide(origin, session, apply, requestId, (api, init) => api.cancelAppointmentRequest(
    { requestId, cancelAppointmentRequest: { version } }, init));
