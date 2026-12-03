# Commit summary: the review fixes of the binding documents and their checks (#309)

## Scope

The own review of pull request #343 at its head `0c02db0`, round 1: reviewers for correctness, security, tests, and documentation, then a second pass that tried to refute every finding. 12 findings survived (2 medium, 10 low), and 1 candidate was refuted. All 12 are fixed here; for finding 3 the fix is the wording, and the bound it points at belongs to issue #294, on which the finding is recorded.

The branch is `docs/309-rules-say-what-code-does`.

## The findings

1. **The unit tests did not count every route against its row** (medium; held). ADR-0011, the agreements §2, and `AGENTS.md` said they did, but the search, the find, the snapshot, the model library, and what label expressions add to a folder, the views of a concept, and a view had no count. `apps/app-api/test/read-bounds.test.ts` now counts them:
   - the model library in 1 call, and the caller's grants in 1 more;
   - the search in one call per class group, the specializations, the use of the matching elements and of the matching relationships in views, and the features of the folders; one more with a property criterion; and with a type filter;
   - the find in the model's own triples, the class groups, the specializations, and the features of the folders;
   - the snapshot of a copy in the view's reads and one more;
   - on a copy of Archisurance with a label expression on every folder and component: a folder at most 3 more (reached), the views of a concept at most 4 more, a view at most 9 more (reached), the search 3 more (1 with a property criterion), and the find more than 3, as it renders every concept and view and reads their properties in chunks.

   The counts showed two rows that said less than the code does: a folder's label expression adds chunks to the search and the find, and the model library reads the caller's grants beside the models. Both rows now say so. ADR-0011 names which test file counts which rows (`reader.test.ts`, `read-routes.test.ts`, `validation.test.ts`, `read-bounds.test.ts`); the agreements and `AGENTS.md` point to it; and the header of `read-bounds.test.ts` no longer says that `reader.test.ts` counts the others.
2. **A restored Validator validates while the model opens** (medium; held). The classic workbench keeps its layout per browser, and a Validator in it validates when it is mounted again. The behaviour stays: Archi's Validator validates when its view is created (`ValidatorView.createPartControl`), and the issue changes no client. The GET rule in `AGENTS.md` and the agreements §2 now says that the classic workbench's Validator validates when it opens, also when the workbench reopens it with the user's layout, and ADR-0011's section on the validation says the same. Whether a restored Validator should wait for the user instead is a choice named on the pull request.
3. **The image of a view has no shared cap on its HealthyData calls** (low; partly held). The new text read as if the image route kept to the 12 calls at the same time of one read; it does not, as every image is a read with its own permits. ADR-0011's section on the image now says so, and says that nothing bounds how many images a view shows, and that the read smoke holds the image of every view of its models to the 10 s of a read. The bound itself is issue #294's item "The view image", on which this finding is recorded. Refuted in the verification: that nothing measures the route's duration (the read smoke does), and that the 10 s is a server timeout of this route alone (it is the budget of every read).
4. **The lint rule let `iri.slice(model.length + 1)` and `iri.replace(prefix, '')` pass** (low; held). `eslint.config.mjs` now also refuses a `slice`, `substring`, or `substr` from `x.length + n`, and a `replace` or `replaceAll` by nothing of a template, or of a name that says IRI, prefix, base, or model. It refuses nothing in `apps/app-api/src` as it is. The test has these forms among the refused, and a regular expression and a constant one replaced by nothing, and `value.slice(0, value.length - 1)`, among the allowed. §6 now names the forms that the rule refuses, and that an IRI built from a variable that holds its segment passes it.
5. **§7's 503 causes left some out** (low; held for the provider). The list now names `ProviderUnavailable`, the codes of `GET /api/metamodel` (`MetamodelLoading`, `MetamodelNotInstalled`, `MetamodelMismatch`), and the 503 of an import's `ConflictingChange`.
6. **The issue's one identity module became two without a recorded reason** (low; held). §6 now gives the reason: each module sits beside the vocabulary whose IRIs it makes, the mapping's (ADR-0007) and `acc:` (ADR-0016). The pull request names the deviation among its choices.
7. **The rule test ignored severity and scope** (low; held). It now checks that both dependency-cruiser rules are errors and counts only their errors, and that the lint rule is an error with the same options in files at every depth of `apps/app-api/src`. With the lint rule set to `warn` and `shared-web-not-to-shells` to `info`, three of its six tests fail.
8. **The misses were not counted** (low; held). `read-bounds.test.ts` counts a missing folder in the label preview (one call more than a folder that exists) and the image of every view of the kitchen sink stored without its images' bytes (two calls per image).
9. **The read smoke still allowed eight more calls for label expressions** (low; held). `tests/integration/read-smoke.mjs` says and adds nine, as ADR-0011's row does; the smoke's bound is one call looser.
10. **The README promised the check behind each rule** (low; partly held). It now says "the check behind each rule that has one". The app-api's row in §2 names `app-api-no-database-drivers`, and a sentence below the table says that a rule naming no check is kept by review. Refuted: that "never writes triples directly" has no cited check; §2 cites the client rule for it.
11. **The GET rule cited ADR-0016 for a callback that may make a user** (low; partly held). The ADR does not contradict it, but it is not the explicit source. `AGENTS.md` and §2 now say that the callback may make the user when the installation provisions users from the provider, and cite the end-user authentication plan §2.9 beside ADR-0016.
12. **A known limitation that is still work linked no issue** (low; partly held). The limitation in `commit-summary-309-rules-say-what-code-does.md` now links issues #318 and #332, which hold the lint rule against `fetch(` in the web app. That earlier summary is changed because a link that `AGENTS.md` requires was missing. Refuted: that nothing tracks the work.

## Changes

- `apps/app-api/test/read-bounds.test.ts`: the counts of findings 1 and 8; a reader over a copy of Archisurance with label expressions and over the kitchen sink without its images' bytes; the client beside the reader, for the catalog and the grants.
- `eslint.config.mjs` and `scripts/lib/architecture-rules.test.mjs`: findings 4 and 7.
- `tests/integration/read-smoke.mjs`: finding 9.
- `docs/adr/0011-read-models-over-healthydata.md`: the rows of the model library, the search, and the find; which tests count the rows; the validation and the image of a view.
- `AGENTS.md` and `docs/development-agreements.md` (§2, §6, §7): findings 1, 2, 4, 5, 6, 10, and 11.
- `README.md`, `docs/testing.md`, and `commit-summary-309-rules-say-what-code-does.md`: findings 7, 10, and 12.

No code of the app-api or the web changed: what a route answers, stores, or calls is as before.

## Validation

- Targeted: `pnpm vitest run apps/app-api/test/read-bounds.test.ts scripts/lib/architecture-rules.test.mjs` passed, 20 tests; `pnpm exec eslint apps/app-api/src` passes with the extended rule. With the lint rule set to `warn` and a dependency-cruiser rule to `info`, three tests of the rule test fail; restored, they pass.
- `pnpm check` passed: the generator check, typecheck, lint, formatting, the architecture rules, 3415 unit tests with 2 skipped (290 files), and the 20 performance tests.
- No smoke run: no fix changes what a route answers or stores, and the read smoke's change loosens one bound by one call, to the row of ADR-0011. The stack run of the first commit (HealthyData `main` `f6071c6`, all 156 steps) stands.

## Known limitations and follow-up

- The image of a view runs its image reads without a shared cap, and a view has no bound on its images: issue #294.
- The lint rule is a heuristic: an IRI built from a variable that holds its segment, or a prefix in a variable named otherwise replaced by nothing, passes it, and review keeps the rest.
- A Validator that the user left open validates while the model opens, as Archi's does; whether it should wait for the user is a choice on the pull request.
