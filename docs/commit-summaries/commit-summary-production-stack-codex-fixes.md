# Commit summary: the external review's finding on the production stack

Refs #137.

## Scope

The external review of pull request #144 on `98e8521` had one finding (P2), which stands and is fixed here.

## Fixed

- **A failed description left a named dump.** `writeBackup` renamed the dump to its final name before it wrote the JSON description. A failure of that write (a full disk or a quota) failed the command, yet left a dump under its name without its description, against the documented "leaving no file".
  - Now both files are staged first (`.partial` and `.json.partial`) and named last, the dump before its description. Any failure removes the staged files, and the named dump when the description's rename fails after it.
  - A stand-in test makes that last rename fail and finds neither file.
  - `docs/testing.md` says "leaving neither file ... when any step fails".

## Validation

- `pnpm check`.
- The stand-in tests of `scripts/lib/production.test.mjs` cover the new path.
- No stack test: the change is in the file handling of the backup after `pg_dump` and `pg_restore`, which the stand-in exercises. The test run of the stack was removed after the review fixes, on HealthyData `6435479`.

## Known limitations

Those of `commit-summary-production-stack.md`.
