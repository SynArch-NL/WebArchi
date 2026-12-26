# Commit summary: security headers, frames, and a rate for the session routes at the edge of the web

Closes #303.

## Scope

The web's nginx sent `Strict-Transport-Security` and no other security header, and limited nothing. The user decided on 2026-12-25 for a strict content security policy in this repository's nginx, with `nosniff`, a referrer policy, and one `limit_req` zone on the session routes, and that an installation can set who may show WebArchi in a frame, on sites of its own domain, and the limit of the zone. This workset builds that. How it is built is in [ADR-0016](../adr/0016-end-user-authentication-and-https.md).

## Main changes

- **`apps/web/nginx.conf`:**
  - The content security policy, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: same-origin` with every answer, nginx's own error pages included. Every header is set once, for the whole server; what differs per answer, as `Cache-Control`, is a map.
  - The policy has no `'unsafe-inline'`. The two `<style>` elements that React Aria writes into the page are named by their hashes.
  - The answers of the app-api that have a policy of their own (the images of a model and of a view) keep it, and get a second one that says only who may show them in a frame.
  - The zone on `/api/session` and everything below it, by the client's address, and its refusal: `429 TooManyAttempts` in the app-api's error shape, with `Retry-After`. The sign-out, here and everywhere, is not counted.
- **The settings:** `WEB_FRAME_ANCESTORS` and `WEB_SESSION_RATE` in the settings files of the preview, production, and the demo.
  - `scripts/lib/web-edge-settings.mjs`, new, checks them before anything changes; `infra/docker/web-config.sh` checks them again at the start of the web and writes them for nginx. A value that is no origin, or no rate, stops the start.
  - The four compose files hand them on. The smoke stack names one site, for the tests.
- **`apps/web/src/markdown.ts`:** the alignment of a Markdown table's columns is left out before the sanitiser reads the text. It never showed; the browser would have refused it with an error in the console for each cell.
- **The GUI suite:** `tests/gui/test.ts`, new, has the `test` that every spec imports now. It fails a flow in which the browser refused something because of the policy. ESLint refuses the import from `@playwright/test` in a spec. `content-security-policy.spec.ts`, new, tests the frames, a script put into the page, and documentation with an aligned table.
- **The smoke suite:** two steps, on the headers of the page, a file, an answer of the app-api, its refusal, nginx's own error, and an image; and on the rate of the session routes per client. The floor of passed steps goes from 154 to 156.
- **Unit tests:** the settings against `web-config.sh`, value by value (`scripts/lib/web-edge-settings.test.mjs`); the headers, the policy, and the zone in `nginx.conf` (`scripts/lib/web-config.test.mjs`, with `scripts/lib/nginx-text.mjs`); the hashes against what the installed React Aria writes, and nginx's refusal as the sign-in screen shows it (`apps/web/test/contentSecurityPolicy.test.tsx`).
- **Documents:** ADR-0016, ADR-0022, `infra/docker/README.md` ("The web"), `docs/testing.md`, `docs/development-agreements.md`, and `AGENTS.md`.

## Archi

Nothing ported.

## Validation

- **The smoke suite** on a fresh smoke stack: 172 of 172 steps passed. Trilibre ran `origin/main` (`0c7ab0c`). Of 300 calls of a session route by one client 199 were refused; another client and 300 sign-outs were not.
- **The GUI specs** that load images, export and download, sign in with a password, a code, and the provider, follow the event stream, and draw views, in both shells, on the same stack: 66 passed, 62 in parallel and 4 alone, none with anything that the policy stopped (`content-security-policy`, `images`, `views`, `exchange`, `csv`, `templates`, `library`, `session`, `sso`, `live-updates`, `specializations`, and the touch shell's `account`, `library`, `views`, and `tools`).
- **During the work,** the built web ran behind a local nginx (1.28) with this configuration and the app-api over Trilibre in memory, without a stack. Nearly all the other specs of the classic shell, and those of the touch shell on the phone, ran there too: whatever needs no mail passed, and the policy stopped nothing. The busiest second of these runs, with three workers, held seven calls of the session routes.
- **`pnpm check`:** passed, with 6,310 unit tests (2 skipped) and 32 performance tests.
- **The tests fail without what they test:**
  - without the hash of React Aria's style in the policy, the touch shell's library flows fail at their end with what Chromium refused; with a wrong hash, the unit test fails;
  - with a header in a location, `'unsafe-inline'` in the policy, no limit on the session routes, another reason code in nginx's refusal, or the sign-out counted, `scripts/lib/web-config.test.mjs` fails, and with the other reason code the test of the sign-in screen too;
  - with the alignment left in the table's cells, the new test of `apps/web/test/markdown.test.ts` fails.
- Not run: the rest of the GUI suite on the smoke stack, which the pull request's CI runs; WebKit; the preview, production, and the demo with the new settings.

## Known limitations and follow-up

- Only sites of the installation's own domain can show WebArchi in a frame with the user signed in, as the session cookie is `SameSite=Strict`; the user settled on 2026-12-25 that this is enough. A sign-in through a provider was not tried inside a frame.
- An author who writes a `style` in the HTML of a documentation text makes the browser note in its console that the policy refused it. Nothing of what shows changes, as the sanitiser takes the style out anyway.
- The start and the return of a sign-in through a provider are pages, not calls of the web: refused by the rate, they show nginx's JSON, as they show the app-api's own refusal today.
- The policy was tested in Chromium. In WebKit and Firefox it was not; the style that React Aria writes on iOS alone is covered by its hash in a unit test.
- Clients that come with one address share one count of the session routes, as they share the app-api's limits per address (`infra/docker/README.md`, "The web").
- The development server (`pnpm dev`) sends none of the headers.
