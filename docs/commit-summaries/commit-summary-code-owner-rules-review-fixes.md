# Commit summary: review fixes of who approves a change

## Scope

The fixes of the Claude review of pull request #593 (issue #592), review 6516536705: the lighter form, as the change is to documents and to `CODEOWNERS`. The reviewer tried to refute each finding itself first. Four findings, all fixed.

## Changes

1. **The approval in the detailed agreements** (finding 1): `docs/development-agreements.md` says that GitHub merges once `CI result` and `Reviewer` are green and, for a file that `.github/CODEOWNERS` names, the user has approved.
2. **Two required checks** (finding 2): `AGENTS.md`, `docs/development-agreements.md`, `docs/testing.md`, and the comments of `.github/workflows/ci.yml` and `scripts/lib/ci-workflow.test.mjs` no longer call `CI result` the only check that `main` requires.
3. **The licence agreement's check** (finding 3): ADR-0024 and the comment in `scripts/lib/contributor-agreement.mjs` name the review that every change needs, and that the owner merges what comes from outside.
4. **A third review** (inline finding): `AGENTS.md` says that `Reviewer` comes after the agent's own review and the external reviewer's.

Only comments change in the workflow and the scripts.

## Validation

`pnpm exec vitest run` on `scripts/lib/ci-workflow.test.mjs` and `scripts/lib/contributor-agreement.test.mjs`: 79 of 79. `prettier --check` on the changed files: clean. `pnpm docs:check` passes, this time with the Archi submodule in place. No stack was started.
