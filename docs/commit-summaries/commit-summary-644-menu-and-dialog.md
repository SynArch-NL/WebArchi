# Commit summary: the answer to another dialog does not close the Magic Connector's menu (#644)

Closes #644.

## Scope

In the classic shell, the menu of the Magic Connector closed at any press outside it, also at the press that answered a modal dialog over it. The connection that the user drew was then not made, and nothing said so. Issue #619 settled this for the questions of one view. This change settles it for the dialogs that take no part in those: that of Delete from Model, the question of a view in an area beside this one, and the dialog of another panel.

## Changes

- `apps/web/src/dialog/useModalDialog.ts`: `useModalDialogOpen` tells whether a modal dialog is open in the page. The hook opens every modal dialog of both shells and keeps the list of them already.
- `apps/web/src/menu/ContextMenu.tsx`: a menu with the new property `asks` does not show while a modal dialog is open. It stays mounted, so it comes back with its entries and with the submenu that was open, and gives the focus to what had it before the menu. What closes an open menu does not reach it meanwhile. One that comes while a dialog is open waits, where it used to be drawn inside that dialog.
- `apps/web/src/workbench/views/ViewEditor.tsx`: the Magic Connector's menu asks.
- ADR-0014, "One question at a time": the known limitation is now the rule, with what was not chosen. `docs/testing.md` names the test.

The other menus keep their behaviour: the user opened them, and no edit waits for them. The touch shell asks with a sheet of React Aria, which a press in a dialog leaves as it was (#618).

## Archi

Nothing ported. In Archi the menu and the dialogs are modal to one another, so the case does not occur.

## Tests

- `apps/web/test/menuUnderDialog.test.tsx`: each of the three dialogs, opened after the menu and before it. The user answers the dialog and then the menu, both edits are sent, and the focus is in the menu and then in the view. All six fail without `asks`.
- `apps/web/test/contextMenu.test.tsx`: a menu that asks steps aside and comes back with its submenu, is not ended by a press, a blur, or a resize meanwhile, and closes as any menu afterwards. A menu that the user opened still closes at a press in a dialog.

## Validation

- `pnpm check`: run with the review fixes, whose summary is `commit-summary-644-review-fixes.md`.
- Not run here: the smoke suite and the GUI flows, which run in the pull request's CI. None of them opens this menu together with a dialog. So no Trilibre commit was used.

## Known limitations

None.
