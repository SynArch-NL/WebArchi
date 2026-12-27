# Commit summary: the second review fixes of a panel that keeps what it shows (#596)

The second own review of the pull request for #596, of the [first round of fixes](commit-summary-596-panel-keeps-content-review-fixes.md). Eight findings stood after the check of each: one P1, five P2, and two P3. They show that the first round went too far. This round takes a part of it back and makes the rest smaller.

## Scope

What a second edit does in a panel that could not be read again. The first round answered that for the whole editing: in the versions that the client follows, in the rule of when the editing is at rest, and in the edits of a legend. Now the panel answers it for its own controls, and nothing changes for a panel that is read, whatever other reads get.

## Main changes

- **Taken back**, to what pull request #616 (`ce8cc91c`) has: `packages/editing/src/own-versions.ts`, `apps/web/src/editing/EditingContext.tsx`, `apps/web/src/model/propertyEdits.ts`, the edits of a legend in `apps/web/src/views/styleControls.ts`, the message that names the user's own change, and their tests. ADR-0014 and the row about whole settings in the index of decisions are as they were.
- **The panel tells its controls that it could not be read again** (`KeptControls` and `useKept` in `apps/web/src/KeptContent.tsx`), each control of the read of its own object:
  - In the classic Properties, the tabs of a concept go by the concept, and those of its figure by the view.
  - In the touch shell, the fields of a concept go by the concept, and not by its relations and views.
  - The Style tab of the touch shell goes by the view. It has the note too, as its controls can wait.
- **A field, a number, and a colour go on showing what was applied in them** until the panel is read again (`apps/web/src/model/appliedValue.ts`). The next text goes on from that one, with the version that the rule of #616 gives it, also after a write that failed.
- **A control that stores the whole of a value of which it changes a part waits** until the panel is read again, as Unlink does (the table below). A number that is being typed, a cell that is open, and a font dialog that is open go on.
- **A read that the browser holds while it is offline counts as one without an answer** (`apps/web/src/api/panelReads.ts`), from the moment that it is held until it ends. The note says "The browser is offline."
- ADR-0016 has the rule, and that a rule per edit was not chosen. `docs/testing.md` follows.

## Which controls wait in a kept panel

| Control | In a panel that could not be read again |
|---|---|
| The options of a legend, both shells | wait: each edit stores every option as read |
| The line and the two arrows of a plain connection, both shells | wait: each edit stores all three |
| The font dialog, both shells | does not open: it stores the font and its colour. Default of the font is one choice, and stays |
| A cell of the classic table of properties | does not open: it starts from the text as read. The touch shell has a field for each, which shows what was applied |
| Texts, numbers, colours | stay usable, and show what was applied |
| Specialization, access type, Directed, junction type, viewpoint, router, the other formats, a figure, an image, a role in Access... | stay usable: each stores one choice, of which the later one counts. The control shows the choice as read |
| The ARM settings and the default colours and figures of a model; New Multiple..., and Remove or a move of several properties | stay usable: they store a whole value, but the versions refuse a second edit of it since #304, so nothing is taken back |
| New, Remove, and a move of one property; Sort by Name | stay usable: New adds at the end, Sort sorts what is stored, and what goes by a place conflicts after an own change of the list |
| The managers of properties, specializations, and templates; the dialog of a user | stay usable: they send only what was changed in them |

## Findings

1. **After a write that failed for a moment, every later text in the field was refused** (P1). It goes on from the user's own text now, for a `503`, a `429`, no connection, and storage that takes no changes.
2. **A read of another object that failed kept a field from its own newer version** (P2). A field goes by the read of its own object alone.
3. **An option of a legend after an Undo stored the undone one again** (P2). Gone with the edits of a legend that are taken back.
4. **After an Undo of another edit of the same concept, the next text conflicts** (P2). Not fixed, see the limitations.
5. **A read that waits for the connection did not count** (P2). It counts, and the note shows.
6. **Rules without a test** (P2). Five of the six rules are taken back. The sixth, about another object that is gone for good or a panel that was closed, is held by the tests of finding 2.
7. **Default of the font was refused** (P3), and
8. **the message of an own conflict was not right in two cases** (P3). Both are gone with the rule and the message.

## Tests

- `apps/web/test/ownEditUnread.test.tsx`, written anew, 38 tests against an app-api that stores the edits and compares their versions, in both shells: a text after an applied one, after each kind of failed write, after someone else's change, and after an Undo; beside another object that gets no answer, is gone for good, or was closed, and beside the relations alone; offline; the legend, with a number that is being typed; and in the classic shell several objects, the figure of a concept, a cell, the line and arrows, and the font.
- `keptContent.test.tsx`: a held read, until it ends. `touchStyle.test.tsx`: the Style tab, whose opacity is stored also when it is set back to the number as read.
- Mutations: 34 one-line changes to the rule, to what each panel tells, and to each control that waits. Each fails a test.

## Validation

- `pnpm check` passes: 7,932 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite on a fresh smoke stack with Trilibre `main` at `337f3a1`: 174 of 174 steps. The GUI specs `properties`, `touch-shell-sheet`, `formatting`, and `touch-shell-style`: 35 of 35 flows, on the desktop and the three touch projects.
- Looked at in Chromium with recorded answers: the Style tab on a phone, with the note, also offline; and the classic Legend tab, whose controls are grey.
- Not run: the other GUI specs, which run in the pull request's CI; WebKit; and a screen reader.
- After these runs only this summary changed.

## Known limitations and follow-up

- **Before the read after an edit**, a second edit of a value that is built as a whole (a legend, a font, a line and its arrows) stores the parts as read, and takes the first edit back, as before #596. Issue #570 has it. So do a number of a legend and a font dialog that began before the read failed.
- **A field that goes with its tab and comes back in a kept panel** shows the text as read. A text that is typed on that overwrites the user's own one, which is not read yet, without a conflict.
- **After an Undo or a Redo of another edit of the same concept, folder, or model** in a kept panel, the next text conflicts, and the message says "perhaps by someone else". The client forgets its own changes of the object then, as before #596, where this lasted for one read. Nothing that is stored is lost; the field keeps the text until the panel is read again.
- **A value that was refused, or taken back by an Undo,** stays in its field, number, or swatch until the panel is read again, beside the message. The answer then shows what is stored, and a refused text goes with it.
- The property list of the touch shell sends no text that its row had as read, so a name or a value that is typed back to that is not sent until the panel is read again (#570).
