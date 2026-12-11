# Commit summary: the fixes of the fourth review of the Validator's IDs to repair (#459)

Refs #459.

## Scope

The agent's own review of the commit that makes an open view and the selection follow a repaired ID (`commit-summary-459-review-fixes-3.md`) kept three findings after the refutation (one P2, two P3) and refuted two candidates. All three are fixed here, in the web only.

## The findings and what changed

- **P2, the touch shell: the old address of a repaired view stayed open under an error** (`apps/web/src/touch/TouchView.tsx`, `apps/web/src/model/idRepair.ts`). The view did not count as gone while its ID was in a set of IDs that this client had changed away, which only an Undo emptied: so after a repair, Back (or a link) to the old address showed the cached old scene, editable, under "The view could not be read", instead of leaving it with "The view no longer exists." and opening the picker. Now the view itself remembers, for as long as it is mounted, that this client gave its ID away (`leaving`): the touch view is mounted per ID, so only the read again during the route's own move to the new ID is not taken for a deletion; the old address opened again mounts a new view, whose 404 leaves it as any view that is gone. The set and `isChangedAway` are removed.
- **P3, the touch shell: the components selected in the view were dropped** (`apps/web/src/touch/TouchModel.tsx`). The route's move to the new ID started the view without a selection. Before the move, the selection is now given to the view of the new ID (`selectInView`), as a Validator issue gives its component, so the components stay selected after a repair, its Undo and its Redo, as ADR-0007, choice 10, says.
- **P3, the classic shell: the replaced tab opened with nothing selected** (`apps/web/src/workbench/Workbench.tsx`). The tab of the new ID now opens with the figures of the old view that the workbench's selection names (`select`, as a switch from the touch shell hands them over), when the old tab was in front of its area; the view and Properties agree again. A tab behind others in its area gets none, so that showing it later does not overwrite a selection made since.

## Refuted candidates

- The classic shell's address keeps the old view ID after a repair: the address is the link that opened the workbench, not kept in step with the tabs; closing or deleting a view leaves it too.
- The workbench's last view panel keeps the closed tab's ID: the view in front falls back to the active panel and then to the view in front of an area, which is the new tab.

## Tests

- `apps/web/test/touchTools.test.tsx`: the old address opened again after a repair leaves the view with its notice and opens the picker (fails with the set of IDs changed away restored); the route follows the repair, its Undo and its Redo (fails when the view ignores `leaving`); the components selected by Select All are still selected under the new ID (fails without the handover to `selectInView`). The routes of the repair are now a helper shared by the three tests.
- `apps/web/test/workbench.test.tsx`: a figure selected in the view is still selected in the tab of the new ID (fails with `select` left out).

## Validation

- Targeted: `touchTools`, `workbench`, `validator`, `touchShell`, and `touchModel` (102 tests in five files) pass; every mutation named above makes its test fail. Prettier and ESLint pass on the changed files.
- `pnpm check`: see the pull request's validation (run after this commit was made).
- No smoke run in this round: the smoke suite and the whole GUI suite run in the pull request's CI. The last local smoke run was the one of the first commit, with HealthyData `7befee5`.

## Known limitations and follow-up

- As before, another client does not follow a new ID (ADR-0007, choice 10).
