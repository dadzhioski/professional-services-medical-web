import { afterEach, expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { localeCodes } from "@/lib/i18n";
import { requestNotice, type OwnerNotice } from "./notice";

const text = (name: string) => ({ consentStatement: `consent ${name}`, paragraphs: [`notice ${name}`], retentionText: `retention ${name}` });
afterEach(() => vi.unstubAllEnvs());
const owner: OwnerNotice = { id: "2027-01-01", texts: { mk: text("mk"), en: text("en"), bg: text("bg"), sq: text("sq") } };

test.each(localeCodes)("%s: plain HTTP, which is loopback only, gets marked synthetic copy", locale => {
  const notice = requestNotice(locale)!;
  expect(notice.version).toBe(`synthetic-${locale}`);
  for (const copy of [notice.consentStatement, notice.retentionText, ...notice.paragraphs]) expect(copy).toContain("SYNTHETIC TEST COPY");
});
test("an HTTPS host has no notice until the owner supplies one", () => {
  vi.stubEnv("PUBLIC_ORIGIN", "https://medical.example.test");
  for (const locale of localeCodes) expect(requestNotice(locale)).toBeUndefined();
});
test.each(localeCodes)("%s: an HTTPS host that sets REQUEST_NOTICE=synthetic gets the same marked synthetic copy", locale => {
  vi.stubEnv("PUBLIC_ORIGIN", "https://non-prod.example.test");
  vi.stubEnv("REQUEST_NOTICE", "synthetic");
  const notice = requestNotice(locale)!;
  expect(notice.version).toBe(`synthetic-${locale}`);
  for (const copy of [notice.consentStatement, notice.retentionText, ...notice.paragraphs]) expect(copy).toContain("SYNTHETIC TEST COPY");
  expect(notice.paragraphs.join(" ")).toContain("Do not enter real personal data");
});
test("an empty REQUEST_NOTICE keeps an HTTPS host closed", () => {
  vi.stubEnv("PUBLIC_ORIGIN", "https://medical.example.test");
  vi.stubEnv("REQUEST_NOTICE", "");
  expect(requestNotice("mk")).toBeUndefined();
});
test("owner copy replaces the synthetic copy and its version names the language shown", () => {
  vi.stubEnv("REQUEST_NOTICE", "synthetic");
  for (const origin of ["https://medical.example.test", "http://localhost:3000"]) {
    vi.stubEnv("PUBLIC_ORIGIN", origin);
    expect(requestNotice("sq", owner)).toEqual({ ...text("sq"), version: "2027-01-01-sq" });
  }
});
