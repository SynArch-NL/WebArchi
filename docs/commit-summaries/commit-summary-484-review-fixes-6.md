# Commit summary: the comments of the label bound after its fifth review (#484)

## Scope

This commit fixes the one finding of the fifth own review of pull request #494. That review covered the fix commit `9788ca1`, which answered the external reviewer's finding. It changes two comments in `packages/core/src/label-expressions.ts`, and no code.

## Review and outcome

The review found no fault in the logic of the steps. Compared with a simulation of Java's sequence of `text.replace` calls, 50,000 unbounded cases gave no difference, and 50,000 cases at a small bound gave no violation. A fuzz of 28,000 cases against `main`'s renderer also gave no difference.

One finding holds:

- **docs-1 (P3), fixed.**
  - The comment of `replaceMatches` still said that its work is linear in the text. It now says that the work is linear in the steps and their expansions, so a pass with many steps can take up to the number of steps times the build length, and the count stops that at `LABEL_WORK`.
  - The comment of `LABEL_WORK_PER_CHARACTER` said that only a text which grows past the bound again and again reaches it. It now adds that a single pass can reach it too: one whose steps each expand to the bound, as with the doubling value in its fourth pass.

One candidate was refuted: about 31 labels with a doubling value spend a read's whole budget. On `main` such a label never ends, and spending a read's budget from a model was already possible and is recorded in ADR-0022 and in `commit-summary-484-review-fixes-5.md`.

## Validation

- `packages/core/test/label-expressions.test.ts`, ESLint on the changed file, Prettier, and `pnpm docs:check`.
- The fix agent's full check at `9788ca1` passed. This commit changes comments only.
- HealthyData: no stack ran. The branch's last smoke run used `7befee5`.

## Known limitations

#500 and #501, as before.
