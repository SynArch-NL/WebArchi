# Commit summary: the review fixes of a panel that keeps what it shows (#596)

The first own review of the pull request for #596. Seventeen findings stood after the check of each: one P1, six P2, and ten P3; none was refuted. Sixteen are fixed. The seventeenth, about the scope of the issue, was for the owner.

The owner decided on 2026-12-28 that nothing can be changed in a panel until it is read again ([summary](commit-summary-596-panel-keeps-content-read-only.md)). That settles the findings 1 and 2, and the one about the scope. What this commit made for the first two has gone.

The branch has `main` merged in, and the branch of #573 (pull request #616), which holds the branch of #571 (pull request #620).

## Scope

Which answers a panel remembers, and where the note stands.

## Findings

1. **After an own edit, the kept field showed the text from before it, and the next text overwrote the stored one** (P1), and
2. **a second change of a legend undid the first, and a number set back to what the control showed was not sent** (P2). Neither can be made: every control waits until the panel is read again.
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

### For the owner

- **The change does more than its issue says** (P2): three more places, the held Unlink, and the issues that the touch Validator keeps. The owner's decision holds for the comparable places too, and the issue names them.

## Tests

- `keptContent.test.tsx` and `keptPlaces.test.tsx`: the findings 3 to 11.
- `tests/gui/specs/touch-shell-sheet.spec.ts`: a walk by the keyboard through the sheet of a concept that cannot be read, in which the note covers no control with the focus.
- Mutations: 37 one-line changes, each of which failed a test.

## Validation

- `pnpm check` passes: 7,941 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite on a fresh smoke stack with Trilibre `main` at `337f3a1`: 174 of 174 steps. The GUI specs `properties`, `touch-shell-sheet`, `formatting`, and `touch-shell-style`: 35 of 35 flows, on the desktop and the three touch projects.
- Looked at in Chromium with recorded answers, on a phone and a tablet: the walk through the sheets of a view and of a concept, with no control under the note; and Access... on the desktop, in which the field goes up by 17 px at a note of 34 px.
- Not run: the other GUI specs, which run in the pull request's CI; WebKit; and a screen reader.
- After these runs only this summary changed.

## Known limitations and follow-up

The limitations are those of [the summary of what waits](commit-summary-596-panel-keeps-content-read-only.md).
