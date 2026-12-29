# Commit summary: the texts of quick edits of one label count in their order (#663)

Closes the finding of the external review of pull request #668, and one that the third review of the agent had left open.

## Findings

1. **An editor could begin with the text before the last one** (P2, the external review). When two edits of one label waited behind another edit of the view, both texts were kept, and the older one took the place of the newer one as it was sent. Until the second edit was sent too, an editor that opened began with the older text. The client now keeps the own texts of an object in the order in which the user stored them, and the last one counts, whichever is sent.
2. **A name that was edited a third time, while the second edit was under way and no read of the view showed the first, was refused as someone else's change,** and its text was lost (P3, the fourth finding of the [third review](commit-summary-663-review-fixes-3.md)). The name that the client reads for such an edit may be any of its own that no read shows yet, and all of them are known now, so it compares with each. What stays is the other half of that finding: when someone else gives the concept the old name, or an own one from between, and changes it in another way too, the edit goes over theirs. ADR-0014 names it with its known limitations, and issue #567 settles it.

A refused edit takes only its own text back. The one before it counts again, where none did until now.

## Changes

- `apps/web/src/editing/ownTexts.ts`: a list of texts per object. An edit that is handed over takes the text that was stored for it, or comes before those that wait.
- `apps/web/src/views/viewEdits.ts`: the start of a rename compares the name read with each of them.
- ADR-0014: the bullet on the own texts, and the known limitation.

The content of a note begins with its text by the same rule. Its version comes with the view and is led on over each own edit, so the second finding did not concern it.

## Tests

- `labelEditorEnds.test.tsx`, for a name and a note in both shells: two texts that wait behind another edit, of which the first is then sent; and a third text over two that no read shows.
- `ownTexts.test.ts`: the order of texts that wait, are sent, meet a conflict, or are refused, and an edit of another control between them.
- With the older text taking the last place as it is sent, and with a comparison of the last own text alone, the new tests of `labelEditorEnds.test.tsx` fail.

## Archi

Nothing ported.

## Validation

- `pnpm check` passes: 9,428 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite and the GUI suite were not run here: they run in the pull request's CI, with Trilibre at its current `main`.

## Known limitations

- The case above, until #567 settles it.
- WebKit was not tried (#206).
