# Commit summary: the own review of a view's refusal of another model's drag (#414)

## Scope

This summary records the own review of pull request #516 at its first commit. It changes no code.

## Review and outcome

No finding. All five candidates were refuted.

The reviewer checked the following:

- **The type's name stays distinct.** The model's type is the hex of its ID, so it holds only lowercase ASCII. A browser's lowercasing therefore leaves it unchanged.
- **The new handler runs after headless-tree's handler.** headless-tree sets its data in the row's drag start, and the new handler on the element around the rows runs after it as the event bubbles up. This also holds for a drag started from a row's child.
- **A cancelled drag carries no model type.**
- **Other drop targets are unaffected.** `ViewEditor` is the only place in the source that takes `TREE_DRAG_FORMAT`. The model trees take no drag from outside (#428).
- **The checks at the drop stay.** `dropAt` and `addFromModel` both still check the model. A mutation that removes them and the gate at the drop fails both tests of another model's drag.

## Validation

- `packages/editing/test/tree-drop.test.ts` passed, 17 of 17.
- The views tests of a drop from the tree passed.
- No stack ran for this review. The first commit's smoke run used HealthyData `7befee5`.

## Known limitations

None new. A tab opened before this change still starts drags that a view refuses, as the first summary records.
