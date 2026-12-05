# Commit summary: the third review of the installation-values check, without findings (#291)

## Scope

The own review of the second round's fixes of pull request #394 (issue #291), commit `6dbeb07`, "Claude review", round 3: a review of that commit's changes to the check and the tests. No finding; nothing is changed in code, tests, or documents by this workset, which records the review.

## What was reviewed

- `scripts/lib/installation-values.mjs`: the home-folder pattern's lookbehind for a file URL now takes the scheme in any case and an optional host (`file://`, `file:///`, `file://<host>/`); a URL of another scheme is still not searched, as its comment and `docs/testing.md` say. The other alternatives of the pattern are unchanged.
- `scripts/lib/installation-values.test.mjs`: the four file-URL cases and the lower end of the allow-list's first range are tested; the fixer's mutations (the old lookbehind, a moved range start) fail them.
- `apps/app-api/test/codes.test.ts`: the two loops build their clients from RFC 5737 documentation addresses. The first loop makes `CODE_REQUESTS_PER_ADDRESS` (3) clients, none equal to the fixed client of the next assertion; the second makes as many distinct clients as before. Neither test depends on a client's address being private.

## Validation

- The second round's validation stands: `pnpm check` green on `6dbeb07` (338 test files, 4,787 tests passed, 2 skipped; 6 performance files, 20 tests); a flaky test outside this pull request that failed once in an earlier run is recorded in that round's summary and under issue #384.
- No smoke or GUI run: no app code changed. No HealthyData commit is named.

## Known limitations and follow-up

None new; the limits of the check are those that `docs/testing.md` lists. Option 2 of #291 (the history) stays open, as the issue says.
