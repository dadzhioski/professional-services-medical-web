# WEB-M2-012: Open the appointment request form on non-production with marked synthetic copy

- **Status:** APPROVED by the owner on 2026-12-25 (the production-exposure boundary and the risks under Security and privacy); IMPLEMENTED LOCALLY 2026-12-25. Non-production deploy check open
- **Target repository:** `professional-services-medical-web`
- **Depends on:** WEB-M2-004 (form, notice gate), WEB-M2-010 (intake setting)
- **Related ADRs:** [WEB-ADR-0007](../adr/WEB-ADR-0007-appointment-request-privacy-and-signed-links.md), WEB-ADR-0004 (edge and deployment ownership)
- **Cross-repository dependency:** None
- **Risk:** Medium (changes what an HTTPS deployment can expose; first visitor-data collection on a hosted host)

## Goal

On the non-production host (`https://non-prod.mojdoktor.info`), a published doctor who accepts requests shows the request link, and the form and `/[locale]/privacy` work with the existing marked synthetic copy. Production behaves exactly as today until the owner supplies the legal copy.

## Background

`requestNotice` in `src/features/appointment-request/notice.ts` returns the owner's notice when `ownerNotice` is set; otherwise synthetic copy only where `PUBLIC_ORIGIN` is plain HTTP (loopback). Every hosted deployment uses HTTPS, so on non-production the profile link is hidden and the form and privacy page return 404 for every doctor, even when the public profile has `acceptsAppointmentRequests: true` and services and locations with IDs (observed 2026-12-25 for `dr-d6aa9410`). That blocks the non-production checks open in WEB-M2-004 to 007 and WEB-M2-010.

## Allowed scope

- `src/features/appointment-request/notice.ts`, the server environment schema and reader (`src/lib/config/schema.ts`, `src/lib/config/server.ts`) and their tests.
- `deployment/compose.yaml`: pass one new optional variable to `web`.
- `.github/workflows/deploy-web.yml`: set that variable for `non-production` only.
- `scripts/production-config.mjs` and its test, `deployment/README.md`, `.env.example`, `.env.production.example`, `docs/backlog/milestone-2.md`, and status lines in WEB-M2-004 that describe the HTTPS gate.

## Non-goals

- No real legal copy, consent wording, retention period or change to `ownerNotice` (owner, WEB-M2-001 decision 3).
- No change to the form, its fields, the submission action, signed links or the inbox.
- No Caddy change and nothing from WEB-M2-011 (visitor address at the edge).
- No API change, client upgrade, or production deployment.

## Requirements

1. A new server-only setting, for example `REQUEST_NOTICE=synthetic`, allows the synthetic copy on an HTTPS origin. Absent or empty means today's behaviour. Any other value fails environment validation without echoing it. It is never a `NEXT_PUBLIC_` variable.
2. Precedence: the owner's notice always wins; then the loopback HTTP rule; then the new setting; otherwise no notice.
3. The deploy workflow sets the variable only when `TARGET_ENVIRONMENT` is `non-production`, derived from the input, not from a repository or environment variable that could be set on production. For `production` it is explicitly empty, and the workflow fails if it would be anything else.
4. `compose.yaml` passes it with an empty default, so older releases and rollback targets keep working.
5. `scripts/production-config.mjs` validation rejects the setting in any configuration validated for production, and a test proves it.
6. The synthetic copy keeps its `SYNTHETIC TEST COPY` marking and its "do not enter real personal data" sentence in every language, and the consent version stays `synthetic-<locale>`, so requests recorded on non-production cannot be mistaken for real consent.
7. With the setting on, the provider publication page no longer says the form is closed to visitors (WEB-M2-010 requirement 5); without it, it still does.
8. Pages that show the synthetic copy carry `noindex` (the request page already does; check `/[locale]/privacy`).

## Acceptance criteria

- [x] Unit tests cover the precedence in requirement 2 and the validation in requirement 1.
- [x] A production-config test fails when the setting reaches a production configuration.
- [ ] Locally with `PUBLIC_ORIGIN=https://…` and the setting on, the profile link, form and privacy page render with synthetic copy; with it off they stay hidden or 404.
- [ ] After an authorized non-production deploy, `/mk/doctors/dr-d6aa9410` shows the request link and `/mk/doctors/dr-d6aa9410/request` returns 200 with synthetic copy; a submission with synthetic contact data succeeds.
- [x] Production configuration is unchanged and the form remains hidden there.
- [ ] Lint, types, unit tests, production build, browser tests, API-client policy and integration checks pass.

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

Non-production: when authorized, run `Deploy web` for `non-production` with the full SHA and repeat the acceptance checks above with synthetic contact data only.

## Security and privacy

This makes visitor contact data collectable on a hosted HTTPS host for the first time, with consent copy that is not legal copy. The owner approved that boundary and the risks below on 2026-12-25. The separate review pass is still required for client/server environment boundaries and production exposure (CLAUDE.md). Risks to name in review: anyone who finds the non-production host can submit real data despite the marking; the non-production API may send real emails to any address entered; all visitors share one rate limit until WEB-M2-011. Use synthetic contact data in every check.

## Handoff

Follow AGENTS.md final-response limits and Verify block.
