# Commit summary: the repository moves to "Work and decisions"

Refs #65.

## Scope

The repository moves to the way of working in "Work and decisions" in `AGENTS.md`: GitHub issues are the only source for what has to be done and where it stands, and the ADR index is the one entry point for decisions. `docs/todo.md` had fallen behind (its Current section still named iteration 20 and a pull request that was merged), and decisions were in four overlapping places that contradicted each other: §5 of the development plan named decisions C and K as open, while §12 of the development agreements named them as taken.

## Changes

- **`AGENTS.md`, outside the shared block:** the line that the repository has moved; a section "Way of working" with this project's additions (who starts work, the size of an issue, branches per issue, `Closes` and `Refs`, every pull request has an issue); the branch rules follow it; the exception for a "purely editorial" change is now the block's "correction"; the scope of a bug's issue names the comparable places; issues are added to where the installation's values may not be. The shared block does not change.
- **`docs/todo.md`** is removed. Its live work moves to issues and milestones, its decisions to the index.
- **`docs/adr/README.md`** is the entry point: its first table carries the letters of the decisions that had none there (D, I, J, K, L, NS), and a second table holds the decisions without an ADR and the decision sections of the plans, one row each with a link. The numbers of a plan name its document, as they repeat across plans.
- **§12 of the development agreements and §5 of the development plan** become pointers to the index and to the issues; their contradiction is gone with them. No old decision is rewritten as an ADR.
- **Living documents** (`docs/development-agreements.md`, `docs/development-plan.md`, `docs/performance-plan.md`, `docs/technology-choices.md`, `docs/archi-analysis.md`, `README.md`) point to issues and the index. In the development plan the 21 mentions of the to-do file that describe past iterations stay. Historical documents and commit summaries are unchanged, even where a link to the to-do file breaks.

## Validation

- `pnpm check`: green (generators, typecheck, lint, format, architecture rules, unit and performance tests).
- Every link in the index, with its anchor, was checked by script against the files and their headings.
- No stack test was run, so no HealthyData commit applies: documents change, and no smoke test, round-trip test, golden image, or runtime contract is affected. CI runs the smoke suite on the pull request.

## Known limitations

- The README still shows the status of iteration 1; that is another error in a document and gets an issue of its own. The other issues and the milestones are made just before the pull request is marked ready, and are recorded in `commit-summary-work-and-decisions-issues.md`.
