# Commit summary: the review fixes of the Magic Connector's menu and another dialog (#644)

## Scope

The review of this issue's change (correctness, security, tests, and documentation, by one reviewer) left two findings, both reproduced with a test and fixed here.

## Changes

- **An import and the menu waited for each other for ever** (P1). The dialog of Import CSV and that of Import Model stay open, and cannot be cancelled, until the import is stored. The import has its place behind the edit of the menu, and the menu waited until no dialog was open. The menu now waits only for a dialog that asks the user something, and lies over one that waits for its edit.
  - `useModalDialog` has the option `waits`, which `ConfirmDialog` passes on and both import dialogs give. `useTopDialog` takes the place of `useModalDialogOpen`: it gives the dialog on top and whether it asks.
  - `ContextMenu.tsx` puts such a menu into the dialog that it lies over, as what lies outside it is inert. When the dialog goes first, the menu comes back in the page with its entries and the focus.
- **The press that answered the menu of one view closed that of a view beside it** (P2). Menus that ask now take turns, in the order in which they came: `apps/web/src/menu/turnToAsk.ts`, new, which holds the whole rule.
- ADR-0014, "One question at a time", and `docs/testing.md` say all three cases. The ADR said that no dialog waits for an edit of the view, which the imports do.

Checked besides: no other dialog of the classic shell stays open until its edit is stored without a way to close it. The touch shell has the import's case with the sheets of `⊕`, from before this issue, which is about the classic shell: issue #699.

## Archi

Nothing ported.

## Tests

- `apps/web/test/menuUnderDialog.test.tsx`: each of the two imports is asked for before the menu comes. The menu then lies over the dialog with the focus. An answer stores the connection and then the import, and an Escape ends the menu alone, after which the import goes on. The menus of two views beside one another, either one first: one shows at a time, and both connections are stored.
- `apps/web/test/contextMenu.test.tsx`: a menu over a dialog that waits, that asks again, and that goes.

## Validation

- `pnpm check`: 10,044 tests passed (4 skipped), and the 32 of the performance suite.
- Not run here: the smoke suite and the GUI flows, which run in the pull request's CI. None of them opens this menu together with a dialog. So no Trilibre commit was used.

## Known limitations

- The touch shell has the import's case still (issue #699).
