# Commit summary: the review fixes of the button Read Again (#634)

The own review of [the change](commit-summary-634-read-again.md) had five findings (2 P2, 3 P3), none refuted, all fixed here. The first two pull against each other, so one rule answers both.

## Findings

1. **The focus fell to the page as the note went, when the keys had come to the button from nothing** (P2): from a control that the note itself had disabled, or after a change to another window and back.
2. **A second Enter on the button, or a held one, landed in the control that got the focus back** (P2). In Set Password... of a user it submitted the form, and in a text it made a new line. Fixed with the first: the focus that the keys took to the button stays at the place of the note as that goes, and is given to no control. The keys go on from there, and the place takes no room, and is gone once the focus leaves it. A screen reader says "This has been read again." there. ADR-0016 has the rule.
3. **With an older failure the button was there while the browser is offline, and a press showed nothing** (P3). The note now says that the browser is offline, whatever failed before, and has no button till it is back.
4. **No test held that the focus stays where the user went after a press** (P3). One does now.
5. **The header of `panelReads.ts` did not have the button among the ways in which a failed read is made again** (P3). It does.

## Tests

`apps/web/test/keptContent.test.tsx`: the place of the note in both shells, also when the reads are answered while another window has the focus; the focus of a user who went on; and an older failure as the browser goes offline, with the focus on the button. Eleven one-line changes, which take out each part, each fail a test. The walk by the keyboard in `touch-shell-sheet.spec.ts` ends at the place of the note and presses Enter once more.

## Validation

- `pnpm check` passes: 8,374 unit and component tests (2 skipped) and the 32 of the performance suite. After it, that the place of a note takes no room, with the tests of the kept panels (282), the types, and the linter.
- In Chromium with recorded answers: the button by the keyboard in the Properties and in Add Multiple Properties, with an Enter and a Space after the answer, which changed and closed nothing; Shift+Tab then goes to the control before the note.
- Not run: the GUI suite, which the pull request's CI runs, WebKit, and a screen reader.

## Archi

Nothing ported.

## Known limitations and follow-up

None.
