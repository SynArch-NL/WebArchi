# Commit summary: review fixes of GUI tests measuring a figure until it is there

## Scope

The fixes of the Claude review of pull request #52 (`test/gui-box-race`), review 5786325396: the full form, as the change is test code, by the code review skill at high effort. That run had no verifying pass, so the agent tried to refute each of its ten findings itself first. Seven survived and are fixed; three are not.

## Changes

1. **The baselines that were still one-shot reads** (findings 1, 2, and 4): the width before the resize in `diagram-editing.spec.ts` ("resizes a figure right after moving it…") and `acceptance.spec.ts`, and the precondition of Default Size in `diagram-editing.spec.ts`, read `boundingBox()` once and turned `null` into 0, so a check could pass without checking anything. They read through `boxOf` now; the reads inside `expect.poll` stay, as polling covers them.
2. **`reachesPay`** in `connections.spec.ts` (finding 3) answered `false` for a detached connection, so its `false` checks after Cancel and after the undo could pass at once. It measures through `boxOf`.
3. **`boxOf` waits as long as before for the element** (finding 6): it first waits for the element to be shown (`locator.waitFor`, within the test's timeout, as a plain `boundingBox()` waited for it to be attached), and only then polls for the box within the `expect` timeout.
4. **One `middleOf`** (finding 9): the three copies in `acceptance`, `arm`, and `connections` are one export of `tests/gui/support.ts`.
5. **The commit summary** (finding 10) said 41 reads and that `widthOf` and `reachesPay` already polled; both were wrong. `commit-summary-gui-box-race.md` is corrected: 44 calls of `boxOf` after these fixes, and the baselines named.

## Not fixed

- **Finding 5, a figure without a box in `generate-view` now fails:** intended. The figures are drawn when the test measures them; a figure without a box is a fault that the silent skip hid.
- **Finding 7, the symptom rather than the cause:** a non-null box of a node about to be replaced lies where the new node will be, as the read draws the same view; the waits on the view's state (`settled()`) stay where they are. Stable nodes across a read are the web app's question, recorded as follow-up in the first summary.
- **Finding 8, the race test may no longer race:** `boxOf` waits only when the handle is detached at the moment it is measured, where the test failed before; when the handle is there, the resize starts at once, as before.

## Validation

`pnpm --filter ./tests/gui typecheck`, `pnpm exec eslint tests/gui`, and `pnpm format:check`: clean. The full suites on a clean local smoke stack under the machine-wide lock, HealthyData `main` `4cbd110` (`pnpm healthydata:check` green): 138 of 138 smoke steps, 112 of 112 GUI tests.
