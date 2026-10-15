# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-15

## Current

- **Iteration:** 13, formatting and presentation (phase C, milestone M2), started on 2026-10-15 ([development-plan.md](development-plan.md), the refinement of iteration 13)
- **Branch:** `iteration13`, from `main` at `7b29a95` (2026-10-15, asked for by the user after the merge of iteration 12)
- **HealthyData:** `main` `a7c0f3a` (since 2026-10-13: the schema alters a value column only when its type differs, HealthyData pull request #30), with pages of up to 1000 items, incremental validation, and a worker heap of 2048 MB in both stacks
- **Preview:** install profile `demo` (Archisurance), since 2026-10-10 at the user's request; its web is reachable on the local network at `http://<machine-ip>:5273` since 2026-10-15, at the user's request (`commit-summary-preview-on-lan.md`)

Iteration 12 is merged through pull request [#16](https://github.com/SynArch-NL/WebArchi/pull/16) (`7b29a95`). Its worksets are described in the development plan and in `commit-summaries/commit-summary-iteration12-*.md`.

## Worksets of iteration 13

All commit summaries are in [commit-summaries/](commit-summaries/). The formats of a view become editable as Archi edits them: the Appearance, Label, Figure, and Image tabs, legends, the Format Painter, and the defaults of new objects. The pure rules come first, ported with Archi's tests (workset 2), then the operations of the app-api (workset 3), then the GUI one tab or tool at a time. Every screen part follows the GUI slice protocol (development agreements §11). Every workset that changes the GUI adds its Playwright flow on the smoke stack, on a model that the test imports itself and deletes afterwards, never on the demo model; after every flow the export passes Archi's checker, and every new operation is measured against the mutation budget.

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Refine iteration 13 into worksets: Archi's property sections, commands, Format Painter, legends, and preferences; the state of the notation package, the app-api, and the properties panel; the operations with their inverses; and the choices where a web application differs from Archi's desktop | done | `commit-summary-iteration13-refinement.md` |
| 2 | The formatting rules in `core`, ported with Archi's tests: which component has which format (the UI providers' exposed features, `hasIcon`, `hasAlternateFigure`, the legend's hidden features), the values with their encodings, ranges, and defaults, fonts as SWT's `FontData` strings, the Format Painter's rules (`FormatPainterTool`), the legend options (`LegendOptions`, `FeatureOptions`), the defaults of a new object under the model's appearance defaults (`ArchimateDiagramModelFactory`, `ColorFactory.setDefaultColors`), and the ratio of Reset Image Aspect Ratio | done | `commit-summary-iteration13-rules.md` |
| 3 | The format operations of the app-api: `setFormat` (the Appearance, Figure, Image, and Legend formats of components), `setLabelExpression` (components and folders), and `setAppearanceDefaults` (the model's, answered by the model's read model), each with its inverse; `addComponents` checks the formats of new components; the label preview and the model's images as reads; OpenAPI, 400/404/409 paths, the round trip, smoke steps, and the mutation measurements | done | `commit-summary-iteration13-operations.md` |
| 4 | The Appearance tab of objects, editable: Archi's colour chooser (Default, Derive from fill colour), fill colour and gradient, fill opacity, line colour, width, opacity, and style, icon colour, text alignment and position, the font dialog with the font colour, the border types, and an image's border colour; a multi-selection as one undo step; the direct editor in the figure's font | done | `commit-summary-iteration13-appearance.md` |
| 5 | The Appearance tab of connections and junctions: Show Label, Label Position, Label Offset, the line style with its arrows, the line colour and width, the text alignment, the font; Hide arrowheads of a junction | done | `commit-summary-iteration13-connection-appearance.md` |
| 6 | The Label tab: the expression editor with a preview of the label, for components and folders; the view and the tree show the new labels | done | `commit-summary-iteration13-label.md` |
| 7 | The Figure and Image tabs: the two figures as previews; Show Icon, the image source, an image of the model chosen from its gallery, Remove Image, and the position; Reset Image Aspect Ratio in Position ▸ | done | `commit-summary-iteration13-figure-image.md` |
| 8 | The Format Painter: the palette tool, empty or primed, a click that takes a format and a click that paints it as one command, the cursor in the source's colour, and the double click that clears it | done | `commit-summary-iteration13-format-painter.md` |
| 9 | Legends: the figure as Archi 5.10 draws it (`LegendFigure`, `LegendGraphics`), the Legend tool of the palette, the Legend tab, Default Size fitted to the entries, and the legend drawn again when the view changes | done | `commit-summary-iteration13-legends.md` |
| 10 | The model's appearance defaults: the Colours and Figures of the model's properties, given to new objects of the palette, the Magic Connector, a drop from the tree, and ARM, and the colours of a legend's "User" scheme; with them the text alignment that Archi's factory gives a new note or grouping (left), which WebArchi does not give yet (found in workset 9) | done | `commit-summary-iteration13-appearance-defaults.md` |
| 11 | The acceptance: a reference model formatted through the operations, exported, and drawn by Archi's command line, compared with the workbench next to the kitchen sink; the Playwright flow of every tab and the Format Painter with the export checked after it; the conflict of two browser sessions on one format; the mutation measurements; the golden images | done | `commit-summary-iteration13-acceptance.md` |
| 12 | Iteration close: plan update, the full smoke and GUI suites, acceptance, pull request with GitHub review | done | `commit-summary-iteration13-close.md` |

**Choices of the refinement, with a default until the user decides otherwise** (the refinement of iteration 13 in the development plan):

- the appearance defaults (default fill colours per element class and for notes, groups, and legends, the element and connection line colours, the derived line colours, and the default figure per element class) are the model's, stored as features of the model as the ARM settings are; they give new objects explicit values, as Archi does with "Save the default colours for elements in the model file", so that an object without a colour keeps Archi's inbuilt colour and Archi shows an exported model as WebArchi does;
- the legend's custom labels, the default font, gradient, and size, and the word wrap wait for a preferences dialog (backlog);
- the formatting actions of Archi's Edit menu wait for a menu bar; the Appearance tab sets the same formats;
- the Label tab shows a preview of the label, which Archi does not;
- the Format Painter copies an image only within its model.

## Waiting for the user

- **An image of a legend from Archi 5.10.** Archi 5.5, which made the reference images, has no legends. Workset 9 built legends from Archi's source and checks them by unit tests; an image of a legend from Archi 5.10 would let workset 11 compare the drawing. Either install Archi 5.10 next to 5.5 (the agent may then draw the reference images with its command line), or allow the agent to download and install it.
- **The reference exports are no longer needed.** Workset 3 of iteration 8 makes Archi's images of every view with Archi's command line. SVG exports made by hand are still welcome as an extra check of the geometry, in `packages/notation/test/fixtures/archi-exports/`.

## Next step

Pull request [#17](https://github.com/SynArch-NL/WebArchi/pull/17) of iteration 13 (`iteration13` into `main`): the Claude review is posted on GitHub and its findings are answered on the branch (`commit-summary-iteration13-review-fixes.md`); the five findings of the Codex review are fixed on the branch too (`commit-summary-iteration13-codex-review-fixes.md`); the user reviews and merges it. After the merge, iteration 14 (copy, paste, generate view, and find) starts on a new branch at the user's request.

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

- **Set Concept Type** in the model tree (`SetConceptTypeCommandFactory`, `SetConceptTypeExtensionContributionFactory`): changes the class of elements or relationships, and turns relationships that become invalid into associations after a question. No iteration of the plan names it yet; it needs an operation of its own (refinement of iteration 10).
- **A preferences dialog** with Archi's connection preferences that are not the model's ARM settings (`ConnectionsPreferencePage`: orthogonal anchors, line curves and jumps, the label background, the Magic Connector's polarity, the reconnect warning, the highlight of selected connections) and Archi's appearance preferences that are not the model's appearance defaults (the default view font, gradient, size, text alignment and position of new objects, the word wrap of figures, and the custom labels of legends), kept per browser as the grid is; WebArchi follows Archi's defaults until then (refinements of iterations 12 and 13).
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
