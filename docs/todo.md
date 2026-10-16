# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-16

## Current

- **Iteration:** 14, copy, paste, generate view, and find (phase C, milestone M2), started on 2026-10-15 ([development-plan.md](development-plan.md), the refinement of iteration 14)
- **Branch:** `iteration14`, from `main` at `95cdb4b` (2026-10-15, asked for by the user, after the merge of iteration 13 at the user's request)
- **HealthyData:** `main` `a7c0f3a` (since 2026-10-13: the schema alters a value column only when its type differs, HealthyData pull request #30), with pages of up to 1000 items, incremental validation, and a worker heap of 2048 MB in both stacks
- **Preview:** install profile `demo` (Archisurance), since 2026-10-10 at the user's request; its web is reachable on the local network at `http://<machine-ip>:5273` since 2026-10-15, at the user's request (`commit-summary-preview-on-lan.md`)

Iteration 13 is merged through pull request [#17](https://github.com/SynArch-NL/WebArchi/pull/17) (`95cdb4b`), with green CI, at the user's request. Its worksets are described in the development plan and in `commit-summaries/commit-summary-iteration13-*.md`.

## Worksets of iteration 14

All commit summaries are in [commit-summaries/](commit-summaries/). The productivity features of Archi's editor: copy, cut, and paste within a view, between views, and between models, Paste Special, Generate View, find/replace, the select actions, Quick Add, and Copy As Image. The pure rules come first, ported with Archi's tests (workset 2), then each feature with its reads and operations in the app-api and its GUI. Every screen part follows the GUI slice protocol (development agreements §11). Every workset that changes the GUI adds its Playwright flow on the smoke stack, on a model that the test imports itself and deletes afterwards, never on the demo model; after every flow the export passes Archi's checker, and every new operation is measured against the mutation budget.

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Refine iteration 14 into worksets: Archi's copy snapshot, paste, Paste Special, and clipboard, Generate View, find/replace, the select actions, Quick Add, and Copy As Image; the state of the app-api, the view editor, and the tree; the reads and operations with their inverses; and the choices where a web application differs from Archi's desktop | done | `commit-summary-iteration14-refinement.md` |
| 2 | The rules in `core`, ported with Archi's tests: the copy snapshot (the top-level objects with their nested children, the connections between copied objects and to copied connections, the view's class), the paste's choice between references and copies, its names, offsets, and anchor (`CopySnapshot`, `CopySnapshotTests`); the find and replace rules and the order of a view's objects and of the tree (`AbstractFindReplaceProvider`, `DiagramEditorFindReplaceProvider`, `TreeModelViewerFindReplaceProvider`, and their tests); Select All, Select Objects of Same Type, and the targets of Select in Model Tree (`SelectAllActionTests`); the content of a generated view (`GenerateViewCommand`: the elements, the connections, the viewpoints of the dialog); and Quick Add's entries and filter (`NewElementHandler`) | done | `commit-summary-iteration14-rules.md` |
| 3 | The snapshot read and the `paste` operation of the app-api: references or copies, new IDs, " (copy)", the default folders, specializations and images into another model, view references left out, the pasted objects in the answer, and the inverse; OpenAPI, 400/404/409 paths, the round trip, smoke steps, and the mutation measurements | done | `commit-summary-iteration14-paste.md` |
| 4 | Copy, Cut, Paste, and Paste Special in the view: WebArchi's clipboard, shared by the browser's tabs, the menu entries and keys, the last point pressed and the steps of 10, the pasted objects selected, Cut as one "Cut", and Paste Special's question | done | `commit-summary-iteration14-copy-paste.md` |
| 5 | Generate View: the `generateView` operation with ELK's layered layout, no two objects overlapping, and its inverse; the dialog from the tree and the view (Ctrl+G), with the viewpoints and the remembered settings; the new view opened | done | `commit-summary-iteration14-generate-view.md` |
| 6 | Find/replace: the find read of the tree in its order; the modeless dialog (Ctrl+F, and the menus of the tree and the view); Find, Find All, Replace, and Replace All in the tree and in a view, as `rename` and `setContent`, one compound for Replace All | done | `commit-summary-iteration14-find-replace.md` |
| 7 | The select actions and Copy As Image: Select in Model Tree for every selected object, Select Objects of Same Type, Select All checked against Archi's test, and the whole view as a PNG on the clipboard (Ctrl+Shift+C), disabled where the browser has no clipboard | todo | |
| 8 | Quick Add: the popup at the pointer (Shift+A), its filter, and the new object in the container under the pointer through the palette's creation, with ARM and the name edited in place | todo | |
| 9 | The acceptance: the cases of `CopySnapshotTests` through the operation; a paste into another model with copies under new IDs, their specializations, and their images; generated views without overlapping objects, over Archisurance and the large model; the Playwright flow of every feature with the export checked after it; the conflict of two browser sessions on a Replace All; the mutation measurements; the golden images | todo | |
| 10 | Iteration close: plan update, the full smoke and GUI suites, acceptance, pull request with GitHub review | todo | |

**Choices of the refinement, with a default until the user decides otherwise** (the refinement of iteration 14 in the development plan):

- the clipboard is WebArchi's own, kept in the browser so that another tab can paste into another model; it lasts until the next Copy or Cut, where Archi's is lost when anything else is copied;
- Paste Special asks which of the two values of Archi's preference to apply (a reference or a duplicate), with the last answer chosen, since WebArchi has no preferences dialog yet (decided by the user, 2026-10-16);
- a pasted object takes the position it had when it was copied, and a concept that no longer exists is copied, also under Paste Special's "reference";
- find/replace searches the open model, Whole Word applies to Replace too (decided by the user, 2026-10-16), and Find/Replace... is in the menus of the tree and the view, since WebArchi has no Edit menu; the dialog acts on the part from which it was opened last, and Replace All changes at most 1000 names, the limit of one compound edit (workset 6);
- Generate View lays the view out with ELK's layered algorithm (`elkjs` 0.12.0, EPL-2.0, used unmodified as a library in the app-api; its addition approved by the user, 2026-10-16), where Archi places the elements in fixed columns;
- Copy As Image is disabled where the page is not a secure context, such as the preview over the local network; the Export menu saves the image there.

## Waiting for the user

- **An image of a legend from Archi 5.10.** Archi 5.5, which made the reference images, has no legends. Iteration 13 built legends from Archi's source and checks them by unit tests; an image of a legend from Archi 5.10 would let the drawing be compared with Archi's. Either install Archi 5.10 next to 5.5 (the agent may then draw the reference images with its command line), or allow the agent to download and install it.
- **The reference exports are no longer needed.** Workset 3 of iteration 8 makes Archi's images of every view with Archi's command line. SVG exports made by hand are still welcome as an extra check of the geometry, in `packages/notation/test/fixtures/archi-exports/`.

## Next step

Workset 7 of iteration 14: the select actions and Copy As Image.
- **Select in Model Tree:** the concepts of every selected object and connection, the views of view references, and the view itself from the background, all at once (`modelTreeSelection` of `core`; the tree's reveal takes several items since workset 6).
- **Select Objects of Same Type:** every object and connection of the view of a selected class, nested ones too, when there is more than one (`sameTypeSelection`); the view's menu enables it.
- **Select All:** checked against `SelectAllActionTests` in the view.
- **Copy As Image to Clipboard** (Ctrl+Shift+C, after Copy in the view's menu): the whole view at 100% with a margin of 10 as a PNG on the browser's clipboard, disabled outside a secure context, where the Export menu saves the image.
- **Tests:** unit and component tests, the menu lists, and the Playwright flow.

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
| — | Iteration 14: a paste of a whole view may stay over the mutation budget, as the duplicate of a view does (1.4 to 2.8 s; one object 0.34 to 0.46 s); `elkjs` 0.12.0 is added for Generate View; Paste Special keeps its question; Whole Word applies to Replace too (decided by the user, 2026-10-16) | [measurements/iteration14-mutations.md](measurements/iteration14-mutations.md), the refinement of iteration 14 |

## Backlog

Known follow-up work from earlier commit summaries, not yet scheduled in an iteration:

- **Set Concept Type** in the model tree (`SetConceptTypeCommandFactory`, `SetConceptTypeExtensionContributionFactory`): changes the class of elements or relationships, and turns relationships that become invalid into associations after a question. No iteration of the plan names it yet; it needs an operation of its own (refinement of iteration 10).
- **A preferences dialog** with Archi's connection preferences that are not the model's ARM settings (`ConnectionsPreferencePage`: orthogonal anchors, line curves and jumps, the label background, the Magic Connector's polarity, the reconnect warning, the highlight of selected connections) and Archi's appearance preferences that are not the model's appearance defaults (the default view font, gradient, size, text alignment and position of new objects, the word wrap of figures, and the custom labels of legends), kept per browser as the grid is; WebArchi follows Archi's defaults until then (refinements of iterations 12 and 13).
- **The model tree's drill-down** (Go Into, Go Back, Go Home) and **dropping `.archimate` files on the tree** (Archi opens them as models; WebArchi imports in the model library). Not planned yet (refinement of iteration 10).

- Branch protection for `main` in GitHub (pull request required, CI green).
- Switch to Node 26 LTS once it is available; Node 25+ no longer ships corepack (ADR-0002).
- Add knip and Renovate with the first shared packages.
- Decide the licence of WebArchi itself.
- Check the licence terms of the Open Group XSDs before redistribution (iteration 17).
- The `xsd:string` bug of rdf-validation 0.1.1 is reported upstream (2026-10-09, with the user's approval): issue [rdf-ext/rdf-validation#17](https://github.com/rdf-ext/rdf-validation/issues/17) and pull request [rdf-ext/rdf-validation#18](https://github.com/rdf-ext/rdf-validation/pull/18), from the fork `SynArch-NL/rdf-validation`. Follow them; return to `sh:datatype xsd:string` once a fixed release reaches shacl-engine and HealthyData (`commit-summary-iteration04-string-shapes.md`, analysis in `commit-summary-iteration04-rdf-validation-analysis.md`).
- **The mutation budget of writes that add many triples:** a duplicate of a view takes 2.2 to 2.4 s and the restore of a large delete 1.4 to 2.0 s, mostly HealthyData's validation, which every write runs twice; a paste of a whole view takes 1.4 to 2.8 s (iteration 14). Accepted for now by the user (2026-10-12, and for a paste 2026-10-16); a commit that validates once, or faster incremental validation of large inserts, would need a change in HealthyData and the user's approval ([measurements/iteration09-mutations.md](measurements/iteration09-mutations.md)).
- **The import of a model at the capacity budget** (197,051 triples) took 109 s, and once more than the app-api's write timeout of 120 s (`HEALTHYDATA_WRITE_TIMEOUT_MS`), after which HealthyData still stored it; in iteration 5 it took 90.5 s. In iteration 9 (workset 16) it took 106 to 116 s, and once failed after 122 s without storing anything ([measurements/iteration09-mutations.md](measurements/iteration09-mutations.md)). Measure where the time goes (the database, the validation, and HealthyData's application), and make the import faster or the timeout fit the capacity budget ([measurements/iteration08-view-open.md](measurements/iteration08-view-open.md), `commit-summary-healthydata-page-size-review-fixes.md`).
- **HealthyData reads the values of a small table row by row:** `"id" = ANY(...)` over `dtInt` (702 rows) scans the table instead of using its key, 23–29 ms of the 99 ms of a search of 502 subjects; the other value tables take 2 to 3 ms ([measurements/iteration08-view-open.md](measurements/iteration08-view-open.md), "Correction"). A join with `unnest(...)` or another form that uses the key would remove most of the database's share. A change to HealthyData, so only with the user's approval.
- HealthyData accepts inserts through `POST /triples` and `POST /triples/batch` without the mutation token; only `POST /triples/transaction` requires it. The stacks listen on `127.0.0.1` only; production hosting (iteration 22) has to close this, generically in HealthyData or in the network.
