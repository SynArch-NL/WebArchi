# Commit summary: the external reviewer in the development agreements

## Scope

The development agreements named the second reviewer, while `AGENTS.md` no longer does. The same review found this in another repository.

## Changes

- `docs/development-agreements.md`: the paragraph on reviews names the external reviewer in the same way as `AGENTS.md`.

## Validation

- Documentation only; `*.md` is outside the format check. No tests or stacks. No HealthyData commit used.

## Known limitations and follow-up

- `test/views.test.tsx`, "opens the menu of the selection", failed once in CI at 5303 ms on the previous commit, beside a limit of 5 s. This change cannot cause it; the same test passed earlier on this branch and on `main`.
