# Commit summary: the review fixes of the GUI suite's quiet wait (#473)

## Scope

The own review of pull request #485, at `98d3de9`. One reviewer covered every angle and then tried to refute each candidate. One finding held (P3): it is fixed here. Four candidates were refuted. Documentation and comments only; no test behaviour changes.

## Changes

- The finding: `quietOf` expects a read of a view after every write. The first summary named only one exception, a write answered `changed: false`. There are more writes that no read of a view follows:
  - a write that changes only the model (`setArmSettings`, `setAppearanceDefaults`);
  - a write refused with a known outcome and a status other than 409, 404, or 403;
  - a write made with no view open.
- `tests/gui/support.ts`: the comment of `quietOf` states this precondition.
- `docs/testing.md`: the paragraph on `quietOf` states it too.
- `docs/commit-summaries/commit-summary-473-gui-quiet-wait.md`: its known limitation lists these cases, because its statement was incomplete.

## Refuted

- **A race after the refused inversion in the acceptance flow.** The client reads the refusal's body first, so the reread starts only after the POST has ended.
- **A hang in the measurements.** They write nothing, so the reads after the edits are done at once.
- **The moved check in the acceptance flow passing on a later read.** No read follows.
- **#466's rules for a 304 and a dry run.** They are kept unchanged.

## Validation

- Prettier on the changed files; the type check of `tests/gui`; `pnpm docs:check`. All are clean.
- No GUI run: comments and documents only.
- HealthyData: no stack ran in this round. The first commit's smoke runs used `7befee5`.

## Known limitations

None new.
