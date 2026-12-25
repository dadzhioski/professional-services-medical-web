# WEB-M2-004: Let a visitor submit an appointment request from a public profile

- **Status:** IMPLEMENTED LOCALLY (2026-12-18), hidden on production until the owner supplies the legal copy; open on non-production with marked synthetic copy (WEB-M2-012). Human review, live API and non-production checks are open
- **Target repository:** `professional-services-medical-web`
- **Depends on:** WEB-M2-001 (decisions 2, 3, 4, 7, 8, 9); WEB-M2-002; WEB-M2-003 submission capability. Before real use: the owner's legal copy and WEB-M2-010. Before production: WEB-M2-011
- **Related ADRs:** WEB-ADR-0001, [WEB-ADR-0006](../adr/WEB-ADR-0006-milestone-1-experience-and-security-boundaries.md); [WEB-ADR-0007](../adr/WEB-ADR-0007-appointment-request-privacy-and-signed-links.md) (Accepted)
- **Cross-repository dependency:** [API-M2-005](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-005-anonymous-request-submission.md), in client 0.10.0
- **Design reference:** [`docs/design`](../design/README.md), aligned by WEB-M2-009 on 2026-11-16; the request call to action and "not a booking" note were removed from `Main.dc.html` and belong to this task, with the form in `Request.dc.html`.
- **Risk:** High

## Goal

An anonymous visitor opens a published doctor's profile, submits a minimal request with consent and sees a confirmation, without an account and without JavaScript.

## Amendments (2026-12-18)

- **Legal copy (owner, 2026-12-18):** build now, keep it off. The consent statement, notice, version ID and retention period are still missing. `src/features/appointment-request/notice.ts` holds them as one versioned unit for each language, outside the translation dictionaries. Until `ownerNotice` is set there, marked synthetic copy is used where `PUBLIC_ORIGIN` is plain HTTP (loopback only), or where `REQUEST_NOTICE=synthetic`, which the deploy workflow sets for non-production only (WEB-M2-012). Elsewhere on HTTPS the profile link is hidden, and the form and `/[locale]/privacy` return not-found.
- **Privacy page:** `/[locale]/privacy` belongs to this task.
- **Consent version:** `<id>-<locale>`, checked again on submission. If the notice changed since the form was shown, the visitor is asked to consent again.
- **Language:** `sq` pages send `mk` as the request locale.
- **Confirmation:** a successful submission redirects to the form route with `?sent=1`.
- **Idempotency:** each rendered form has a random key, kept across failed attempts. A new key is issued only when the API says the key was used with other details (`422`).
- **API results:** `400` problems map to fields, `404` leads to not-found, `429` is "limited", everything else is "unavailable".
- **Fill time:** at least three seconds.

## Known limits

- Without JavaScript, when the whole API is down, the form cannot be shown again, so the entered values are lost. They are kept when only the submission fails, and always with JavaScript.
- The public profile does not say which services are offered at which location, so a visitor can choose a pair that the API rejects. The form then explains it at the location field.

## Allowed scope

- Route `src/app/[locale]/doctors/[slug]/request/page.tsx` (path per WEB-M2-001 decision 4) and a Server Action in `src/features/appointment-request/`.
- A server-only anonymous wrapper `src/lib/api/appointment-requests.ts` next to the public wrappers.
- A request link on the public profile page per decision 9; the bare-path redirect in `src/app/(operational)/doctors/[[...path]]/page.tsx` if it needs to cover the new route.
- Typed translation keys in four locales, unit tests, and new routes in `tests/e2e/api-fixture.mjs`.

## Non-goals

- No signed-link pages, provider pages or proposal handling (WEB-M2-005 to 007).
- No patient account, calendar, availability, payment, CAPTCHA, analytics, cookie or third-party script.
- No Caddy, CI or deployment change. If decision 7 needs an edge change, stop and ask; only one task at a time may change Caddy.

## Requirements

1. The form page reads the public profile with the existing anonymous wrapper. A doctor who is not published, or does not accept requests, gets not-found or the agreed safe state; the form never renders for them. Service and location choices come only from the published profile.
2. Submission uses only generated request and response types through the server-only wrapper, with result states such as `accepted | invalid | limited | unavailable`. No visitor cookie is forwarded, nothing is cached, and the wrapper refuses `Set-Cookie` like the other public wrappers.
3. The Server Action validates the request Origin against `PUBLIC_ORIGIN`, trims and length-checks input for usability, and requires consent. The API remains the authority; API validation codes map to translated field errors, and unknown codes map to one generic message.
4. The visitor address reaches the API only in the way WEB-M2-001 decision 7 and the accepted ADR describe. No other header is forwarded and no client-supplied forwarding header is trusted.
5. Abuse checks per decision 8 run server-side. A triggered honeypot gets the same confirmation as a real submission and sends nothing to the API.
6. Success renders the confirmation panel with no personal data in the URL, and a refresh or back navigation cannot resubmit. Rate-limited, invalid and unavailable outcomes render translated states and keep entered values where safe.
7. The form page is `noindex, follow` with a canonical to the profile, and is `no-store`. The profile page's own metadata and structured data are unchanged apart from the new link.
8. Nothing entered by the visitor is logged by the web. Raw API errors and internal URLs are never rendered.
9. Tests:
   - Wrapper: exact request, no cookie, `no-store`, each status mapped, malformed response, timeout, `Set-Cookie` refusal.
   - Action: Origin failure, missing consent, each validation path, honeypot, rate limit, outage, no resubmission.
   - Page SSR in every locale: form, unpublished doctor, each outcome, metadata, axe.
   - Playwright with the fixture: full submission with JavaScript disabled, keyboard only, desktop and Pixel 7, 320 px; no contact data in any URL or in rendered HTML after confirmation beyond what the decisions allow.

## Acceptance criteria

- [x] A visitor reaches the form in one click from a published profile and can submit it without JavaScript.
- [x] Consent is required and the request is refused without it.
- [x] Invalid, rate-limited and unavailable outcomes are safe, translated and accessible.
- [x] No field or copy solicits detailed medical data; no visitor data appears in URLs or web logs.
- [x] Lint, types, unit tests, production build, browser tests and API-client policy pass.
- [ ] Human review of the Origin check, the forwarded-address handling and the environment boundary is recorded.

## Verification

```powershell
$env:API_INTERNAL_URL = 'http://127.0.0.1:9'
$env:PUBLIC_ORIGIN = 'http://localhost:3000'
npm run lint
npm run typecheck
npm test -- --run
npm run build
npm run check:api-client-version
npm run test:policy
npm run e2e
git diff --check
```

**Local:** With a compatible local API and one published synthetic doctor, `npm run dev`, open `/mk/doctors/<slug>`, follow the request link, submit with and without consent, then with JavaScript disabled; stop the API and submit again (expect the unavailable message). **Non-production VPS:** when authorized and the compatible API is deployed, run `Deploy web` with the full SHA, repeat the submission with synthetic contact data and confirm the Caddy access log holds no request data.

## Security and privacy

First collection of visitor personal data in this product. Consent wording, the field set, forwarded-address trust and logging are approval-gated by WEB-M2-001 and WEB-ADR-0007. Use synthetic contact data in every test and check.

## Handoff

Follow AGENTS.md final-response limits and Verify block. Report unexecuted live checks and any contract gap sent to the API owner.
