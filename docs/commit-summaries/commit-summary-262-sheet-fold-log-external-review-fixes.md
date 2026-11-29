# Commit summary: the external review's fixes of the record of the details sheet (#262)

## Scope

The fixes for the external review of pull request #265 (issue #262) at `6b12149`. It had two P2 findings. Both held when we tried to refute them, and both are fixed in `tests/gui/sheet-record.ts`.

## Findings and changes

- **A request that had not ended, or that failed, left no line.** The record only noted a request at `requestfinished`, so the slow or failed request that may explain a failure was missing.
  - Every `/api/` request is now noted from Playwright's `request` event, when the page makes it, on the test's clock. Both clocks read the machine's clock.
  - A request that ends gets the browser's own time for when it was sent, and a line for its answer.
  - A request that fails gets a line with its error, from `requestfailed`.
  - A request still without an answer when the record is taken is marked `not answered`.
- **A fold and a re-expansion in one batch of the observer showed the final value twice.** The value after a change of `aria-expanded` is now the one before the next change of the same head in that batch. Only the last change takes the head's current value.
  - `true -> false -> true` before the callback now reads as `sheet expanded true -> false`, then `sheet expanded false -> true`.

No Archi source is involved.

## Validation

- Lint and the GUI tests' typecheck passed.
- A run of the record in Chromium against a page served by Playwright's routes, without a stack:
  - the head turned from `true` to `false` and back within one task;
  - one request was answered, one was never answered, and one was aborted.

  The record showed both changes, the answered request with its answer, the second as `not answered`, and the third as `failed` with `net::ERR_CONNECTION_RESET`.
- No stack test was run for this workset: the record changes nothing in the flows, which CI runs in full. HealthyData's `origin/main` was `f6071c6`.

## Known limitations

As before, the record only shows its worth on the next failure of a touch-shell flow on CI. The cause and the fix stay with #262.
