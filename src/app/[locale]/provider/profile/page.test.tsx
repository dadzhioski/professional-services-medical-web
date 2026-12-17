import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
// SiteHeader is async and covered by its own tests; the stub proves each page renders it.
vi.mock("@/components/site-header", () => ({ SiteHeader: ({ current }: { current?: string }) => <header data-current={current ?? "none"} /> }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [{ name: "platform-session-local", value: "synthetic" }] }) }));
vi.mock("@/features/provider-profile/actions", () => ({ createProfileDraft: vi.fn(), saveProfileDraft: vi.fn(), saveProfileSpecialty: vi.fn(),
  saveProfileQualifications: vi.fn() }));
vi.mock("@/features/provider-profile/photo-actions", () => ({ changeProfilePhoto: vi.fn(), removeProfilePhoto: vi.fn(),
  addProfileProof: vi.fn(), removeProfileProof: vi.fn() }));
vi.mock("@/lib/api/identity", () => ({ currentAccount: vi.fn(), googleLoginHref: async (locale: string) => `/api/auth/login?returnTo=%2F${locale}%2Fprovider` }));
vi.mock("@/lib/api/organization", () => ({ currentContext: vi.fn() }));
vi.mock("@/lib/api/profile", () => ({ readProfile: vi.fn() }));
vi.mock("@/lib/api/medical", () => ({ readMedical: vi.fn() }));
vi.mock("@/lib/api/reference", () => ({ listSpecialties: vi.fn() }));
import { currentAccount, type IdentityState } from "@/lib/api/identity";
import { currentContext } from "@/lib/api/organization";
import { readProfile } from "@/lib/api/profile";
import { readMedical } from "@/lib/api/medical";
import { listSpecialties } from "@/lib/api/reference";
import { localeCodes, translator } from "@/lib/i18n";
import Page, { generateMetadata } from "./page";

const authenticated = { state: "authenticated", account: {
  accountId: "synthetic-private-id", emailVerified: true, sessionExpiresAt: new Date("2099-01-01") } } as const;
const ready = { state: "ready", context: { organizationId: "synthetic-private-org", approvalState: "PENDING", approvalRevision: 1, suspended: false } } as const;
const profile = { profileId: "synthetic-private-profile", organizationId: "synthetic-private-org", slug: "dr-0000abcd",
  displayName: "Synthetic Doctor", biography: '<script>alert("synthetic")</script>', publicationState: "DRAFT", version: 2 };
const render = async (locale = "en", notice?: string, photo?: string, proof?: string) =>
  renderToStaticMarkup(await Page({ params: Promise.resolve({ locale }), searchParams: Promise.resolve({ notice, photo, proof }) }));
const privateValues = /synthetic-private|synthetic-session|localhost:8080|@/;
const specialties = [{ id: "spec-1", code: "cardiology", labels: { mk: "Кардиологија", en: "Cardiology", bg: "Кардиология" } },
  { id: "spec-2", code: "dermatology", labels: { en: "Dermatology" } }];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(readMedical).mockResolvedValue({ state: "missing" });
  vi.mocked(listSpecialties).mockResolvedValue({ state: "ready", records: specialties });
});
for (const locale of localeCodes) {
  test(`${locale} renders the private editor, read-only slug and noindex metadata server-side`, async () => {
    const t = translator(locale);
    vi.mocked(currentAccount).mockResolvedValue(authenticated);
    vi.mocked(currentContext).mockResolvedValue(ready);
    vi.mocked(readProfile).mockResolvedValue({ state: "ready", profile });
    const html = await render(locale);
    expect(html).toContain(t("profileEditor.heading"));
    expect(html).toMatch(new RegExp(`<label[^>]*for="profile-displayName"[^>]*>${t("profileEditor.displayName")}</label>`));
    expect(html).toContain('value="Synthetic Doctor"');
    expect(html).toContain("<code>dr-0000abcd</code>");
    expect(html).not.toMatch(/name="slug"/);
    expect(html).toContain(t("profileEditor.publication.draft"));
    expect(html).toContain(t("profileEditor.contactNote"));
    expect(html).toContain(t("profileEditor.previewHeading"));
    expect(html).toContain('aria-current="page"');
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>alert");
    expect(html.replace(/https?:\/\/[^"]*|\/api\/auth\/login[^"]*/g, "")).not.toMatch(privateValues);
    expect(await generateMetadata({ params: Promise.resolve({ locale }) }))
      .toMatchObject({ title: t("profileEditor.heading"), robots: { index: false, follow: false } });
  });
}
test("an incomplete draft renders with safe placeholders", async () => {
  vi.mocked(currentAccount).mockResolvedValue(authenticated);
  vi.mocked(currentContext).mockResolvedValue(ready);
  vi.mocked(readProfile).mockResolvedValue({ state: "ready", profile: { slug: "dr-0000abcd", version: 0, publicationState: "OTHER" } });
  const html = await render();
  expect(html).toContain(translator("en")("profileEditor.unnamed"));
  expect(html).toContain(translator("en")("profileEditor.publication.unknown"));
});
test("a missing draft offers creation and a failed attempt shows a safe notice", async () => {
  vi.mocked(currentAccount).mockResolvedValue(authenticated);
  vi.mocked(currentContext).mockResolvedValue(ready);
  vi.mocked(readProfile).mockResolvedValue({ state: "missing" });
  const html = await render("en", "unavailable");
  expect(html).toContain(translator("en")("profileEditor.create"));
  expect(html).toContain(translator("en")("account.unavailable"));
  expect(html).not.toMatch(/<input|<textarea/);
});
test("an existing draft ignores stale failure notices", async () => {
  vi.mocked(currentAccount).mockResolvedValue(authenticated);
  vi.mocked(currentContext).mockResolvedValue(ready);
  vi.mocked(readProfile).mockResolvedValue({ state: "ready", profile });
  expect(await render("en", "unavailable")).not.toContain(translator("en")("account.unavailable"));
});
test("no workspace links to onboarding without calling the profile API", async () => {
  vi.mocked(currentAccount).mockResolvedValue(authenticated);
  vi.mocked(currentContext).mockResolvedValue({ state: "notOnboarded" });
  const html = await render();
  expect(html).toContain('href="/en/provider/onboarding"');
  expect(readProfile).not.toHaveBeenCalled();
});
test("a suspended workspace is shown while the API stays authoritative", async () => {
  vi.mocked(currentAccount).mockResolvedValue(authenticated);
  vi.mocked(currentContext).mockResolvedValue({ state: "ready", context: { ...ready.context, suspended: true } });
  vi.mocked(readProfile).mockResolvedValue({ state: "ready", profile });
  expect(await render()).toContain(translator("en")("workspace.suspended"));
});
test.each<IdentityState>(["expired", "forbidden", "unavailable"])("profile %s hides the editor", async state => {
  vi.mocked(currentAccount).mockResolvedValue(authenticated);
  vi.mocked(currentContext).mockResolvedValue(ready);
  vi.mocked(readProfile).mockResolvedValue({ state });
  const html = await render();
  expect(html).toContain(translator("en")(`account.${state}`));
  expect(html).not.toMatch(/<textarea|profileEditor/);
});
test.each<IdentityState>(["signedOut", "expired", "forbidden", "unavailable"])("unauthenticated %s gets login navigation only", async state => {
  vi.mocked(currentAccount).mockResolvedValue({ state });
  const html = await render("en", "raw-private-error");
  expect(html).toContain(translator("en")(state === "signedOut" ? "account.welcome" : `account.${state}`));
  expect(html).toContain("/api/auth/login?returnTo=%2Fen%2Fprovider");
  expect(html).not.toContain("raw-private-error");
  expect(currentContext).not.toHaveBeenCalled();
  expect(readProfile).not.toHaveBeenCalled();
});
test("renders the site header before main", async () => {
  vi.mocked(currentAccount).mockResolvedValue({ state: "signedOut" });
  expect(await render()).toMatch(/<header[^>]*>.*<\/header><main id="main-content"/);
});
for (const locale of localeCodes) {
  test(`${locale} renders the specialty choice by stable ID with contract labels`, async () => {
    const t = translator(locale);
    vi.mocked(currentAccount).mockResolvedValue(authenticated);
    vi.mocked(currentContext).mockResolvedValue(ready);
    vi.mocked(readProfile).mockResolvedValue({ state: "ready", profile });
    vi.mocked(readMedical).mockResolvedValue({ state: "ready", medical: { specialtyId: "spec-1", licenseNumber: "SYN-PRIVATE-LICENCE", version: 2 } });
    const html = await render(locale);
    expect(html).toContain(t("specialtyEditor.heading"));
    expect(html).toMatch(/<option value="spec-1" selected="">/);
    expect(html).toContain(`>${({ mk: "Кардиологија", en: "Cardiology", bg: "Кардиология", sq: "cardiology" })[locale]}</option>`);
    if (locale === "sq") expect(html).not.toContain("Cardiology");
    expect(html).not.toContain("SYN-PRIVATE-LICENCE");
    expect(html).toContain('name="version" value="2"');
  });
}
test("a retired specialty stays selected and is not silently replaced", async () => {
  vi.mocked(currentAccount).mockResolvedValue(authenticated);
  vi.mocked(currentContext).mockResolvedValue(ready);
  vi.mocked(readProfile).mockResolvedValue({ state: "ready", profile });
  vi.mocked(readMedical).mockResolvedValue({ state: "ready", medical: { specialtyId: "spec-retired", version: 2 } });
  const html = await render();
  expect(html).toContain(`<option value="spec-retired" selected="">${translator("en")("specialtyEditor.retired")}</option>`);
});
test("a missing medical extension offers the choice without a version", async () => {
  vi.mocked(currentAccount).mockResolvedValue(authenticated);
  vi.mocked(currentContext).mockResolvedValue(ready);
  vi.mocked(readProfile).mockResolvedValue({ state: "ready", profile });
  const html = await render();
  const section = html.slice(html.indexOf('aria-labelledby="specialty-heading"'));
  const form = section.slice(0, section.indexOf("</form>"));
  expect(form).toContain('name="specialtyId"');
  expect(form).not.toContain('name="version"');
});
test.each([[{ state: "unavailable" as const }, { state: "ready" as const, records: [] }], [{ state: "missing" as const }, { state: "unavailable" as const }]])(
  "specialty failures hide the editor with a safe notice %#", async (medical, list) => {
    vi.mocked(currentAccount).mockResolvedValue(authenticated);
    vi.mocked(currentContext).mockResolvedValue(ready);
    vi.mocked(readProfile).mockResolvedValue({ state: "ready", profile });
    vi.mocked(readMedical).mockResolvedValue(medical);
    vi.mocked(listSpecialties).mockResolvedValue(list);
    const html = await render();
    expect(html).not.toContain('name="specialtyId"');
    expect(html).toContain(translator("en")("account.unavailable"));
  });
const photoId = "0b3f9c2e-6a1d-4c58-9e7f-2d4a8b1c5e60";
test("a current photo is shown from the same-origin owner route with replace and remove controls", async () => {
  const t = translator("en");
  vi.mocked(currentAccount).mockResolvedValue(authenticated);
  vi.mocked(currentContext).mockResolvedValue(ready);
  vi.mocked(readProfile).mockResolvedValue({ state: "ready", profile: { ...profile, photoMediaId: photoId } });
  const html = await render("en", undefined, "saved");
  expect(html.match(new RegExp(`<img src="/api/v1/media/${photoId}/content"`, "g"))).toHaveLength(2);
  expect(html).toContain(`alt="${t("photo.current")}"`);
  expect(html).toContain('referrerPolicy="no-referrer"');
  expect(html).not.toMatch(/_next\/image|srcSet|blob:/);
  expect(html).toContain(t("photo.replace"));
  expect(html).toContain(t("photo.remove"));
  expect(html).toMatch(new RegExp(`role="status"[^>]*>${t("photo.saved")} <a href="/en/provider/onboarding"[^>]*>${t("onboarding.backToChecklist")}</a>`));
  expect(html).toMatch(/<input[^>]*type="file"[^>]*accept="image\/jpeg,image\/png"[^>]*required/);
  // Both photo forms carry the current profile version.
  const photoSection = html.slice(html.indexOf('id="photo"'), html.indexOf("</section>", html.indexOf('id="photo"')));
  expect(photoSection.match(/<input type="hidden" name="version" value="2"/g)).toHaveLength(2);
});
test.each(["https://evil.test/x.png", "../../private", "javascript:alert(1)"])("an unsafe photo ID %s is never rendered", async photoMediaId => {
  vi.mocked(currentAccount).mockResolvedValue(authenticated);
  vi.mocked(currentContext).mockResolvedValue(ready);
  vi.mocked(readProfile).mockResolvedValue({ state: "ready", profile: { ...profile, photoMediaId } });
  const html = await render();
  expect(html).not.toContain("<img");
  expect(html).not.toContain(photoMediaId);
  expect(html).toContain(translator("en")("photo.none"));
  expect(html).toContain(translator("en")("photo.upload"));
  expect(html).not.toContain(translator("en")("photo.remove"));
});
test("photo failures are announced and unknown outcomes ignored", async () => {
  vi.mocked(currentAccount).mockResolvedValue(authenticated);
  vi.mocked(currentContext).mockResolvedValue(ready);
  vi.mocked(readProfile).mockResolvedValue({ state: "ready", profile });
  expect(await render("en", undefined, "tooLarge")).toMatch(new RegExp(`role="alert"[^>]*>${translator("en")("media.tooLarge")}`));
  const html = await render("en", undefined, "<b>raw-private-error</b>");
  expect(html).not.toContain("raw-private-error");
});

const proofId = "4d2c8e1a-9b3f-4a6e-8c7d-5f1e2a3b4c5d";
const signedInWith = (extra: object, context: { state: "ready"; context: Omit<typeof ready.context, "approvalState"> & { approvalState: string } } = ready) => {
  vi.mocked(currentAccount).mockResolvedValue(authenticated);
  vi.mocked(currentContext).mockResolvedValue(context);
  vi.mocked(readProfile).mockResolvedValue({ state: "ready", profile: { ...profile, ...extra } });
};
for (const locale of localeCodes) {
  test(`${locale} renders three plain-text qualification fields without date inputs and an optional private proof section`, async () => {
    const t = translator(locale);
    signedInWith({ education: "Synthetic University\n<b>Medicine</b>", specialties: "Synthetic cardiology", certificates: null });
    const html = await render(locale);
    expect(html).toContain('id="qualifications"');
    expect(html).toContain(t("qualifications.heading"));
    for (const name of ["education", "specialties", "certificates"] as const) {
      expect(html).toMatch(new RegExp(`<label[^>]*for="qualifications-${name}"[^>]*>${t(`qualifications.${name}`)}</label>`));
      expect(html).toMatch(new RegExp(`<textarea[^>]*name="${name}"[^>]*maxLength="4000"`));
      expect(html).toContain(t(`qualifications.${name}Hint`));
    }
    expect(html).toContain("Synthetic University\n&lt;b&gt;Medicine&lt;/b&gt;</textarea>");
    expect(html).not.toMatch(/type="date"|type="month"|name="issuedOn"|name="expiresOn"/);
    expect(html).toContain(t("proof.heading"));
    expect(html).toContain(t("proof.privacy"));
    expect(html).toContain(t("proof.none"));
    expect(html).toMatch(/<input[^>]*name="proof"[^>]*type="file"|<input[^>]*type="file"[^>]*name="proof"/);
    expect(html).not.toContain(t("qualifications.reviewNote"));
  });
}
test("the private preview shows the saved qualification text", async () => {
  signedInWith({ education: "Synthetic University", specialties: "Synthetic cardiology", certificates: "Synthetic course" });
  const html = await render();
  const t = translator("en");
  const preview = html.slice(html.indexOf('id="profile-preview"'));
  for (const text of ["Synthetic University", "Synthetic cardiology", "Synthetic course", t("profile.education"), t("profile.certificates")]) {
    expect(preview).toContain(text);
  }
});
test("an approved doctor is warned that changing qualifications returns the account to review", async () => {
  signedInWith({}, { ...ready, context: { ...ready.context, approvalState: "APPROVED" } });
  expect(await render()).toContain(translator("en")("qualifications.reviewNote"));
});
test("proof images load from the owner route with labelled remove controls and the shown version", async () => {
  signedInWith({ evidenceMediaIds: [proofId] });
  const t = translator("en");
  const html = await render();
  expect(html).toContain(`src="/api/v1/media/${proofId}/content"`);
  expect(html).toContain(`alt="${t("proof.image")} 1"`);
  expect(html).toContain(`aria-label="${t("proof.remove")}: ${t("proof.image")} 1"`);
  expect(html).toContain(`<input type="hidden" name="mediaId" value="${proofId}"/>`);
  expect(html).toContain('<input type="hidden" name="version" value="2"/>');
  expect(html).not.toContain(t("proof.none"));
});
test("five proofs hide the upload and say the limit is reached", async () => {
  signedInWith({ evidenceMediaIds: Array.from({ length: 5 }, (_, index) => `4d2c8e1a-9b3f-4a6e-8c7d-5f1e2a3b4c5${index}`) });
  const html = await render();
  expect(html).toContain(translator("en")("proof.full"));
  expect(html).not.toContain('name="proof"');
});
test.each([["saved", "status", "proof.saved"], ["full", "alert", "proof.full"], ["conflict", "alert", "proof.conflict"]] as const)(
  "proof outcome %s is announced as %s and unknown outcomes are ignored", async (outcome, role, key) => {
    signedInWith({});
    expect(await render("en", undefined, undefined, outcome)).toMatch(new RegExp(`role="${role}"[^>]*>${translator("en")(key)}`));
    expect(await render("en", undefined, undefined, "raw-private-error")).not.toContain("raw-private-error");
  });
