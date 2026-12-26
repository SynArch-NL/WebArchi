# Commit summary: the second review's fixes of what is asked for after a waiting gesture (#510)

Refs #510, pull request #559. It builds on `docs/commit-summaries/commit-summary-510-review-fixes.md`.

## Scope

The findings of the agent's second review of pull request #559, of the first review's fixes: five after the refutation, which left one P1, two P2, and two P3. Three are fixed here, and one is settled by the documents. One of the P2 (review2-2, below) waited for a decision at this commit, and is fixed in the next one (`docs/commit-summaries/commit-summary-510-undo-across-views.md`).

## Findings and what changed

- **A question that another one replaced never ended (review2-1, P1).** A shell shows one question of the connections at a time. Of two connections drawn before the relationships of the first were read, the second question took the place of the first, and everything behind the first waited until the view closed. `ask` of `apps/web/src/views/viewEdits.ts` now knows the kind of a question, and asks the next of a kind only once the one before it is answered or ended.
  - New Connection, the Magic Connector's menu, and the touch shell's relationships are one kind, `connection`. With a kind each, the second menu would open beside the first connector's New Connection dialog, and a press in that dialog closes the menu, so that its connection would be lost.
  - ARM's question, the warning before a reconnect, and the touch shell's picker have a kind each. A question with none of its kind open is asked at once, as before.
  - The Magic Connector's menu reports its close a task later. By then the second menu may be open, which that report ended; it ends its own question now (`apps/web/src/workbench/views/ViewEditor.tsx`).
- **A direct edit overtook an older one (review2-3, P2).** The hold on Undo, Redo, and the direct edits ended with the gesture, while one of them could still wait in the view's order behind an edit asked for later. It ends now when nothing waits in that order any more (`queueStackBehind`). So of two formats of one object, the one chosen last is stored last.
- **A connection that is not made because its view closed (review2-4, P3)** still gives no notice. The notice of the dropped edits does not fit: it speaks of "the edit of this view after it", after a refused edit, and here none was refused. ADR-0014 says so now, and so does the pull request.
- **Known limitations without an issue (review2-5, P3).** The first round's summary, ADR-0014, and the pull request name [#573](https://github.com/SynArch-NL/WebArchi/issues/573), the question in a view behind another tab, and [#574](https://github.com/SynArch-NL/WebArchi/issues/574), a time limit for the other reads that an edit waits for.
- The first round's summary said that the order between two views is as on `main`, which holds for the edits of the other view and not for an Undo, a Redo, or a direct edit after them. It is corrected there, and in ADR-0014.

## Findings not fixed here

- **Undo right after an edit in another open view undoes the waiting gesture (review2-2, P2).** Fixed in the next commit, for Undo and Redo only (`docs/commit-summaries/commit-summary-510-undo-across-views.md`). The rule proposed for it lets Undo, Redo, and the direct edits go at once when the edit asked for last belongs to a view in which nothing waits. It was tried and is not in this commit, as it gives a wrong result in two cases, with an Order ▸ or a drop that waits in one view and a drag in another:
  - Undo twice: the first undoes the drag, and the second undoes the edit before the gesture, which is stored after that. So it is on `main`; without the rule, the two undo the gesture and the drag.
  - A format before the drag and another one of the same object after it: the second is stored first, and the older one stays. On `main`, and without the rule, the last one stays.

## Archi

Nothing ported. Archi asks its New Connection question while the connection is drawn, so its questions come one after the other too.

## Tests

- `apps/web/test/views.test.tsx`: two connections drawn before the relationships of the first are read, each with its own answer to New Connection, and the drag behind them; two Magic Connectors, each with its own choice, of which the first asks New Connection after the second menu; and two formats of one object while a connection drawn after the Order ▸ still waits.
- `apps/web/test/touchConnectDropped.test.tsx`: two drags of `⊕`, with both questions of each, and the drag behind them.
- Mutations, over the tests named #457, #476, #498, or #510 of these files and `touchMenus.test.tsx` (92): asked without waiting for the question before, 3 fail; New Connection alone asked so, 3; the touch shell's relationship alone, 1; the menu with a kind of its own, 1; the close of the menu ending the question that is open by then, 1; the hold ending with the gesture, 1.
- By reading only: the touch shell's New Connection question for an element that the view does not show, and its question of the relationship to a new element, which ask in the same way.

## Validation

- `pnpm check`: green, with `main` at `5467945c` merged in. Unit suites: 389 files, 5923 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- The smoke suite was not run locally in this round; it runs in the pull request's CI. No Trilibre commit was tested in this round; the one of the first commit's smoke run is in its summary.
- Not run: the comparison with Archi's images (`pnpm compare:archi`), as this changes no drawing.

## Known limitations and follow-up

- Review2-2, as above, fixed in the next commit.
- [#573](https://github.com/SynArch-NL/WebArchi/issues/573) and [#574](https://github.com/SynArch-NL/WebArchi/issues/574), and those of the first round: [#566](https://github.com/SynArch-NL/WebArchi/issues/566), [#567](https://github.com/SynArch-NL/WebArchi/issues/567), and [#568](https://github.com/SynArch-NL/WebArchi/issues/568).
- The hold now lasts as long as anything waits in the view's order, a question of a connection drawn after the gesture among it. An Undo or a direct edit waits for it so much longer.
