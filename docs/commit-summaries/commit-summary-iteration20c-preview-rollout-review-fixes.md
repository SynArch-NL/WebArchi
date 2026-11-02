# Commit summary: iteration 20c, the review fixes of the preview rollout's pull request

## Scope

The fixes of the independent review of pull request #48 (the preview rollout of iteration 20c), on `email-login`. The full review of `AGENTS.md`, as the pull request changes `scripts/stack.mjs`: the code review skill at high effort, without its own verification, so the author agent checked every finding against the code and tried to refute it. It is posted as a comment review marked "Claude review" (review 5743139184), with one inline comment per finding. Ten findings, none refuted; all fixed. The fixes share their files with the commit's other workset, the installation's values out of Git (`commit-summary-iteration20c-installation-values.md`), so both are in one commit, as worksets 8a and 8b of iteration 20 were.

## Findings and fixes

1. **The secret snippet left an existing file's mode** (confirmed). The snippet runs `chmod 600` after every write, and `previewMailEnv` and `previewWebEnv` now refuse a credentials file that its group or others may read or write (`scripts/lib/secret-file.mjs`), for the DNS credentials too, as the same cause applies there.
2. **A placeholder in step 4 could replace step 2's secret** (confirmed). Both credentials files refuse a key given twice, and step 4 keeps the secret's line as a comment.
3. **`Add-Content` could glue the secret onto the previous line** (confirmed). The snippet writes the file with `Set-Content`, a line each.
4. **The snippet did not stop on an error** (confirmed). It sets `$ErrorActionPreference = 'Stop'`, so `$secret` survives a failed write, and the text says how to repeat it or delete the secret.
5. **A hard-coded checkout path** (confirmed, minor). The snippet runs in the repository's root on the Linux host, with a relative path.
6. **A renewal left the old secret beside the new one** (confirmed). The snippet replaces the line, and a second line is refused.
7. **The closing line claimed a verification the bootstrap may not have made** (confirmed). It names the configured address and says that the app-api verifies it for the admin who holds it, or gives it to `admin` without one, and logs which.
8. **The closing line contradicted the break-glass** (confirmed). It says that the password file creates the first admin while no user exists and serves the break-glass; the unreachable fallback is gone.
9. **The todo's current entry contradicted the merge** (confirmed). The worksets of #47 read as merged, and the old next steps are gone.
10. **The todo planned the lighter review for a script change** (confirmed; the part on a personal address partly). The todo names the full review, and the new texts name no installation's address (the commit's other workset).

## Changes

- `scripts/lib/secret-file.mjs` (new) and its test; `scripts/lib/preview-mail.mjs`, `scripts/lib/preview-web.mjs`, and their tests: the mode and the repeated key refused.
- `scripts/stack.mjs`: the closing line.
- `docs/testing.md`: the secret snippet, step 4, the renewal. `docs/todo.md`.

## Archi sources

None.

## Validation

With the commit's other workset: see `commit-summary-iteration20c-installation-values.md`.

## Known limitations and follow-up

- None beyond those of the rollout.
