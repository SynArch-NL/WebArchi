# Commit summary: what is typed stays when someone else removes something else (#623)

Closes #623.

## Scope

Three cases in which a text that the user was typing went, with the notice of #571, although its own object and its own property were still there:

1. **Another object, in the classic shell without Link to Editor.** The user selected a figure in a view, then a concept in the model tree, and typed its name. Someone else removed the figure, and the Properties showed the view in place of the concept.
2. **Another property, in both shells.** The user typed a value for a property, and someone else removed one before it. The cells were known by their place, so the cell went.
3. **The model tree, in the classic shell.** The user selected a concept in the tree, then a figure in a view, and typed its name. The concept was deleted, and the Properties showed its folder in place of the figure.

Now the field stays, with its text and its focus.

## Main changes

- **Whose selection it is** is known now (`WorkbenchContext.tsx`): what is selected in a view is that view's own for as long as the view is open. Before, each panel guessed it from the objects, which another panel may show too: the same concept in the model tree, or a figure of the view in the Validator.
- **A view** (`ViewEditor.tsx`):
  - It tells the workbench of a selection that changed by itself, as when a component left it, only while the selection is its own.
  - A press on what is selected in it already, also with the right button or on one of its handles, or beside every figure, takes the selection back from another panel, as the active editor of Archi has the selection of its workbench. Before, the Properties stayed on the object of the tree, and a name that was typed then went to that. The engine tells of such a press (`onChosenAgain` in `packages/diagram/src/dom.ts`).
  - A view that is opened for a concept or a component, as from the Analysis tab, tells the workbench what it then has selected, when the selection there was its own.
  - When it closes, what was selected in it stays and is no view's own any more.
- **The model tree** (`TreeRows.tsx`) tells what is left of its selection only while the workbench shows an object that went, and not when that is a figure selected in an open view.
- **Link to Editor:** the tree that follows a view tells the workbench nothing any more, as Archi's does not (`TreeSelectionSynchroniser`, `isSelecting`). Before, it put the concept alone in the place of the view's selection. So the Properties of a figure now keep its own tabs, such as Appearance, with the link as without it, and several selected figures stay selected.
  - A view that comes to the front gives the workbench what is selected in it, and the tree shows the view, as Archi's `partActivated` has it. A press in the view that brings it to the front selects first, so then the tree shows what was pressed. Before, the view took its place a moment later, with what was typed for it. A press on the tab of the view applies what is typed in the Properties first, as without the link.
  - A view that comes to the front by itself, as the one before it closes, leaves the Properties as they are while the user is in a field, a dialog, or a menu.
  - A press in a view that is not in front counts as going on for a new object that was asked for before (#602), also when it is beside every figure.
- **Two figures of one concept** are one object for an edit of its name, its documentation, or its properties (`propertyEdits.ts`, `owners.ts`, both shells). Before, the edit named the concept twice, which the app-api refuses. With the link on, the tree hid that.
- **Delete from Model in a view** deletes the concepts of what is selected in that view, as its menu offers it and as Archi's `DeleteFromModelAction` does. Before, it took the selection of the workbench, which may be the tree's. Both shells find the concepts by one function (`conceptsOf` in `viewSelection.ts`).
- **The list of properties** has its rule in one new module for both shells, `apps/web/src/model/propertyIds.ts`. A property has no ID, so the list gives each one its own, which it keeps from read to read.
  - The name and the value tell which property it is, and the order among equal ones; for several objects, the name.
  - A property that was changed at its place, in a list as long as before, is the same while it still has its name or its value. When both are new, another one took its place.
  - What the user's own edits made of a property is known from their answer, so it stays the same when one read brings a new name and a new value.
  - When nothing tells which it is, as when one of two equal properties went, the property counts as gone and the text goes with its notice: it never goes into another property.
- **The Properties tab** (`PropertiesTab.tsx`) and **the touch shell's list** (`PropertyList.tsx`) go by these IDs, for the cell and also for the selected rows, the row that a choice with Shift goes from, a dragged row, and the open `⋯` of the touch shell. Remove and Move Up acted on the property that had come at the place.
- **The table of several objects** (`owners.ts`) stays as it was until all of them are read again. Before, a name that an edit gave them all was missing in between, and a cell opened after it could lose its row.

What the edit sends is as it was: the place of the property and the version of its object, both of when the typing began (ADR-0014). The app-api compares the version before it looks at the place, so it takes no place of an older list. After someone else's change of the object, the edit is therefore a conflict that a message tells, and nothing is stored. That is decided within the issue, as the owner chose it for a colour that is chosen while someone else changes the figure (#596).

No Archi source was ported. Deviation from Archi: none; Archi has one user per model.

## Tests

- `propertyIds.test.tsx` (new): the rule by itself; a value typed in both shells while someone else removes, replaces, adds, changes, or moves properties; two equal properties, both ways; the user's own edits that are read meanwhile, of the name and of both; the selected rows with Remove and with the arrow keys; Tab and a dragged row after the list changed; Remove, Move Up, and Move Down of the touch shell's open menu; and a cell of several objects. Its app-api keeps what is stored and refuses another version, so each test sees that no other property was changed.
- `leavingWorkbench.test.tsx`:
  - the name of a concept of the tree, typed while a figure leaves the view: another figure, the figure of that concept, and that figure with the link on;
  - the name of a figure's concept, typed while that figure leaves the view, with the link and without it;
  - the tree's concept that goes while the name of a figure is typed;
  - what is selected after a figure or its concept went: Delete from Model after Delete from View, a concept in a closed folder, a figure that Undo brought back, a concept of the filtered tree, and a concept whose view closed before;
  - a figure that is pressed in a view that is not in front, one that is pressed again after its concept in the tree, a press beside every figure, a right click and a drag of a handle, a view that comes to the front by a press on it, by its tab, and by itself, and a figure that a switch of the shell hands over;
  - a figure that the Validator tells of, and one edit for two figures of one concept.
- `newObjects.test.tsx`: a press on what the view has selected already, and one beside every figure while the view itself shows, are no going on (#602), so the new object that was asked for before is selected.
- `packages/diagram/test/dom.test.ts`: the engine tells of a press on what is selected already, of a marquee around it, and of a press on its handle, also while it is frozen.
- `leaving.test.tsx`: the touch shell, whose sheet does not depend on the selection of the view behind it, does not have the first case.
- `keptWaits.test.tsx`: a cell that was left in a panel that could not be read, when the property before it is gone by the answer. The case "is gone" of an existing test now takes away the property itself; before, it took away the one before it, which is the defect of this issue.

Each condition of the change was taken out by itself, and each time at least one of these tests fails.

## Compared

The Properties Manager goes by the key, the Specializations Manager by the ID, the options of a legend and the controls of the style by their names, and the dialog of ARM by what it opened with. None of them has the defect. The other actions of a view, such as Generate View For and Select in Model Tree, take the view's own selection already.

## Validation

- Four independent reviews, each later one of the state after the fixes of the one before: one P1, six P2, and one P3; one P1, six P2, and two P3; one P1, three P2, and three P3; and one P2. All are fixed here, but one P3, which is #649, and the last P2, which is the first limitation below. The two smaller points of the last review are fixed too.
- `pnpm check` passes: 8,807 unit and component tests (2 skipped) and the 32 of the performance suite.
- Before the fixes of the last three reviews, the smoke suite passed with Trilibre `main` at `7ef01d0`: 174 of 174 steps. So did the GUI flows of what the change touches, `selection`, `tree`, `editing`, `properties`, `live-updates`, and the views of both shells: 48 passed.
- Not run on the last state: the smoke suite and the GUI suite, which the pull request's CI runs. No GUI flow makes the three cases themselves; the component tests hold them.

## Known limitations and follow-up

- With Link to Editor, the Properties stay on the object of the tree when a view comes to the front by itself while the user is in a field. A press on the tab of that view then changes nothing, as it is in front already; a press in the view does.
- After a conflict the text is gone, as for every text (ADR-0014).
- The Properties show a failed read, for a moment or until the next selection, where an object that they show is deleted and neither a view nor the model tree tells what is left: [#649](https://github.com/SynArch-NL/WebArchi/issues/649).
