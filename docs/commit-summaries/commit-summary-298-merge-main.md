# Commit summary: main merged into the authentication before the body, with the 404 of an unknown route (#298)

## Scope

Pull request #344 (issue #298) was worked in parallel with #340 (issue #295), which merged first. Both changed how the app-api treats a request before its route runs: #298 moved the authentication to Fastify's `onRequest` hook, before the body, and split it into a check at the headers and a confirmation after the body; #295 let the authentication and the authorization leave a request for which no route exists to the not-found handler, which answers `404 NotFound` to every caller. The branch stayed a draft until #340 merged, then got `main` merged in (`AGENTS.md`, "Parallel pull requests"). The merge was more than a resolution of text: the two changes met in one behaviour.

## Changes

- **The conflicts in `apps/app-api/src/access/authentication.ts` and `authorization.ts`:** this branch's structure (`check` at the headers and after the body, `confirm`), with #295's check of `request.is404` at the start of `check` and of `authorize`, and both header comments.
- **An unknown route is answered at the headers** (`apps/app-api/src/app.ts`). With the two changes merged as text, a request for which no route exists passed the authentication at the headers (#295) and so had its body read and parsed before the not-found handler answered: an anonymous request with a malformed or oversized body got `400` or `413` where #298 promises that nothing without a session gets its body read, and #295 promises `404`. Now the hook that authenticates answers such a request itself, with the not-found handler's answer, which is one function (`notFound`) for both. Every caller gets `404 NotFound`, with or without a token, before the body; a reply before the body's end closes the connection, as for every refusal of #298.
- **Tests:** `apps/app-api/test/auth-before-body.test.ts` expected `401` for an anonymous request to an unknown route, which #298 left to #295; it now expects `404 NotFound` with the not-found handler's message for an anonymous caller, a signed-in one, and one with a token that is not valid, for every bad body, and `404` for the large body that is not read. The tests of #295 (`apps/app-api/test/unknown-route.test.ts`) pass unchanged.
- **Documents:** ADR-0016's paragraph on the declarations has #298's text with #295's sentence on the unknown route, and says that with end users the answer comes at the headers; `docs/testing.md` keeps both smoke rows, the unknown route's with "before a body".

No Archi source is involved.

## Validation

- Targeted: the tests of authorization, sessions, models, the unknown route, and the authentication before the body, 94 passed.
- `pnpm check` on the merged tree: passed, 3444 unit tests with 2 skipped and the 20 performance tests.
- Smoke on a fresh stack with HealthyData `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed 158 of 158 steps, the steps of both pull requests among them; the GUI flows `session.spec.ts`, `access.spec.ts`, `editing.spec.ts`, `import-model.spec.ts`, and `live-updates.spec.ts` passed (26 tests).
- Not run: the other GUI flows, which CI runs on the pull request.

## Known limitations and follow-up

- None of its own. The limitations of the two pull requests stand as their summaries record them.
