# 0004. Commit summaries in `docs/commit-summaries/`

- Status: Accepted
- Date: 2026-10-06
- Resolves: open decision I from [development-agreements.md](../development-agreements.md) §12

## Context

Every committed workset has its own commit summary (`AGENTS.md`). With more than 20 iterations of several worksets each, hundreds of summaries are expected. Directly in `docs/`, they would bury the agreements, plan, analysis, and ADRs.

## Options

1. **Keep them in `docs/`** as `docs/commit-summary-<iteration-or-topic>.md`.
2. **A subfolder** `docs/commit-summaries/`.

## Decision

Option 2. Summaries live in `docs/commit-summaries/` and keep the name format `commit-summary-<iteration-or-topic>.md`.

## Consequences

- The existing summaries moved to the subfolder with their file names unchanged, so the names in earlier commit messages and pull requests remain recognisable.
- Links from a summary to other documents use `../` (for example `../adr/0001-archi-source-as-submodule.md`).
- `AGENTS.md`, the development agreements, and the README refer to the new location.
