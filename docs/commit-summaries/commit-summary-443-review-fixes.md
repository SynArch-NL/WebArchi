# Commit summary: the review fixes of the refusals before the hooks (#443)

## Scope

The own review of pull request #517 (#443), full form: reviewers per angle, then a refutation of every candidate. Two findings held, both P3; the others were refuted. This workset fixes both on the branch `fix/443-closing-answers-contract`.

## Findings and what changed

- **443-1 (P3), §7 did not say exactly which answers these requests get.** Two answers come before the app's first hook, also for a request without `Host`, with an unknown `Expect`, or while the app-api closes: the CORS hook, when origins of another shell are configured, answers every `OPTIONS` itself (a preflight with `204`, any other `OPTIONS` with `400` and `text/plain` `Invalid Preflight Request`); and the router's refusals of a path (`414`, `400`) come before every hook. A request without `Host` whose path the router refused kept its connection, where Node had closed it.
  - **Chosen:** record the CORS answers and the router's refusals in §7 as answers that come first, and bring one thing into the contract: every answer to an HTTP/1.1 request without `Host` closes its connection, also the router's refusal (`answerRouterRefusal`) and the CORS hook's answer (an `onSend` hook of `refuseBeforeHooks`). The CORS answers stay outside the shape, as ADR-0016 already says that the plugin answers every `OPTIONS` itself; the router's refusals are in the shape already, with their own status, and reach no route either. The JSDoc of `refuseBeforeHooks` names both.
  - **Not chosen:** registering the first hook before the CORS hook, so that it also refuses an `OPTIONS`: its refusal would lose the CORS headers, which a shell on another origin needs to read the code (finding 443-2), and it would refuse preflights in a way the plugin's own answers do not need. Answering the CORS hook's `400` in the shape (`strictPreflight` off, or a handler of our own): it changes ADR-0016's CORS behaviour for one plain-text answer that reaches no route, which is more than this issue asks. Checking `Host` and `Expect` in the router's refusal too: the router's status says what is wrong with the path, and its answer is in the shape already.
- **443-2 (P3), no test held that the refusal runs after the CORS hook.** A test in an app with an origin of another shell sends a request without `Host` and one with an unknown `Expect` from that origin, and expects the refusal in the shape with `access-control-allow-origin`.

## Code, test, and documentation changes

- `apps/app-api/src/framework-answers.ts`: `namesNoHost`, used by the first hook, by `answerRouterRefusal`, and by a new `onSend` hook of `refuseBeforeHooks` that sets `connection: close` on every answer to a request without `Host`; the JSDoc of `refuseBeforeHooks` and of `answerRouterRefusal`.
- `apps/app-api/test/framework-answers.test.ts`: 3 new tests, over a real connection, in an app with an origin of another shell: the refusals carry the CORS headers; a preflight without `Host` gets the CORS hook's `204` on a connection that closes, and another `OPTIONS` with an unknown `Expect` gets its `400` `text/plain`; a request without `Host` whose path parameter is too long gets the router's `414` in the shape and its connection closes.
- `docs/development-agreements.md` §7: the two answers that come before the first hook, and that every answer to a request without `Host` closes the connection.

Mutations, each with the tests kept: `refuseBeforeHooks(app)` moved above the CORS registration in `app.ts`, 2 tests fail; the `onSend` hook without its `connection: close`, 2; `answerRouterRefusal` without the check of `Host`, 1.

## Validation

- Targeted: `framework-answers.test.ts` and `cors.test.ts` passed, 30 tests; `pnpm docs:check` passed.
- `pnpm check`: passed: 5,786 unit tests passed and 2 skipped, and the scripts' 32 tests passed. A first run failed once in `scripts/lib/web-error-log.test.mjs`, a timed test of the nginx error log filter that this change does not touch; it passed alone (6 of 6) and in the second full run.
- Not run here: the smoke suite, which runs in the pull request's CI (the integration smoke passed for the first workset with HealthyData at `main` `7befee5`); the comparison with Archi's images, which this change does not touch.

## Known limitations and follow-up

- A preflight that arrives while the app-api closes is answered by the CORS hook with `204`, not with `503` `ShuttingDown`, as the CORS hook runs first; it reaches no route. Not pinned by a test, as the closing app of the first workset has no origins.
