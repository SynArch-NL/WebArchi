# Commit summary: main merged into the documents' status, after #309 and #295 (#292)

## Scope

Pull request #342 (issue #292) was worked in parallel with #343 (issue #309) and #340 (issue #295), which merged first. Both changed `docs/development-agreements.md` in the row of the app-api in §2's layer table, the one conflict (`AGENTS.md`, "Parallel pull requests": the branch stayed a draft until #343 merged, then got `main` merged in).

## Changes

- **The conflict, §2's layer table:** `main`'s row, which now names the dependency-cruiser rule behind "no database connection", with this branch's correction of "later OpenID Connect" to "single sign-on through OpenID Connect".
- **§11, "CI jobs":** names the documents' check that this branch adds, in the `checks` job and, for a documentation-only pull request, in the `changes` job. The first commit summary left §11 alone because #309 rewrote it; that is merged now.

No Archi source is involved.

## Validation

- `pnpm docs:check` on the merged tree: 61 Markdown files and 2 layout lists pass, the documents of #309 and #295 included.
- `pnpm check` on the merged tree: passed, 3464 unit tests with 2 skipped and the 20 performance tests. A first run beside a build of the preview timed out in `apps/app-api/test/read-bounds.test.ts` ("reads the views of a concept in at most 4 more calls", added with #309, under the default 5 s); it passed three times alone and in the second full run. Noted on #95, which holds the load-sensitive tests.
- Not run: the smoke suite, as only documents, the documents' check, and CI steps change; no HealthyData commit applies.

## Known limitations and follow-up

- #95: the timeout of the read-bounds test above.
