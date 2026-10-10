# Commit summary: iteration 6, decision C

## Scope

The user's answers at the close of iteration 6 (2026-10-10), recorded on the branch `iteration06` before the merge. Documentation only, plus a preview update that the user asked for.

## Decisions of the user

1. **Decision C:** ADR-0012 is accepted. The own SVG engine (`packages/diagram`) on the notation package draws and edits views; JointJS leaves the web app at the start of iteration 7.
2. **Merge:** the pull request of iteration 6 is merged once CI is green.
3. **The spike on the preview:** the preview gets the install profile `demo`, so that the spike page shows Archisurance there.
4. **Reference exports:** the user makes the SVG exports of the three views in Archi.

## Main changes

- `docs/adr/0012-diagram-engine.md`: status Accepted.
- `docs/adr/README.md`: ADR-0012 Accepted.
- `docs/development-agreements.md` §12: decision C decided.
- `docs/development-plan.md`, the result of iteration 6: decision C is taken, and iteration 7 inherits the removal of JointJS.
- `docs/todo.md`:
  - decision C in "Decisions taken";
  - the merge and the reference exports under "Waiting for the user";
  - the preview's profile;
  - the next step.

## Validation

- **Preview:** `pnpm stack:preview:update -- --profile demo` installed the demo model.
  - The profile `demo` is kept for later updates (`.cache/preview-install-profile`).
  - `/api/models` on the preview lists Archisurance.
  - The spike page there draws the Layered View in both engines.
- **HealthyData:** `main` `a896b3c`.
- `pnpm format:check` and `git diff --check`: passed. No code changed, so no tests were run.
