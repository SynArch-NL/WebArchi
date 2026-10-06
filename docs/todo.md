# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-06

## Current

- **Iteration:** 1, development plan ([development-plan.md](development-plan.md))
- **Branch:** `iteration01`
- **Pull request:** [SynArch-NL/WebArchi#2](https://github.com/SynArch-NL/WebArchi/pull/2), open, waiting for review by the user

## Worksets of iteration 1

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Analysis of the Archi codebase and development plan | done | `commit-summary-iteration01-development-plan.md` |
| 2 | Structural fix for the cold-start timeout in the health tests | done | `commit-summary-iteration01-health-test-cold-start.md` |
| 3 | All repository documentation in English, and this todo file | done | `commit-summary-iteration01-english-documentation.md` |

## Waiting for the user

- Review and merge pull request #2.
- **Decision D:** relationship rules as data in OneDB, enforced in the app-api (development plan §5). Proposal: accept.
- **Decision NS:** RDF namespaces and base vocabulary (development plan §6). Needed at the start of iteration 2.
- **Decision R:** is Archi 5.x desktop available to create the kitchen sink reference model? Needed for iteration 3.
- The GitHub repository description is still in Dutch. It lives outside the repository and has not been changed; translate it on request.

## Next step

After pull request #2 is merged, and on the user's go-ahead: create branch `iteration02` from `main` and start iteration 2 (development plan §4). The first workset records decisions D and NS as ADRs and refines iteration 2 into worksets in this file.

## Backlog

Known follow-up work from earlier commit summaries, not yet scheduled in an iteration:

- Branch protection for `main` in GitHub (pull request required, CI green).
- Switch to Node 26 LTS once it is available; Node 25+ no longer ships corepack (ADR-0002).
- Add knip and Renovate with the first shared packages.
- Add `THIRD_PARTY_NOTICES.md` with the first ported part.
- Decide the licence of WebArchi itself.
- Check the licence terms of the Open Group XSDs before redistribution (iteration 17).
