# Commit summary: the review fixes of the record of the details sheet (#262)

## Scope

The fixes for the agent's own review of pull request #265 (issue #262). It was a full review at high effort, and a second pass tried to refute each finding. All ten held, and all are fixed in `tests/gui/sheet-record.ts`, the spec, and the commit summary's account.

## Findings and changes

- **A sheet that folds because it mounts again left no line.** The record now notes a head that comes or goes, with its state, once per callback of the observer.
- **A fold and a re-expansion in one batch read as two expansions.** Each change of `aria-expanded` is now noted with the value before it (`attributeOldValue`), as `sheet expanded true -> false`.
- **The requests were stamped by the test's clock when Playwright's event arrived.** They now carry the browser's own times (`request.timing()`): when it sent the request, and when the answer ended. Every `/api/` request is recorded, the model's own reads, the lists, and the event stream among them, not only the edits and the views.
- **Nothing told a tap on the sheet's head from a fold by the app.** The record notes `pointerdown`, `pointerup`, and `click` on the sheet's head, in the capture phase. A run with a tap on `Hide the details` showed the three, then `sheet expanded true -> false`.
- **The record was attached before the clean-up, without `finally` and without a time limit.** The wait for the page's record ends after 5 s, the print comes in `finally`, and the spec's `afterEach` clears the record in `finally` before its export check and deletion.
- **The whole document was queried for every childList record.** The head and the bar are now looked up once per callback.
- **`JSON.stringify` of a state could throw inside the app's `pushState`.** Every note is made within `try`, so the app's own call always runs.
- **A bar that kept its element while its label changed was not noted.** `aria-label` joins the observed attributes, and the bar's label is compared once per callback.
- **The rule for a back through the layers misled.** A `popstate` without a `go` before it is also what a navigation of the address fires; a `hashchange` follows that one. The file's header now says so, and so does this summary.

No Archi source is involved.

## Validation

- Lint and the GUI tests' typecheck passed for the two files.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - `pnpm test:gui --trace off touch-shell-views`: 6 passed;
  - a run of the flow with a tap on `Hide the details` and an assertion that failed after it printed the record. It showed the head mounted, the bar, the sheet expanded, the pointer on the head, and the fold. The added steps were taken out again.
