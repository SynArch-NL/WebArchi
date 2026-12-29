# Commit summary: the note of a panel that could not be read again has a button (#634)

A panel, a list, or a dialog whose later read got no answer keeps its content with a note, and nothing can be changed in it until it is read again (#596). When only that read failed, the user had to select something else, or leave the window and return, to have it made again. Now the note has a button **Read Again**, in both shells and at every place that has the note. The owner asked for it on 2026-12-28.

## Main changes

- `apps/web/src/KeptContent.tsx`: the note is a text with a button beside it (`ReadAgain`). It makes the reads that failed again, found by their failures, which the note has already, so no place had to change. In a dialog those of the panel under it are among them.
- While they are under way the button says "Reading…" and takes no second press.
- A press leaves the focus where it was, so a field goes on being typed in and nothing counts as left. When the keys took the focus to the button, it goes back to where it came from as the note goes.
- While the browser is offline there is no button: the browser holds the read, and makes it itself once it is back.
- The button is large enough for a finger on a touch screen (`KeptContent.module.css`).
- ADR-0016 has the button, and no longer among what was not chosen.

No read repeats itself, as #580 decided. The message of the open model above the panels keeps its own way: it is read again every 15 seconds.

## Tests

- `keptPlaces.test.tsx`: at every place of its list, in both shells, a press of the button alone brings the answer.
- `keptContent.test.tsx`: in each shell, a press reads what failed again, once and nothing else, a second press while it is under way does nothing, and the text with its caret is typed on; the focus that the keys took to the button goes back; a dialog has the reads of the panel under it made too, and another note does not; and no button while the browser is offline.
- Six one-line changes, which take out each part, each fail a test.
- GUI flows: `properties.spec.ts` and `touch-shell-sheet.spec.ts` press the button, and the walk by the keyboard through the sheet ends at it.

## Validation

- `pnpm check` passes: 8,369 unit and component tests (2 skipped) and the 32 of the performance suite. After it only that flow and this summary changed.
- The smoke suite on a fresh smoke stack with Trilibre `main` at `4dbfd38`: 174 of 174 steps, and the 12 flows of `properties` and `touch-shell-sheet`, on the desktop and the three touch projects. A first run, on a busy machine, had the validation of the dataset stop at its 10 s limit, and a flow in which Playwright's own tap scrolled the sheet; the flow taps at the button's place now.
- Looked at in Chromium with recorded answers: the note with its button on a phone and in the workbench, in the light and the dark theme, and a tap by which the field keeps its focus and the sheet its place.
- Not run: WebKit, a screen reader, and the comparison with Archi's images, as nothing of a view is drawn in another way.

## Archi

Nothing ported.

## Known limitations and follow-up

None.
