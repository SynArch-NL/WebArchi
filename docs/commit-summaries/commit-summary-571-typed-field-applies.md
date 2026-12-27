# Commit summary: what is typed in a field applies when its field goes (#571)

Closes #571.

## Scope

What a user typed in a field and did not enter was lost without a message when they pressed another figure. The diagram takes the press and changes the selection before the field loses the focus, so the field left the page with what it held, and React hears no blur of a field that it removes. Now it applies once, to the object that it was typed for, by one rule for both shells.

The issue names the touch shell's fields and the colour picker of the classic shell. The classic shell turned out to lose its other fields in the same way: its name, documentation, label expression, and property cells, at a press on another figure. Only its number fields applied, by an event of the browser that React does not hear, and a press on the background, which leaves the field first. The shared rule covers them all.

## Main changes

- **The rule** (`apps/web/src/model/leaving.ts`): `useLeaving` applies what is typed or chosen when its field goes or shows another object, with what the field was given last, so for the object that it was typed for. The text fields (`draft.ts`), the number fields (`numberField.ts`), and the colour pickers (`colourPicker.ts`) of both shells use it, and the cells of the classic Properties tab.
- **Another selection has fields of its own.** The keys of the style's controls (`selectionKey`, `styleControls.ts`), of the label expression in both shells, and of the classic panel name every selected object. An opacity typed for two figures applied to a third one that was added to the selection meanwhile, and a label expression typed for one figure of a concept to another figure of it.
- **Back** ends a typing without applying it while the screen stays, as before. A move to another screen reaches the same code, and now applies it (`useTyping`).
- **Escape** in a touch field gives the typing up, as back does (`onFieldKey`, `ObjectFields.tsx`). In a sheet over the page it closes the sheet as well, as before.
- **An object that is gone** (`EditingActions.leaving`, `apps/web/src/editing/goneObjects.ts`): a field goes also because its object was deleted. Nothing is sent once a read did not find the object, and when only the app-api finds that it is gone, no message shows. Of several figures of a view, those that are left get the edit.
- **A user who may only read now** changes nothing: `run` asks the access as it is, also for an edit that an earlier render made, and the reader's message shows.
- The classic label expression is no longer sent again at every blur after a refusal gave it back.

## Choices

- **Escape** discards in the touch shell's fields only. On the sheet beside the view it did nothing before, and what was typed was lost at the next tap. The classic panel keeps ignoring it, as Archi's text fields do (`PropertySectionTextControl`).
- **No message for an object that is gone,** as it went from the screen by itself. An edit that the user entered still tells of it.
- **A field that goes because its read failed** applies what was typed so far, rather than losing it. The first review changed that: such a field sends nothing (`commit-summary-571-typed-field-applies-review-fixes.md`). Since #596 the panel stays with its field when the read gets no answer.

## Archi

No code was ported. The rule follows `PropertySectionTextControl`, which applies a text on `FocusOut`, whatever takes the focus.

## The comparable places

- **The names edited in place,** in the view (`LabelEditor`) and in the model tree (`treeRename.ts`), stay when the selection changes and are left by a blur. They are unchanged.
- **The dialogs** (the managers, the font, a new view) close by their own buttons, which take the focus first, and have a cancel of their own. They are unchanged.

## Tests

- `apps/web/test/leaving.test.tsx`: a field of each kind in both shells (a name, a text of several lines, a property value, a number, a colour of an open picker, a label expression), without a blur before: at another figure, at the background, at another view, and at a switch of the shell in the touch shell; at another selection and at none in the classic one. And what leaves nothing behind: an invalid or unchanged value, Escape, Enter, a refusal, a reader, and an object that is gone; and several objects.
- `colourPicker.test.tsx`, `appearance.test.tsx`, and `touchStyle.test.tsx` expected that such a value is dropped; they now expect it to be applied to its object. Four tests of other files ended while something was typed, which now sends an edit as the test ends: they type it back.
- GUI flows, with real presses: `touch-shell-style.spec.ts` on the three devices (an opacity at a tap on another figure, a name at a tap on an empty spot) and `formatting.spec.ts` in the classic shell. One Undo takes each back.

## Validation

- `pnpm check` passed on the final code: 7,397 unit tests passed and 2 skipped, and the 32 performance tests passed.
- On a fresh smoke stack with Trilibre `main` at `f1d63cd`: `pnpm smoke:integration` passed its 174 steps, and the GUI specs `touch-shell-style`, `touch-shell-back`, `touch-shell-model`, `touch-shell-views`, `formatting`, and `properties` passed 56 tests, with one skipped, the drag out of the folder view, which a phone does not have. Only the ends of four unit tests and this summary changed after that run.
- In Chromium, with the app against the fixtures of the unit tests, before and after the change: a name, a documentation, an opacity, a label expression, and a colour of an open picker, in the classic shell by the mouse and in the touch shell by the mouse and a finger, at another figure and at the background. Before, 21 of the 30 lost the value; now each is sent once, for its object. Also a connection, the sheet's button, a swipe, back, Escape, the other tab, another view, the library, and the sheet over the page.
- Mutations: 35 one-line changes to the code, each of which fails a test.
- Not run: the rest of the GUI suite, which CI runs, any browser but Chromium (WebKit waits for #206), and the comparison with Archi's images, as nothing is drawn in another way.

## Known limitations and follow-up

- As before, a text field shows the old value between an edit and the read that brings it, so a figure selected again at once shows the old name for that moment.
- A text that a refusal gave back is lost when its field goes, as #571 leaves it.
