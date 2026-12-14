# Commit summary: the own review of a reader's drag of a Properties row (#412)

## Scope

The own review of pull request #515 at its first commit. This summary records that review and changes no code.

## Review and outcome

No finding. The reviewer checked four things:

- Every way that a row can be dragged follows `canEdit`: the row's `draggable`, its drag start, the drag over a row and over the table, and the drop.
- Each check has an assertion that fails without it.
- The comparable drags that the commit summary names behave as it says: the view, the palette, the touch shell's handles, and its property list.
- `apps/web/test/propertiesTab.test.tsx` passes at the head.

Three candidates were refuted:

- **A drop marker that stays until `dragend` when the role changes during a drag.** It also stays when an editor drags out of the table. Nothing is sent, and no notice appears.
- **Tests that might pass without the change.** They do not.
- **The summary's claims about the comparable drags.** They hold.

## Validation

- The reviewer ran `apps/web/test/propertiesTab.test.tsx`: 18 of 18 passed.
- No stack ran for this review. The first commit's smoke run used HealthyData `7befee5`.

## Known limitations

None new.
