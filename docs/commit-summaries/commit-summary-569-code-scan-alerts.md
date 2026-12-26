# Commit summary: the alerts of the code scan are judged by a rule

Refs #569.

## Scope

The code scan had 26 open alerts on `main` that nobody had judged; seven went with pull request #576. This change removes six more where the code is as simple without them, and records who looks at an alert, when, and what a red code scan on a pull request means. The judgement of each of the others has gone to the owner, with whom the list and its dismissals are.

## Main changes

- `packages/healthydata-client/src/api.ts` and `packages/app-api-client/src/index.ts`: the slashes at the end of the base URL go by a pattern that begins at the first of them only, so that it takes one pass over the text. What it answers stays the same. The base URL is the installation's setting or the page's own origin.
- `apps/web/test/validator.test.tsx` and `packages/model-rdf/test/xml-text.test.ts`: the tests compare texts, where they built an expression from one.
- `packages/core/test/label-expressions.test.ts`: `replaceAll` for a text with one `$`.
- `docs/testing.md`, "The code scan" under "CI": what the scan reads, what a red one means, and what to do with an alert. A row in the second table of `docs/adr/README.md` records the rule.

Comparable places: `scripts/lib/healthydata-access.mjs` takes the slashes off the smoke stack's address in the same way now. `scripts/lib/production.mjs` trims the slashes of the repository's own paths by such patterns; the scan has no alert there, and they stay.

## Archi

Nothing ported.

## Validation

- A new test in each of the two clients: several slashes at the end, slashes inside the URL that stay, and a long URL by a time limit far above what it takes. Each fails with the pattern of before (by its time), with one that takes a single slash, and with one that takes every slash.
- `pnpm check` passed on the change with `main` at `eb83e576`, with 6,039 unit tests (2 skipped) and 32 performance tests. After it, two sentences of the documents changed; their formatting and `pnpm docs:check` passed again.
- Not run: the smoke suite and the GUI tests, as nothing changes in the behaviour of the app-api or the web, so no stack ran and there is no Trilibre commit to name; the CI run of the pull request runs them.

## Known limitations and follow-up

- #569 stays open until the dismissals are done. The limits of requests, which several alerts are about, are decided in #296 and #303; the alerts on those routes are settled after both.
- An alert whose line changes may come back under another number and is then judged again.
