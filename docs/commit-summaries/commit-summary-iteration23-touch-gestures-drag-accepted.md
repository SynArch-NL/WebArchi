# Commit summary: the drag and the move of the view accepted as measured (#255, #268)

## Scope

The user's decision of 2026-11-30 on the measurement of Modern UI's gestures (pull request #269, issue #255): the drag and the move of the view are accepted as measured, and the pinch is taken up in #267. #255 allows that outcome: a gesture that misses the budget has an issue of its own, unless the user accepts what the measurement shows. Issue #268, which would have taken up the drag and the move of the view, is closed with this decision.

## Changes

- `docs/adr/README.md`: a row in the table of other decisions, with the numbers of the three runs. With the CPU slowed down four times:
  - a drag takes 12.8 to 14.1 ms per frame at the median, and 20 to 26 ms at the 95th percentile;
  - a move of the view takes 15.5 to 18.5 ms at the 95th percentile.

  Both lose their time to the paint of the whole view in every frame, and neither is changed for it.
- `docs/measurements/iteration23-touch-gestures.md`, "Against the budget": the drag and the move of the view accepted, #268 closed, and the pinch taken up by #267.
- `docs/touch-shell-plan.md`: T11's result says the same.

No Archi source is involved.

## Validation

- Prettier passed for the three documents, and the link from the index to the report's section resolves.
- The documents change no code, test, or configuration, so no test ran for them. The numbers are those of the report.
