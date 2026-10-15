# Commit summary: iteration 12, two GUI tests that waited wrongly

## Scope

CI failed on `45898df` (the Codex review fixes), [run 38699004024](https://github.com/SynArch-NL/WebArchi/actions/runs/38699004024), in two GUI flows. The runs on `26fcc88` and `4123847` passed the same flows. The traces of the failed run show that both tests waited for the wrong moment, and that the application did what it shows. This workset fixes the tests. No application code changes.

## Findings and fixes

1. **`acceptance.spec.ts`, "edits a view: adds, moves, nests, resizes, orders, renames, and deletes":**
   - **The failure:** a timeout of 60 s in `settled()`, the wait for no requests, right after the first add.
   - **The cause:** the counter of the requests under way was made after the page had opened the model. On CI, the read of the Actors folder (`GET .../tree/fa63373b`) started 0.12 s before the counter existed and ended after it. The counter saw the end without the start, and went to -1. It never came back to 0, so the page never seemed quiet. Every request of the model had ended by then.
   - **The fix:** `quietOf` keeps the requests by identity in a set, instead of counting them. An end without its start no longer counts. Both editing flows now make it before the page opens anything; the conflict flow already did. The flow's own copy of the counter is gone; it uses `quietOf` too.
2. **`arm.spec.ts`, "offers a relationship when an element moves into another, and none once the settings stop it":**
   - **The failure:** after the offer on a move was switched off, the move still showed the ARM dialog, and "Undo Move/Resize" did not appear.
   - **The cause:** the test moved the element once the change of the settings had its undo. It did not wait for the model to be read again. On CI, that read took 0.6 s, and the move ended 0.17 s before it landed. The view editor then used the settings as read before, so it offered the relationship.
   - **This is what the application shows:** the check box shows the model's settings as read, from the same query as the view editor (`modelQuery`). Until the read lands, it still shows the offer switched on.
   - **The fix:** the test waits until the box shows the offer switched off, and only then moves.

Checked for the same causes:

- **Request counters:** `acceptance.spec.ts` was the only spec with one.
- **Settings changes:** `arm.spec.ts` was the only spec that changes a setting and then acts on it.

## Validation

- **Checks:** `tsc` of `tests/gui`, ESLint, and Prettier passed on the changed files.
- **GUI:** `acceptance.spec.ts` (7 of 7) and `arm.spec.ts` (3 of 3) passed on the smoke stack, which was built from `45898df`; only the tests changed since.
- **HealthyData:** `main` `a7c0f3a`.
- **Not run:** unit and smoke tests. No application code changed.

## Known limitations

- **Timing on a local machine:** neither cause shows when the requests are fast. The CI run on this commit is the real check.
