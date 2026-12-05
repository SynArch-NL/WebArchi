# Commit summary: the history keeps the installation's values; the decision of #291 recorded (#291)

## Scope

Issue #291 had two options for the values of an installation in the repository: option 1, placeholders in the tree with a pattern check that keeps new values out (pull request #394, merged), and option 2, a rewrite of the history so that the values leave it too. The user decided on 2026-12-05 not to rewrite the history, also not when the repository becomes public. This workset records that decision in the ADR index, as "Work and decisions" in `AGENTS.md` asks of the pull request that settles an open decision, and closes the issue.

## Change

- `docs/adr/README.md`, the row "The installation's values in the history": the history of `main` keeps the values and is not rewritten, with the reason, and the texts of pull requests on GitHub that named them name placeholders instead. The row said before that the history would be rewritten after the open pull requests.

## What was weighed

Counted before the decision, without writing a value anywhere:

- The values are in 14 commits of the history, from 2026-10-30 to 2026-12-04, one of them in its message; the one secret of the installation's files is in none.
- A rewrite from the earliest of them gives 591 of the 945 commits a new hash. The documents refer to commits by their hash, about 200 times to commits in that range, mostly in the commit summaries; those references would point at nothing.
- GitHub keeps the old commits of every pull request (`refs/pull/*`), so the values would stay reachable on the pages of the old pull requests until GitHub's support removes them; every clone, the runner's included, would have to be made anew, and the open pull requests opened again.

Against that: the repository is private and has no forks, the tree holds no value since #394, and its check refuses new ones.

## Outside Git

The values were also in the texts of pull requests on GitHub: in the descriptions of two pull requests and six review comments of three. Those texts now name `<preview-name>` and `<first-admin-address>`, as the commit summaries do. GitHub keeps the earlier version of an edited text in its edit history, which only an owner can delete, by hand.

## Validation

- `pnpm docs:check` and the formatter on the changed files.
- No code changed: no tests, smoke run, or HealthyData commit for this workset.

## Known limitations and follow-up

- The history of `main` and the old pull requests' commits keep the values, by this decision.
- The edit histories of the eight edited texts on GitHub keep the earlier versions until they are deleted there.
