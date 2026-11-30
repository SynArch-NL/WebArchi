# Commit summary: the external review's second fix of the drawing beyond the screen during a pinch (#276)

## Scope

The fix for the external review of pull request #277 (issue #276) at `771f7f0`. It had one P2 finding, which held: a correction of the index of decisions, `docs/adr/README.md`.

## Finding and change

- **The decision's row still stated the empty margin as the present behaviour.** It said that while zooming out an empty margin shows until the view is set, before it ended with #276, which draws the drawing beyond the screen. The row now says that the margin showed empty until #276. The blur while zooming in, which #276 does not change, stays in the present tense.

No Archi source is involved.

## Validation

- Prettier passed for the index.
- The change is a sentence of a document, so no test ran for it.
