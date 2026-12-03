# Commit summary: the documents state the status as it is today, and a check holds them to the tree (#292)

## Scope

Issue #292, a high finding of the quality review 2026-12 (#333). The documents that every next session starts from stated a status that the code had left behind: the README presented single sign-on (iteration 20b) as waiting for the choice of a provider, while its code is on `main` since 2026-11-13; four plans opened with "Nothing is built yet", "No code changes", or "Now: pull request #31 open"; the development plan pointed 21 times at `docs/todo.md`, which no longer exists, listed merges of October as "Waiting for the user", and kept a backlog of items without an issue; several sentences waited for something that has happened; and the layout lists missed `packages/oidc-mock`, `tests/gui`, and two of the four stacks. Nothing checked any of it.

The branch is `docs/292-status-as-today` from `main` at `ce52d8d`.

## Changes

**Status: link the milestone, state no status of open work.**

- **`README.md`:** the status line names what is finished (M1, M2, the two shells, the sign-in) and links the milestones and the issues. The roadmap table keeps its results and gives, per milestone, the iterations done before the milestones existed and a link to each later iteration's milestone; the list below it says what each milestone holds, without "nearly done" or "once the provider is chosen", and adds the plans' milestones (performance, authentication extensions, dependency updates, the quality review).
- **`docs/development-plan.md`:** the status line points to the milestones. The 21 mentions of `docs/todo.md` are gone: the refinements say how many worksets they had, and the five "Waiting for the user" lines of iterations 13 to 17 are "Afterwards" lines with what happened (the merges #18 to #21, the image of legends and the comparison with Archi 5.5's Validator dropped by the user on 2026-11-09 with #65, the two edits over the mutation budget #84, the reference exports #85). Iteration 20's result says that pull request C was #45. §8 step 5 no longer asks to update a status in the README.
- **The word "backlog"** names no item without an issue in the plan, the measurements, `docs/testing.md`, or the plans: the preferences dialog is #88, Set Concept Type #87, the drill-down #89, files dropped on the tree #90, the import at the capacity budget #94, the two edits over the budget #84; the legends and the Legend tool were built in iteration 13; the large writes were accepted (the ADR index, "The mutation budget"); the mutation token was closed by HealthyData's authentication; the smoke stack's collected models end with `pnpm stack:test:down`; branch protection is the ruleset of `main`; G5 of the performance plan is named by its measurement. The three items without an issue (share links with permissions, template collections per user, a grant to everyone) are put before the user in **#339**, with where each stands and the advice per item, and the development plan and the end-user authentication plan point to it.
- **The four plans' openings:**
  - `docs/performance-plan.md`: a status line per phase: A to F carried out with their issues, C4 dropped, F2 and F7 changed, F3 not built, B5 and phase G waiting for the decisions #79 and #80, with the milestone.
  - `docs/touch-shell-plan.md`: T1 to T11 built (#169 to #179) but for the WebKit run (#206), Modern UI the first shell, the rest in the milestone, the current design in ADR-0020 and section 2.
  - `docs/end-user-authentication-plan.md` and `docs/healthydata-authentication-plan.md`: closed as records ("carried out"), with the pull requests or issues that carried them out and where the current design is (ADR-0016, ADR-0017, and sections 2.9 and 10.3 for single sign-on; ADR-0015 and `infra/docker/README.md`). The HealthyData plan's "Now" row of section 5 names the day it was written.
- **`docs/development-agreements.md`:** §2 says "local accounts, and single sign-on through OpenID Connect" instead of "later OpenID Connect"; §13 points to the milestones.

**Sentences that waited for something that happened:** the touch shell's measurement "follows after #73" (README; the plan's T11 line "came after #73"); "issue #112 finds the cause" (agreements §9: the cause was removed with #76 and #112, with the measured first edit); "slow while #73 and #74 are open" (the touch plan's risks: both built, with T11's measurement); Node 26 "scheduled to become LTS" (`docs/technology-choices.md`: LTS since October 2026, the move is #91); the XSDs' terms "before redistributing them" (`docs/archi-analysis.md` and the plan's risks: decided on 2026-10-18); ADR-0017's "until then the preview runs the previous version" (rolled out on 2026-11-02, pull request #48).

**Layout and commands:** the layout lists of the README and agreements §5 name `packages/oidc-mock`, `tests/integration` and `tests/gui`, and the four stacks. The README's description of `pnpm check` names all its steps, and its environments table has the production stack and the demo, with the start commands in their session (`pnpm stack:session pnpm stack:preview:update`; the smoke stack in one session with its run).

**The check of the documents, `pnpm docs:check`** (`scripts/check-docs.mjs`, Node built-ins only):

- `scripts/lib/doc-paths.mjs`: every path of this repository in backticks exists, over the Markdown that Git tracks or would add, but `docs/commit-summaries/` and `archi-master/`. A span is such a path when it starts with a top-level folder or file of the repository and goes below it; a line number or an anchor is left off. To avoid false alarms it does not take a span in a fenced code block, a placeholder or glob (`<…>`, `{…}`, `$`, `*`, `?`, `...`), a URL, white space, a path under `.cache/`, `node_modules/`, or any other name that is no top-level entry (an installation's or another machine's files), a path that Git ignores (a build's output, asked with `git check-ignore`), and a span right after the word "branch".
- **Files of another repository** (HealthyData's `docs/operations/pki.md`, `scripts/pki/…`, and the documents that `AGENTS.md` and the agreements name as sources) are named with a link to them on GitHub, which the check skips: at `main` where the text means the current file, at the commit that a record names otherwise (`edf0f0c` and `6098e25` for the two plans, `a896b3c` for the measurement of iteration 4, whose file HealthyData has renamed since). Each link was checked to resolve.
- **A file that was removed** is named with a commit that has it, `<commit>:<path>` as `git show` takes it: the spike of iteration 6 (ADR-0012, `docs/measurements/iteration06-engines.md`), the web's old text catalogue (ADR-0013), and the client credential of W1 (the HealthyData plan). Two paths were wrong and are corrected: `apps/web/src/exchange/ImportReport.tsx` (moved with #177) and `DiagramCommandFactory.java` under `diagram/commands/` in `THIRD_PARTY_NOTICES.md`.
- `scripts/lib/repository-layout.mjs`: the layout lists of the README and agreements §5 name every folder under `apps/` and `packages/` that holds a file Git tracks or would add, and none that is gone.
- `package.json`: `docs:check`, in `pnpm check` after the formatting. `.github/workflows/ci.yml`: the `checks` job runs it as a step of its own, and the `changes` job runs it for a pull request that changes documentation only, which skips the checks job (with the Archi submodule, whose files the documents name, and Node, without installing the dependencies).
- `docs/testing.md`: the check as a test layer with its rules, the `checks` job and the documentation-only path of CI, and `pnpm docs:check` among the minimum checks of a documentation change.

## Choices for the owner

- **The README and the plans state no status of open work; they link the milestones** (the review's question 2 in #333). The roadmap keeps "done" only for the iterations done before the milestones existed, which cannot go stale.
- **Two plans stay open with a status line and two are closed as records** (question 3 in #333): the performance plan (decisions #79 and #80 open) and the touch shell plan (its milestone open) have a status line; the two authentication plans are records.
- **The rules of the check:** which spans count as paths, a link for a file of another repository, `<commit>:<path>` for a removed file, the word "branch", and ignored paths skipped. A link is checked by nobody; the check holds only this repository's paths.
- **CI runs the check for a documentation-only pull request** in the `changes` job, which so checks out the Archi submodule and sets up Node for such a pull request. Without it, a documentation-only pull request could break a path and leave the failure to the next pull request with code.
- **The layout lists are part of `pnpm docs:check`** besides the unit test that the issue asks for, so that the same documentation-only path covers them; the test holds the agreements' list as well as the README's.
- **#339:** whether share links with permissions, template collections per user, and a grant to everyone are still wanted; the agent's advice is to drop the first two and wait with the third.

## Archi sources

None ported. `THIRD_PARTY_NOTICES.md` now names the existing path of `DiagramCommandFactory.java` in `archi-master/`.

## Tests

- `scripts/lib/doc-paths.test.mjs` (16 tests): the documents read; code spans of one and two backticks, a lone backtick, fenced blocks of backticks and tildes, a span in a link to an address and in a link in the tree, the word before a span; which spans are paths (line numbers, anchors, `./`; no top-level name, placeholders, globs, URLs, `..`, a branch, `<commit>:<path>`); the report of missing paths, with Git asked once about the missing ones and the ignored left out.
- `scripts/lib/repository-layout.test.mjs` (5 tests): the block after its marker, the folders below each top, the folders of the files, a missing folder, a gone folder, a list or top that is not there, and the lists of this checkout against its `apps/` and `packages/`.
- `scripts/lib/ci-workflow.test.mjs` (2 new tests): the `checks` job runs every command of `pnpm check` in its order, `pnpm docs:check` among them; the `changes` job checks out the submodule, sets up Node from `.nvmrc`, and runs the script of `docs:check`, each only for documentation, after the classification.

Shown to fail without the change, then restored (`git diff` equal before and after): with the documents of `ce52d8d`, `node scripts/check-docs.mjs` exits 1 with 57 paths in 15 documents (29 times `docs/todo.md`, 21 HealthyData files, 7 removed or moved files) and the two layout lists without `oidc-mock`, and the layout test fails on both lists; with the workflow of `ce52d8d`, and again with its `package.json`, the two new workflow tests fail.

## Validation

- `pnpm check` passed: the generator checks, typecheck, lint, formatting, the new `pnpm docs:check` (61 Markdown files, two layout lists), the architecture rules, 3408 unit tests with 2 skipped, and the 20 performance tests.
- `node scripts/check-docs.mjs` on the tree: the paths of 61 Markdown files exist, and both layout lists match.
- The targeted tests `pnpm vitest run scripts/lib/doc-paths.test.mjs scripts/lib/repository-layout.test.mjs scripts/lib/ci-workflow.test.mjs`: 40 passed.
- `pnpm exec prettier --write` and `eslint` on the changed scripts, the workflow, and `package.json`; `git diff --check` clean.
- The text of #339 was checked for names of persons and details of an installation or the environment.
- No smoke run, so no HealthyData commit applies: the change is documents, a script that reads them, its tests, and two steps of CI. No smoke test, round-trip test, golden image, fixture, or runtime contract reads what changed, and the app-api, the web, and the stacks are untouched. The `changes` job's new steps do not run on this pull request: it changes code, so they are skipped, and they first run on a pull request that changes documentation only. Their shape is held by the workflow's tests, and the `checks` job runs the same script (corrected by the review fixes, `commit-summary-292-review-fixes.md`).

## Known limitations and follow-up

- The check sees a span on one line only, and neither reference-style links nor the targets of Markdown links; a link to another repository is not checked. On a file system that ignores case, a path in the wrong case passes locally and fails in CI.
- §11 of the development agreements lists the steps of the `checks` job without the new one; #309 rewrites that section, and this change leaves it alone.
- The development plan still holds the results of iterations 2 to 17; rewriting it as a description of the current state is not part of #292's acceptance criteria, and is #346 (corrected by the review fixes; this line first named step 6 of #333, which does not hold it).
- The decisions of #339, #79, #80, #84, and #85 are the user's; the documents point to them.
