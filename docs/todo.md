# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-07

## Current

- **Iteration:** 3, `.archimate` import/export and reference models ([development-plan.md](development-plan.md) §4)
- **Branch:** `iteration03` (from `main` at `2af7ab5`, after the merge of iteration 2 in pull request #3)
- **Pull request:** not yet opened

## Worksets of iteration 3

All commit summaries are in [commit-summaries/](commit-summaries/).

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Pull request reviews on GitHub: review posted as a comment review with inline comments, replies with the fix commit, threads resolved (`AGENTS.md`) | done | `commit-summary-iteration03-github-review.md` |
| 2 | Refine iteration 3 into worksets (Archi sources, strategy per part, order) | todo | |

## Waiting for the user

Nothing at the moment.

## Next step

Workset 2: read `docs/development-plan.md` iteration 3, `docs/archi-analysis.md` §3, §5, §7, and §10, and the Archi sources it names (`ArchimateResourceFactory`, `ArchimateXMLProcessor`, `ArchiveManager`, `model/compatibility/**`, `ModelChecker`, `ModelVersion`, and their tests); refine iteration 3 into worksets in this file, starting with the in-memory model types in `packages/core`.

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
