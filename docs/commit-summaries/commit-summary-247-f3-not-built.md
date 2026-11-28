# Commit summary: F3 is not built (#247)

## Scope

Issue #247, workset F3 of the performance plan: a read that its client closes would end its HealthyData calls. It was built and measured on a branch, and the user decided on 2026-11-28 not to merge it. This workset records that decision and its measurement. The branch was deleted. The workset is from `main` at `314d37d`.

## Changes

- **`docs/performance-plan.md`, section 4.7:** a paragraph after the table of phase F gives the measurement and the decision. The row of F3 says it was not built, and that phase C left none of the cancelled reads it was meant for.
- **`docs/adr/README.md`, "Other decisions":** a row for the decision, with its reason and a link to the plan.

The measurement, from the branch's commit summary, on a fresh smoke stack with HealthyData at `origin/main` `f6071c6`:

- `pnpm measure:drag -g S2`, the quick edits the issue names: 0 reads closed by the client. Since phase C (C2), the web reads after quick edits only once the edits are idle.
- `pnpm measure:drag`, `pnpm measure:view`, and the GUI flows `quick-edits`, `redraw`, and `touch-shell`: 82 reads closed, mostly searches while the user types, and 84 of 28,487 HealthyData calls that the change saved (0.3 %).

The change asked a rule of every lookup that requests share: to run detached from the read that began it, or a client that closes its read ends that lookup for every request that waits for it. The saving did not pay for that rule.

No code changes. No Archi source is involved.

## Validation

- `pnpm exec prettier --check` on the two documents.
- No tests: the workset changes documents only.
