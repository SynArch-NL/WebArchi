# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-15

## Current

- **Iteration:** 12, connections, the Magic Connector, and ARM (phase C, milestone M2), started on 2026-10-14, all worksets done on 2026-10-15; pull request [#16](https://github.com/SynArch-NL/WebArchi/pull/16) is open with the Claude review, the Codex review, and the fixes of both, and waits for the merge; the restore of a large delete was measured on its own and is as fast as in iteration 11 (`measurements/iteration12-restore.md`) ([development-plan.md](development-plan.md), its result of iteration 12)
- **Branch:** `iteration12`, from `main` at `fef021e` (2026-10-14, asked for by the user)
- **HealthyData:** `main` `a7c0f3a` (since 2026-10-13: the schema alters a value column only when its type differs, HealthyData pull request #30), with pages of up to 1000 items, incremental validation, and a worker heap of 2048 MB in both stacks
- **Preview:** install profile `demo` (Archisurance), since 2026-10-10 at the user's request; its web is reachable on the local network at `http://<machine-ip>:5273` since 2026-10-15, at the user's request (`commit-summary-preview-on-lan.md`)

Iteration 11 is merged through pull request [#15](https://github.com/SynArch-NL/WebArchi/pull/15) (`fef021e`). Its worksets are described in the development plan and in `commit-summaries/commit-summary-iteration11-*.md`.

## Worksets of iteration 12

All commit summaries are in [commit-summaries/](commit-summaries/). Connections become editable as Archi draws them: from the palette, with the Magic Connector, with bendpoints, reconnected, inverted, routed per view, and with ARM on a nesting. The pure rules come first, ported with Archi's tests (workset 2), then the operations of the app-api (worksets 3 and 4), then the GUI one interaction at a time. Every screen part follows the GUI slice protocol (development agreements §11). Every workset that changes the GUI adds its Playwright flow on the smoke stack, on a model that the test imports itself and deletes afterwards, never on the demo model; after every flow the export passes Archi's checker, and every new operation is measured against the mutation budget.

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Refine iteration 12 into worksets: Archi's connection tools, the Magic Connector, bendpoints, reconnect, invert, the router, and ARM; the state of the engine and the app-api; the operations with their inverses; and the choices where a web application differs from Archi's desktop | done | `commit-summary-iteration12-refinement.md` |
| 2 | The connection rules in `core`, ported with Archi's tests: `isValidConnectionSource` and `isValidConnection` (plain connections, relationships, connection to connection), the existing relationships of a type, the Magic Connector's menus (forward and reverse, relationships first or elements first, the phrases), the bendpoints of a circular connection and of an inverted one, the grid snap of a bendpoint, and ARM (the hidden connections under the settings, the types offered on a nesting, the missing connections), with the settings' defaults | done | `commit-summary-iteration12-rules.md` |
| 3 | The connection operations of a view: `addComponents` under Archi's connection rules (plain connections, circular connections with their bendpoints), `setBendpoints`, and `setConnectionRouter`; OpenAPI, 400/404/409 paths, the round trip, smoke steps, and the mutation measurements | done | `commit-summary-iteration12-view-connections.md` |
| 4 | The connection operations of the model: `reconnect` with Archi's propagation to this view and the other views, the dry-run impact, and an exact inverse; `invertRelationships` in every view; and the ARM settings of the model (`setArmSettings`, stored as features of the model, answered by the model's read model, and honoured by the hidden connections of the scene) | done | `commit-summary-iteration12-model-connections.md` |
| 5 | Drawing connections: the installed rules from `GET /api/metamodel` and the relationships of the ends in the client, the connect mode of the engine (click and click, or a drag) with the target's highlight and the not-allowed cursor, the relationship tools and the Connection tool of the palette, a new connection as a compound of `createRelationship` and `addComponents`, the dialog for an existing relationship of the type (Select or New), plain, circular, and junction connections, and connections to connections | done | `commit-summary-iteration12-draw.md` |
| 6 | The Magic Connector: to an existing object (forward and reverse), and to empty space, a group, or a note (relationships first, elements first with Ctrl), the new element and relationship as one "Create Element", named in place | done | `commit-summary-iteration12-magic-connector.md` |
| 7 | Bendpoints: the handles of a selected connection as Archi draws them, creating and moving one with the grid, deleting one by straightening the line, and Delete Bendpoints; none under Manhattan | done | `commit-summary-iteration12-bendpoints.md` |
| 8 | Reconnecting and inverting: the end handles dragged to another object under the rules, the warning when other views are affected, and Invert Connection Direction | done | `commit-summary-iteration12-reconnect-invert.md` |
| 9 | The router: Connection Router ▸ Manual and Manhattan in the context menu and the view's properties, and the fan of straight connections between the same ends (draw2d's FanRouter, rebuilt) checked against Archi's images | done | `commit-summary-iteration12-router.md` |
| 10 | ARM: the dialog on a nesting, on a new element of the palette in an element, and on a drop from the tree into an element (one child or several), the missing connections of hidden relationships, and the ARM settings in the model's properties | done | `commit-summary-iteration12-arm.md` |
| 11 | The acceptance flows: draw, Magic Connector, bendpoints, reconnect, invert, router, and ARM in one Playwright flow with the export checked after it; the conflict of two browser sessions on one connection; the mutation measurements; the visual check; the golden images unchanged | done | `commit-summary-iteration12-flows.md` |
| 12 | Iteration close: plan update, the full smoke and GUI suites, acceptance, pull request with GitHub review | done | `commit-summary-iteration12-close.md` |

**Choices of the refinement, with a default until the user decides otherwise** (the refinement of iteration 12 in the development plan):

- the ARM settings are the model's, as archi-analysis §4.4 decides, stored as features of the model (an `.archimate` file keeps them, Archi ignores them), all of them in one place: implicit connections, the three offers, and the offered, reverse, and hidden types, with Archi's defaults;
- the reconnect warning comes from the dry run before the change, instead of Archi's undo after it, and is shown whenever other views are affected;
- the Magic Connector shows the relationships first, with Ctrl for the elements first, as Archi's default; the other connection preferences (anchors, curves, jumps, label backgrounds) wait for a preferences dialog (backlog);
- Archi's ARM reverses a relationship to the parent when it adds its connection to a connection; WebArchi does not repeat that.

## Waiting for the user

- **Merge pull request [#16](https://github.com/SynArch-NL/WebArchi/pull/16) (iteration 12)** once CI is green. The Claude review found nine points and the Codex review three; all are fixed (`commit-summary-iteration12-review-fixes.md`, `commit-summary-iteration12-codex-review-fixes.md`), answered, and resolved on GitHub. CI failed on `45898df` in two GUI tests that waited for the wrong moment; the tests are fixed (`commit-summary-iteration12-ci-fixes.md`).
- **The reference exports are no longer needed.** Workset 3 of iteration 8 makes Archi's images of every view with Archi's command line. SVG exports made by hand are still welcome as an extra check of the geometry, in `packages/notation/test/fixtures/archi-exports/`.

## Next step

Iteration 12 waits for the merge of pull request #16 by the user. After the merge: refine iteration 13 (formatting and presentation) from the development plan into worksets, on a new branch that the user asks for.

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
- **A preferences dialog** with Archi's connection preferences that are not the model's ARM settings (`ConnectionsPreferencePage`: orthogonal anchors, line curves and jumps, the label background, the Magic Connector's polarity, the reconnect warning, the highlight of selected connections), kept per browser as the grid is; WebArchi follows Archi's defaults until then (refinement of iteration 12).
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
