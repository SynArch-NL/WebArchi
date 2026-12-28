# Commit summary: an untouched cell of several values stores nothing (#632)

With several objects selected, a property whose values differ shows "(multiple values)", and an empty cell when it is edited. Enter, Tab, or a press elsewhere in the panel stored that empty text for all of them, also when the user had typed nothing, so going past the cell with Tab was enough to lose the values. Now a cell stores something only when the user changed it.

## Scope

The cells of the Properties tab in the classic workbench. A value that the user typed and took out again is still stored as empty for all the objects.

The touch shell edits the properties of one object at a time, so it has no such cell. The other fields that serve several objects (the label expression, the opacities, the colours) show the value of the first one and are an edit only after a typing or a choice, as before.

## Main changes

`apps/web/src/workbench/properties/PropertiesTab.tsx`: Enter, Tab, and leaving the cell ask the same question as a press on another object does since #571, whether the user changed the cell and to something else than it showed (`heldInCell`). The second question, which compared the texts alone, is gone.

## Archi

A deliberate deviation from `UserPropertiesSection` (`ValueEditingSupport.getValue` and `setValue`): Archi's cell of several values starts empty as well, and stores what it holds when it is left, so there the values are lost in the same way. Nothing in it tells the user, and nobody wants it. No code was ported.

## Tests

`apps/web/test/propertiesTab.test.tsx`: a cell of several values that is left untouched by Enter, Tab, Shift+Tab, and a press elsewhere stores nothing, and one in which something was typed and taken out again stores the empty value for both objects, once. A walk by Tab through the cells of two such properties stores nothing. All five fail on the code before; the walk and the four fail too when the question whether the user changed the cell is taken out.

## Validation

- `pnpm check` passes: 8,361 unit and component tests (2 skipped) and the 32 of the performance suite.
- Not run: the smoke suite and the GUI suite, which the pull request's CI runs, and the comparison with Archi's images, as nothing is drawn in another way.

## Known limitations and follow-up

None.
