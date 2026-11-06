# Commit summary: Codex's findings on the repository's own lock

The fixes of Codex's review of pull request #54 (`ci/webarchi-lock`) on `054b484`: two findings, each checked by the agent first and neither refuted.

1. **The lock lifecycle tests on Linux only** (P1, `scripts/lib/ci-workflow.test.mjs`): they run `flock` and the step's bash, which a Windows or macOS development machine lacks, so `pnpm test` would fail there. They run under `describe.runIf(process.platform === 'linux')`; the checks of the workflow's text and step order run everywhere, and CI's runner is Linux.
2. **Both locks checked** (P2, `docs/testing.md`): the local command checked `webarchi.lock` only; it now checks `smoke.lock` too, as `flock` creates a file that is missing.

Validation: `pnpm exec vitest run --project scripts scripts/lib/ci-workflow.test.mjs`: 17 of 17 on Linux; `pnpm exec eslint` and `pnpm exec prettier --write` on the test: clean. The tests were not run on Windows. No stack run and no HealthyData commit here; CI's run of the ready pull request is the proof of the lock steps.

## The stack run

CI's run by hand on `2800cd7` (run 42137698957, `workflow_dispatch`), HealthyData `main` `1c64304`: both jobs acquired `webarchi.lock`, 138 of 138 smoke steps, 112 of 112 GUI tests, `CI result` green. It ran by hand as GitHub stopped computing the pull request's test merge after its degraded service of 2026-11-05 (`mergeable` stayed `null`), so the push and the two moves to ready started no `pull_request` run. The branch was 0 commits behind `main`, so the run tested the same code.
