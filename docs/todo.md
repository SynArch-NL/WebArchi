# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-06

## Current

- **Iteration:** 1, development plan ([development-plan.md](development-plan.md))
- **Branch:** `iteration01`
- **Pull request:** [SynArch-NL/WebArchi#2](https://github.com/SynArch-NL/WebArchi/pull/2), open, waiting for review by the user

## Worksets of iteration 1

All commit summaries are in [commit-summaries/](commit-summaries/).

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Analysis of the Archi codebase and development plan | done | `commit-summary-iteration01-development-plan.md` |
| 2 | Structural fix for the cold-start timeout in the health tests | done | `commit-summary-iteration01-health-test-cold-start.md` |
| 3 | All repository documentation in English, and this todo file | done | `commit-summary-iteration01-english-documentation.md` |
| 4 | Decisions D, NS, R, and I recorded; commit summaries moved to their own folder | done | `commit-summary-iteration01-decisions.md` |
| 5 | Fixes for the seven findings of the agent review of pull request #2 | done | `commit-summary-iteration01-review-fixes.md` |

## Decisions taken

| Decision | Outcome | Record |
| --- | --- | --- |
| D | Relationship rules as data in OneDB, enforced in the app-api | [ADR-0003](adr/0003-relationship-rules-as-data.md) |
| NS | First investigate existing ArchiMate ontologies; the user decides on the resulting proposal | development plan §5, iteration 2 |
| R | Hybrid: the agent writes the kitchen sink model as an `.archimate` file; the user opens, checks, and saves it again in Archi 5.x desktop | development plan §5, iteration 3 |
| I | Commit summaries in `docs/commit-summaries/` | [ADR-0004](adr/0004-commit-summaries-folder.md) |

## Waiting for the user

- Review and merge pull request #2.
- Go-ahead to create branch `iteration02` and start iteration 2.

## Next step

After pull request #2 is merged, and on the user's go-ahead: create branch `iteration02` from `main` and start iteration 2 (development plan §4).

Planned first workset of iteration 2: research existing ArchiMate ontologies and RDF vocabularies (coverage of ArchiMate 3.2, licence, maintenance, fit with HealthyData's storage limits), and propose namespaces and term reuse for decision NS. The user decides before the vocabulary is built; the decision is recorded as an ADR. The remaining worksets of iteration 2 are refined in this file at that point.

## Backlog

Known follow-up work from earlier commit summaries, not yet scheduled in an iteration:

- Branch protection for `main` in GitHub (pull request required, CI green).
- Switch to Node 26 LTS once it is available; Node 25+ no longer ships corepack (ADR-0002).
- Add knip and Renovate with the first shared packages.
- Add `THIRD_PARTY_NOTICES.md` with the first ported part.
- Decide the licence of WebArchi itself.
- Check the licence terms of the Open Group XSDs before redistribution (iteration 17).
