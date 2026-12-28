# Commit summary: what is typed stays when someone else removes something else (#623)

Closes #623.

## Scope

Two cases in which a text that the user was typing went, with the notice of #571, although its own object and its own property were still there:

1. **Another object, in the classic shell without Link to Editor.** The user selected a figure in a view, then a concept in the model tree, and typed its name. Someone else removed the figure, and the Properties showed the view in place of the concept.
2. **Another property, in both shells.** The user typed a value for a property, and someone else removed one before it. The cells were known by their place, so the cell went.

Now the field stays, with its text and its focus.

## Main changes

- **A view** (`ViewEditor.tsx`) tells the workbench of a selection that a read of the view changed, as when a component left it, only while the workbench's selection is still of components of that view. Before, one of the two ways to it asked nothing, and the other took the same concept, selected in the model tree, for the view's own selection.
- **The model tree** (`TreeRows.tsx`) had the same case the other way round, found while comparing: a concept selected in the tree, then a figure in a view and its name typed, and the concept deleted by someone else. It now tells what is left of its selection only while the workbench still has that selection.
- **The list of properties** has its rule in one new module for both shells, `apps/web/src/model/propertyIds.ts`. A property has no ID, so the list gives each one its own, which it keeps from read to read. The name and the value tell which property it is, and the order among equal ones; for several objects, the name. When they do not tell, as when one of two equal properties went, the property counts as gone and the text goes with its notice: it never goes into another property. A property that was changed at its place, in a list that is as long as before, is still that property.
- **The Properties tab** (`PropertiesTab.tsx`) and **the touch shell's list** (`PropertyList.tsx`) go by these IDs, for the cell and also for the selected rows, the row that a choice with Shift goes from, a dragged row, and the open `⋯` of the touch shell. Remove and Move Up acted on the property that had come at the place.

What the edit sends is as it was: the place of the property and the version of its object, both of when the typing began (ADR-0014). The app-api compares the version before it looks at the place, so it takes no place of an older list. After someone else's change of the object, the edit is therefore a conflict that a message tells, and nothing is stored.

No Archi source was ported. Deviation from Archi: none; Archi has one user per model.

## Tests

- `propertyIds.test.tsx` (new): the rule by itself; a value typed in both shells while someone else removes, adds, changes, or moves properties; two equal properties, both ways; the user's own edit of the name that is read meanwhile; the selected rows with Remove; the touch shell's menu; and a cell of several objects. Its app-api keeps what is stored and refuses another version, so each test sees that no other property was changed.
- `leavingWorkbench.test.tsx`: a figure that leaves the view while the name of a concept of the tree is typed, for another figure, for the figure of that concept, and with the linked tree; and the tree's concept that goes while the name of a figure is typed.
- `leaving.test.tsx`: the touch shell, whose sheet does not depend on the selection of the view behind it, does not have the first case.
- `keptWaits.test.tsx`: a cell that was left in a panel that could not be read, when the property before it is gone by the answer. The case "is gone" of an existing test now takes away the property itself; before, it took away the one before it, which is the defect of this issue.

Each of these changes makes at least one test fail: the view's check left out, or by the concept as before; the tree's check left out; equal properties that go on when fewer are left; a property changed at its place that counts as gone; the cell of several objects not held while an own edit is read; and several objects known by their values too. With the two components as they were, 17 tests of `propertyIds.test.tsx` fail.

## Compared

The Properties Manager goes by the key, the Specializations Manager by the ID, the options of a legend and the controls of the style by their names, and the dialog of ARM by what it opened with. None of them has the defect.

## Validation

- `pnpm check` passes: 8,667 unit and component tests (2 skipped) and the 32 of the performance suite, with the changes of #602 and #570 as they were in their pull requests then.
- The smoke suite passes with Trilibre `main` at `c20816e`: 174 of 174 steps. So do the GUI flows of what the change touches, `formatting`, `editing`, `tree`, `selection`, `live-updates`, `quick-edits`, and `properties`, and the touch shell's `style` and `model`: 75 passed, 1 skipped.
- Both of these runs on the stack were made before the last changes of #602 and #570 were merged into the branch, which met this change in `useSelection` of the model tree. The full check and the tests of the model tree were run after it.
- Not run: the rest of the GUI suite, which the pull request's CI runs. No GUI flow makes the two cases themselves; the component tests hold them.

## Known limitations and follow-up

- After a conflict the text is gone, as for every text (ADR-0014). Whether a property that nobody changed should be stored instead, at its new place, is a question for the owner in the pull request.
- With Link to Editor on, a figure that leaves the view, also by the user's own Delete from View, leaves the Properties on the concept that the tree marks, where the view showed before.
- For several selected objects, a value cell that is opened with Tab right after a change of the last name that they share goes with its notice, as the objects are read one after the other. It was so before this change.
