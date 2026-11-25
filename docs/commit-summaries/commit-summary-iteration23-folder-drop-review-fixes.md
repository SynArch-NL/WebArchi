# Commit summary: the external review of the drop beside the folder view (iteration 23, #194)

## Scope

This commit holds the fixes for the external review of `08a0722` on pull request #199 (#194). Each finding was first refuted where possible; both stand and are fixed here.

## Findings and changes

1. **The view's ID went into a CSS selector unescaped** (`[data-view="…"]`). An imported model's ID may hold a character that breaks the selector, which then throws during the drag. The canvas is now found by comparing each `data-view` with the ID, as the classic shell's Validator compares its keys.
2. **A drop on a control over the canvas counted as a drop on the view:** `⤢`, the Validator's count, the action bar, or a button of the details sheet. The object then landed under the control, out of sight. Every button, toolbar, and the details sheet over the canvas now take no drop. Test: the drop at `⤢` offers nothing (`touchModel.test.tsx`).

## Validation

- `pnpm check` passed.
- The model's GUI flows ran on the smoke stack with HealthyData at `origin/main` `8b47fbe`, with the build fix of #196 in the tree: 11 passed and 1 skipped (the phone, where the folder view covers the view).
