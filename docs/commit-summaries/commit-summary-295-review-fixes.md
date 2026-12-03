# Commit summary: the review fixes of the unknown route (#295)

## Scope

The agent's own review of pull request #340, the fix of issue #295, at its head `611d76e`: reviewer agents per angle (correctness, security, tests, documents), then a refutation of every candidate. Three findings survived, all low, and were posted as a comment review with one inline comment each; no candidate was refuted. All three are fixed here; none changes what the app-api answers.

## The findings and what changed

1. **The smoke step's signed-in call outside `/api` carried no token.** The step relied on the installed session of the suite to add the admin's token, which it adds only to calls under `/api`, so the "signed in" `GET /no-such-route` was a second anonymous call, while the step's title, its row in `docs/testing.md`, and the first summary said both. Held; the refutation added that a regression of the shared hooks would still show in the step's signed-in calls under `/api`, and that the route test covers a signed-in caller outside `/api`. **Changed:** the step sends the admin's token itself in every signed-in call and first checks that `GET /api/session` accepts it; the row in `docs/testing.md` says so. A stub `fetch` behind the installed session confirmed that each of the four signed-in calls now carries the token and none of the anonymous ones does.
2. **The route test's "no token reissued" could not fail.** The tokens were issued on the real clock seconds before the requests, and a token is reissued only after a day, so the assertion held whatever the hooks did. Held. **Changed:** `unknown-route.test.ts` builds the app with a clock of its own (`access.nowSeconds`) and moves it past `SESSION_REISSUE_AFTER_SECONDS` once every caller has signed in; the test of the routes that exist now shows that a mutation with the same token is answered with a reissued one, so the absence on an unknown route is one that could have failed. With the `request.is404` return of the authentication and the `onSend` hook's check for an answer below `400` both removed, the signed-in caller's case now fails (`POST /api/no-such-route` carries `x-webarchi-session`), where it passed before; restored, it passes.
3. **The first summary blamed the hooks' place for reading the body of a request to an unknown route, and handed it to #298.** Fastify's not-found handler parses the body before it answers, as a route does, and the authentication now lets such a request through, so moving the hooks does not change the read: an anonymous `POST /api/no-such-route` with the body `{` answers `400`, one over 1 MiB `413`. Held for the summary; refuted for ADR-0016, whose sentence is about which caller and token gets which answer, and assumes a request that parses, as its other sentences do. **Changed:** the sentence of the first summary and its follow-up line are corrected (it was factually wrong), and the question whether an unknown route should be answered before its body is read is noted on #298, whose criterion names only the routes that are not public. The exposure is no larger than the public routes', which read up to 1 MiB without a session.

## Changes

- `tests/integration/smoke-suite.mjs`: the unknown-route step sends the admin's token itself and checks it with `GET /api/session`.
- `apps/app-api/test/unknown-route.test.ts`: a clock of its own, moved past the reissue age; a reissue on a route that exists as the counterpart of the unknown routes' absence.
- `docs/testing.md`: the row of the step.
- `docs/commit-summaries/commit-summary-295-unknown-route-404.md`: the cause of the body read and the follow-up corrected.

No Archi source is involved.

## Validation

- `pnpm vitest run apps/app-api/test/unknown-route.test.ts` passed (8 tests), and failed for the signed-in caller with the two guards removed, as above.
- `pnpm check` passed: the generator check, typecheck, lint, formatting, the architecture rules, 3393 unit tests with 2 skipped, and the 20 performance tests.
- On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 157 of 157 steps, the changed step with 8 answers `404 NotFound`, half of them with the admin's token. The run was made because the step itself changed; no fix changes what a route answers or what is stored. The stack was taken down afterwards.
- Not run: the GUI flows, which no fix touches; CI runs them on the pull request.

## Known limitations and follow-up

- Whether a request to an unknown route is answered before its body is read: noted on #298.
