# Commit summary: the review fixes of the questions of a view, one after the other (#619)

The own review of [the change](commit-summary-619-one-question-at-a-time.md) had five findings, all P3, none refuted. Four are fixed here, and one is an issue of its own.

## Findings

1. **Closing the picker of `Add…` in the moment in which the picker of `⊕` takes its turn left the view waiting.** The close took away whichever picker was set by then, and did not end the question of the one that never showed. From then on no edit of the view was sent. It closes only the picker that it was asked for now (`closePicker` in `apps/web/src/touch/touchConnect.ts`), and the other one shows.
2. **A `⊕` for which one relationship is valid waited behind an open picker,** though it asks nothing. It goes at once, as before the change: only a choice of two or more is a question (`chosenOf`).
3. **One pair had no test in the classic shell:** Archi's New Connection question and the menu of the Magic Connector. `oneQuestion.test.tsx` has it with either one first. It can only come with the connection drawn first, as a connection drawn after a Magic Connector waits for its edit.
4. **Two cases stay in which a press still closes the menu of the Magic Connector,** as on `main`: a dialog behind which no edit waits, and the question of a view in an area beside this one. Issue [#644](https://github.com/SynArch-NL/WebArchi/issues/644) has them, and ADR-0014 names it.
5. **Two lists did not name #619:** the flows of `arm.spec.ts` in `docs/testing.md`, and the issues that amended the bullet of ADR-0014. They do now.

## Tests

- `touchConnectDropped.test.tsx`: a picker whose turn comes as that of `Add…` closes, and a `⊕` with one valid relationship beside an open picker.
- `oneQuestion.test.tsx`: the pair of finding 3.
- Both changes of the source, taken back one by one, fail a test.

## Archi

Nothing ported.

## Validation

- `pnpm check` passes: 8,403 unit and component tests (2 skipped) and the 32 of the performance suite.
- Not run on this commit: the smoke suite and the GUI suite, which the pull request's CI runs.

## Known limitations and follow-up

- Issue [#644](https://github.com/SynArch-NL/WebArchi/issues/644), finding 4.
