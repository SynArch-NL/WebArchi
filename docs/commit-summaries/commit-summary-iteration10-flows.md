# Commit summary: iteration 10, the acceptance flows

## Scope

Workset 12 of iteration 10, on the branch `iteration10`: the acceptance of the development plan as Playwright flows on the smoke stack. One flow creates, renames, moves, undoes, redoes, and deletes in the model tree; two browser sessions meet each other's change, for an edit and for an undo; and the visual check gets the editing states. The flows found two defects of the web app and one of the stacks, fixed here.

## GUI slice

- **Screen intent:** the acceptance of iteration 10 ("create → rename → move → undo → redo → delete"; "conflict UX tested with two browser sessions").
- **Contract matrix:** no new contract. The flows use the operations route (create, rename, move, delete, and their inverses), the reads of the tree and the properties, and `GET .../tree-path/:objectId` and `GET .../search` to check where an object is.

## Main changes

**`tests/gui/specs/acceptance.spec.ts` (new), on a copy of Archisurance that each test imports and deletes:**

- **One editing flow:**
  - a business function created from New ▸ in Functions and named in place;
  - renamed again with F2;
  - moved into Processes with Cut and Paste;
  - the move undone and redone, checked against the app-api's tree path;
  - deleted after the question;
  - the whole history undone in turn, down to the model as it was imported, with Undo disabled at the end.
- **Two browser sessions** (two browser contexts) on the same business actor:
  - the first renames it in the Main tab;
  - the second, still showing the old name, renames it too: its edit is refused with the message that the model has been read again, it shows the first session's name, and its undo history stays empty;
  - the second renames it again, on the version it read again, and succeeds;
  - the first session's Undo Rename meets that change: the message says the undo left the undo history, Undo is disabled, and the first session shows the second one's name.

**`tests/gui/specs/visual.spec.ts`:** the editing states in light and dark theme, on a copy of Archisurance: the context menu with New ▸ open, the question of a delete with its impact (answered No), and the Properties tab with a property that holds a link.

**Defect 1, the model tree showed a moved concept twice, and kept the extra rows** (`apps/web/src/workbench/tree/ModelTree.tsx`, `TreeRows.tsx`):

- **What the flow found:** after the redo of the move, the folder that the concept had left still showed it twice, besides the folder it was in, and another row lay over the one in the right folder, so that it could not be clicked.
- **Why:**
  - after an edit, the tree read its open folders again and took each answer as it came in;
  - when the folder the concept went to answered first, the concept was in both folders for a moment;
  - the rows were keyed by the item's ID, and React leaves rows behind when two share a key.
- **The fix:**
  - the tree reads every open folder first and then takes all the answers at once; its reads take an answer read just before as it is (`FRESH_MS`, the app's default), so that taking them reads nothing again;
  - the key of a row is made unique for an item that shows twice, so that no row stays behind whatever the order of the answers.
- **Where else:** the filtered tree shows one answer of the search, and uses the same rows.

**Defect 2, a read under way during an edit kept the model as it was** (`apps/web/src/api/queries.ts`, `apps/web/src/editing/EditingContext.tsx`):

- **Why:** TanStack Query hands a read of a query that is being read the answer under way, and keeps it as fresh. A folder read that began before an edit, and that the tree reads again after it, answered the model before the edit and was not read again.
- **The fix:** `readAgain` cancels such a read and starts it again, so that whoever waits for it gets the answer after the write, and marks the other queries stale as before.
- **Where else:** every edit, undo, and redo marks the model's reads through it (`invalidateModel`), and so do the library's New Empty Model, import, and delete, which now mark the list of models only instead of every read of every model.

**Defect 3, every stack start made reads slow on a stack with many stored values** (`infra/docker/docker-compose.preview.yml`, `docker-compose.test.yml`):

- **What the flows found:** after `pnpm stack:test:up`, a read of the demo model's tree took 3 to 4.5 s instead of 0.5 s, and reads after an edit answered 503.
- **Why:**
  - the stacks apply HealthyData's idempotent schema on every start. Its `ALTER TABLE "dtString" ALTER COLUMN "value" TYPE text` clears the statistics of the column, also when the type does not change (corrected after the fact: this summary first said that it rewrote the table, which PostgreSQL does not do for an unchanged type);
  - without them PostgreSQL estimates a lookup of a stored value at 0.5% of all values. With about 100,000 values on the smoke stack, left by the models that the tests imported and deleted, it chose a hash join over all values: about 25 ms per lookup instead of 0.2 ms, and a read makes many lookups;
  - HealthyData's own setup applies the schema once, when the database is created, so this comes from how the stacks use it.
- **The fix:** the schema service runs `ANALYZE` after the schema. The tree read of the demo model took 0.44 to 0.58 s again.

**Tests:**

- `apps/web/test/queries.test.ts`: a first read and a refetch under way are started again after a write, for whoever waits and whoever joins; a query not being read is marked stale, and other queries are left alone. Both tests of a read under way fail without `readAgain`.
- `apps/web/test/move.test.tsx`: after a Cut and Paste between two open folders, with the folder it left answering 300 ms later, the concept never shows in both. It fails with the tree reading its folders one by one.

**Documentation:**

- `docs/testing.md`: the acceptance flows, the screenshots of the editing states, and the `ANALYZE` of the schema service.
- `docs/development-agreements.md`: why the schema service runs `ANALYZE`.

## Validation

- **Generation, typecheck, lint, formatting, and architecture:** passed (one lint finding in the new tree test fixed and checked again).
- **Unit tests:** 1268 tests in 111 files passed with two workers (other sessions share the machine); performance tests 6 of 6. The new tests of `readAgain` and of the tree fail without their fix.
- **GUI tests:** 37 of 37 on the smoke stack with this web app (5.6 minutes). The acceptance spec passed four runs of its two tests in a row (`--repeat-each=2`) before that.
- **The course of the acceptance flow:**
  - its first runs failed on the defects above: the concept shown twice after the redo, and, after a stack start, reads of 3 to 6 s and 503 answers;
  - the stack's slowness was found in PostgreSQL (`pg_stat_activity`, `EXPLAIN ANALYZE` of HealthyData's value lookup, no statistics of `dtString.value`), and an `ANALYZE` by hand on the smoke stack made the reads fast again; the schema service now runs it;
  - after `pnpm stack:test:up` with the new schema service, the statistics of `dtString.value` were there on the smoke stack and the preview, and the tree of the demo model read in 0.47 to 0.62 s.
- **Integration smoke:** 73 of 73 steps on the rebuilt smoke stack, because the start of the stacks changed.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept; its schema service ran with `ANALYZE`.
- **HealthyData:** `main` `119a9b2` in both stacks (`pnpm healthydata:check`).

## Known limitations and follow-up

- The second session learns of a change only when an edit of its own meets it, or when it reads again: there is no push of changes to other sessions. Change notifications to open sessions come with iteration 21.
- HealthyData's schema clears the statistics of the value columns on every run of its `ALTER COLUMN ... TYPE` statements. A schema that alters a column only when its type differs keeps them; that is a change in HealthyData, for the user to decide (done in HealthyData pull request #30).
- The values of deleted models stay in HealthyData's value tables (about 100,000 on the smoke stack after a day of GUI runs). With current statistics they cost little.
