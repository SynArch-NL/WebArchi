# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-07

## Current

- **Iteration:** 3, `.archimate` import/export and reference models ([development-plan.md](development-plan.md) §4)
- **Branch:** `iteration03` (from `main` at `2af7ab5`, after the merge of iteration 2 in pull request #3)
- **Pull request:** [#4](https://github.com/SynArch-NL/WebArchi/pull/4), reviewed (Claude comment review with inline comments; fixes in `commit-summary-iteration03-review-fixes.md`)

## Worksets of iteration 3

All commit summaries are in [commit-summaries/](commit-summaries/).

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Pull request reviews on GitHub: review posted as a comment review with inline comments, replies with the fix commit, threads resolved (`AGENTS.md`) | done | `commit-summary-iteration03-github-review.md` |
| 2 | Refine iteration 3 into worksets (Archi sources, strategy per part, order) | done | `commit-summary-iteration03-refinement.md` |
| 3 | `packages/core`: typed, immutable in-memory model (model, folders, concepts, profiles, properties, features, views, diagram objects, connections, bounds, bendpoints) with the feature order and EMF defaults of the generated metamodel; folder placement (`getDefaultFolderForObject`) and default folders | done | `commit-summary-iteration03-model.md` |
| 4 | New package `packages/archimate-io`: `.archimate` parser with saxes: `xsi:type` mapping including Archi's legacy names (`ConverterExtendedMetadata`), deferred ID references, Archi's error classes (unknown class, unresolved reference, and XML errors reject the file; unknown attributes are dropped with a warning), model version check | done | `commit-summary-iteration03-parser.md` |
| 5 | Archive format: zipped `.archimate` with `model.xml` and `images/` (fflate), image names in Archi's format (`ArchiveManager`) | done | `commit-summary-iteration03-archive.md` |
| 6 | Port of the five compatibility handlers in Archi's order (`FixDefaultSizesHandler`, `Archimate2To3Handler`, `DefaultTextAlignmentHandler`, `OutlineOpacityHandler`, `Archimate32Handler`) with the compatibility test models | done | `commit-summary-iteration03-compatibility.md` |
| 7 | Port of `ModelChecker`; its report is part of the import result | done | `commit-summary-iteration03-model-checker.md` |
| 8 | Deterministic serialiser in EMF's form (feature order, defaults left out, element and attribute kinds, `targetConnections`, escaping), compared byte for byte with models saved by Archi. The write order of `xmlFeatureOrder` (features without an XML kind first) is inferred from Archi's files; confirm it for `metadata`, which no reference model contains, for example with the Archi desktop installed locally | done | `commit-summary-iteration03-serialiser.md` |
| 9 | Canonical comparison of two models; round-trip tests over all reference models; property-based round trip of generated models | done | `commit-summary-iteration03-round-trips.md` |
| 10 | Kitchen sink model (decision R): written as `.archimate`, then opened, checked, and saved by the user in Archi 5.x desktop; the saved file becomes the frozen fixture | done | `commit-summary-iteration03-kitchen-sink.md` |
| 11 | Generated large model and the import performance budget | done | `commit-summary-iteration03-large-model.md` |
| 12 | Iteration close: plan update, pull request with GitHub review | done | `commit-summary-iteration03-close.md`, `commit-summary-iteration03-review-fixes.md` |

## Waiting for the user

- **Merge pull request #4** once CI is green, by the user or on the user's request.

## Next step

After the merge of pull request #4: start iteration 4 (RDF mapping and storage spike) on a new branch when the user asks for it. Read its part of `docs/development-plan.md`, refine it into worksets in this file, and start with the mapping of the in-memory model to triples, using `compareModels`, the kitchen sink, and `buildLargeModel` from iteration 3.

## Decisions taken

| Decision | Outcome | Record |
| --- | --- | --- |
| D | Relationship rules as data in OneDB, enforced in the app-api | [ADR-0003](adr/0003-relationship-rules-as-data.md) |
| NS | Own vocabularies `am:` and `mdl:` under `https://synarch.nl/ns/`, aligned to `purl.org/archimate`; instance base configurable, default `https://synarch.nl/id/` | [ADR-0005](adr/0005-rdf-namespaces.md) |
| R | Hybrid kitchen sink model: written by the agent, opened, checked, and saved again by the user in Archi 5.x desktop | development plan §5, iteration 3 |
| I | Commit summaries in `docs/commit-summaries/` | [ADR-0004](adr/0004-commit-summaries-folder.md) |

## Backlog

Known follow-up work from earlier commit summaries, not yet scheduled in an iteration:

- Branch protection for `main` in GitHub (pull request required, CI green).
- Switch to Node 26 LTS once it is available; Node 25+ no longer ships corepack (ADR-0002).
- Add knip and Renovate with the first shared packages.
- Decide the licence of WebArchi itself.
- Check the licence terms of the Open Group XSDs before redistribution (iteration 17).
