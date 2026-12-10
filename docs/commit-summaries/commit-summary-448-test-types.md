# Commit summary: the scene tests of #448 typecheck

Refs #448.

## Scope

The first commit of #448 (`commit-summary-448-own-edits-shown-at-once.md`) changed the stored views of `apps/web/test/ownScene.test.ts` through the read-only types of the notation (`ViewInput`), which `pnpm typecheck` of `apps/web` (`tsc -b`, with the tests) refuses; the tests ran, as Vitest does not typecheck. This commit only gives the test its own draft types of a stored view, node, and connection, which it copies through JSON, and changes nothing of what it checks.

## Changes

- `apps/web/test/ownScene.test.ts`: `DraftView`, `DraftNode`, and `DraftConnection` for the changes of a stored view; `stored` copies the view into a draft and back.

## Validation

- `pnpm typecheck` of `apps/web`: clean; `pnpm exec vitest run test/ownScene.test.ts`: 10 passed; Prettier and ESLint of the file: clean.
- `pnpm check` and the smoke run: see the pull request. No HealthyData stack is used by this change.

## Known limitations and follow-up

- None.
