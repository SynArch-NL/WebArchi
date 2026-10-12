# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-12

## Current

- **Iteration:** 10, editing in the model tree and properties (phase C, milestone M2), started on 2026-10-12 ([development-plan.md](development-plan.md))
- **Branch:** `iteration10`, from `main` at `65964bb` (2026-10-12, asked for by the user)
- **HealthyData:** `main` `119a9b2` (since workset 3, at the user's request), with pages of up to 1000 items, incremental validation, and a worker heap of 2048 MB in both stacks
- **Preview:** install profile `demo` (Archisurance), since 2026-10-10 at the user's request

Iteration 9 is merged through pull request [#13](https://github.com/SynArch-NL/WebArchi/pull/13) (`65964bb`). Its worksets are described in the development plan and in `commit-summaries/commit-summary-iteration09-*.md`.

## Worksets of iteration 10

All commit summaries are in [commit-summaries/](commit-summaries/). The read-only workbench of iteration 7 becomes editable with the operations of iteration 9. Every screen part follows the GUI slice protocol (development agreements §11): screen intent with Archi's behaviour, information architecture, contract matrix, app-api slice, fixtures, GUI slice, and validation. The contracts that the GUI still misses come first (workset 2). Renaming comes before creating (changed on 2026-10-12), because Archi renames a new object in place. Every workset that changes the GUI adds its Playwright flow on the smoke stack, on a model that the test creates or imports itself and deletes afterwards, never on the demo model.

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Refine iteration 10 into worksets: Archi's model tree, properties, and undo/redo, the contracts that the GUI still misses, and the choices where a web application differs from Archi's desktop | done | `commit-summary-iteration10-refinement.md` |
| 2 | The contracts that the editing GUI still misses: the versions of a selection of objects, the values used with a property key, the viewpoint of a view as an operation (`ViewpointSection`), and a specialization for a new element (the New menu); OpenAPI, 400/404/409 paths, smoke steps, and the round trip | done | `commit-summary-iteration10-contracts.md` |
| 3 | The editing foundation of the web app: the operations client and its errors, a command stack per model with undo and redo by inverse operations and Archi's labels, a property-based test of random command sequences, reading again after an edit, Undo and Redo in the workbench with Ctrl+Z, Ctrl+Y, and Ctrl+Shift+Z (not inside a text field), messages for refused edits and conflicts, and recorded operation answers in the fixtures | done | `commit-summary-iteration10-foundation.md` |
| 4 | Selection and the context menu of the model tree: several objects with Ctrl and Shift, Select All, the selection of several objects in the workbench ("(Multiple Selection)"), Archi's context menu per kind of object with its enablement and keys, Open View for several views, and Properties | done | `commit-summary-iteration10-tree-menu.md` |
| 5 | Renaming: inline in the model tree (F2 and Rename..., Enter, Escape, focus out, line breaks stripped, one object, no top-level folders), and the name field of the Main tab, for every selected object | done | `commit-summary-iteration10-rename.md` |
| 6 | Creating in the model tree: the New menu per top-level folder (the elements of the layer, Folder, ArchiMate View, Sketch View, and the layer's specializations), the new object selected and renamed inline, a new view opened; undo and redo | done | `commit-summary-iteration10-create.md` |
| 7 | Moving: dragging to a folder with Archi's drop rules, and Cut and Paste as a move, for a selection of several objects | done | `commit-summary-iteration10-move.md` |
| 8 | Deleting and duplicating: Delete with the impact of the dry run in a dialog with Archi's questions, the selection after a delete, and the tabs of deleted views closed; Duplicate (Ctrl+D) of elements and views, with the copies selected | done | `commit-summary-iteration10-delete-duplicate.md` |
| 9 | The Main tab editable: documentation and purpose (Ctrl+Enter or focus out), specialization, access type, directed, strength, junction type, and viewpoint, for every selected object as Archi applies them | done | `commit-summary-iteration10-main-tab.md` |
| 10 | The Properties tab editable: names and values inline with the model's suggestions, New after the selected row, New Multiple..., Remove, reordering by dragging, sorting by the Name header, links in values, and the properties of several selected objects | done | `commit-summary-iteration10-properties.md` |
| 11 | The model library: a new empty model, opened with its name renamed inline, and deleting a model after a confirmation | done | `commit-summary-iteration10-library.md` |
| 12 | The acceptance flows: create, rename, move, undo, redo, and delete in one Playwright flow; the conflict of two browser sessions, for an edit and for an undo; the visual check | done | `commit-summary-iteration10-flows.md` |
| 13 | Iteration close: plan update, the full smoke and GUI suites, acceptance, pull request with GitHub review | open | `commit-summary-iteration10-close.md` |

**Choices of the refinement, with a default until the user decides otherwise** (the refinement of iteration 10 in the development plan):

- every edit is stored when it is made, so there is no Save, dirty marker, or Close Model; the undo stack lives per model in the browser tab, without a limit, as in Archi;
- an undo or redo that the app-api refuses (a conflict, or a rule) leaves the stack with a message, because the state it would restore no longer fits;
- a delete always shows its impact before it happens, as Archi's default preference does;
- Set Concept Type, drill-down, and dropping files on the tree are not part of this iteration (backlog).

## Waiting for the user

- **The reference exports are no longer needed.** Workset 3 of iteration 8 makes Archi's images of every view with Archi's command line. SVG exports made by hand are still welcome as an extra check of the geometry, in `packages/notation/test/fixtures/archi-exports/`.

## Next step

Workset 13: the close of iteration 10. Add the result of iteration 10 to the development plan (delivered, acceptance, findings: the tree that showed a moved concept twice, reads under way during an edit, and the statistics that the schema cleared on every stack start). Run the full smoke suite on a clean smoke stack (`pnpm stack:test:down` and `pnpm stack:test:up`, HealthyData at `main`, checked with `pnpm healthydata:check`), the full GUI suite, and the agreed checks; then open the pull request to `main`, post the Claude review on GitHub, fix its findings in a separate commit with `commit-summary-iteration10-review-fixes.md`, and check in with the user. Ask the user whether HealthyData's schema should alter a column only when its type differs (it rewrites `dtString` on every run).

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

- **Set Concept Type** in the model tree (`SetConceptTypeCommandFactory`, `SetConceptTypeExtensionContributionFactory`): changes the class of elements or relationships, and turns relationships that become invalid into associations after a question. No iteration of the plan names it yet; it needs an operation of its own (refinement of iteration 10).
- **The model tree's drill-down** (Go Into, Go Back, Go Home) and **dropping `.archimate` files on the tree** (Archi opens them as models; WebArchi imports in the model library). Not planned yet (refinement of iteration 10).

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
