# Commit summary: the own review of the fix for a new element of the Magic Connector (#476)

## Scope

The own review of fix commit `958ccb6` of pull request #505. That commit makes an edit sent through a place in the view's order count as an adding edit, when the place was made without `adding` and the edit adds objects. The coordinator read the diff. This summary records the review; it changes no code.

## Review and outcome

No finding.

- **Same rule:** `PlaceInOrder.send` now takes `adding ?? (addsObjects(operation) ? beginAdding() : undefined)`. That is the rule `runEdit` applies to an edit it sends itself, so the new element of the Magic Connector and of the touch shell's `⊕` count from when they are sent, as they did before the merge of `main`.
- **Every count ends:** a frozen view returns before the count begins. Otherwise the guard carries the count, and `endGuard` ends it however the edit ends: answered, refused, or dropped.
- **Paste:** a place made with `adding`, as a paste's, keeps its own count, so nothing is counted twice.
- **Tests:** two new tests, one for the classic workbench and one for the touch shell. Both fail with the old line.

## Validation

- The fix agent's full check at `958ccb6` passed: 5,775 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- The fix agent's smoke run on a fresh stack passed: the integration smoke passed 169 of 169 steps, and the GUI specs `connections`, `touch-shell-connect`, and `diagram-editing` passed.
- HealthyData `7befee5`.

## Known limitations

#506, #507, #510, and #511, as before.
