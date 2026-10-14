# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-13

## Current

- **Iteration:** 11, basic diagram editing (phase C, milestone M2), started on 2026-10-13 ([development-plan.md](development-plan.md))
- **Branch:** `iteration11`, from `main` at `25c0bea` (2026-10-13, asked for by the user)
- **HealthyData:** `main` `a7c0f3a` (since 2026-10-13: the schema alters a value column only when its type differs, HealthyData pull request #30), with pages of up to 1000 items, incremental validation, and a worker heap of 2048 MB in both stacks
- **Preview:** install profile `demo` (Archisurance), since 2026-10-10 at the user's request

Iteration 10 is merged through pull request [#14](https://github.com/SynArch-NL/WebArchi/pull/14) (`25c0bea`). Its worksets are described in the development plan and in `commit-summaries/commit-summary-iteration10-*.md`.

## Worksets of iteration 11

All commit summaries are in [commit-summaries/](commit-summaries/). Views become editable at object level, with Archi's diagram commands as operations with their inverse (ADR-0014) and a gesture stored as one operation when it ends (ADR-0008). Every screen part follows the GUI slice protocol (development agreements §11): screen intent with Archi's behaviour, information architecture, contract matrix, app-api slice, fixtures, GUI slice, and validation. The contracts come first (worksets 2 and 3), then the foundation of the editable view (workset 4), then the interactions one by one. Every workset that changes the GUI adds its Playwright flow on the smoke stack, on a model that the test creates or imports itself and deletes afterwards, never on the demo model; after every flow the export passes Archi's checker, and every new operation is measured against the mutation budget.

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Refine iteration 11 into worksets: Archi's palette, layout policies, diagram commands and actions, the state of the engine and the app-api, the operations with their inverses, and the choices where a web application differs from Archi's desktop | done | `commit-summary-iteration11-refinement.md` |
| 2 | The contracts for components: the `component` target kind, a version per component (its resource with its bendpoints and features) in `GET .../versions` and in the view read model, and the object operations on a component target: `rename` (groups), `setDocumentation`, `setContent` (notes), and the property operations; OpenAPI, 400/404/409 paths, smoke steps, and the round trip | done | `commit-summary-iteration11-component-contracts.md` |
| 3 | The view operations with their inverses: `addComponents` (objects for existing elements, groups, notes, view references, and connections for existing relationships, in a container with bounds), `setBounds` (Move/Resize of a selection, refused below 0 inside a container), `reparentComponents`, `reorderComponents`, and Delete from View as `delete` with component targets (with the attached connections and the children; dry-run impact; inverse `restore`; keep children as a compound with `reparentComponents`); the round trip of every operation, smoke steps, and the mutation measurements | done | `commit-summary-iteration11-view-operations.md` |
| 4 | The editing foundation of the view: the engine kept across reads with its viewport and selection, component targets and versions in the client (`targets.ts`, `ownVersions.ts`), scene transitions as pure functions, selection with Ctrl and a primary selection with Shift, the two marquee tools, Select All (Ctrl+A), Escape, and the view's context menu with Archi's groups and enablement | done | `commit-summary-iteration11-foundation.md` |
| 5 | Moving and resizing: a drag of the selection as one `setBounds` when it ends, eight handles (junctions not resizable), the children shifted on a north or west resize, x and y at or above 0 inside a container, the grid of 12 px with snapping, the grid shown or hidden, the alignment guides, their toggles in the Position menu stored per browser, and the arrow keys | done | `commit-summary-iteration11-move-resize.md` |
| 6 | Nesting and un-nesting: a drop into another object (notes and junctions excepted) with a highlight, the relative bounds by Archi's integer geometry, a drag out to the view or another container, the connections re-routed and the hidden nested connections re-evaluated | done | `commit-summary-iteration11-nesting.md` |
| 7 | The palette and creating from it: Archi's groups and order limited to the viewpoint (selection tools; Relations with the Junction; View with Note and Group; Specializations; the layers), a click at the default size or a drag at the drawn size, a new element as a compound of `createElement` and `addComponents` (named in the Main tab until the direct editing of workset 11), the tool kept with Shift or a double click | done | `commit-summary-iteration11-palette.md` |
| 8 | Dragging from the model tree: elements, relationships (with their missing ends), and views of the same model, placed as `ArchimateDNDEditPolicy` places them, the connections of dropped elements to shown objects unless the drop is a copy, into the view or into a container | done | `commit-summary-iteration11-tree-drop.md` |
| 9 | Deleting: Delete from View (Delete) without a question, Delete from View (keep children), Delete from Model (Shift+Delete) with the impact of the dry run, the selection afterwards, and undo by `restore` | done | `commit-summary-iteration11-delete.md` |
| 10 | Order and position: Bring to Front, Bring Forward, Send to Back, Send Backward; Align Left, Center, Right, Top, Middle, Bottom, Match Width, Height, Size to the primary selection; Default Size (Ctrl+/) | done | `commit-summary-iteration11-order-position.md` |
| 11 | Direct editing: a click on the label of a selected object, F2, or Rename edits the name (an element's name in the concept, a group's name, a note's text, a reference not editable), a double click opens the Properties or the referenced view, a new object named inline; the Main and Properties tabs of components without a concept (deferred from iteration 10) | done | `commit-summary-iteration11-direct-edit.md` |
| 12 | The acceptance flows: add, move, nest, resize, order, rename, delete, undo, and redo in one Playwright flow with the export checked after it; the conflict of two browser sessions on one object; the mutation measurements; the visual check; the golden images unchanged | done | `commit-summary-iteration11-flows.md` |
| 13 | CI on GitHub (asked for by the user on 2026-10-13): the workflow runs on pull requests, daily, and by hand, no longer on pushes, with the checks job left out of the daily run; and the assessment of which smoke runs GitHub still needs when they ran locally (testing.md, "CI") | done | `commit-summary-iteration11-ci.md` |
| 14 | Iteration close: plan update, the full smoke and GUI suites, acceptance, pull request with GitHub review | in review | `commit-summary-iteration11-close.md` |

**Choices of the refinement, with a default until the user decides otherwise** (the refinement of iteration 11 in the development plan):

- conflicts are per component, and the view read model carries the version of every component, so that a drag needs no read before it starts;
- a gesture is one operation when it ends; the engine moves the local scene meanwhile (ADR-0008);
- locking is not part of this iteration: in Archi only the canvas classes are `Lockable`; it moves to iteration 19. Reset Image Aspect Ratio moves to iteration 13 with the images;
- the Legend tool waits for the legends (backlog); the Connection tool, the Magic Connector, the relationship tools, bendpoints, and the ARM dialog on nesting are iteration 12;
- Delete from View shows no question, as Archi; Delete from Model shows the impact of the dry run. Delete from View is `delete` with component targets, and keep children a compound with `reparentComponents` (workset 3, 2026-10-13);
- the grid, snap, and guide settings live per browser; the arrow keys move a selection by a pixel, or a grid step with Shift.

## Waiting for the user

- **The reference exports are no longer needed.** Workset 3 of iteration 8 makes Archi's images of every view with Archi's command line. SVG exports made by hand are still welcome as an extra check of the geometry, in `packages/notation/test/fixtures/archi-exports/`.

## Next step

The pull request of iteration 11 (`iteration11` to `main`, [#15](https://github.com/SynArch-NL/WebArchi/pull/15)) is open with the Claude review of AGENTS.md on it (five findings), and the fixes of every finding are on the branch (`commit-summary-iteration11-review-fixes.md`), with a reply on every inline comment. The Codex review that followed (five findings) is fixed too (`commit-summary-iteration11-codex-review-fixes.md`), with a reply on each of its comments. The defect that the user found on the preview, labelled connections clipped away while a figure is dragged, is fixed as well (`commit-summary-iteration11-label-clip-paths.md`). So is the second one, a drop from the tree on a zoomed or panned view refused for bounds between whole units (`commit-summary-iteration11-drop-whole-bounds.md`). A drag, resize, or move by the keys is no longer broken off by a read of the view that arrives meanwhile, as the user decided (`commit-summary-iteration11-held-reads.md`). **Waiting for the user:** merge the pull request after the review and with green CI; this is the first pull request under the CI triggers of workset 13. Then iteration 12 (connections, the Magic Connector, and ARM) starts with its refinement into worksets, on a new branch that the user asks for.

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
| — | A read of a view during a drag, a resize, or moves by the keys waits for the gesture to end; the gesture expects the versions of the read it started from (decided by the user, 2026-10-14) | [ADR-0008](adr/0008-diagram-storage.md) |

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
