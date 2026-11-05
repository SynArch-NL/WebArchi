# Commit summary: GUI tests measure a figure until it is there

## Scope

On 2026-11-05 the smoke job failed four times on documentation-only changes (pull request #50 three times, the run on `main` at 12:56 once), always in one GUI flow: `specs/diagram-editing.spec.ts` "resizes a figure by its handle…" (`Received: 0` for the width after the resize) or `specs/connections.spec.ts` "adds, moves, and deletes the bendpoints…" ("The figure has no box"). With `CI result` required by the ruleset, such a flake blocks every pull request. The user reported the red smoke on 2026-11-05. Branch `test/gui-box-race` from `main` at `f011634`.

## Cause

The trace of the run on `main` shows it: Playwright resolved the bendpoint handle as a visible `<circle data-bendpoint="move">`, and `boundingBox()` answered `null` right after. After an edit the view is read again and its SVG nodes are replaced, so a node found a moment ago can be detached when it is measured; `Locator.boundingBox()` then answers `null` instead of waiting. The screenshot of the resize failure shows the group resized as intended: the app did its work, the measurement came at the moment of the redraw. The tests read every box once and threw (or read `0`) on `null`.

## Changes

- **`tests/gui/support.ts`:** `boxOf(locator)` measures with `expect.poll` until there is a box and returns it (typed `Box`); a figure that never gets one still fails, with the locator in the message.
- **Every one-shot `boundingBox()` of the GUI specs** (`acceptance`, `arm`, `clipboard`, `connections`, `diagram-editing`, `formatting`, `generate-view`, `quick-add`, `select-actions`, `templates`, `views`; 44 calls of `boxOf` after the review fixes) goes through `boxOf`, and the `null` checks after them are gone. In `generate-view` a figure without a box was skipped silently; it now fails. The reads inside `expect.poll` stay (`widthOf` as polled, and the undo of the resize); the one-shot baselines of `widthOf` and the predicate `reachesPay` went through `boxOf` only with the review fixes (`commit-summary-gui-box-race-review-fixes.md`).
- **The resize flow** measures the new width and height with `expect.poll` until the edit is drawn, instead of once.

No flow, assertion, fixture, or app code changes otherwise; the tests check what they checked.

## Validation

- `pnpm --filter ./tests/gui typecheck` and `pnpm exec eslint tests/gui`: clean.
- The full suites on a clean local smoke stack under the machine-wide lock, HealthyData `main` `4cbd110` (`pnpm healthydata:check` green): 138 of 138 smoke steps, 112 of 112 GUI tests. The first attempt stopped at the HealthyData clone: `scripts/lib/healthydata.mjs` clones over SSH by default, which this machine does not use; `HEALTHYDATA_REPO_URL` was set to the HTTPS address for the run.
- The flake was seen in CI only, about one run in two on 2026-11-05; a green run shows that nothing broke, not that the race is gone. The trace explains the cause, and the fix removes the single read it depended on.

## Known limitations

- The app replaces the SVG nodes of a view when it reads the view again after an edit; the tests now wait for that. Whether the engine should keep its nodes across a read (stable keys) is a question for the web app, not fixed here.
- `DEFAULT_HEALTHYDATA_REPO_URL` is an SSH address; on a machine with HTTPS and a credential helper the stacks need `HEALTHYDATA_REPO_URL`. A follow-up can make the default HTTPS.
