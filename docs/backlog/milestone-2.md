# Web Milestone 2 — Appointment-request experience

- **Status:** AUTHORIZED by the owner on 2026-12-16; decisions recorded in [WEB-M2-001](../tasks/WEB-M2-001-appointment-request-decisions.md), with [open items](../tasks/WEB-M2-001-appointment-request-decisions.md#open-items). Tasks WEB-M2-001 through WEB-M2-008 were drafted 2026-11-13 from `build-plan.md` and the implementation at that time.
- **Direction:** Minimal request form, consent, confirmation states, signed cancellation flow, provider decisions and safe email-linked pages, as described in `build-plan.md`.
- **Milestones 0 and 1:** Formal acceptance of both remains open (see `milestone-0.md` and `milestone-1.md`). Those items stay open and are not blanket prerequisites for Milestone 2 tasks.

## Starting point (inspected 2026-11-13, API status updated 2026-12-16)

Available in this repository:

- Public profile `/[locale]/doctors/[slug]` and directory `/[locale]/doctors`, server-rendered, anonymous, `no-store`, with safe unavailable states (`src/lib/api/public-profile.ts`, `src/lib/api/public-directory.ts`).
- Provider area behind the Google session with the server-only session/CSRF transport (`src/lib/api/session-transport.ts`), Origin-checked Server Actions, stale-revision handling and the guided onboarding checklist.
- Administrator review pages, typed mk/en/bg/sq dictionaries, shared UI primitives, the isolated Playwright API fixture (`tests/e2e/api-fixture.mjs`) and the edge integration harness.
- Caddy access logs delete the `request` field, so request URIs are not logged at the edge today.

Not available:

- **No appointment-request capability in any client.** `package.json` and the lock file pin `@dadzhioski/professional-services-api-client@0.7.0`; the newest release found is 0.9.0 (used by the unmerged WEB-M1-016 branch; on 2026-12-16 confirmed from the API release workflow, not from the registry). Neither contains an appointment-request, consent, signed-link, proposal or notification method or model.
- **API Milestone 2 is not released.** The API repository now has [API-M2-001 to API-M2-011](../../../../professional-services-platform-api/professional-services-platform-api/docs/backlog/milestone-2.md). API-M2-002 to 005 (email, intake settings, abuse protection, submission) are on its `main`; API-M2-006 to 011 are planned. Every data-backed task below stays blocked until a published client contains its capability.
- No `src/features/appointment-request` code, routes, translations or fixture routes exist.

Open items carried in from Milestone 1 that affect Milestone 2 work:

| Item | Effect on Milestone 2 |
|---|---|
| WEB-M1-016 (free-text qualifications, client 0.9.0) is implemented on its branch but not merged to `main` | WEB-M2-003 upgrades from whatever `main` pins at that time; merge 016 first to avoid two competing client upgrades |
| WEB-M1-019 (visual refresh) is merged to `main` | No longer blocks WEB-M2-002 |
| `scripts/edge-container-exception.json` (go-jose v3 in Caddy) lapsed 2026-11-11; the owner extended it on 2026-11-13 to 2026-11-27 and on 2026-12-15 to 2026-12-29 | The edge image scan fails again after that date unless a fix is published or the owner approves another extension; blocks edge validation and releases, not task planning |
| Local `node_modules` holds client 0.9.0 while the lock file pins 0.7.0 | Run `npm ci` before relying on local type checks on `main` or WEB-M1-019 |
| Live API, Google, media and non-production checks from WEB-M1-012 are unexecuted | WEB-M2-008 does not close them; they stay Milestone 1 obligations |

## Task backlog

Use [the task template](../tasks/TASK-TEMPLATE.md) conventions and assign one task at a time.

| Task | Outcome | Dependencies |
|---|---|---|
| [WEB-M2-009](../tasks/WEB-M2-009-design-sync.md) | `docs/design` mockups and the current pages agree; every gap is built, assigned, raised with the API owner or rejected; final register in [`docs/design/README.md`](../design/README.md#sync-register-final) | WEB-M1-019 merged |
| [WEB-M2-001](../tasks/WEB-M2-001-appointment-request-decisions.md) | Owner decisions and a Proposed ADR for request data, consent, routes, signed links and abuse boundaries | None; decisions recorded and WEB-ADR-0007 accepted 2026-12-16 |
| [WEB-M2-002](../tasks/WEB-M2-002-request-form-and-state-presentation.md) | Accessible request form and request-state components with synthetic content, not routed publicly | WEB-M2-001 experience decisions; WEB-M2-009; WEB-M1-019 merged |
| [WEB-M2-003](../tasks/WEB-M2-003-appointment-client-adoption.md) | Exact published client with appointment-request capability adopted, with a capability matrix | Published API Milestone 2 client; explicit upgrade approval; WEB-M1-016 merged |
| [WEB-M2-004](../tasks/WEB-M2-004-public-request-submission.md) | A visitor submits a request from a public profile with consent and sees a confirmation state, without JavaScript | WEB-M2-001 consent copy and retention period; 002; 003 (submission capability); 010; 011 before production use |
| [WEB-M2-005](../tasks/WEB-M2-005-signed-link-status-and-cancellation.md) | A visitor opens an emailed signed link, sees the request status and cancels it safely | WEB-M2-002; 003 (signed-link capability) |
| [WEB-M2-006](../tasks/WEB-M2-006-provider-request-inbox-and-decisions.md) | A doctor lists requests and confirms, declines or proposes another time | WEB-M2-002; 003 (provider capability) |
| [WEB-M2-007](../tasks/WEB-M2-007-visitor-proposal-response.md) | A visitor accepts or declines a proposed time through a signed link | WEB-M2-005, 006; 003 (proposal capability) |
| [WEB-M2-008](../tasks/WEB-M2-008-milestone-acceptance.md) | Evidence for the visitor-to-doctor request journey | WEB-M2-004 through 007, 010, 011 |
| WEB-M2-010 (task file not drafted) | A doctor turns appointment requests on or off. The setting is off by default, so no request form can appear without this task | 003 (intake setting, API-M2-003) |
| WEB-M2-011 (task file not drafted) | The web container has a fixed address on the edge network and Caddy removes any incoming `X-Visitor-IP`, so rate limits apply per visitor. Needs its own approval and review | Owner approval of the edge change; coordination with the API owner for `ABUSE_TRUSTED_PROXIES` |

```mermaid
flowchart TD
    Y["WEB-M2-009 Design sync"] --> P
    D["WEB-M2-001 Decisions"] --> P["WEB-M2-002 Presentation"]
    D --> C["WEB-M2-003 Client adoption"]
    P --> S["WEB-M2-004 Submission"]
    C --> S
    P --> L["WEB-M2-005 Signed links"]
    C --> L
    P --> I["WEB-M2-006 Provider inbox"]
    C --> I
    L --> R["WEB-M2-007 Proposal response"]
    I --> R
    C --> T["WEB-M2-010 Accepting requests"]
    T --> S
    D --> E["WEB-M2-011 Visitor address at the edge"]
    E --> S
    S --> A["WEB-M2-008 Acceptance"]
    R --> A
```

### Execution paths

- WEB-M2-009 runs first: it settles the visual reference that 002, 004, 005 and 006 build on. It needs no API capability.
- WEB-M2-002 needs no API capability and can start now. Its components are not routed, so it may use clearly synthetic consent copy until the owner supplies the real text.
- WEB-M2-003 may be amended for incremental client releases. Each of 004, 005, 006 and 007 is gated only on its own capability, so submission can ship before provider decisions if the API delivers in that order.
- 004, 005 and 006 are independent of each other after 002 and 003. Only one task at a time may change Caddy or deployment files; only WEB-M2-011 is expected to.

### Amendments needed before a task starts

The WEB-M2-001 decisions change these drafted tasks. The task files are not edited yet.

| Task | Change |
|---|---|
| WEB-M2-002 | Email is required. Preferred time is one to three dates with a part of the day, not fixed choices only. Add "confirm your email" states. The confirmation does not repeat contact details, unlike the mockup |
| WEB-M2-003 | Link the API tasks. Record which client release contains each capability |
| WEB-M2-004 | Idempotency key, API error codes, confirmation by redirect, the `sq` to `mk` rule, the privacy page, and the dependencies on 010 and 011 |
| WEB-M2-005 | Add the email-confirmation page `/[locale]/requests/verify/[token]`, which no task owns. One message for all invalid links instead of distinct expired, used and invalid states |
| WEB-M2-006 | Add doctor cancellation and the waiting count on the workspace page |

## API work to request

This repository does not create or edit API tasks. Rows link the API task that covers them; the others are open requests to the API owner. Shapes come from the generated client, not from this list.

| Needed behavior | Web consumer |
|---|---|
| Anonymous request submission for a published doctor, with a consent record, field validation codes, and rate-limit and abuse responses the web can tell apart — [API-M2-005](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-005-anonymous-request-submission.md) | WEB-M2-004 |
| A way for the API to apply per-visitor limits when the web submits server-side (see WEB-M2-001 decision 7) — [API-M2-004](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-004-abuse-protection-foundation.md), header `X-Visitor-IP` | WEB-M2-004, 011 |
| Signed-link read of a request's visitor-safe status, and signed cancellation that does not act on `GET` — [API-M2-007](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-007-visitor-signed-link-actions.md); email confirmation is in [API-M2-005](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-005-anonymous-request-submission.md) | WEB-M2-005 |
| Email delivery whose links use the web routes and locale agreed in WEB-M2-001 — [API-M2-002](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-002-email-delivery-outbox.md) | WEB-M2-005, 006, 007 |
| Provider list/detail of own requests and confirm, decline and propose-another-time transitions with revision checks — [API-M2-006](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-006-doctor-request-inbox.md) | WEB-M2-006 |
| Signed visitor response to a proposal — [API-M2-007](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-007-visitor-signed-link-actions.md) | WEB-M2-007 |
| Login return allowlist entries for the new provider request routes | WEB-M2-006 |
| A published client release containing the above — [API-M2-010](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-010-contract-and-release-readiness.md) | WEB-M2-003 |
| Doctor setting for accepting requests, and the public flag for it — [API-M2-003](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-003-request-intake-settings.md) | WEB-M2-004, 010 |
| Which services are offered at which location, in the public profile. Without it a visitor can pick a pair the API rejects | WEB-M2-004 |
| A retention period for request data, agreed with the owner. The API defers it to Milestone 3, but the consent notice must state it | WEB-M2-004 |
| Record that the owner chose honeypot and minimum fill time over Turnstile, which closes the open item in API-ADR-0014 | WEB-M2-004 |
| Spam reports, visitor blocking and administrator request volumes — [API-M2-009](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-009-spam-reporting-and-blocking.md) | No web task; not selected by the owner on 2026-12-16 |
| "Re-send my link" for visitors who lost the email — [API-M2-007](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-007-visitor-signed-link-actions.md) | No web task yet |
| Free-text doctor name search in the public directory | WEB-M2-009 register (directory); no web task yet |
| "Accepting new patients" / "waitlist only" status (separate from accepting online requests) on directory summaries and public profiles, and a directory filter for it | WEB-M2-009 register (directory, profile); no web task yet |
| Spoken languages, practice name and sub-specialty in the public directory summary and profile | WEB-M2-009 register (directory, profile); no web task yet |
| Public practice contact (phone, email) for the profile contact card and "Call the practice" | WEB-M2-009 register (profile); no web task yet |
| Opening hours per published practice location | WEB-M2-009 register (profile); no web task yet |
| Service duration in the public price list | WEB-M2-009 register (profile, request form); no web task yet |
| A change summary for a doctor's resubmission ("Changes in this submission") | WEB-M2-009 register (admin); no web task yet |
| An administrator audit log | WEB-M2-009 register (admin); no web task yet |
| The public slug in administrator review responses, for a "Preview" link | WEB-M2-009 register (admin); no web task yet |
| Provider availability for a calendar view (deferred out of Milestone 2, WEB-M2-009 decision 7) | Future milestone |

## Scope and milestone acceptance

In scope: the request form on public profiles, consent, confirmation, signed status/cancellation/proposal pages and provider decisions. Out of scope unless the owner amends it: patient accounts, calendars or availability, instant booking, payments, reminders, messaging threads, administrator request views, analytics (Milestone 3) and any detailed medical data.

- [x] Owner authorization for Milestone 2 and the WEB-M2-001 decisions are recorded (2026-12-16).
- [ ] Linked API tasks exist and an exact published client provides each consumed capability.
- [ ] A visitor can submit, check and cancel a request without an account or JavaScript; no form solicits detailed medical data.
- [ ] A doctor can confirm, decline or propose another time; the visitor can answer a proposal.
- [ ] Signed-link pages are not indexed or cached, do not leak tokens, and never change state on `GET`.
- [ ] Synthetic success, validation, rate-limit, expiry, stale-revision and outage scenarios pass.
- [ ] Quality and security gates pass for the affected release; no automatic exception extension.
- [ ] Live API, email delivery and non-production checks are separately evidenced or explicitly unexecuted.
- [ ] Owner reviews feature acceptance; Milestone 0 and Milestone 1 open obligations stay open.
