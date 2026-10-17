# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-17

## Current

- **Iteration:** 16, the validator (phase D, milestone M3), started on 2026-10-17 ([development-plan.md](development-plan.md), the refinement of iteration 16)
- **Branch:** `iteration16`, from `main` at `2046ef1` (2026-10-17, asked for by the user after the merge of iteration 15)
- **HealthyData:** `main` `a7c0f3a` (since 2026-10-13: the schema alters a value column only when its type differs, HealthyData pull request #30), with pages of up to 1000 items, incremental validation, and a worker heap of 2048 MB in both stacks
- **Preview:** install profile `demo` (Archisurance), since 2026-10-10 at the user's request; its web is reachable on the local network at `http://<machine-ip>:5273` since 2026-10-15, at the user's request (`commit-summary-preview-on-lan.md`)

Iteration 15 is merged through pull request [#19](https://github.com/SynArch-NL/WebArchi/pull/19) (`2046ef1`), with green CI, by the user. Its worksets are described in the development plan and in `commit-summaries/commit-summary-iteration15-*.md`.

## Worksets of iteration 16

All commit summaries are in [commit-summaries/](commit-summaries/). Validating a model as Archi's Validator does (`com.archimatetool.hammer`): the eight checks with the levels Error, Warning, and Advice, a Validator panel whose issues reveal their object in the model tree or a view, the rules to check as settings, and the results of the import's checks. The pure checks come first, ported with Archi's tests (workset 2), then the read of the app-api (workset 3), then the GUI per subject (worksets 4 to 6). Every screen part follows the GUI slice protocol (development agreements §11). Every workset that changes the GUI adds its Playwright flow on the smoke stack; a flow that edits works on a model that the test imports itself and deletes afterwards, never on the demo model; after every flow the export passes Archi's checker. The validation is a read, so it is measured against the read budgets, not the mutation budget.

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Refine iteration 16 into worksets: Archi's Validator (the eight checkers, the issues and categories, the ValidatorView, the preference page, the handlers and menus, the help); the state of `core`, the app-api, and the web; the read with its budget; and the choices where a web application differs from Archi's desktop | done | `commit-summary-iteration16-refinement.md` |
| 2 | The checks in `core`, ported with Archi's tests: `validateModel` over an in-memory model with the installed relationship matrix, running the asked checks in Archi's order (`Validator`), each check as Archi has it (`InvalidRelationsChecker`, `UnusedElementsChecker`, `UnusedRelationsChecker`, `EmptyViewsChecker`, `ViewpointChecker`, `NestedElementsChecker`, `DuplicateElementChecker`, `JunctionsChecker`), the issues with their level, check, and object, and the categories in the order Errors, Warnings, Advice, or OK; the duplicate check in linear time with Archi's result; the 16 concrete hammer test classes translated; the performance test on the large model | done | `commit-summary-iteration16-checks.md` |
| 3 | The validation read of the app-api: `GET /api/models/:modelId/validation?checks=`, which reads the whole model as the export does, runs the asked checks, and answers the issues with the IDs, kinds, types, and labels that the web needs for Archi's texts, with the time of the validation and the model's last change; OpenAPI, the 400 and 404 paths, the HealthyData call bound in ADR-0011, the read smoke, and the measurements against the read budget on Archisurance and the large model | done | `commit-summary-iteration16-validation-read.md` |
| 4 | The Validator panel: a panel next to Properties with the tree of categories and issues (Type, Description, Object; the count per category; sortable by column), Validate, Reveal Object and a double click (a concept to the model tree, a view opened, a component opened and selected in its view), the selected issue's object in the Properties panel and its explanation in the Hints panel, the OK result, the loading, empty, error, and blocked states; "Validate Model" in the model tree's menu; the Playwright flow on an imported model with issues of every level | done | `commit-summary-iteration16-validator-panel.md` |
| 5 | The rules to check: the panel's Preferences... with Archi's eight checkboxes ("Rules to check"), kept per browser as the grid is, with every rule on by default; only the rules that are on are asked of the app-api and shown; the Playwright flow | done | `commit-summary-iteration16-rules-to-check.md` |
| 6 | The results of the import's checks: a refused import shows Archi's dialog ("There was an error in model: <name>", the problems sorted and named by their object); an accepted import shows the warnings of Archi's compatibility handlers and the file (a later model version, unknown features, illegal values, a missing image) before the model opens, as Archi shows them when a model opens; the web tests with the Archi 5.5 fixtures and the Playwright flow | done | `commit-summary-iteration16-import-results.md` |
| 7 | The acceptance: the translated hammer tests; Archisurance's validation with the counts per check, offered to the user to compare with Archi 5.5's Validator; the read budget of the validation of Archisurance and of the large model; the import results with every warning kind; the smoke and GUI suites; the golden images | done | `commit-summary-iteration16-acceptance.md` |
| 8 | Iteration close: plan update, the full smoke and GUI suites, acceptance, pull request with GitHub review | done | `commit-summary-iteration16-close.md` |

**Choices of the refinement, with a default until the user decides otherwise** (the refinement of iteration 16 in the development plan):

- the validation is one read on demand (`GET .../validation`), which reads the whole model as the export does and runs the checks in the app-api; it has no side effects and answers within 1 s for a model of Archisurance size and within the hard limit of 10 s for a model at the capacity budget (the export reads such a model in 4.4 s); the checks themselves take at most 2 s on the large model in `core`;
- the results stay until the next Validate, as Archi's do; the panel shows when they were made, and marks them as older than the model when the model's last change differs from the one it validated; nothing validates on its own after an edit;
- the Validator is a panel of the workbench next to Properties, as Archi stacks its view with Properties; "Validate Model" in the model tree's menu, after the managers, shows it and validates, as Archi's model tree menu and Tools menu do; Ctrl+Shift+8 shows it, as in Archi;
- the texts are Archi's, in the web's i18n, with Archi's two typing errors corrected ("vaild", "duplicate.."); the app-api answers the facts of an issue, not its text;
- the explanation of the selected issue is shown in the Hints panel, as Archi shows it in its Hints view; selecting an issue selects its object, so the Properties panel shows the concept, as Archi's adapter does; a double click or Reveal Object reveals it;
- a component's issue (Viewpoint, Visual Nesting) opens its view and selects that component, which the view's selection learns to address by the component's ID;
- an issue whose object was deleted meanwhile reveals nothing and says that the object no longer exists;
- the rules to check are kept per browser, as the grid is, until the preferences dialog of the backlog; the app-api runs only the rules asked for, so a browser with rules off asks for less;
- the checks follow Archi's exactly: on classes only, without specializations; duplicates by exact name and class; the Junction check without the Grouping and Location exception; connections are not checked against the viewpoint; a drawn Association between nested objects gives advice even when a Composition also exists;
- the import keeps refusing a file that Archi's model checker rejects, as Archi would not save it; the warnings of an accepted import are shown once, before the model opens, where Archi shows them when the model opens.

## Waiting for the user

- **The merge of pull request [#20](https://github.com/SynArch-NL/WebArchi/pull/20) of iteration 16,** reviewed and fixed, with green CI.
- **Archisurance in Archi 5.5's Validator** (workset 7): WebArchi finds 72 issues in Archisurance: 8 Possible duplicate (phone, LAN, Unix Server, and Firewall, each twice) and 64 Visual Nesting, and nothing else. The user can compare them with Archi 5.5's Validator on the same file (Tools ▸ Validate Model), as Archi has no command line for its Validator and its own tests only check that the categories are not empty.
- **Two edits over the mutation budget** (iteration 15, [measurements/iteration15-mutations.md](measurements/iteration15-mutations.md)): adding an image of 2 MiB takes 1.9 to 2.1 s (one of 26 KB 0.29 to 0.45 s), and the Properties Manager's change of a key that 1,688 properties of the large model have takes 10 to 12 s (a key of 40 properties 0.52 to 0.66 s); nearly all of both is in HealthyData, which writes and validates the change. The default is to accept them, as the duplicate of a view is (iteration 9); making them faster would need a change in HealthyData.
- **An image of a legend from Archi 5.10.** Archi 5.5, which made the reference images, has no legends. Iteration 13 built legends from Archi's source and checks them by unit tests; an image of a legend from Archi 5.10 would let the drawing be compared with Archi's. Either install Archi 5.10 next to 5.5 (the agent may then draw the reference images with its command line), or allow the agent to download and install it.
- **The reference exports are no longer needed.** Workset 3 of iteration 8 makes Archi's images of every view with Archi's command line. SVG exports made by hand are still welcome as an extra check of the geometry, in `packages/notation/test/fixtures/archi-exports/`.

## Next step

Pull request [#20](https://github.com/SynArch-NL/WebArchi/pull/20) (`iteration16` to `main`) is reviewed by Claude on GitHub (nine findings: six fixed, three kept with their reasons, `commit-summary-iteration16-review-fixes.md`) and by Codex (three findings, all fixed, `commit-summary-iteration16-codex-review-fixes.md`); every comment has a reply. The merge is the user's, with green CI. After the merge: the refinement of iteration 17 (exchange), on a new branch that the user asks for.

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
