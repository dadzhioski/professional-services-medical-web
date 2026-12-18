import "server-only";
import { isIP } from "node:net";
import { Configuration, PublicApi, ResponseError, type SubmitAppointmentRequest } from "@dadzhioski/professional-services-api-client";
import { getServerEnvironment } from "@/lib/config/server";

export type SubmissionProblem = { field: string; code: string };
export type SubmissionResult = { state: "accepted" | "missing" | "keyReused" | "limited" | "unavailable" } |
  { state: "invalid"; problems: SubmissionProblem[] };

// Caddy replaces X-Forwarded-For with the one address it saw (WEB-ADR-0007). Anything else, such as a list, is dropped.
export function visitorAddress(incoming: Headers): string | undefined {
  const value = incoming.get("x-forwarded-for");
  return value && isIP(value) && !value.includes("%") ? value : undefined;
}

// Anonymous write: only the named headers leave the web, never a cookie. Ends inside Caddy's 10 s limit for web pages.
function submissionConfiguration(address: string | undefined) {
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
async function problems(response: Response): Promise<SubmissionProblem[]> {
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
    const { raw } = await new PublicApi(submissionConfiguration(address))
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
