# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-12

## Current

- **Iteration:** 9, model edits API (phase C, milestone M2), done on 2026-10-12; the pull request and its review follow ([development-plan.md](development-plan.md))
- **Branch:** `iteration09`, from `main` at `cc93d35` (2026-10-11, asked for by the user)
- **HealthyData:** `main` `a323979`, with pages of up to 1000 items, incremental validation, and a worker heap of 2048 MB in both stacks
- **Preview:** install profile `demo` (Archisurance), since 2026-10-10 at the user's request

Iteration 8 is merged through pull request [#11](https://github.com/SynArch-NL/WebArchi/pull/11) (`41540dc`), and HealthyData's pages of 1000 through [#12](https://github.com/SynArch-NL/WebArchi/pull/12) (`cc93d35`). Their worksets are described in the development plan and in `commit-summaries/commit-summary-iteration08-*.md` and `commit-summary-healthydata-page-size*.md`.

## Worksets of iteration 9

All commit summaries are in [commit-summaries/](commit-summaries/). Work data-first: the operations and their contracts in the app-api, with tests and smoke tests; the editing GUI follows in iteration 10. Every operation gets an OpenAPI contract, its 400/404/409 paths, a smoke step, and a round-trip check (the export after the edit is valid). Deleting comes before creating (workset 6, changed on 2026-10-11): the inverse of a create is a delete. Smoke steps edit models they import themselves, never the demo model. Workset 14 was split into worksets 14 to 16 on 2026-10-12, because the read check changes every read route and its bounds; the close moved to workset 17.

**The user's decisions at the start (2026-10-11):**

- the demo model is installed only when it is missing, so edits to it are kept (workset 5);
- iteration 9 also duplicates elements, and creates and deletes models (worksets 12 and 13);
- a conflict (409) concerns the same object only: an edit that expects an older version of an element, folder, or view than the stored one;
- the last change is recorded per model: who, when, and which operation, replaced by every edit, without history in the dataset (ADR-0009).

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Refine iteration 9 into worksets: the Archi commands and their tests, the write path to HealthyData, the agreements and ADRs that apply, and the decisions of the user | done | `commit-summary-iteration09-refinement.md` |
| 2 | The write path and ADR-0014: the mutation token in the app-api, a transaction with dry run in its HealthyData client, reads with triple IDs, the error mapping (400, 404, 409, 503, 507), and the transaction in the test fake of HealthyData; ADR-0014 records the operations API | done | `commit-summary-iteration09-write-path.md` |
| 3 | Partial mapping in `model-rdf`: a set of objects to triples, with references outside the set, and the difference with the stored triples as the deletes and inserts of a transaction; new positions and property indexes; values back to their default | done | `commit-summary-iteration09-partial-mapping.md` |
| 4 | The operations route with the first operations: `POST /api/models/:modelId/operations` with a dry run, a version per object in the read models, the last change of the model, the check of a read against it, and renaming and documenting concepts, folders, views, and the model; the inverse operation, 409, and smoke steps | done | `commit-summary-iteration09-operations-route.md` |
| 5 | The demo model is installed only when it is missing, as the user decided; the installer, the smoke steps, the stack scripts, `AGENTS.md`, and `docs/testing.md` follow | done | `commit-summary-iteration09-demo-model.md` |
| 6 | Deleting from the model with its impact: the dry run of the impact (relationships, diagram components and their nested children and connections in every view, references to deleted views, folder contents), the delete, and the restore as its inverse; checked against `DeleteCommandHandlerTests` and its model | done | `commit-summary-iteration09-delete.md` |
| 7 | Creating: an element in a folder of its layer, a folder, an ArchiMate view, and a sketch view, with Archi's default names, an Archi ID from the client for a stable redo, and the position at the end | done | `commit-summary-iteration09-create.md` |
| 8 | Properties of concepts, folders, views, and the model: add at an index or at the end, change key and value, delete, move, and sort by key | done | `commit-summary-iteration09-properties.md` |
| 9 | Moving concepts, views, and folders to a folder within the same top-level folder, never into their own subtree; sorting a folder is dropped, because Archi never offers its `SortFolderAction` and its tree sorts the display itself | done | `commit-summary-iteration09-moves.md` |
| 10 | Relationships: creating one under the installed rules, the junction rules against the stored relationships, and `hasDirectRelationship`; changing access type, direction, strength, and junction type, with the defaults stored as absent | done | `commit-summary-iteration09-relationships.md` |
| 11 | Specializations: assigning an existing profile of the same concept type, or none | done | `commit-summary-iteration09-specializations.md` |
| 12 | Duplicating an element and a view, as Archi does: " (copy)", new IDs, the connections and references of a view remapped; checked against `DuplicateCommandHandlerTests` | done | `commit-summary-iteration09-duplicate.md` |
| 13 | Models: creating an empty model with Archi's default folders and "Default View", and deleting a model; the smoke suite removes the models it imports | done | `commit-summary-iteration09-models.md` |
| 14 | Compound operations for a selection of several objects, in one transaction with the inverse in reverse order, and the conflict of two concurrent edits as a smoke scenario | done | `commit-summary-iteration09-compound.md` |
| 15 | The check of a read of several calls against the last change of the model (ADR-0011, ADR-0014): the read models read it before and after, and repeat once when it changed; the bounds of the route table follow | done | `commit-summary-iteration09-read-check.md` |
| 16 | A property-based test of random operations and their inverses, and the mutation budget measured on the smoke stack, a large delete and the duplicate of a large view included | done | `commit-summary-iteration09-inverse-property-and-budget.md` |
| 17 | Iteration close: OpenAPI contracts and round-trip checks of every operation, the full smoke suite, plan update, acceptance, pull request with GitHub review | done | `commit-summary-iteration09-close.md` |

## Waiting for the user

- **The reference exports are no longer needed.** Workset 3 of iteration 8 makes Archi's images of every view with Archi's command line. SVG exports made by hand are still welcome as an extra check of the geometry, in `packages/notation/test/fixtures/archi-exports/`.

## Next step

The [additional Codex review](https://github.com/SynArch-NL/WebArchi/pull/13#pullrequestreview-5488124428), requested on 2026-10-12, is complete alongside the existing Claude review. Its three findings are fixed in a separate workset with [its commit summary](commit-summaries/commit-summary-iteration09-codex-review-fixes.md), regression tests, and two new smoke steps. The complete unit suite passed 1168 tests with two workers after a worker startup timeout in the default run; the smoke suite passed 67/67 steps on HealthyData `main` `a323979`. Generation, typecheck, lint, formatting, architecture, and build passed. The preview is updated with its data kept. One unchanged performance test still misses its local budget: RDF reconstruction took 3004.5 ms against 3000 ms on the repeat; five of six performance tests passed. The summary records both performance runs without changing the budgets. Next: wait for green CI on the fix commit and the user's merge; investigate the local timing if it persists. The review comments receive replies naming the fix commit and the fixed threads are resolved after the push. The user accepted the mutation budget as it stands (2026-10-12). Iteration 10 starts after the merge.

## Decisions taken

| Decision | Outcome | Record |
| --- | --- | --- |
| A | Diagrams stored as triples, as ADR-0007 maps them | [ADR-0008](adr/0008-diagram-storage.md) |
| B | The current state with provenance as the last change; no history in the validated dataset | [ADR-0009](adr/0009-current-state-with-provenance.md) |
| E | Several models per dataset within a capacity budget of 200,000 triples (raised from 120,000 by the user on 2026-10-09); option 1 stays since HealthyData validates incrementally | [ADR-0010](adr/0010-models-per-dataset.md) |
| C | The diagram engine: an own SVG engine (`packages/diagram`) on the notation package; JointJS leaves the web app at the start of iteration 7 | [ADR-0012](adr/0012-diagram-engine.md) |
| D | Relationship rules as data in OneDB, enforced in the app-api | [ADR-0003](adr/0003-relationship-rules-as-data.md) |
| NS | Own vocabularies `am:` and `mdl:` under `https://synarch.nl/ns/`, aligned to `purl.org/archimate`; instance base configurable, default `https://synarch.nl/id/` | [ADR-0005](adr/0005-rdf-namespaces.md) |
| K | Images in OneDB, at most 2 MiB each: SVG images as their SVG source (`xsd:string`), other images as `xsd:hexBinary`; new images preferably SVG (revised by the user on 2026-10-09) | [ADR-0007](adr/0007-rdf-mapping-of-models.md) |
| R | Hybrid kitchen sink model: written by the agent, opened, checked, and saved again by the user in Archi 5.x desktop | development plan §5, iteration 3 |
| I | Commit summaries in `docs/commit-summaries/` | [ADR-0004](adr/0004-commit-summaries-folder.md) |
| G | The interface is English, with the i18n structure of iteration 7 (2026-10-11) | [ADR-0013](adr/0013-ui-language.md) |
| — | The pixel tolerance of the views: 10% of a view's drawing, the sketch view left out until iteration 19 (2026-10-11) | [measurements/iteration08-archi-images.md](measurements/iteration08-archi-images.md) |
| — | Legends deferred to a later iteration, with an image from Archi 5.10; the start of a connection whose bendpoint lies inside its source follows Archi 5.10 (2026-10-11) | development plan, result of iteration 8 |
| — | Iteration 9: the demo model is installed only when it is missing; elements are duplicated and models created and deleted too; a conflict concerns the same object; the last change (who, when, which operation) is recorded per model (2026-10-11) | development plan, refinement of iteration 9; [ADR-0014](adr/0014-operations-api.md) |
| — | A view of 500 objects opens within 2 s: met with HealthyData's pages of up to 1000 subjects (HealthyData#25, approved by the user), accepted by the user on 2026-10-11 | [measurements/iteration08-view-open.md](measurements/iteration08-view-open.md) |
| — | The mutation budget (below 1 s) is met by operations on one object; writes that add many triples (a duplicate of a view, the restore of a large delete) stay above it for now, accepted by the user on 2026-10-12 | [measurements/iteration09-mutations.md](measurements/iteration09-mutations.md) |

## Backlog

Known follow-up work from earlier commit summaries, not yet scheduled in an iteration:

- **Legends** (`LegendFigure`, `LegendGraphics`, the Legend tab of the properties): a note with a `legend` feature drawn as Archi 5.10 draws it, checked against an image from Archi 5.10 (deferred in iteration 8, `commit-summary-iteration08-images.md`).

- Branch protection for `main` in GitHub (pull request required, CI green).
- Switch to Node 26 LTS once it is available; Node 25+ no longer ships corepack (ADR-0002).
- Add knip and Renovate with the first shared packages.
- Decide the licence of WebArchi itself.
- Check the licence terms of the Open Group XSDs before redistribution (iteration 17).
- The `xsd:string` bug of rdf-validation 0.1.1 is reported upstream (2026-10-09, with the user's approval): issue [rdf-ext/rdf-validation#17](https://github.com/rdf-ext/rdf-validation/issues/17) and pull request [rdf-ext/rdf-validation#18](https://github.com/rdf-ext/rdf-validation/pull/18), from the fork `SynArch-NL/rdf-validation`. Follow them; return to `sh:datatype xsd:string` once a fixed release reaches shacl-engine and HealthyData (`commit-summary-iteration04-string-shapes.md`, analysis in `commit-summary-iteration04-rdf-validation-analysis.md`).
- **The mutation budget of writes that add many triples:** a duplicate of a view takes 2.2 to 2.4 s and the restore of a large delete 1.4 to 2.0 s, mostly HealthyData's validation, which every write runs twice. Accepted for now by the user (2026-10-12); a commit that validates once, or faster incremental validation of large inserts, would need a change in HealthyData and the user's approval ([measurements/iteration09-mutations.md](measurements/iteration09-mutations.md)).
- **The import of a model at the capacity budget** (197,051 triples) took 109 s, and once more than the app-api's write timeout of 120 s (`HEALTHYDATA_WRITE_TIMEOUT_MS`), after which HealthyData still stored it; in iteration 5 it took 90.5 s. In iteration 9 (workset 16) it took 106 to 116 s, and once failed after 122 s without storing anything ([measurements/iteration09-mutations.md](measurements/iteration09-mutations.md)). Measure where the time goes (the database, the validation, and HealthyData's application), and make the import faster or the timeout fit the capacity budget ([measurements/iteration08-view-open.md](measurements/iteration08-view-open.md), `commit-summary-healthydata-page-size-review-fixes.md`).
- **HealthyData reads the values of a small table row by row:** `"id" = ANY(...)` over `dtInt` (702 rows) scans the table instead of using its key, 23–29 ms of the 99 ms of a search of 502 subjects; the other value tables take 2 to 3 ms ([measurements/iteration08-view-open.md](measurements/iteration08-view-open.md), "Correction"). A join with `unnest(...)` or another form that uses the key would remove most of the database's share. A change to HealthyData, so only with the user's approval.
- HealthyData accepts inserts through `POST /triples` and `POST /triples/batch` without the mutation token; only `POST /triples/transaction` requires it. The stacks listen on `127.0.0.1` only; production hosting (iteration 22) has to close this, generically in HealthyData or in the network.
