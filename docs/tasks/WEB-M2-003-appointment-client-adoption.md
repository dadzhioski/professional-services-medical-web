# WEB-M2-003: Adopt a published API client with appointment-request capability

- **Status:** IMPLEMENTED LOCALLY (2026-12-17 with client 0.10.0; amended 2026-12-21 for 0.11.0, which completes the capabilities). Live API and non-production checks not executed
- **Target repository:** `professional-services-medical-web`
- **Depends on:** A published client release from API Milestone 2; explicit owner approval of the exact version; WEB-M1-016 merged or its client upgrade otherwise reconciled
- **Related ADRs:** WEB-ADR-0002, WEB-ADR-0005
- **Cross-repository dependency:** [API-M2-003](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-003-request-intake-settings.md), [API-M2-005](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-005-anonymous-request-submission.md), [API-M2-006](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-006-doctor-request-inbox.md), [API-M2-007](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-007-visitor-signed-link-actions.md), [API-M2-010](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-010-contract-and-release-readiness.md)
- **Risk:** Medium

## Goal

The exact published contract for appointment requests is pinned and its capabilities are recorded before dependent integrations start.

## Context (2026-12-17)

`main` pins 0.9.0 since WEB-M1-016 was merged. Client 0.10.0 is the first release with appointment-request methods.

## Allowed scope

- `package.json` and `package-lock.json` together, adapter and test-fixture adjustments required by changed generated types, and the capability matrix in this file.

## Non-goals

- No feature UI, routes or new API wrappers for appointment requests (WEB-M2-004 to 007).
- No local tarballs, copied generated source or handwritten DTOs. No other dependency change.

## Requirements

1. Follow "Explicit client upgrades" in `README.md`. Verify the version exists in the registry and record its integrity hash and the API release that produced it.
2. Record a capability matrix: API task, generated methods and models, web consumer task. Note for each of submission, signed-link status and cancellation, provider list and decisions, and proposal response whether it is present.
3. Record contract observations the consumers need: validation error shape, rate-limit and abuse responses, expiry and already-used signed-link responses, revision or concurrency fields, and how the visitor address is conveyed (WEB-M2-001 decision 7). Gaps are requests to the API owner, not workarounds.
4. Keep existing wrappers and tests passing. Changed required fields are fixed in synthetic fixtures, not by loosening types.
5. This task may be amended for incremental releases; each consumer is gated only on its own capability.

## Release provenance (2026-12-17)

- Previous pin: `0.9.0` (WEB-M1-016).
- Adopted: `0.10.0`, approved by the owner on 2026-12-17 with the WEB-M2-003 plan, including that it is a partial release.
- Registry integrity `sha512-B/mOQUz0m7uapwUPwhsBFHzVUFgAUuMz5BboEbe4L523Q8fzdYp2w0P5SIuxKWVyNiMQXFCIF0ohlpTyfrrqWA==`, the same as in the lock file. Shasum `b3d6e68ae677fad6a7953268a81ec94639d7c5a3`, the same as in the API release log.
- Published by the API `Release client` workflow, run 50037910176, from API commit `c329134` (prepared in `853d625`, [API-M2-010](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-010-contract-and-release-readiness.md), which itself stays open).
- Existing models only gain optional fields, so no existing wrapper or fixture changed.

### Release 0.11.0 (2026-12-21)

- Adopted within WEB-M2-005: approved by the owner on 2026-12-18 with that plan, as the first release with the signed-link methods.
- Registry integrity `sha512-g8FwlrjKQRx6zPZrP2Ewlhp8ciub7Dx1aYwWrPUq2pPlL4V8GfIwztqZgT2NEPLvXdVnkz7QQwO01lHWA46ECA==`, the same as in the lock file. Shasum `5db706f6eb279d4124a0420865fb9a850061b79d`.
- Published by the API `Release client` workflow, run 50330836902, from API commit `b48094b`.
- The contract only gains operations and models, so no existing wrapper or fixture changed.

## Capability matrix (0.11.0)

| Capability | API task | Generated methods and models | In client | Web consumer |
|---|---|---|---|---|
| Intake setting | [API-M2-003](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-003-request-intake-settings.md) | `ProfileApi.updateProfileRequestIntake`; `RequestIntakeRequest`; `ProfileResponse.acceptingRequests`; `PublicProfileResponse.acceptsAppointmentRequests` | Since 0.10.0 | WEB-M2-010, 004 |
| Submission | [API-M2-005](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-005-anonymous-request-submission.md) | `PublicApi.submitAppointmentRequest`; `SubmitAppointmentRequest`, `PreferredTime`; `id` on `PublicService` and `PublicPracticeLocation`, `timeZone` on the location | Since 0.10.0 | WEB-M2-004 |
| Email confirmation | [API-M2-005](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-005-anonymous-request-submission.md) | `PublicApi.verifyAppointmentRequest`; `VerifyAppointmentRequest` | Since 0.10.0 | WEB-M2-005 |
| Doctor list and decisions | [API-M2-006](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-006-doctor-request-inbox.md) | `AppointmentRequestsApi`: `listAppointmentRequests`, `getAppointmentRequest`, `confirmAppointmentRequest`, `declineAppointmentRequest`, `proposeAppointmentTime`, `cancelAppointmentRequest` | Since 0.10.0 | WEB-M2-006 |
| Signed-link status and cancellation | [API-M2-007](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-007-visitor-signed-link-actions.md) | `PublicApi`: `viewVisitorAppointmentRequest`, `cancelVisitorAppointmentRequest`; `ViewVisitorRequest`, `VisitorActionRequest`, `VisitorRequestResponse` | Since 0.11.0 | WEB-M2-005 |
| Visitor answer to a proposal | [API-M2-007](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-007-visitor-signed-link-actions.md) | `PublicApi`: `acceptAppointmentProposal`, `declineAppointmentProposal` | Since 0.11.0 | WEB-M2-007 |
| Re-send my link | API-M2-007 | `PublicApi.resendAppointmentRequestLinks`; `ResendLinksRequest` | Since 0.11.0 | None yet |

## Contract observations

Read from the installed package and from the API source at the release commit. No live API was called.

- **Validation:** invalid submissions return `400` with `errors: [{field, code}]`. Confirm and propose return `422` with the same shape when the time cannot be used. The codes are listed in the generated method comments.
- **Untyped problem fields:** `errors` and `code` are top-level JSON members. The generated `ProblemDetail` does not declare them and `ProblemDetailFromJSON` drops them, so consumers must read and check them from `ResponseError.response`.
- **Rate limits and abuse:** `429` carries `Retry-After` in whole seconds and never says which limit was hit. On submission, `403` means a wrong origin or a failed bot challenge, `404` that no doctor accepting requests has the slug, and `422` that the idempotency key was reused with another payload.
- **Signed links:** unknown, malformed, expired and used tokens all return the same `404`. A confirmation link works once and expires 24 hours after submission.
- **Concurrency:** each doctor decision sends the `version` last read. A `409` carries `code` `STALE_VERSION`, `INVALID_STATE`, `PROPOSAL_LIMIT_REACHED` or `APPOINTMENT_PASSED`. Incomplete onboarding is also a `409`.
- **Visitor address:** `X-Visitor-IP` is not a generated parameter. The API honours it only from `ABUSE_TRUSTED_PROXIES`. While that is empty, all visitors share 5 submissions per hour (WEB-M2-011).
- **Web transport:** `sessionConfiguration` (`src/lib/api/session-transport.ts`) forwards only the CSRF, JSON content-type and session-cookie headers. It would silently drop `Idempotency-Key` and `X-Visitor-IP`; WEB-M2-004 must handle both.
- **Dates:** `PreferredTime.date` is a `Date` that the client serializes with local getters. Build it at local midnight; `new Date("YYYY-MM-DD")` is UTC midnight and can send the previous day. Appointment and proposed times are strings without an offset, local to the request's `timeZone`.
- **Login return paths:** the API matches `APP_LOGIN_RETURN_PATHS` exactly, so `/[locale]/provider/requests` can be added but individual request pages cannot (WEB-M2-006).

## Requests to the API owner

- Which services are offered at which location, in the public profile. Without it a visitor can pick a pair that the API rejects with `NOT_AVAILABLE_FOR_SERVICE`.
- Type the `errors` and `code` problem fields in the contract.

## Acceptance criteria

- [x] One approved exact version is installed reproducibly and passes the version policy.
- [x] The capability matrix and contract observations are recorded; absent capabilities are listed as linked API blockers.
- [x] Lint, types, unit tests, production build, browser tests and policy tests pass.

Local evidence (2026-12-17): Node 24.19.0/npm 11.17.0. Passed: `npm ci`, lint, typecheck, 959 unit tests, production build, API-client policy (0.10.0), 49 policy tests, 294 desktop/mobile browser scenarios, the dependency gate and `git diff --check`. Lint excluded the untracked `.claude/` folder, which holds other local checkouts with build output. Not executed: live API compatibility, Google sign-in and non-production release checks. Edge integration is not applicable (no image, Caddy or deployment file changed).

## Verification

```powershell
npm ci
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

**Local:** With a compatible local API, `npm run dev` and check `/system-status`, sign-in and one provider page for regressions. **Non-production VPS:** when authorized and the compatible API is deployed first, run the `Deploy web` workflow with the full commit SHA and check `/healthz`, `/system-status` and `/api/v1/system/status`.

## Security and privacy

A client upgrade is an ask-first change. No registry token in source, logs or chat.

## Handoff

Follow AGENTS.md final-response limits and Verify block. State the exact client version and every missing capability.
