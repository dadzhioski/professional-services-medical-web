# WEB-M2-001: Resolve appointment-request experience, privacy and signed-link decisions

- **Status:** Decisions recorded 2026-12-16; WEB-ADR-0007 accepted by the owner the same day. The [open items](#open-items) remain
- **Target repository:** `professional-services-medical-web`
- **Depends on:** None
- **Related ADRs:** WEB-ADR-0001, WEB-ADR-0004, WEB-ADR-0005, [WEB-ADR-0006](../adr/WEB-ADR-0006-milestone-1-experience-and-security-boundaries.md); creates [WEB-ADR-0007](../adr/WEB-ADR-0007-appointment-request-privacy-and-signed-links.md) (Accepted 2026-12-16)
- **Cross-repository dependency:** API-M2-001 to API-M2-011 (see [Milestone 2](../backlog/milestone-2.md#api-work-to-request)). Decisions only; no API changes.
- **Design reference:** [`docs/design`](../design/README.md), aligned by WEB-M2-009 on 2026-11-16; `Request.dc.html` for the form, confirmation and error summary. WEB-M2-009 decision 8: a service picker over published services (radio inputs), separate typed phone and email fields, and cancellation only through the signed link. Record these under decisions 2 and 5. The mockup's "Undo" was removed; "propose another time" stays under decision 10.
- **Risk:** Medium

## Goal

Record the decisions needed to build the appointment-request experience without inventing product, privacy or security policy.

## Allowed scope

- This task file, a new `docs/adr/WEB-ADR-0007-*.md` (Proposed) with its row in `docs/adr/README.md`, and updates to `docs/backlog/milestone-2.md` and `build-plan.md` section 11 style notes.

## Non-goals

- No source, translations, configuration, dependency, Caddy, CI or deployment change.
- No API source or task edits; no decision made on behalf of the owner or the API owner.

## Decisions to record

Each entry states the question and the default proposed on 2026-11-13. The recorded answer follows it and replaces the default where they differ. An open item blocks only the tasks named.

Sources used in the answers:

- **Owner, 2026-12-16:** chosen by the owner during WEB-M2-001 planning.
- **Plan approval, 2026-12-16:** a default listed in the WEB-M2-001 plan, which the owner approved.
- **API ADR, 2026-11-16:** accepted by the owner in the API repository and adopted here ([0011](../../../../professional-services-platform-api/professional-services-platform-api/docs/adr/API-ADR-0011-appointment-request-workflow.md), [0013](../../../../professional-services-platform-api/professional-services-platform-api/docs/adr/API-ADR-0013-visitor-signed-links.md), [0014](../../../../professional-services-platform-api/professional-services-platform-api/docs/adr/API-ADR-0014-anonymous-submission-and-abuse-protection.md)).

1. **Milestone 2 authorization.** Whether Milestone 2 planning and implementation may start while Milestone 0 and Milestone 1 acceptance stay open. *Blocks: all.*

    **Answer:** **Yes.** Milestone 2 planning and implementation may start. Open Milestone 0 and Milestone 1 items stay open; none is passed or waived. Production, client-upgrade and other ask-first approvals still apply. *(Owner, 2026-12-16)*

2. **Request fields.** Proposed: visitor name, one or both of email and phone, a service chosen from the doctor's published list (optional), a location when the doctor has more than one, preferred days or time of day as fixed choices, and no free-text field. If the owner wants a free-text note, decide its length limit and the adjacent wording that tells visitors not to describe symptoms or conditions. *Blocks: 002, 004.*

    **Answer:** Name, **required email**, optional phone, exactly one published service, exactly one location (preselected when there is only one), and one to three preferred dates, each with morning, afternoon or evening. Dates are after today in the location's time zone. **No free-text field.** This replaces "one or both of email and phone", the optional service and the mockup's fixed time choices. *(API-ADR-0011, 2026-11-16)*

3. **Consent.** The exact consent statement, whether it is one required unticked checkbox, what it links to (privacy notice page: who writes it and where it lives), and whether the confirmation states how long the data is kept. Legal copy is supplied by the owner, not written by an agent. *Blocks: 002, 004.*

    **Answer:** One required checkbox, unticked by default, linking to a privacy notice page at `/[locale]/privacy`. The notice and the confirmation state how long the data is kept. The owner supplies the consent statement, the notice, its version ID and the retention period. *(Owner, 2026-12-16)* The copy and the period are [open items](#open-items).

4. **Route map.** Proposed: form at `/[locale]/doctors/[slug]/request`; confirmation rendered by the same route after submission, with no personal data in the URL; signed pages under `/[locale]/requests/…`; provider pages at `/[locale]/provider/requests` and `/[locale]/provider/requests/[requestId]`. Decide whether unprefixed email links redirect to `mk` like other bare product paths. *Blocks: 004–007.*

    **Answer:** The proposed map, with two signed routes that match the API's configured links: `/[locale]/requests/verify/[token]` confirms the visitor's email and `/[locale]/requests/[token]` shows and manages the request. Unprefixed `/requests/…` returns not-found, because email links always include the locale. A successful submission redirects to the form route with a non-personal marker; the confirmation shows no contact details and asks the visitor to confirm by email. *(Plan approval, 2026-12-16)*

5. **Signed links.** Where the token travels (path segment proposed), that `GET` only displays and every state change is a confirmed `POST`, the page's referrer policy (`no-referrer` proposed), `noindex` and `no-store`, what an expired or already-used link shows, and that tokens never appear in logs, metadata, canonical or language-alternate links. *Blocks: 005, 007.*

    **Answer:** The token is a path segment of the web page and travels to the API only in a `POST` body, for reads as well as actions. Opening a link never changes state, including for email confirmation. Unknown, malformed, expired, used and foreign tokens all get one API `404`, so the web shows **one** message for them. *(API-ADR-0013, 2026-11-16)* Signed pages are `no-referrer`, `noindex, nofollow` and `no-store`. Their language links go to the directory in that language, so they never carry the token. Visitors cancel only through the signed link (WEB-M2-009 decision 8). *(Plan approval, 2026-12-16)* Amended: `same-origin` instead of `no-referrer`; see WEB-ADR-0007. *(Owner, 2026-12-18)*

6. **Email language and links.** Which locale an email and its links use (the locale of the page the request was submitted from is proposed) and how the web route shapes are communicated to the API. *Blocks: 005–007.*

    **Answer:** Emails and their links use the locale of the page the request was sent from. The API accepts `en`, `bg` and `mk` only, so **`sq` pages send `mk`**. *(Owner, 2026-12-16)* The `sq` form says that emails arrive in Macedonian. The consent version ID names the language actually shown (for example a `-sq` suffix), because the API's locale field will say `mk`. *(Plan approval, 2026-12-16)* The API takes the link paths from configuration.

7. **Visitor address for rate limits.** The web submits server-side, so the API sees the web container, not the visitor. Decide with the API owner how limits are keyed: for example a single trusted forwarded header set by the web from the address Caddy supplies. This changes forwarded-header trust and needs boundary tests and human review. *Blocks: 004.*

    **Answer:** The web sends the visitor address in `X-Visitor-IP` on its server-side calls. The API honours it only from the configured web container address. *(API-ADR-0014, 2026-11-16; header name from API-M2-004, 2026-12-03)* The web reads the address only from the `X-Forwarded-For` value Caddy sets, and only when it is a single valid IP address; otherwise it sends no header. *(Plan approval, 2026-12-16)* The edge part is WEB-M2-011.

8. **Abuse protection at the web.** Proposed: a hidden honeypot field and a minimum fill time checked server-side, no CAPTCHA and no third-party script. A CAPTCHA would need a separate approval for the script, cookies and privacy impact. *Blocks: 004.*

    **Answer:** Hidden honeypot field and minimum fill time, checked on the web server. No CAPTCHA and no third-party script. *(Owner, 2026-12-16)* A filled honeypot gets the normal confirmation and sends nothing to the API. A too-fast submission gets a translated "try again" message with the values kept, so visitors who use autofill are not silently dropped. The form timestamp is unsigned, which avoids a new runtime secret. *(Plan approval, 2026-12-16)*

9. **Call to action.** Where the request link appears (public profile only is proposed; not on directory cards), its label, and what a profile shows when the doctor does not accept requests, if the API supports that. *Blocks: 004.*

    **Answer:** "Request an appointment" on the public profile only, not on directory cards. A profile that does not accept requests shows nothing in its place. *(Owner, 2026-12-16)*

10. **Provider decisions.** Whether "propose another time" is in the first release or follows later, what a decline reason may contain (fixed choices proposed, no free text shown to the visitor), and whether the doctor sees the visitor's contact details before confirming. *Blocks: 006, 007.*

    **Answer:** "Propose another time" is in the first release, so WEB-M2-007 stays in Milestone 2. The doctor sees the visitor's contact details on the detail page as soon as the visitor has confirmed their email; the list shows name, service, preferred times and state, without phone or email. *(Owner, 2026-12-16)* One open proposal at a time, at most three per request, and the doctor can also cancel. *(API-ADR-0011, 2026-11-16)* Decline reasons are fixed codes defined by the API. *(Plan approval, 2026-12-16)*

11. **Provider notification.** Whether doctors get an in-app indicator only or also email, and whether the header or checklist shows a count. *Blocks: 006.*

    **Answer:** A count of waiting requests on the provider workspace page, none in the site header. *(Owner, 2026-12-16)* Doctors also get an email at their verified login address, without visitor contact data. *(API-ADR-0011, 2026-11-16)*

12. **Administrator visibility.** Proposed: administrators have no request views in this milestone. *Blocks: none if accepted.*

    **Answer:** Administrators have no request views in this milestone. *(Plan approval, 2026-12-16)*

## Capability observations (2026-12-16)

- `package.json` and the lock file pin client 0.7.0, which has no appointment-request methods.
- The latest client release found is 0.9.0, from the API's successful `Release client` workflow on 2026-11-05. It predates the request work. The registry itself was not checked: read access was refused (401/403).
- API `main` contains API-M2-002 to API-M2-005: email outbox, intake settings, client address and rate limits, anonymous submission and email verification. No client release contains them yet. API-M2-006 to API-M2-011 are planned.
- Submission answers `202` without data; `400` with `errors` as field and code; `403`, `404`, `422` and `429` with `Retry-After`. An optional `Idempotency-Key` header makes a repeated submission harmless.
- Contract gap: a service may be offered at some locations only, and the public profile does not say which. The API rejects a wrong pair with `NOT_AVAILABLE_FOR_SERVICE`.

## Open items

| Item | Owner | Blocks |
|---|---|---|
| Consent statement, privacy notice and version ID, in every language shown | Product owner | WEB-M2-004 |
| Retention period; the API defers it to Milestone 3 | Product owner and API owner | WEB-M2-004 |
| Published client with the request methods | API owner | WEB-M2-003 to 007 |
| Email sender domain and DNS | Product owner | Real email delivery on VPS hosts |

## Requirements

1. Inspect the pinned and latest published client and any API Milestone 2 tasks that exist by then; record observed capabilities, not assumptions.
2. Record each owner decision with its date and provenance in this file; put lasting security and privacy boundaries (signed links, forwarded address, consent handling, logging) in WEB-ADR-0007 as Proposed until reviewed.
3. List the resulting requests to the API owner in [Milestone 2](../backlog/milestone-2.md#api-work-to-request) and replace the placeholders there with real task links once they exist.
4. Keep the data scope in AGENTS.md: nothing in the decisions may solicit diagnoses, symptoms or other detailed medical data.

## Acceptance criteria

- [x] Every decision above has a recorded owner answer or is explicitly left open with the tasks it blocks.
- [x] WEB-ADR-0007 exists as Proposed and is listed in the ADR index. The owner accepted it on 2026-12-16.
- [x] The backlog's dependencies and API requests match the recorded decisions.
- [x] No Milestone 0 or Milestone 1 obligation is marked passed or waived.

## Verification

```powershell
git diff --check
```

Local runtime and non-production VPS checks are not applicable to this documentation task.

## Security and privacy

This task decides how visitor contact data, consent and bearer-style signed links are handled, and proposes a forwarded-header trust change. All of these need owner approval and human review before dependent implementation.

## Handoff

Follow AGENTS.md final-response limits. Report open decisions and the tasks each one blocks.
