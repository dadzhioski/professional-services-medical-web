# WEB-M2-010: Let a doctor turn appointment requests on or off

- **Status:** IMPLEMENTED LOCALLY (drafted and built 2026-12-21 at the owner's request); live API and VPS checks open
- **Target repository:** `professional-services-medical-web`
- **Depends on:** WEB-M2-003 (intake setting in client 0.10.0)
- **Related ADRs:** WEB-ADR-0006, [WEB-ADR-0007](../adr/WEB-ADR-0007-appointment-request-privacy-and-signed-links.md)
- **Cross-repository dependency:** [API-M2-003](../../../../professional-services-platform-api/professional-services-platform-api/docs/tasks/API-M2-003-request-intake-settings.md)
- **Risk:** Low

## Goal

A signed-in doctor sees whether they accept appointment requests and changes it. The setting is off by default, so no request form can appear for a doctor without it.

## Allowed scope

- A section on `/[locale]/provider/publication`, its Server Action, a server-only wrapper in `src/lib/api/profile.ts`, translation keys in four languages, tests and the Playwright fixture.

## Non-goals

- No request inbox (WEB-M2-006), legal copy, change to the public form or its HTTPS gate (WEB-M2-004), client upgrade, Caddy, CI or deployment change.

## Requirements

1. The section shows the stored choice in words, explains what it does, and offers one button for the opposite choice. It works without JavaScript.
2. A change uses the existing Origin check, session and CSRF transport, and sends the profile version the doctor saw. A stale version changes nothing and shows the current state.
3. The setting can be prepared before publication. The API alone decides whether the public profile offers requests.
4. A suspended doctor sees the choice without a button.
5. While the request form is hidden because the owner's legal copy is missing, the section says that it is not open to visitors yet.
6. An unreadable setting shows the safe unavailable text and no button. Raw API errors are never rendered.

## Acceptance criteria

- [x] A doctor turns requests on and off in every language, with and without JavaScript.
- [x] The public profile shows the request link after turning it on and drops it after turning it off (where the form is open).
- [x] Stale, suspended, signed-out and unavailable cases are safe and translated.
- [x] Lint, types, unit tests, production build, browser tests and API-client policy pass.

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

## Security and privacy

No personal data. The API authorizes the change and derives the doctor from the session.

## Handoff

Follow AGENTS.md final-response limits and Verify block.
