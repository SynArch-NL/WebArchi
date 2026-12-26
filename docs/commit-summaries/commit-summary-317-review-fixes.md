# Commit summary: the review fixes of the diagram engine's design and its one gesture (#317)

Refs #317. The review of pull request #564 at `79619fe`: a full review by angle (correctness; security and tests; documents and rules), after which another reviewer tried to refute each finding. 27 findings held, and no candidate was refuted as a whole. Three are about behaviour, nine about tests, and fifteen about documents.

## Scope

All 27 findings are fixed. Before that, `main` was merged into the branch.

## Changes of behaviour, in `packages/diagram/src/dom.ts`

- **A click whose release came outside the diagram is forgotten again** (correctness-1). A click on what is selected, and a viewer's press on the background, do not capture their pointer, so the diagram may never hear their release. The next press of the same pointer now forgets them before it looks at the button, as the engine did before this branch. A press with the middle or right button, or with the space bar held, no longer gives the old click its result. Only these two kinds are forgotten, and only by their own pointer. So a pen's drag or click goes on beside the mouse's middle button, as a gesture is one pointer's (the engine before this branch forgot the click there), and a connection goes on between its two clicks.
- **An older scene no longer takes the place of a newer one** (correctness-2). A scene that the host gives while a click is reported is taken at once, and the one that waited since the press is dropped. Before, the one that waited came after it.
- **A pointer that the browser takes away loses its own long press and tap** (security-tests-6), also while another pointer's gesture is under way. In the same lines, it no longer ends the long press of another finger or pen when no gesture is under way.

The arrow keys may move the selection from within such a callback, as the review also saw. That stays: it does no harm, and is reported after the rest.

## Tests

19 tests are new, and several are stricter.

- **The findings:**
  - a long press ends what its press began (security-tests-2);
  - a gesture captures its pointer and a click does not, for every gesture of the table (security-tests-3);
  - a destroyed diagram hears no key and reports no long press (security-tests-4);
  - a click on a resize handle reports nothing, and shows the scene that waited (security-tests-5);
  - a third finger that is gone ends the pinch, a tap works after the browser took both fingers, a finger that is gone is no long press, and the capture that is lost after a tap ends no connection (security-tests-7);
  - the tests of a connection's line fail when no line is drawn (security-tests-8);
  - no cursor is left after a release (security-tests-9);
  - the long press of a second pointer and of a finger beside a mouse (security-tests-10);
  - the fixed end of a moved source, the slop of the bendpoint and resize handles, and a bendpoint on the grid (security-tests-11);
  - the connect handle keeps its node while its component moves (docs-rules-6).
- **Found while each rule of ADR-0012 was tried:** four times, the tests that the ADR names passed with the rule broken.
  - The nodes of moved objects were compared by their content, so new nodes passed. They are now the same nodes.
  - No test noticed that the cursor showed the handle of another direction where an end of a connection is nearer.
  - "Drops the waiting moves when it is destroyed" looked at a report that would not have come anyway. It now has a move whose frame would report.
  - Nothing held that `destroy` reports the moves by the keys and leaves no wait for them.
- **Mutants:** six more in `scripts/lib/mutants.mjs`, 19 for the engine now.

## Documents

- **`docs/adr/0012-diagram-engine.md`** is written again from start to end, for a reader who did not write the engine. The terms are explained first, and the paragraphs are short. From the findings:
  - what does not come through `listen` or `eachAfter`: the mouse's move of the view, which is d3-zoom's, and the engine's own waits (docs-rules-1);
  - the space bar as a state, and the mouse's move of the view outside the one gesture (docs-rules-2);
  - what a click on an object does (docs-rules-3), the pinch outside the table of rules (docs-rules-4), what frozen, read-only, and a viewer each allow (docs-rules-8), and what d3-zoom is (docs-rules-9);
  - the words, and what each shell turns on for a finger (docs-rules-10);
  - what stays after a cancel: the selection (docs-rules-11), also in the comment of `gesture`;
  - who calls `cancel` (docs-rules-12), and why the second press wins (docs-rules-13);
  - the rules with the tests that fail when they are broken (docs-rules-6, security-tests-4). There are seventeen: the click without a release is new;
  - the split: what each part needs from the others, and where the pinch, the space bar, the cursor, and what lies under a point go (docs-rules-7). What the host set stays with `mountDiagram`. Nothing in the code speaks against it: only the host's calls change it, and more than one part reads it;
  - the frames that look through the whole scene (docs-rules-15), and the frozen diagram in the list of changes (docs-rules-16).
- **`DiagramOptions.onGesture`** says until when it is true.
- **`docs/commit-summaries/commit-summary-317-diagram-engine-design.md`** names the issue of the failing Magic Connector test, #565 (docs-rules-14).
- **`docs/testing.md`** names the rules of the new mutants.

No Archi source was ported, and no drawing changed.

## Validation

- `pnpm exec vitest run` in `packages/diagram`: 432 passed (413 before). Of these, 408 pass with the engine before this branch too, and the other 24 are about a second pointer (choice 1 of the first summary).
- **One-line changes to the engine:** 47 for the seventeen rules, at least one each, run against only the tests that the ADR names with the rule, and 28 for the findings, run against the package. All were noticed.
- `pnpm mutants` for the engine's 19: 19 killed.
- **The engine before this branch and the fixed one side by side** on random sequences in which a release may come outside (not committed):
  - With a mouse, its three buttons, and the space bar, 4,000 of 4,000 were the same. Without the fixes, 17 of the 4,000 differed.
  - With one pointer at a time of any kind, 4,994 of 5,000 were the same. In the other six, a pen's release or capture was lost and a mouse followed. In four of them the press of the pen is over now, so no long press is reported for it any more. In two, the mouse shows another cursor over the diagram until the next press.
  - With two and three fingers and the pinch on, 5,000 of 5,000 were the same.
- `pnpm check`: passed (6,027 tests in 390 files, 2 skipped, and the 32 timed tests).
- Not run: the smoke suite and the GUI suite, which run in the pull request's CI, so no Trilibre commit was used here. `pnpm measure:drag` and `pnpm compare:archi` were not run either: the frozen drawings are unchanged.

## Known limitations and follow-up

- A release that comes into the diagram without a press there, because the pointer was pressed elsewhere, still gives an old click its result. The engine did the same before.
- The split (item 3) and the helpers (item 4) follow under #317.
