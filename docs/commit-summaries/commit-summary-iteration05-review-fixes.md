# Commit summary: iteration 5, review fixes of pull request #8

## Scope

The fixes for the "Claude review" of pull request [#8](https://github.com/SynArch-NL/WebArchi/pull/8) (iteration 5 against `main`). The review has 10 findings:

- eight are fixed;
- one was checked against the measurement and needs no change;
- one is recorded as a decision for the GUI iteration.

## Findings and fixes

1. **One read could exceed the limit of 12 parallel searches that ADR-0011 states.** The probes of `contentFlags` ran unbounded, and every chunked search had its own limit of 12, so one folder read could send over 130 requests at once.
   - **Fix** (`apps/app-api/src/models/reader.ts`): every read gets its own `Permits` of 12, through an `AsyncLocalStorage` that `guarded` sets up. Every HealthyData call of that read, searches and subject reads alike, takes a permit. The chunked searches and the probes no longer need a limit of their own.
   - **Test:** a search over a generated model with 2 ms of latency per call never has more than 12 calls open; two reads at once never more than 24.
2. **The chunked searches above 200 objects were untested.**
   - **Fix:** `reader.test.ts` reads a generated model (`buildLargeModel`) with a folder of 450 relationships whose ends lie in other folders, and views of 250 objects:
     - every folder, as the oracle;
     - a search with more than 200 matches, with paths and `usedInViews`.
3. **`pnpm healthydata:contract:update` did not check** that the HealthyData it reads runs `main`.
   - **Fix** (`scripts/healthydata-contract.mjs`): with the default URL, the script first requires that the smoke stack runs `origin/main` (`checkStack`), for `check` and `update` alike. With another URL, it says that the revision is not checked.
4. **A dangling relationship end was answered as an empty reference.** The relations route answered an empty `ConceptRef`, and the folder and search routes a text with an empty end.
   - **Fix:** an end that the store lacks makes the read fail with `StoredModelInvalid` (500), as the export does. That holds for the relations, the concept, the folder, and the search. ADR-0011 names the case.
   - **Test:** a model stored without the target of its relationship; all four reads fail with `StoredModelInvalid`.
5. **The property search pages every property of the model one page at a time.** *Not changed.* The measurement shows that the property search adds 14 calls to the search on documentation and properties: 187 calls against 173 for the name search, and 4.0 s against 4.4 s. The bottleneck of the search on a large model lies elsewhere.
6. **`ModelCatalog.get` was dead code** after `GET /api/models/:modelId` moved to the read layer.
   - **Fix:** removed from the catalog and from the stubs of three tests.
7. **The folder node of `/tree/:folderId` lacked `hasChildren`.**
   - **Fix:** it now says whether the folder has contents; the oracle test of every folder expects it.
8. **The reader duplicated the collator of `tree.ts`.**
   - **Fix:** `core` exports `compareLabels`, which the tree order and the reader's lists of relations, views, and matches share.
9. **The healthydata duration of Server-Timing exceeded the total for parallel calls.**
   - **Fix** (`apps/app-api/src/healthydata/call-log.ts`): the client records the start and end of every call (`startCall`). The log keeps the time in which at least one call was open (the union of the intervals), which Server-Timing reports as `dur`.
   - **Effect:** the tree of the demo model now reports `healthydata;dur=117.6;desc="10 calls", total;dur=119.8`, where it reported a sum of 192.5 ms next to a total of 42.6 ms.
   - **Test:** `call-log.test.ts`, with overlapping calls and a call outside a request. ADR-0011 describes the duration.
10. **The search answers every match without a limit.** *Recorded, not changed:* how many matches a client wants, and whether with a count or with paging, belongs to the reading GUI of iteration 7. The backlog in `docs/todo.md` holds it.

## Validation

All stack tests use HealthyData `main` `a896b3c` (`pnpm healthydata:check`: OK).

- `pnpm check`: exit 0 (678 unit and contract tests, plus the performance budgets).
- **The regression tests:**
  - the tests of findings 1, 4, and 7 fail against the reader of the pull request, and pass with the fixes;
  - the tests of finding 2 cover behaviour that was correct.
- **Smoke suite** on a clean smoke stack: `pnpm smoke:integration` passes all 36 steps, the read smoke included.
- `pnpm healthydata:contract` against the smoke stack passes the new revision check.
- **Preview:** `pnpm stack:preview:update` after the commit. The data and the install variant are kept.
