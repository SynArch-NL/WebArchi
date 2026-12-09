# Commit summary: a bound on the layouts of Generate View that wait (#451)

## Scope

Since issue #358 (pull request #444) the reading of an uploaded file lets at most eight readings wait for their turn, and refuses one beyond them at once as busy. The layout of Generate View runs on the same machinery (`apps/app-api/src/work-process.ts`, issue #294) but had no such bound: every layout that was asked for waited, each an open request until its turn or the end of its 10 s wait. This workset gives the layout's queue the same bound, eight, with an immediate `503` `LayoutBusy` beyond it, and records it in ADR-0014 beside the layout's other limits. The layout's time and memory limits are unchanged.

## Changes

- `apps/app-api/src/models/layout.ts`: `LAYOUT_QUEUE_LENGTH = 8`, passed to the work process as its `queue`, as `READ_QUEUE_LENGTH` is for the reading. `LayoutBusy` now says why the layout was not begun: it waited longer than it may (`waitMs`, as before) or found as many layouts waiting as may (`waiting`).
- `apps/app-api/src/models/operations.ts`: Generate View answers a layout refused beyond the queue with `503` `LayoutBusy` and "The layout of the view was not begun: the layouts of 8 other views wait for their turn; generate the view again in a moment", without the size of the view or the advice to take fewer elements, as for a layout that waited too long. Nothing is written.
- `apps/app-api/src/models/operations-contract.ts`: the description of `generateView` names the bound, from the constant; `packages/app-api-client/openapi/app-api.openapi.json` regenerated.
- ADR-0014: the row of `LayoutBusy` in the table of errors, a row in the table of the layout's limits, a paragraph "At most eight layouts wait" with the reason for the number, a note that the review's measurement of 99 layouts behind a heavy one was made before the bound, and "What this does not bound" updated. `docs/development-agreements.md` (the `503` answers) and `docs/testing.md` (the fixed limits of a request) name the bound.

### Choices

- **The number is eight, the reading's.** A layout that waits holds no upload, only its graph and what its request read of the model (the contract bounds the selected elements, not those that the model relates to them; the view of 9,000 objects with 16,000 connections that the second review of pull request #356 built is some 2.3 MB as JSON), so the bound keeps the open requests from piling up rather than their memory. A layout of a view of some hundred objects takes milliseconds, so eight that wait are made within their wait. Not chosen: a larger number, such as the some fifty layouts that the review of pull request #356 asked for behind one heavy layout (one every 100 ms) and that were all made; no measurement asks for it, and behind a layout that runs out its budget a caller is better told at once than kept open for up to 10 s. Not chosen: a number derived from the wait and the budget; the duration of a layout follows the shape of its graph, not a number that the app-api knows before it runs.
- **The refusal stays `LayoutBusy`, with its own message**, as the reading keeps `FileReadBusy` for both cases. Not chosen: a new code such as `LayoutQueueFull`; a client does the same for both (generate the view again), and the web already handles `LayoutBusy`.

## Validation

- Targeted: `apps/app-api/test/layout.test.ts` and `apps/app-api/test/generate-view.test.ts` (24 tests). New: the layout refuses at once a layout beyond the eight that wait behind a slow one (`LayoutBusy` with `waiting: 8`, within 0.5 s), and makes those eight and the next; Generate View answers `503` `LayoutBusy` with the message above, writes nothing, and the eight that waited are made. The test of the documented limits includes `LAYOUT_QUEUE_LENGTH`. Both new tests fail without the `queue` option of the layout's work process (the ninth layout waits and is made).
- `pnpm check`: passed (374 test files, 5,453 tests, 2 skipped; the performance suite 24 of 24).
- The smoke suite on a fresh smoke stack with HealthyData `main` at `7befee5`: 168 of 168 steps; the GUI spec `generate-view.spec.ts`: 2 of 2.

## Known limitations and follow-up

- There is still no share per caller (ADR-0014, "What this does not bound"): one caller can fill the queue, after which everyone's layouts are refused at once until it drains.
- The import of CSV files off the thread of the requests is issue #446, not part of this workset.
