# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-10

## Current

- **Iteration:** 6, diagram engine spike and notation foundation (decision C) ([development-plan.md](development-plan.md))
- **Branch:** `iteration06`, from `main` at `28338b2` (2026-10-10, asked for by the user)
- **HealthyData:** `main` `a896b3c`, with incremental validation and a worker heap of 2048 MB in both stacks

Iteration 5 is merged through pull request [#8](https://github.com/SynArch-NL/WebArchi/pull/8) (`28338b2`). Its worksets are described in the development plan and in `commit-summaries/commit-summary-iteration05-*.md`.

## Worksets of iteration 6

All commit summaries are in [commit-summaries/](commit-summaries/).

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Refine iteration 6 into worksets: the Archi sources of geometry, anchors, and figures, the licence boundary with draw2d, the three views of the spike, and where the prototypes live | done | `commit-summary-iteration06-refinement.md` |
| 2 | `packages/notation`, geometry: absolute bounds and bendpoints with Archi's integer arithmetic (port of `DiagramModelUtils`, its tests translated), and the anchors: `OrthogonalAnchor` and `LineConnectionAnchor` ported, the chopbox anchor rebuilt from its behaviour, and the anchor on a connection | done | `commit-summary-iteration06-notation-geometry.md` |
| 3 | `packages/notation`, figures: rectangle, rounded rectangle, process, service, junction, group, and note as pure functions (bounds and style to drawing primitives) with their SVG form, Archi's default sizes and colours, and the place of the label | done | `commit-summary-iteration06-notation-figures.md` |
| 4 | The view scene: from the view of `GET /api/models/:modelId/views/:viewId` to an engine-neutral scene (absolute bounds, z-order, figures, connection routes), checked against the model within 1 px for the three views of the spike | done | `commit-summary-iteration06-view-scene.md` |
| 5 | Prototype A, an own SVG engine: renders the scene, with pan and zoom, and the two interactions on a local copy of the view (moving a nested element with its connections, and drawing a relationship to a relationship within the relationship rules); the spike page of the web app starts here, with prototype A | done | `commit-summary-iteration06-own-engine.md` |
| 6 | Prototype B, JointJS core: the same scene and the same two interactions, synchronised with the same local copy, in a pane of the spike page beside prototype A | done | `commit-summary-iteration06-jointjs-prototype.md` |
| 7 | The spike page in the web app: both prototypes side by side on the three views, read through the app-api, on the preview for a visual comparison | done | `commit-summary-iteration06-spike-page.md` |
| 8 | Measurements and ADR-0012 (decision C, proposed to the user): fidelity against the scene in a real browser, performance with 500 objects (render and drag), complexity, and licence | done | `commit-summary-iteration06-measurements-adr.md` |
| 9 | Iteration close: plan update, acceptance, full smoke suite, pull request with GitHub review | done up to the merge | `commit-summary-iteration06-close.md`, review: `commit-summary-iteration06-review-fixes.md` |

**The three views of the spike** (Archisurance):

- **Layered View** (`4056`): 37 objects nested 3 deep, 28 connections, groups, processes, and services;
- **Business Function View** (`3722`): 19 connections with 18 bendpoints;
- **Actor Cooperation view** (`4165`): nesting 3 deep, 26 connections with 13 bendpoints.

Archisurance has no junctions, notes, or relationships to relationships. The kitchen sink covers those in the tests; the second interaction draws a relationship to a relationship.

## Waiting for the user

- **Reference exports from Archi** (optional, does not block the worksets). For the check of archi-analysis §4.3: whether draw2d places bendpoints and anchors on screen exactly as `DiagramModelUtils` computes them. In Archi 5.x:
  1. open `archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate`;
  2. open each of the three views above, and export it with *File > Export > View As Image…* (or right-click on the canvas), format *SVG Image*, at 100%;
  3. place the files in `packages/notation/test/fixtures/archi-exports/` as `layered-view.svg`, `business-function-view.svg`, and `actor-cooperation-view.svg`.

  Without them, the spike checks against the model and `DiagramModelUtils` only.
- **The merge** of the pull request of iteration 6, after the review and with green CI.
- **Decision C:** the diagram engine. [ADR-0012](adr/0012-diagram-engine.md) proposes the own SVG engine on the notation package, from the measurements in [measurements/iteration06-engines.md](measurements/iteration06-engines.md):
  - equal fidelity (0 px);
  - somewhat faster (first render of 500 objects 25 against 117 ms, both dragging at the display rate);
  - one model instead of two;
  - no commercial edition needed.
- **The spike on the preview:** the preview stores no models (install profile `empty`). Installing the `demo` profile (`pnpm stack:preview:update -- --profile demo`) lets the spike page show Archisurance there; only on the user's request.

## Next step

The user decides on ADR-0012 (decision C) and merges the pull request of iteration 6 once CI is green. Then iteration 7 starts on a new branch that the user asks for, beginning with its refinement (and, if ADR-0012 is accepted, the removal of JointJS from the web app).

## Decisions taken

| Decision | Outcome | Record |
| --- | --- | --- |
| A | Diagrams stored as triples, as ADR-0007 maps them | [ADR-0008](adr/0008-diagram-storage.md) |
| B | The current state with provenance as the last change; no history in the validated dataset | [ADR-0009](adr/0009-current-state-with-provenance.md) |
| E | Several models per dataset within a capacity budget of 200,000 triples (raised from 120,000 by the user on 2026-10-09); option 1 stays since HealthyData validates incrementally | [ADR-0010](adr/0010-models-per-dataset.md) |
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
- The search of the model tree answers every match, without a limit (3,646 on a model at the capacity budget). Decide a limit with a count, or paging, with the reading GUI of iteration 7 (review of pull request #8, finding 10).
- HealthyData accepts inserts through `POST /triples` and `POST /triples/batch` without the mutation token; only `POST /triples/transaction` requires it. The stacks listen on `127.0.0.1` only; production hosting (iteration 22) has to close this, generically in HealthyData or in the network.
