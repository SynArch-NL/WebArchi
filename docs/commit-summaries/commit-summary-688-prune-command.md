# Commit summary: AGENTS.md names the pruning of the lint's list that has room for its memory (#688)

Closes #688.

## Scope

`AGENTS.md` ("The checks behind the rules") named `pnpm exec eslint . --prune-suppressions` to take a fixed violation off the list of the lint. That reads the types of the whole workspace in one process, near the memory that Node gives it. `pnpm lint --prune-suppressions` does the same in parts (#671). Pull request #687, which brought it, left `AGENTS.md` alone, as a change to that file needs the code owner's approval.

## Changes

One command in one sentence of `AGENTS.md`. `docs/testing.md` and `scripts/lib/lint-listing.test.mjs` name it already. `scripts/lint.mjs` and `docs/testing.md` still name `pnpm exec eslint .`, for options that are about the whole run, such as `--max-warnings`.

## Archi

Nothing ported.

## Validation

- `pnpm lint --prune-suppressions`: exit 0, and `eslint-suppressions.json` unchanged, as no listed violation is gone.
- `pnpm docs:check` and the format check pass.
- Not run: the other checks and the smoke suite, as no code changes. So no Trilibre commit was used.

## Known limitations

None.
