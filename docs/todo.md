# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-11

## Current

- **Iteration:** 8, complete view rendering (milestone M1) ([development-plan.md](development-plan.md))
- **Branch:** `iteration08`, from `main` at `49aab0b` (2026-10-10, asked for by the user)
- **HealthyData:** `main` `a896b3c`, with incremental validation and a worker heap of 2048 MB in both stacks
- **Preview:** install profile `demo` (Archisurance), since 2026-10-10 at the user's request

Iteration 7 is merged through pull request [#10](https://github.com/SynArch-NL/WebArchi/pull/10) (`49aab0b`). Its worksets are described in the development plan and in `commit-summaries/commit-summary-iteration07-*.md`.

## Worksets of iteration 8

All commit summaries are in [commit-summaries/](commit-summaries/). The figures, connections, and formatting are measured against Archi's own images of every view (workset 3) after each workset. Screen parts follow the GUI slice protocol (development agreements §11).

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Refine iteration 8 into worksets: the Archi sources, what iterations 6 and 7 left, the reference images, and the place of the label expressions | done | `commit-summary-iteration08-refinement.md` |
| 2 | Export of a view as SVG and PNG from its toolbar, as Archi's image export makes them (margin, scale), drawn from the scene | done | `commit-summary-iteration08-export.md` |
| 3 | Archi's reference images: every view of Archisurance and the kitchen sink as PNG from Archi 5.5's command line (`--html.createReport`), a frozen fixture; the pixel comparison with the export, its report, and a proposed tolerance | done | `commit-summary-iteration08-reference-images.md` |
| 4 | Figure type 0 of every element type: the icons of all 52 element figures and the box of each type | done | `commit-summary-iteration08-figure-type-0.md` |
| 5 | Figure type 1, part 1: the own shapes of the business, application, technology, and physical elements | done | `commit-summary-iteration08-figure-type-1-core.md` |
| 6 | Figure type 1, part 2: the own shapes of the strategy, motivation, and implementation and migration elements, location, and grouping | done | `commit-summary-iteration08-figure-type-1-other.md` |
| 7 | Formatting: gradients, fonts, transparency of fill and line, line width, text position and alignment, icon colour and visibility, derived line colours, and the dimming of what the viewpoint does not allow | done | `commit-summary-iteration08-formatting.md` |
| 8 | Connections: Archi's curves and line jumps (`RoundedPolylineConnection`), connection labels, the line style and arrows of plain connections, junction arrows, and the checks of association directions and access types | done | `commit-summary-iteration08-connections.md` |
| 9 | Manhattan routing, rebuilt from draw2d's behaviour, for views with `connectionRouterType` Manhattan | done | `commit-summary-iteration08-manhattan.md` |
| 10 | Images, view references, and legends: an app-api route for the images of a model, image objects, images in elements and from specializations, the figure of a view reference, and Archi's legend (deferred, see "Waiting for the user") | done | `commit-summary-iteration08-images.md` |
| 11 | Label expressions: Archi's text renderers ported to `core` with their tests; the app-api renders them in the view read model and in the model tree (the expressions of folders) | done | `commit-summary-iteration08-label-expressions.md`, `commit-summary-iteration08-folder-labels.md` |
| 12 | The properties of diagram components selected in a view: groups, notes, view references, and images, read-only | done | `commit-summary-iteration08-component-properties.md` |
| 13 | A view with 500 objects opens within its budget: the measurement in the workbench, and the budget in the development agreements | done: measured; the budget is not met | `commit-summary-iteration08-view-budget.md` |
| 14 | Iteration close: GUI tests, plan update, acceptance, full smoke suite, pull request with GitHub review | in progress: closed, pull request next | `commit-summary-iteration08-close.md` |

**The reference models** are Archisurance and the kitchen sink: the acceptance asks for all their views that the geometry equals the model, that the pixels match Archi's images within the agreed tolerance, and that Archi's label expression tests pass.

## Waiting for the user

- **Decision G:** the UI language. [ADR-0013](adr/0013-ui-language.md) proposes English with the i18n structure, as built in iteration 7. Accept it, or choose Dutch or both.
- **The reference exports are no longer needed.** Workset 3 makes Archi's images of every view with Archi's command line, as the development plan foresees (iteration 8, "Reference images"). SVG exports made by hand are still welcome as an extra check of the geometry, in `packages/notation/test/fixtures/archi-exports/`.
- **The pixel tolerance** of the acceptance: proposed at 10% for every ArchiMate view, the sketch view excluded until iteration 19 (development plan, result of iteration 8). At most 9.47% differs now, with a median of 3.63%.
- **Opening a view of 500 objects** (workset 13) takes 1.9 to 5.2 s against the budget of 2 s ([measurements/iteration08-view-open.md](measurements/iteration08-view-open.md)). The browser needs 0.3 to 0.6 s of it; the rest is HealthyData's work per page of 100 subjects. To decide at the close: a change to HealthyData (a larger or faster page, with approval), a link from components to their view in the RDF mapping, or another budget.
- **Legends** (workset 10) are deferred: Archi 5.10 draws a note with a `legend` feature as a legend, but Archi 5.5, which made the reference images, draws it as a note, as WebArchi does now. A legend needs filled variants of all icons and drawings of the relationships, without a reference image to check them. Proposed at the close: schedule it in a later iteration, with an image from Archi 5.10.

## Next step

Open the pull request of `iteration08` to `main`, review it with the code review skill, post the review on GitHub, fix the findings in a separate commit with `commit-summary-iteration08-review-fixes.md`, reply to and resolve the threads, and check in with the user on the questions above and the merge.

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

## Backlog

Known follow-up work from earlier commit summaries, not yet scheduled in an iteration:

- Branch protection for `main` in GitHub (pull request required, CI green).
- Switch to Node 26 LTS once it is available; Node 25+ no longer ships corepack (ADR-0002).
- Add knip and Renovate with the first shared packages.
- Decide the licence of WebArchi itself.
- Check the licence terms of the Open Group XSDs before redistribution (iteration 17).
- The `xsd:string` bug of rdf-validation 0.1.1 is reported upstream (2026-10-09, with the user's approval): issue [rdf-ext/rdf-validation#17](https://github.com/rdf-ext/rdf-validation/issues/17) and pull request [rdf-ext/rdf-validation#18](https://github.com/rdf-ext/rdf-validation/pull/18), from the fork `SynArch-NL/rdf-validation`. Follow them; return to `sh:datatype xsd:string` once a fixed release reaches shacl-engine and HealthyData (`commit-summary-iteration04-string-shapes.md`, analysis in `commit-summary-iteration04-rdf-validation-analysis.md`).
- Before the editing iterations (iteration 9): under the install variant `demo`, every update restores the demo model to the file, so edits to it would not survive an update. Decide then whether the demo model is installed only when it is missing, or stays a fixture (`commit-summary-iteration04-followup-review-fixes.md`).
- The smoke stack collects the models of every run of the smoke suite (about fourteen); after about three runs without a clean rebuild the audit of the dataset after the imports takes longer than its 10 seconds. Remove the imported models at the end of the suite, or measure the audit against the size of the dataset (`commit-summary-iteration08-component-properties.md`).
- HealthyData accepts inserts through `POST /triples` and `POST /triples/batch` without the mutation token; only `POST /triples/transaction` requires it. The stacks listen on `127.0.0.1` only; production hosting (iteration 22) has to close this, generically in HealthyData or in the network.
