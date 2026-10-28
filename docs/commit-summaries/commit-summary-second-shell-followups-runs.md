# Commit summary: the stack runs of the follow-ups of the second shell

## Scope

The runs on the smoke stack of the four worksets of branch `feat/second-shell-followups` (`commit-summary-view-image-route.md`, `commit-summary-app-api-cors.md`, `commit-summary-editing-fixtures.md`, `commit-summary-texts-package.md`), done once for the branch, in one session under the machine-wide smoke lock as `docs/testing.md` (CI) requires: the stack up from the branch, the fixtures recorded and compared, the smoke suite, the GUI suite, and the stack down. Only this summary and `docs/todo.md` change in this commit.

## Runs

HealthyData `main` `a73c7ce` for the stack session (`pnpm healthydata:check`; the unit-level validation of the worksets was done with `1c25f37`, the `main` of that morning; HealthyData's `main` moved in between, and the stack followed it).

- **`pnpm check`** on the branch: green: 204 test files with 2,426 tests, 4 performance files with 10 tests, no dependency violations over 619 modules, the generated files current
- **`node scripts/record-web-fixtures.mjs`** on the smoke stack with the demo model: the editing package's recording `packages/editing/test/fixtures/archisurance-views.ts` came out byte-equal to the committed file (no diff), which shows that the file derived from the web app's fixture is what the recorder records; the web app's `operations.ts` and `validation.ts` differed only in the timestamps of the last change and of the validation, as every run of the recorder does, and were discarded (`archisurance.ts` and `metamodel.ts` unchanged)
- **`pnpm smoke:integration`**: 113 of 113 steps passed (111 before the branch, and the two new steps of the image route: the 17 views of the demo model draw as SVG images in at most 14 HealthyData calls, the slowest in 256 ms, and the 15 views of the kitchen sink in at most 17 calls, the slowest in 246 ms, all well within the read budget of 10 s)
- **`pnpm test:gui`**: 104 of 104 passed in 18.0 minutes
- The stack was taken down after the session (`pnpm stack:test:down`), so that the pull request's CI, which shares the ports, can run.

## Known limitations

- The preview was not updated: its rollouts of W5d and W6 wait for the user's approval, and the user updates the preview from another session (2026-10-28).
