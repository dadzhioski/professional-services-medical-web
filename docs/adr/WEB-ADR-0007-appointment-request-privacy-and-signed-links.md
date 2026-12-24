# WEB-ADR-0007: Appointment-request privacy, signed links and abuse boundaries

- **Status:** Accepted (owner, 2026-12-16). Implementation still needs the tests and human review under Enforcement; WEB-M2-011 needs its own approval
- **Date:** 2026-12-16; referrer policy amended by the owner on 2026-12-18
- **Related tasks:** WEB-M2-001, WEB-M2-002, WEB-M2-004, WEB-M2-005, WEB-M2-006, WEB-M2-007, WEB-M2-011

## Context

Milestone 2 is the first time this product collects personal data from visitors. A visitor without an account sends a request from a doctor's public profile and later manages it through links in email. Those links work like passwords: whoever holds one can act on the request.

The web submits forms server-side, so the API sees the web container and not the visitor. Pages must work without JavaScript. The owner's answers are in [WEB-M2-001](../tasks/WEB-M2-001-appointment-request-decisions.md). The API side is fixed by API-ADR-0011, 0013 and 0014; this ADR covers only what the web must do.

## Decision

### Consent and personal data

- The form collects only the fields in WEB-M2-001 decision 2. There is no free-text field.
- Consent is one required checkbox, never preselected, next to a link to the privacy notice at `/[locale]/privacy`. The owner supplies all legal copy.
- The web sends the version ID of the notice it displayed. The ID also names the displayed language, because `sq` pages send `mk` as the request locale.
- The notice and the confirmation state the retention period. The form does not go live before that period and the copy exist.
- After a successful submission the web redirects to the same route with a non-personal marker. The confirmation does not repeat contact details. No personal data appears in a URL, page title or metadata.
- The web stores no request data and logs neither visitor data nor tokens.

### Signed-link pages

- The token is a path segment on the web page. The web sends it to the API only in a `POST` body through the generated client.
- `GET` never changes state. Confirming an email, cancelling and answering a proposal are each a `POST` from a button, with the existing Origin check against `PUBLIC_ORIGIN`.
- Every invalid token gets the same translated message, matching the API's single `404`.
- Pages are `noindex, nofollow`, `no-store` and `Referrer-Policy: same-origin`, and load no external resources. Caddy's own referrer policy is only a default, so this value reaches the browser.
- Tokens never appear in logs, metadata, canonical or alternate-language links, or links to other pages. Language links on these pages go to the directory in that language.

### Visitor address

- The web sends the visitor address to the API in `X-Visitor-IP`, on the anonymous request routes only.
- It takes the address only from the `X-Forwarded-For` value set by Caddy, which replaces anything the visitor sent. A value that is not a single valid IP address is dropped and no header is sent.
- The address is never logged, stored, rendered or used for decisions in the web.
- The API trusts only the web container's fixed address. Caddy removes any incoming `X-Visitor-IP`. Both are WEB-M2-011, which needs its own approval and review.

### Abuse checks

- The web checks a hidden honeypot field and a minimum fill time on the server. There is no CAPTCHA, third-party script or cookie.
- A filled honeypot gets the normal confirmation and nothing is sent to the API. A too-fast submission gets a "try again" message with its values kept.
- The form timestamp is not signed, so a bot can forge it. This is accepted to avoid a new runtime secret.
- Each rendered form carries a random idempotency key, so a repeated submission has no further effect.

## Alternatives considered

- **Cloudflare Turnstile:** stronger against targeted bots, but needs JavaScript, a third-party script and a privacy review.
- **Adding `sq` to the API first, or hiding the form on `sq` pages:** keeps the language record exact. The owner chose to send `mk` so that Albanian pages work from the start.
- **Token in a query string:** query strings are copied into more logs and analytics tools than paths.
- **Changing state when a link is opened:** email scanners open links and would confirm or cancel requests.
- **Different messages for expired and used links:** more helpful, but the API deliberately does not distinguish them, so that tokens cannot be probed.
- **`Referrer-Policy: no-referrer`:** the original decision. With it, browsers send `Origin: null` with plain form posts. Next.js refuses those, so the buttons would need JavaScript, or the Origin check would have to accept `null` for every Server Action. `same-origin` keeps the link from all other sites. Only this product's own server can receive it as a referrer, and it logs no request headers.
- **Trusting the whole edge network for `X-Visitor-IP`:** any visitor reaching the API through Caddy could choose their own rate-limit identity.

## Consequences

- Visitors must confirm their email before the doctor sees a request. This adds a step but keeps false addresses out.
- Albanian visitors receive Macedonian emails, and those links open Macedonian pages.
- The honeypot and fill-time checks do not cover bots that post directly to `/api/*` through Caddy. API rate limits and email verification cover those.
- Until WEB-M2-011 is done, the API counts all visitors as one address, with a shared default limit of 5 submissions per hour.
- A visitor with an expired or used link sees a general message and cannot tell which case applies.
- Request and signed pages are server-rendered and work without JavaScript. Only the public profile is indexed.

## Enforcement

- WEB-M2-004: tests for required consent, the version ID per language, honeypot, fill time, idempotency key, Origin failure, no personal data in URLs or logs, and dropped spoofed, repeated or malformed addresses.
- WEB-M2-005 and 007: tests that `GET` changes nothing, that all invalid tokens give one message, and that tokens are absent from metadata and links. The edge integration harness checks the `Referrer-Policy` that reaches the browser, because Caddy sets its own, and that access logs hold no path.
- WEB-M2-006: tests that the list omits phone and email and that another doctor's request is not found.
- WEB-M2-011: edge integration test that a visitor-supplied `X-Visitor-IP` never reaches the API.
- Human review of the consent, signed-link and visitor-address boundaries before the tasks that implement them are released.

## Revisit when

- Bots get past the form checks and rate limits.
- The API supports `sq`.
- Visitors gain accounts, or a free-text field is requested.
- Another proxy is placed in front of Caddy, or the web stops submitting server-side.
