# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-16

## Current

- **Iteration:** 15, specializations, the Properties Manager, and images (phase D, milestone M3), started on 2026-10-16 ([development-plan.md](development-plan.md), the refinement of iteration 15)
- **Branch:** `iteration15`, from `main` at `c2805b3` (2026-10-16, asked for by the user after the merge of iteration 14)
- **HealthyData:** `main` `a7c0f3a` (since 2026-10-13: the schema alters a value column only when its type differs, HealthyData pull request #30), with pages of up to 1000 items, incremental validation, and a worker heap of 2048 MB in both stacks
- **Preview:** install profile `demo` (Archisurance), since 2026-10-10 at the user's request; its web is reachable on the local network at `http://<machine-ip>:5273` since 2026-10-15, at the user's request (`commit-summary-preview-on-lan.md`)

Iteration 14 is merged through pull request [#18](https://github.com/SynArch-NL/WebArchi/pull/18) (`c2805b3`), with green CI, by the user. Its worksets are described in the development plan and in `commit-summaries/commit-summary-iteration14-*.md`.

## Worksets of iteration 15

All commit summaries are in [commit-summaries/](commit-summaries/). Managing a model's specializations, its property keys, and its images, as Archi's Specializations Manager, Properties Manager, and image gallery do, with the images in `.archimate` archives. The pure rules come first, ported with Archi's tests where Archi has them (workset 2), then the reads and operations of the app-api per subject (worksets 3 to 5), then the GUI per subject (worksets 6 to 8). Every screen part follows the GUI slice protocol (development agreements §11). Every workset that changes the GUI adds its Playwright flow on the smoke stack; a flow that edits works on a model that the test imports itself and deletes afterwards, never on the demo model; after every flow the export passes Archi's checker, and every new operation is measured against the mutation budget.

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Refine iteration 15 into worksets: Archi's Specializations Manager, the specialization combo, the palette and New ▸, Properties Manager and Properties tab, image gallery and Image tab, and archive manager; the state of storage, the app-api, and the web; the reads and operations with their inverses; and the choices where a web application differs from Archi's desktop | done | `commit-summary-iteration15-refinement.md` |
| 2 | The rules in `core`, ported with Archi's tests: the names and concept types of specializations (`ProfilesManagerDialog`: a name that is not blank and unique per concept type ignoring case, "Specialization N", the types it offers, which can have an image), their usage and order (`ArchimateModelUtils`, `ArchimateModelUtilsTests`; `ProfileTests` tests EMF accessors and has no counterpart); the change of property keys and their usage (`UserPropertiesManagerDialog`); the image formats with SVG, Archi's image paths, and the bytes kept once (`ArchiveManager`, `ArchiveManagerTests`); and the scaled size of an image (`ImageFactory.getScaledSize`, `ImageFactoryTests`) | done | `commit-summary-iteration15-rules.md` |
| 3 | Images in the app-api: the `addImage` operation (the bytes of a PNG, JPEG, GIF, BMP, TIFF, ICO, or SVG file of at most 2 MiB, under a new path in Archi's form, or the path of the same bytes when the model holds them), `deleteImage` for an image that no object uses, each the inverse of the other; the images read with whether each is used; a paste's new image path in Archi's form; OpenAPI, 400, 404, and 413 paths, the round trip with SVG and other images, smoke steps, and the mutation measurements | done | `commit-summary-iteration15-images.md` |
| 4 | Specializations in the app-api: a specialization as an object with a version; `createProfile`, `setProfile` (name, concept type, image), and `deleteProfile` (its concepts lose it), with Archi's rules and their inverses; the specializations read with their usage; OpenAPI, 400, 404, and 409 paths, the round trip, smoke steps, and the mutation measurements | done | `commit-summary-iteration15-specializations.md` |
| 5 | Property keys in the app-api: the read of the keys of the user properties with their usage, and the `changePropertyKeys` operation (rename and delete keys model-wide) with its inverse; OpenAPI, 400 and 404 paths, the round trip, smoke steps, and the mutation measurements on Archisurance and the large model | done | `commit-summary-iteration15-property-keys.md` |
| 6 | Images in the GUI: "Open from File..." in the gallery, the images of the library's other models, Delete of an unused image, and a file dropped on the Image tab's preview or a double click on it; Set Image with a new image as one edit; the Playwright flow | done | `commit-summary-iteration15-image-gui.md` |
| 7 | The Specializations Manager: the dialog (Name, Restricted To, Instances, New, Delete, Image..., the preview), its entry in the model tree's menu and the specialization's "..." button, its changes as one "Change Specializations"; a specialization's image as its icon in the palette and New ▸; the Playwright flow | done | `commit-summary-iteration15-specializations-manager.md` |
| 8 | The Properties Manager: the dialog (Property, New Name, # Used, Delete, Rename), its entry in the model tree's menu and the Properties tab's Manage..., its changes as one "Change Properties"; the Properties tab of diagram components with properties of their own made editable; the Playwright flow | done | `commit-summary-iteration15-properties-manager.md` |
| 9 | The acceptance: the archive round trip of uploaded images (PNG and SVG), specializations with images, and changed property keys through Archi's checker; Archi's test cases through the operations; the conflict of two browser sessions on the Specializations Manager; the mutation measurements; the golden images | done | `commit-summary-iteration15-acceptance.md` |
| 10 | Iteration close: plan update, the full smoke and GUI suites, acceptance, pull request with GitHub review | done | `commit-summary-iteration15-close.md` |

**Choices of the refinement, with a default until the user decides otherwise** (the refinement of iteration 15 in the development plan):

- the Properties Manager and the Specializations Manager are in the model tree's menu, after Generate View For... as in Archi's Tools menu, since WebArchi has no menu bar; they also open from the Properties tab's Manage... and the specialization's "..." button, as in Archi;
- an image is at most 2 MiB (decision K), where Archi has no limit; it is a PNG, JPEG, GIF, BMP, TIFF, or ICO file by its first bytes, or an SVG file as text, where Archi takes what its image library can read;
- the gallery shows every image that the model holds, used or not, and deletes one that no object uses; Archi's shows the images in use, and its save drops the others. The export writes only the images in use, as Archi saves them;
- the gallery offers the images of the library's other models, which Archi offers of the models that are open;
- Set Image with a new file is one edit: its undo takes the image away again, where Archi keeps it unsaved until the model closes;
- the Specializations Manager applies its changes as one edit, as Archi does, and a specialization that someone else changed meanwhile makes the whole edit conflict;
- the Properties Manager changes user properties only: the model's metadata entries are not user properties in WebArchi, where Archi counts them too and fails when one is deleted;
- the Properties tab of diagram components with properties of their own (a group, a note, an image, a plain connection) becomes editable, as Archi's is; until now WebArchi showed their properties read-only.

## Waiting for the user

- **The merge of pull request [#19](https://github.com/SynArch-NL/WebArchi/pull/19) of iteration 15,** reviewed and fixed, with green CI.
- **Two edits over the mutation budget** (workset 9, [measurements/iteration15-mutations.md](measurements/iteration15-mutations.md)): adding an image of 2 MiB takes 1.9 to 2.1 s (one of 26 KB 0.29 to 0.45 s), and the Properties Manager's change of a key that 1,688 properties of the large model have takes 10 to 12 s (a key of 40 properties 0.52 to 0.66 s); nearly all of both is in HealthyData, which writes and validates the change. The default is to accept them, as the duplicate of a view is (iteration 9); making them faster would need a change in HealthyData.
- **An image of a legend from Archi 5.10.** Archi 5.5, which made the reference images, has no legends. Iteration 13 built legends from Archi's source and checks them by unit tests; an image of a legend from Archi 5.10 would let the drawing be compared with Archi's. Either install Archi 5.10 next to 5.5 (the agent may then draw the reference images with its command line), or allow the agent to download and install it.
- **The reference exports are no longer needed.** Workset 3 of iteration 8 makes Archi's images of every view with Archi's command line. SVG exports made by hand are still welcome as an extra check of the geometry, in `packages/notation/test/fixtures/archi-exports/`.

## Next step

Pull request [#19](https://github.com/SynArch-NL/WebArchi/pull/19) (`iteration15` to `main`) is reviewed by Claude on GitHub (26 findings) and by Codex (three P2 findings), and the fixes of all of them are on the branch (`commit-summary-iteration15-review-fixes.md`, `commit-summary-iteration15-codex-review-fixes.md`), with a reply on each comment. The merge is the user's, with green CI. After the merge: the refinement of iteration 16 (the validator), on a new branch that the user asks for.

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
