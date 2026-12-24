import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { addProof, changePublication, changeRequestIntake, createProfile, readProfile, readPublication, removePhoto, removeProof, replacePhoto, saveProfile,
  saveQualifications } from "./profile";
import { sessionConfiguration } from "./session-transport";

const fetchMock = vi.fn<typeof fetch>();
const origin = "http://localhost:3000";
const profile = { profileId: "synthetic-private-profile", organizationId: "synthetic-private-org", slug: "dr-0000abcd",
  displayName: "Synthetic Doctor", biography: "Synthetic biography", publicationState: "DRAFT", version: 3, evidenceMediaIds: [] };
const draft = { displayName: "Synthetic Doctor", biography: "", version: 3 };
const csrf = (token = "synthetic-csrf") => Response.json({ token, headerName: "X-CSRF-TOKEN" });
const problem = (status: number) => new Response(JSON.stringify({ detail: "synthetic-private-error" }),
  { status, headers: { "Content-Type": "application/problem+json" } });
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => vi.unstubAllGlobals());

describe("read profile", () => {
  test("signed-out SSR never calls the API", async () => {
    expect(await readProfile()).toEqual({ state: "signedOut" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  test("uses fixed origin, session-only forwarding and private transport", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(profile));
    expect(await readProfile("synthetic-session")).toEqual({ state: "ready", profile });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:8080/api/v1/profile");
    expect(init).toMatchObject({ method: "GET", cache: "no-store", credentials: "omit", redirect: "error" });
    expect(Array.from(new Headers(init?.headers).entries())).toEqual([["cookie", "platform-session-local=synthetic-session"]]);
  });
  test("accepts an incomplete draft", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ slug: "dr-0000abcd", version: 0 }));
    expect(await readProfile("synthetic-session")).toEqual({ state: "ready", profile: { slug: "dr-0000abcd", version: 0, evidenceMediaIds: [] } });
  });
  test.each([[404, "missing"], [401, "expired"], [403, "forbidden"], [500, "unavailable"], [302, "unavailable"]] as const)(
    "maps HTTP %s safely", async (status, state) => {
      fetchMock.mockResolvedValueOnce(problem(status));
      expect(await readProfile("synthetic-session")).toEqual({ state });
    });
  test.each([null, {}, { ...profile, slug: "" }, { ...profile, version: "3" }, { ...profile, version: 1.5 },
    { ...profile, displayName: 1 }, { ...profile, biography: [] }, { ...profile, publicationState: {} }])(
    "rejects malformed profile %#", async payload => {
      fetchMock.mockResolvedValueOnce(Response.json(payload));
      expect(await readProfile("synthetic-session")).toEqual({ state: "unavailable" });
    });
  test("read-only SSR refuses session changes", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(profile, { headers: { "Set-Cookie": "platform-session-local=rotated; Path=/; HttpOnly; SameSite=Lax" } }));
    expect(await readProfile("synthetic-session")).toEqual({ state: "unavailable" });
  });
});

describe("transport headers", () => {
  const send = async (headers: Record<string, string>, body?: string) => {
    fetchMock.mockResolvedValueOnce(Response.json({}));
    await sessionConfiguration("synthetic-session").fetchApi!("http://localhost:8080/api/v1/profile", { method: "PATCH", headers, body });
    return Object.fromEntries(new Headers(fetchMock.mock.calls[0][1]?.headers));
  };
  test("only a JSON body type and CSRF pass through; other caller headers are dropped", async () => {
    expect(await send({ "Content-Type": "application/json", "X-CSRF-TOKEN": "token", Authorization: "Bearer private",
      Cookie: "other=private", "X-Forwarded-Host": "evil.test" }, "{}"))
      .toEqual({ "content-type": "application/json", cookie: "platform-session-local=synthetic-session", "x-csrf-token": "token" });
  });
  test.each([[{ "Content-Type": "text/html" }, "{}"], [{ "Content-Type": "application/json" }, undefined]] as const)(
    "never forwards other or body-less content types %#", async (headers, body) => {
      expect(await send(headers, body)).toEqual({ cookie: "platform-session-local=synthetic-session" });
    });
});

describe("create profile", () => {
  test.each([null, "", "https://evil.test", "http://localhost:3000.evil.test"])("rejects origin %s before any API call", async value => {
    expect(await createProfile(value, "synthetic-session", vi.fn())).toBe("forbidden");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  test("requires a session", async () => {
    expect(await createProfile(origin, undefined, vi.fn())).toBe("signedOut");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  test("bootstraps CSRF and posts without a body", async () => {
    fetchMock.mockResolvedValueOnce(csrf("fresh-token")).mockResolvedValueOnce(Response.json(profile));
    expect(await createProfile(origin, "synthetic-session", vi.fn())).toBe("ready");
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("http://localhost:8080/api/v1/profile");
    expect(init).toMatchObject({ method: "POST", cache: "no-store", credentials: "omit", redirect: "error" });
    expect(init?.body).toBeUndefined();
    expect(Object.fromEntries(new Headers(init?.headers))).toEqual({
      cookie: "platform-session-local=synthetic-session", "x-csrf-token": "fresh-token" });
  });
  test.each([[401, "expired"], [403, "forbidden"]] as const)("authoritative %s is not retried", async (status, state) => {
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(problem(status));
    expect(await createProfile(origin, "synthetic-session", vi.fn())).toBe(state);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  test("ambiguous failure recovers from a fresh read", async () => {
    fetchMock.mockResolvedValueOnce(csrf()).mockRejectedValueOnce(new Error("synthetic-private-error"))
      .mockResolvedValueOnce(Response.json(profile));
    expect(await createProfile(origin, "synthetic-session", vi.fn())).toBe("ready");
    expect(fetchMock.mock.calls[2][1]).toMatchObject({ method: "GET" });
  });
  test.each([[problem(404), "unavailable"], [problem(500), "unavailable"], [problem(401), "expired"]] as const)(
    "unconfirmed failure is never success %#", async (refresh, state) => {
      fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(problem(503)).mockResolvedValueOnce(refresh);
      expect(await createProfile(origin, "synthetic-session", vi.fn())).toBe(state);
    });
});

describe("save profile", () => {
  test("rejects a foreign origin before any API call", async () => {
    expect(await saveProfile("https://evil.test", "synthetic-session", vi.fn(), draft)).toEqual({ state: "forbidden" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  test("sends both fields and the version with CSRF", async () => {
    fetchMock.mockResolvedValueOnce(csrf("fresh-token")).mockResolvedValueOnce(Response.json({ ...profile, biography: "", version: 4 }));
    expect(await saveProfile(origin, "synthetic-session", vi.fn(), draft))
      .toEqual({ state: "saved", profile: { ...profile, biography: "", version: 4 } });
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("http://localhost:8080/api/v1/profile");
    expect(init).toMatchObject({ method: "PATCH", cache: "no-store", credentials: "omit", redirect: "error" });
    expect(JSON.parse(String(init?.body))).toEqual(draft);
    // The API rejects a JSON body sent without its media type (415).
    expect(Object.fromEntries(new Headers(init?.headers))).toEqual({ "content-type": "application/json",
      cookie: "platform-session-local=synthetic-session", "x-csrf-token": "fresh-token" });
  });
  test.each([[400, { state: "invalid" }], [401, { state: "expired" }], [403, { state: "forbidden" }], [500, { state: "unavailable" }]] as const)(
    "maps HTTP %s without retrying", async (status, expected) => {
      fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(problem(status));
      expect(await saveProfile(origin, "synthetic-session", vi.fn(), draft)).toEqual(expected);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  test("stale edit returns the latest version for review and is never retried", async () => {
    const latest = { ...profile, displayName: "Edited elsewhere", version: 5 };
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(problem(409)).mockResolvedValueOnce(Response.json(latest));
    expect(await saveProfile(origin, "synthetic-session", vi.fn(), draft)).toEqual({ state: "conflict", latest });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2][1]).toMatchObject({ method: "GET" });
  });
  test.each([[problem(503), { state: "conflict" }], [problem(401), { state: "expired" }]] as const)(
    "stale edit with failed refresh stays a conflict or auth failure %#", async (refresh, expected) => {
      fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(problem(409)).mockResolvedValueOnce(refresh);
      expect(await saveProfile(origin, "synthetic-session", vi.fn(), draft)).toEqual(expected);
    });
  test("transport failure or malformed success is never reported as saved", async () => {
    fetchMock.mockResolvedValueOnce(csrf()).mockRejectedValueOnce(new Error("synthetic-private-error"));
    expect(await saveProfile(origin, "synthetic-session", vi.fn(), draft)).toEqual({ state: "unavailable" });
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(Response.json({}));
    expect(await saveProfile(origin, "synthetic-session", vi.fn(), draft)).toEqual({ state: "unavailable" });
  });
  test("parallel users never share session or CSRF state", async () => {
    fetchMock.mockImplementation(async (url, init) => {
      const headers = new Headers(init?.headers);
      const session = headers.get("cookie")!.split("=")[1];
      if (String(url).endsWith("/csrf")) return csrf(`token-${session}`);
      expect(headers.get("X-CSRF-TOKEN")).toBe(`token-${session}`);
      return Response.json({ ...profile, slug: `dr-${session}` });
    });
    const results = await Promise.all(["user-a", "user-b"].map(session => saveProfile(origin, session, vi.fn(), draft)));
    expect(results.map(result => result.state === "saved" && result.profile.slug)).toEqual(["dr-user-a", "dr-user-b"]);
  });
  test("failures are safe and never logged", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      fetchMock.mockRejectedValue(new Error("synthetic-private-error"));
      expect(await readProfile("synthetic-session")).toEqual({ state: "unavailable" });
      expect(await saveProfile(origin, "synthetic-session", vi.fn(), draft)).toEqual({ state: "unavailable" });
      expect(log).not.toHaveBeenCalled();
    } finally { log.mockRestore(); }
  });
});

describe("profile photo", () => {
  const photoId = "0b3f9c2e-6a1d-4c58-9e7f-2d4a8b1c5e60";
  const image = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" });
  const media = () => Response.json({ mediaId: photoId, state: "READY", purpose: "PROFILE_PHOTO", attached: false }, { status: 201 });
  const calls = () => fetchMock.mock.calls.map(([url, init]) => `${init?.method} ${String(url).replace("http://localhost:8080", "")}`);

  test("rejects a foreign origin before any upload", async () => {
    expect(await replacePhoto("https://evil.test", "synthetic-session", vi.fn(), 3, image)).toEqual({ state: "forbidden" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  test("uploads as multipart with the photo purpose, then attaches with the version", async () => {
    fetchMock.mockResolvedValueOnce(csrf("fresh-token")).mockResolvedValueOnce(media())
      .mockResolvedValueOnce(Response.json({ ...profile, photoMediaId: photoId, version: 4 }));
    expect(await replacePhoto(origin, "synthetic-session", vi.fn(), 3, image)).toEqual({ state: "saved" });
    expect(calls()).toEqual(["GET /api/auth/csrf", "POST /api/v1/media?purpose=PROFILE_PHOTO", "PUT /api/v1/profile/photo"]);
    const upload = fetchMock.mock.calls[1][1];
    expect(upload?.body).toBeInstanceOf(FormData);
    expect((upload?.body as FormData).get("file")).toBeInstanceOf(Blob);
    // fetch sets the multipart boundary itself; only the session and CSRF headers are forwarded.
    expect(Object.fromEntries(new Headers(upload?.headers))).toEqual({
      cookie: "platform-session-local=synthetic-session", "x-csrf-token": "fresh-token" });
    expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body))).toEqual({ mediaId: photoId, version: 3 });
  });
  test.each([[413, "tooLarge"], [415, "unsupported"], [422, "invalid"], [400, "invalid"], [429, "busy"]] as const)(
    "upload rejection %s is reported without attaching", async (status, state) => {
      fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(problem(status));
      expect(await replacePhoto(origin, "synthetic-session", vi.fn(), 3, image)).toEqual({ state });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  test.each([[401, "expired"], [403, "forbidden"], [503, "unavailable"]] as const)("upload %s maps safely", async (status, state) => {
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(problem(status));
    expect(await replacePhoto(origin, "synthetic-session", vi.fn(), 3, image)).toEqual({ state });
  });
  test("an interrupted upload is never reported as saved", async () => {
    fetchMock.mockResolvedValueOnce(csrf()).mockRejectedValueOnce(new TypeError("synthetic-private-reset"));
    expect(await replacePhoto(origin, "synthetic-session", vi.fn(), 3, image)).toEqual({ state: "unavailable" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  test("a malformed upload response never reaches attach", async () => {
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(Response.json({ mediaId: "../../profile" }, { status: 201 }));
    expect(await replacePhoto(origin, "synthetic-session", vi.fn(), 3, image)).toEqual({ state: "unavailable" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  test.each([[409, "conflict"], [422, "invalid"], [400, "invalid"], [404, "unavailable"], [503, "unavailable"], [401, "expired"]] as const)(
    "failed attach %s discards the new upload", async (status, state) => {
      fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(media()).mockResolvedValueOnce(problem(status))
        .mockResolvedValueOnce(new Response(null, { status: 204 }));
      expect(await replacePhoto(origin, "synthetic-session", vi.fn(), 3, image)).toEqual({ state });
      expect(calls().at(-1)).toBe(`DELETE /api/v1/media/${photoId}`);
    });
  test("a failed discard does not hide the attach outcome", async () => {
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(media()).mockResolvedValueOnce(problem(409))
      .mockRejectedValueOnce(new Error("synthetic-private-error"));
    expect(await replacePhoto(origin, "synthetic-session", vi.fn(), 3, image)).toEqual({ state: "conflict" });
  });
  test("an attach response without the new photo is not success", async () => {
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(media()).mockResolvedValueOnce(Response.json(profile));
    expect(await replacePhoto(origin, "synthetic-session", vi.fn(), 3, image)).toEqual({ state: "unavailable" });
  });
  test("removal detaches with the version as a query parameter", async () => {
    fetchMock.mockResolvedValueOnce(csrf("fresh-token")).mockResolvedValueOnce(Response.json({ ...profile, version: 4 }));
    expect(await removePhoto(origin, "synthetic-session", vi.fn(), 3)).toEqual({ state: "removed" });
    expect(calls()).toEqual(["GET /api/auth/csrf", "DELETE /api/v1/profile/photo?version=3"]);
    expect(new Headers(fetchMock.mock.calls[1][1]?.headers).get("x-csrf-token")).toBe("fresh-token");
  });
  test.each([[409, "conflict"], [400, "invalid"], [403, "forbidden"], [500, "unavailable"]] as const)(
    "removal %s maps safely", async (status, state) => {
      fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(problem(status));
      expect(await removePhoto(origin, "synthetic-session", vi.fn(), 3)).toEqual({ state });
    });
  test("removal rejects a foreign origin and still-attached results", async () => {
    expect(await removePhoto("https://evil.test", "synthetic-session", vi.fn(), 3)).toEqual({ state: "forbidden" });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(Response.json({ ...profile, photoMediaId: photoId }));
    expect(await removePhoto(origin, "synthetic-session", vi.fn(), 3)).toEqual({ state: "unavailable" });
  });
});

describe("qualifications", () => {
  const texts = { education: "Synthetic University\nMedicine", specialties: "Synthetic cardiology", certificates: "", version: 3 };
  const calls = () => fetchMock.mock.calls.map(([url, init]) => `${init?.method} ${String(url).replace("http://localhost:8080", "")}`);
  test("rejects a foreign origin before any API call", async () => {
    expect(await saveQualifications("https://evil.test", "synthetic-session", vi.fn(), texts)).toEqual({ state: "forbidden" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  test("replaces all three texts at the shown version with CSRF and keeps line breaks", async () => {
    const saved = { ...profile, education: texts.education, specialties: texts.specialties, certificates: null, version: 4 };
    fetchMock.mockResolvedValueOnce(csrf("fresh-token")).mockResolvedValueOnce(Response.json(saved));
    expect(await saveQualifications(origin, "synthetic-session", vi.fn(), texts)).toEqual({ state: "saved", profile: saved });
    expect(calls()).toEqual(["GET /api/auth/csrf", "PUT /api/v1/profile/qualifications"]);
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual(texts);
    expect(new Headers(fetchMock.mock.calls[1][1]?.headers).get("x-csrf-token")).toBe("fresh-token");
  });
  test("a stale save returns the latest texts for review and is never retried", async () => {
    const latest = { ...profile, education: "Edited elsewhere", version: 5 };
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(problem(409)).mockResolvedValueOnce(Response.json(latest));
    expect(await saveQualifications(origin, "synthetic-session", vi.fn(), texts)).toEqual({ state: "conflict", latest });
    expect(calls()).toEqual(["GET /api/auth/csrf", "PUT /api/v1/profile/qualifications", "GET /api/v1/profile"]);
  });
  test.each([[422, "invalid"], [400, "invalid"], [401, "expired"], [403, "forbidden"], [500, "unavailable"]] as const)(
    "HTTP %s maps safely", async (status, state) => {
      fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(problem(status));
      expect(await saveQualifications(origin, "synthetic-session", vi.fn(), texts)).toEqual({ state });
    });
  test("a malformed reply is never reported as saved", async () => {
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(Response.json({ ...profile, education: 7 }));
    expect(await saveQualifications(origin, "synthetic-session", vi.fn(), texts)).toEqual({ state: "unavailable" });
  });
});

describe("profile proofs", () => {
  const proofId = "0b3f9c2e-6a1d-4c58-9e7f-2d4a8b1c5e60";
  const kept = "1c4fad3f-7b2e-4d69-8f80-3e5b9c2d6f71";
  const image = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" });
  const media = () => Response.json({ mediaId: proofId, state: "READY", purpose: "CREDENTIAL_EVIDENCE", attached: false }, { status: 201 });
  const current = (evidenceMediaIds: string[], version = 3) => Response.json({ ...profile, evidenceMediaIds, version });
  const calls = () => fetchMock.mock.calls.map(([url, init]) => `${init?.method} ${String(url).replace("http://localhost:8080", "")}`);
  const sent = (index: number) => JSON.parse(String(fetchMock.mock.calls[index][1]?.body));

  test("rejects a foreign origin before any read or upload", async () => {
    expect(await addProof("https://evil.test", "synthetic-session", vi.fn(), 3, image)).toEqual({ state: "forbidden" });
    expect(await removeProof("https://evil.test", "synthetic-session", vi.fn(), 3, kept)).toEqual({ state: "forbidden" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  test("adding rereads the list at the shown version, uploads as evidence and appends it", async () => {
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(current([kept])).mockResolvedValueOnce(media())
      .mockResolvedValueOnce(current([kept, proofId], 4));
    expect(await addProof(origin, "synthetic-session", vi.fn(), 3, image)).toEqual({ state: "saved" });
    expect(calls()).toEqual(["GET /api/auth/csrf", "GET /api/v1/profile", "POST /api/v1/media?purpose=CREDENTIAL_EVIDENCE",
      "PUT /api/v1/profile/evidence"]);
    expect(sent(3)).toEqual({ mediaIds: [kept, proofId], version: 3 });
  });
  test("a stale version is refused before any upload", async () => {
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(current([kept], 5));
    expect(await addProof(origin, "synthetic-session", vi.fn(), 3, image)).toEqual({ state: "conflict" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  test("a full list is refused before any upload", async () => {
    const five = Array.from({ length: 5 }, (_, index) => `1c4fad3f-7b2e-4d69-8f80-3e5b9c2d6f7${index}`);
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(current(five));
    expect(await addProof(origin, "synthetic-session", vi.fn(), 3, image)).toEqual({ state: "full" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  test.each([[409, "conflict"], [422, "invalid"], [401, "expired"], [503, "unavailable"]] as const)(
    "a failed attach %s discards the new upload", async (status, state) => {
      fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(current([])).mockResolvedValueOnce(media())
        .mockResolvedValueOnce(problem(status)).mockResolvedValueOnce(new Response(null, { status: 204 }));
      expect(await addProof(origin, "synthetic-session", vi.fn(), 3, image)).toEqual({ state });
      expect(calls().at(-1)).toBe(`DELETE /api/v1/media/${proofId}`);
    });
  test("a reply without the new proof is not success", async () => {
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(current([])).mockResolvedValueOnce(media())
      .mockResolvedValueOnce(current([]));
    expect(await addProof(origin, "synthetic-session", vi.fn(), 3, image)).toEqual({ state: "unavailable" });
  });
  test("removing sends the API's list without the chosen proof", async () => {
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(current([kept, proofId])).mockResolvedValueOnce(current([kept], 4));
    expect(await removeProof(origin, "synthetic-session", vi.fn(), 3, proofId)).toEqual({ state: "removed" });
    expect(sent(2)).toEqual({ mediaIds: [kept], version: 3 });
  });
  test("an unknown or malformed proof ID is missing and never sent", async () => {
    expect(await removeProof(origin, "synthetic-session", vi.fn(), 3, "../private")).toEqual({ state: "missing" });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(current([kept]));
    expect(await removeProof(origin, "synthetic-session", vi.fn(), 3, proofId)).toEqual({ state: "missing" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  test("a missing profile is unavailable, not a missing proof", async () => {
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(problem(404));
    expect(await addProof(origin, "synthetic-session", vi.fn(), 3, image)).toEqual({ state: "unavailable" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  test("a profile with malformed proof IDs is unavailable", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ ...profile, evidenceMediaIds: ["https://evil.test/x"] }));
    expect(await readProfile("synthetic-session")).toEqual({ state: "unavailable" });
  });
});

describe("upload time budget", () => {
  const image = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" });
  test("calls are bounded at 5 s, the upload at 25 s and the whole action at 40 s", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    try {
      fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(problem(413));
      expect(await replacePhoto(origin, "synthetic-session", vi.fn(), 3, image)).toEqual({ state: "tooLarge" });
      expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([40_000, 5_000, 25_000]);
      // Every call also listens to the shared budget.
      for (const [, init] of fetchMock.mock.calls) expect(init?.signal).toBeInstanceOf(AbortSignal);
    } finally { timeout.mockRestore(); }
  });
  test("an exhausted budget aborts the remaining calls and is never success", async () => {
    const budget = new AbortController();
    budget.abort(new DOMException("synthetic budget", "TimeoutError"));
    fetchMock.mockImplementation(async (_url, init) => {
      if (init?.signal?.aborted) throw init.signal.reason;
      return Response.json({});
    });
    const configuration = sessionConfiguration("synthetic-session", vi.fn(), budget.signal);
    await expect(configuration.fetchApi!("http://localhost:8080/api/v1/media", { method: "POST" })).rejects.toThrow("synthetic budget");
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(csrf()).mockImplementationOnce(async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    }).mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await replacePhoto(origin, "synthetic-session", vi.fn(), 3, image)).toEqual({ state: "unavailable" });
  });
  test("ordinary mutations keep the 5 s per-call bound without a budget", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    try {
      fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(Response.json({ ...profile, version: 4 }));
      await removePhoto(origin, "synthetic-session", vi.fn(), 3);
      expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([5_000, 5_000]);
    } finally { timeout.mockRestore(); }
  });
});

describe("request intake", () => {
  test.each([[true, "accepting"], [false, "notAccepting"]] as const)("sends %s with the version the owner saw", async (accept, state) => {
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(Response.json({ ...profile, acceptingRequests: accept, version: 4 }));
    expect(await changeRequestIntake(origin, "synthetic-session", vi.fn(), accept, 3)).toEqual({ state });
    const [url, init] = fetchMock.mock.calls[1];
    expect(`${init?.method} ${url}`).toBe("PUT http://localhost:8080/api/v1/profile/request-intake");
    expect(JSON.parse(String(init?.body))).toEqual({ acceptingRequests: accept, version: 3 });
    expect(new Headers(init?.headers).get("X-CSRF-TOKEN")).toBe("synthetic-csrf");
  });
  test.each([[400, "invalid"], [409, "conflict"], [404, "missing"], [401, "expired"], [403, "forbidden"], [500, "unavailable"]] as const)(
    "maps HTTP %s without retrying", async (status, state) => {
      fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(problem(status));
      expect(await changeRequestIntake(origin, "synthetic-session", vi.fn(), true, 3)).toEqual({ state });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  test.each([{}, profile, { ...profile, acceptingRequests: false }, { ...profile, acceptingRequests: "true" }])(
    "never reports success for a response that does not confirm the choice %#", async payload => {
      fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(Response.json(payload));
      expect(await changeRequestIntake(origin, "synthetic-session", vi.fn(), true, 3)).toEqual({ state: "unavailable" });
    });
  test("rejects a foreign origin before any API call", async () => {
    expect(await changeRequestIntake("https://evil.test", "synthetic-session", vi.fn(), true, 3)).toEqual({ state: "forbidden" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  test("a malformed stored choice makes the profile unavailable", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ ...profile, acceptingRequests: "true" }));
    expect(await readProfile("synthetic-session")).toEqual({ state: "unavailable" });
  });
});

describe("publication", () => {
  const publication = { approved: true, suspended: false, missing: [], publicationState: "DRAFT", version: 3 };
  test("reads the API-reported eligibility and missing parts", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ ...publication, approved: false, missing: ["SERVICE", "FUTURE_PART"] }));
    expect(await readPublication("synthetic-session")).toEqual({ state: "ready",
      publication: { ...publication, approved: false, missing: ["SERVICE", "FUTURE_PART"] } });
    expect(fetchMock.mock.calls[0][0]).toBe("http://localhost:8080/api/v1/profile/publication");
  });
  test.each([{}, { ...publication, version: "3" }, { ...publication, missing: "SERVICE" }, { ...publication, publicationState: "LIVE" },
    { ...publication, approved: "yes" }])("rejects malformed publication %#", async payload => {
    fetchMock.mockResolvedValueOnce(Response.json(payload));
    expect(await readPublication("synthetic-session")).toEqual({ state: "unavailable" });
  });
  test.each([[404, "missing"], [401, "expired"], [403, "forbidden"]] as const)("maps read HTTP %s", async (status, state) => {
    fetchMock.mockResolvedValueOnce(problem(status));
    expect(await readPublication("synthetic-session")).toEqual({ state });
  });
  test("publishes and unpublishes at the version the owner saw", async () => {
    fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(Response.json({ ...profile, publicationState: "PUBLISHED" }))
      .mockResolvedValueOnce(csrf()).mockResolvedValueOnce(Response.json({ ...profile, publicationState: "UNPUBLISHED" }));
    expect(await changePublication(origin, "synthetic-session", vi.fn(), true, 3)).toEqual({ state: "published" });
    expect(await changePublication(origin, "synthetic-session", vi.fn(), false, 4)).toEqual({ state: "unpublished" });
    const [publishUrl, publishInit] = fetchMock.mock.calls[1];
    expect(`${publishInit?.method} ${publishUrl}`).toBe("POST http://localhost:8080/api/v1/profile/publication");
    expect(JSON.parse(String(publishInit?.body))).toEqual({ version: 3 });
    const [unpublishUrl, unpublishInit] = fetchMock.mock.calls[3];
    expect(`${unpublishInit?.method} ${unpublishUrl}`).toBe("DELETE http://localhost:8080/api/v1/profile/publication?version=4");
  });
  test.each([[409, "conflict"], [422, "incomplete"], [404, "missing"], [401, "expired"], [403, "forbidden"], [500, "unavailable"]] as const)(
    "maps publish HTTP %s without retrying", async (status, state) => {
      fetchMock.mockResolvedValueOnce(csrf()).mockResolvedValueOnce(problem(status));
      expect(await changePublication(origin, "synthetic-session", vi.fn(), true, 3)).toEqual({ state });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  test("rejects a foreign origin before any API call", async () => {
    expect(await changePublication("https://evil.test", "synthetic-session", vi.fn(), true, 3)).toEqual({ state: "forbidden" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
