# Commit summary: the review fixes of a panel that keeps what it shows (#596)

The first own review of the pull request for #596. Seventeen findings stood after the check of each: one P1, six P2, and ten P3; none was refuted. Sixteen are fixed here. The seventeenth, about the scope of the issue, is with the owner.

The branch has `main` merged in, and the branch of #573 (pull request #616), which holds the branch of #571 (pull request #620). #573 made one rule of what a field shows around its edit, on which the first two fixes build.

## Scope

What a user can do in a panel that stays while its read gets no answer: which text and which options an edit goes on from, and which edits meet a conflict; which answers a panel remembers; and where the note stands.

## Findings

1. **After an own edit, the kept field showed the text from before it, and the next text overwrote the stored one** (P1). The editing counted as at rest once the reads after an edit had ended, also when they had failed. Now it is not at rest while a read that shows got no answer (`EditingContext.tsx`), so a field shows what was applied in it until a read is answered, and the next text goes on from that.
   - Where an older text shows, as in a field whose tab was away or in the classic table of properties, an edit of it is not moved on over the own edit any more: it meets the conflict (`packages/editing/src/own-versions.ts`). A control tells the value that its edit was built on (`builtOn`), so that the second text of the same field is moved on.
   - The message of such a conflict says that the edit was made on what showed from before an earlier change of the user's own. It blamed "perhaps someone else" before, also for the conflicts with an own edit that existed already.
2. **A second change of a legend undid the first, and a number set back to what the control showed was not sent** (P2). The controls of a legend show the options that were applied last until the reads after them are answered, and an edit is built on those (`useLegendOptions` in `apps/web/src/views/styleControls.ts`). This settles the legend for #570 too.
   - An edit of the one option was chosen over a conflict: the arrows of a number field make one edit each, so a conflict would refuse the second press of an arrow.
   - A value that is typed is sent also when it equals the one that was read last, while a read gets no answer.
3. **The content that a `404` overtook came back, for several objects, when the tab was opened again** (P3), and
4. **a `403` that came while the panel did not show was forgotten** (P3). The query client of the app remembers both for the query, whoever made the read (`apps/web/src/api/queryClient.ts`, `panelReads.ts`).
5. **New Multiple... showed old property keys without a word** (P3). It has the note now, in both shells.
6. **The note covered the control with the focus** (P2). What scrolls keeps the room of the note free, and a control that has the focus as the note comes over it is scrolled into view (`KeptContent.tsx`).
7. **In a dialog the typed field moves as the note comes, against the statements** (P2). A dialog lies in the middle of the window and grows by the note, so what is above the note goes up by half its height. The header of `KeptContent.tsx`, the first summary, and the pull request say so now. The note stands below all of the dialog, so nothing in it moves apart.
8. **Access... said the same note twice** (P3), and
9. **the Analysis tab announced it twice for one failure** (P3). What lies in a panel hands its failures over to the panel, which has one note at one place. Access... has one note for both of its reads.
10. **Tests that were missing** (two P2, one P3): that the note is announced once, that the touch Validator offers no repair while it validates again, that the reads of the views and those of Move To… are each looked at, and that the gallery has a note of its own.
11. **An answer such as a `400` keeps the content, which was recorded nowhere** (P3). ADR-0016 and the header of `panelReads.ts` say it, and a test holds it for a `400`, a `409`, a `414`, and a `422`.
12. **Two statements in ADR-0016** (P3): one pointed at the wrong point, and one said that every edit carries versions, which a change of property keys does not.
13. **Two summaries of #571 were rewritten** (P3). They are as they were.

### Not fixed

- **The change does more than its issue says** (P2): three more places, the held Unlink, and the issues that the touch Validator keeps. The owner has the choice in the issue. This change follows the first option there: the panel stays usable.

## What a second edit does while the read after the first gets no answer

| Edit in a kept panel | The second edit |
|---|---|
| Name, Documentation, Purpose, a note's text, Strength, a label expression: in the same field | goes on from the text applied, and is made |
| The same in a field that shows the older text, as after another tab | meets the conflict; the same text again is made |
| The name or the value of a property: a field of the touch shell | as the texts above |
| The name or the value of a property: a cell of the classic table, which shows the older text | meets the conflict; the other cell of the row is made |
| New at the end | adds another row; both show once a read is answered |
| New after a row, Remove, a move, a name or a value, after an own change of the list | meets the conflict, as before |
| Remove of a row whose value was changed | removes the row |
| New Multiple..., and Remove or a move of several rows, after an own change of the properties | meets the conflict, as before |
| Sort by Name | sorts what is stored, unless the rows that show are in order |
| Specialization, access type, Directed, junction type, viewpoint, router | the later choice is stored; the control shows the older one until a read is answered |
| A format of one choice: a colour, an opacity, a line width, an alignment, an image | the later choice is stored |
| A legend | keeps the options applied before; in controls that show older ones, meets the conflict |
| The line and the arrows of a plain connection, and the font dialog, also after a change of the font colour | meets the conflict |
| The ARM settings and the default colours and figures of a model | meets the conflict, as before |
| A text after an own import, a change of property keys, or a deleted specialization | meets the conflict, as these do not tell which values they set |
| A role in Access... | names the user by the ID; the later choice is stored |

The other parts of #570 stay with that issue: that two changes of the default colours, or of the line and an arrow, are both kept.

## Tests

- `apps/web/test/ownEditUnread.test.tsx`, new, 29 tests, against an app-api that stores the edits and compares their versions as the real one does: the texts, the properties, the legend, the line, and the font of the table above, in both shells where both have them, with a typing that began before the read was answered and was applied after it.
- `packages/editing/test/own-versions.test.ts`: which edits keep their version, one test for each kind of text, and for the formats. `appliedValue.test.tsx`: what a colour, a number, and a text show until a read is answered. `legend.test.tsx`: the version that an edit expects while another one waits.
- `keptContent.test.tsx` and `keptPlaces.test.tsx`: the findings 3 to 11.
- `tests/gui/specs/touch-shell-sheet.spec.ts`: a second text on a concept that cannot be read, and a walk by the keyboard through the sheet, in which the note covers no control with the focus.
- One test of `legend.test.tsx` waits for the read after each option now, as the next one is built on the option before until then.
- Mutations: 37 one-line changes, one or more for each fix and for each test that was missing. Each fails a test.

## Validation

- `pnpm check` passes: 7,941 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite on a fresh smoke stack with Trilibre `main` at `337f3a1`: 174 of 174 steps. The GUI specs `properties`, `touch-shell-sheet`, `formatting`, and `touch-shell-style`: 35 of 35 flows, on the desktop and the three touch projects.
- Looked at in Chromium with recorded answers, on a phone and a tablet: the walk through the sheets of a view and of a concept, with no control under the note; and Access... on the desktop, in which the field goes up by 17 px at a note of 34 px.
- Not run: the other GUI specs, which run in the pull request's CI; WebKit; and a screen reader.
- After these runs only this summary changed.

## Known limitations and follow-up

- For the length of the one read that follows every edit, an edit from a control that shows the older text is moved on, as before #596.
- A choice that is refused while an earlier edit is not read yet stays in its control, beside the message, until a read is answered. So does a text that an Undo took back.
- The property list of the touch shell sends no text that its row had as read, so a name or a value that is typed back to that is not sent until a read is answered (#570).
