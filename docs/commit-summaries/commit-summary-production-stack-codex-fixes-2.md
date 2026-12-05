# Commit summary: the external review's second finding on the production stack

Refs #137.

## Scope

The external review of pull request #144 on `722a785` had one finding (P2), which stands and is fixed here.

## Fixed

- **Two backups of the same second shared their files.** The dump's name has seconds, and both runs staged and removed the same `.partial` files. One could truncate or delete the other's dump while `pg_dump` or `pg_restore` used it. The production stack takes no lock that would keep them apart.
  - `writeBackup` now reserves the name for its run with an exclusive `<name>.lock` (`open` with `wx`, which needs no hard links on the backup's file system) and removes it at the end.
  - A second run of the same second is refused before it writes anything; an earlier one is caught by the existing check of the dump's name.
  - A stand-in test runs two backups of the same second at once: one succeeds with both its files intact, the other is refused.
  - `docs/testing.md` says so.

## Validation

- `pnpm check`.
- The stand-in tests of `scripts/lib/production.test.mjs`.
- No stack test, for the reason of `commit-summary-production-stack-codex-fixes.md`.

## Known limitations

- A run that is killed leaves its `<name>.lock`, as it would leave its staged files. Only a backup of that same second is refused by it; remove it by hand.
- Otherwise those of `commit-summary-production-stack.md`.
