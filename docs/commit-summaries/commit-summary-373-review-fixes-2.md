# Commit summary: the second review fixes of the router's and the HTTP parser's own answers in the error contract (#373)

## Scope

The fixes of the second review of pull request #439 (issue #373), the review of the first round of fixes, made before the pull request was marked ready. Four candidates reached the refutation and all four held (one P2, three P3); none was refuted. All four are gaps in a test or in a text; the code of the app-api was right in each. All four are fixed here; none stays. No source file of the app-api changes.

## Findings and what changed

1. **The serialiser's own decision whom to trust had no test (P2).** With a trusted proxy configured, the serialiser of a request (`apps/app-api/src/request-log.ts`) reads the client's address and the host itself for every request, but the only test of it sent from the trusted proxy's address, and the test of `request-log.test.ts` uses an app without a trusted proxy. A change that took `X-Forwarded-Host` from any peer (without `trust(peer, 0)`), or that trusted every hop of `X-Forwarded-For`, passed every test. `apps/app-api/test/framework-answers.test.ts` now sends a routed request, an unknown route, and the router's `414` and `400` with forged `X-Forwarded-For` and `X-Forwarded-Host` from a peer that the app does not trust, and checks that `incoming request` names that peer's address and the `Host` header. The test from the trusted proxy now forwards two addresses and two hosts, and checks that the log names the last of each, the address that connected to the proxy and not the one that its client wrote.
2. **The test of the router refusal's `responseTime` only checked that it was above 0 (P3).** A time read from a clock without subtracting the start (`performance.now()`, `Date.now()`) passed. The test now also checks that the time is at most the time that the test itself measured around the request and the line.
3. **The scan for a status line written by hand found only a template literal (P3).** It matched a backtick before `HTTP/1.`, so a status line from 500 up in quotes, one joined from parts, and a second one in `framework-answers.ts` passed, while §7 named the scan as the check that no source file but `errors.ts` sets a status from 500 up. `apps/app-api/test/failure-answers.test.ts` now counts every `HTTP/` of the sources, in any case and in any kind of text or comment: there is one, in `framework-answers.ts`, the status line of `parserAnswer`, whose status is the variable that it looked up; and `parserAnswer` writes, for every code of `PARSER_REFUSALS` and for a code outside it, the status of the table, below 500. The scan of `.code(…)` and the other ways to set a status now also reads `.writeHead(…)`, whose status must be written out below 500, as the review noted that no scan read it; the one call, of the stream of events, writes `200`. §7 now says what the test reads: every status that a source sets or writes, and every `HTTP/`.
4. **ADR-0016's "With end users this answer is given at the headers" no longer followed the 404 that it describes (P3).** The sentences on the router's and the parser's refusals stood between them, so that the sentence read as if the hook that authenticates gave those refusals, and "come before any hook too" suggested that the 404 does, which with end users the `onRequest` hook gives. The sentence of #298 now follows the 404 again, and the router's refusals "come before any hook, and so are given to every caller as the 404 is".

## Refuted

None: each of the four candidates held.

## Tests

- `apps/app-api/test/framework-answers.test.ts`: new, the log of a request from a peer that is not trusted names its address and `Host`, for a routed request, an unknown route, and the router's two refusals; extended, the log from the trusted proxy with two forwarded addresses and hosts, and the upper bound of `responseTime`.
- `apps/app-api/test/failure-answers.test.ts`: the count of every `HTTP/` of the sources, the status line of `parserAnswer` from its table, and `.writeHead(…)` in the scan of the statuses that are set.
- Mutations, each failing its test: in `forwardedClient`, the host's condition without `trust(peer, 0)` (the test of the peer that is not trusted); `proxyAddr(raw, () => true)` (both tests of the log's client); `responseTime: performance.now()` and `responseTime: Date.now()` in `answerRouterRefusal` (the test of the log of a refusal); a status line `'HTTP/1.1 503 …'` in quotes in `app-instance.ts`, one joined as `'HTTP/' + '1.1 503'`, and a second template literal with `503` in `framework-answers.ts`; the status of `parserAnswer`'s line written out as `503`, and as `statusCode + 100` (the test of the status line); `raw.writeHead(503, …)` and `raw.writeHead(reply.statusCode, …)` in `routes/model-events.ts` (the test of the statuses that are set).

## Validation

- Targeted: `framework-answers.test.ts`, `failure-answers.test.ts`, `request-log.test.ts`, and `trust-proxy.test.ts` passed, 142 tests; each mutation above failed its test.
- `pnpm check` passed after the last change (generator check, typecheck, lint, format check, documents, dependency-cruiser, unit tests, performance tests): 367 test files, 5,317 tests passed and 2 skipped; the performance tests 7 files, 24 tests.
- No smoke run in this round: the smoke suite runs in the pull request's CI, against HealthyData at `main`; the first round ran it on HealthyData `main` `7befee5`. No stack test was run in this round, as no source file changed.
- Not run: the GUI suite, as no GUI flow changed; `pnpm compare:archi`, as nothing that a view draws changed.

## Known limitations and follow-up

- The scan of the sources reads text: a status line whose `HTTP/` is itself split into parts, or a status set through a name that the scan does not know, still passes it. The reviews hold that part, as AGENTS.md's "The checks behind the rules" says of the rules that a check holds only in part.
- As before: the three answers outside the error shape, [#443](https://github.com/SynArch-NL/WebArchi/issues/443); the request's bytes in the line at `trace`, [#352](https://github.com/SynArch-NL/WebArchi/issues/352).

## Merging main

Merging `main` after issue #352 (pull request #442) conflicted in `apps/app-api/src/request-log.ts`: the logger's options keep both this change's serialiser with the trusted proxies and #352's hook `withoutQueryOfReplySentTwice`, and the file's header names both. `docs/testing.md`'s item on the level `trace`, which #352 wrote, now names the app-api's own handler of an unreadable request in `apps/app-api/src/framework-answers.ts` as the writer of the line with the request's bytes, in place of Fastify's.
