# Commit summary: the second external review of the drop beside the folder view (iteration 23, #194)

## Scope

This commit holds the fix for the external review of `33c667b` on pull request #199 (#194). The finding was first refuted where possible; it stands and is fixed here.

## Finding and change

1. **A drop on the message after an edit counted as a drop on the view.** That message offers its Undo over the bottom of the canvas, outside the stage, so the earlier fix, which looked for controls in the stage, missed it. The controls over the canvas are now looked for in the whole shell, with its messages (`role="status"`). Test: after a drop, a second drop on the message offers nothing (`touchModel.test.tsx`).

## Validation

- `pnpm check` passed: 3098 unit tests, with 1 skipped.
- The model's GUI flows ran on the smoke stack with HealthyData at `origin/main` `8b47fbe`, with the build fix of #196 in the tree: 11 passed and 1 skipped (the phone, where the folder view covers the view).
