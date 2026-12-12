# Commit summary: main merged into the connections that a refusal drops (#457)

## Scope

This commit merges `main` into the branch of pull request #497 after pull request #495 (#455) was merged. Both pull requests add a bullet at the same place in `docs/adr/0014-operations-api.md`, after the bullet of #449.

## Changes

- **`docs/adr/0014-operations-api.md`:** the conflict is resolved by keeping both bullets, #455's first and then #457's. Neither bullet changes.
- **Code:** Git merged it without a conflict. `apps/web/src/views/connectionEdits.ts` is changed by both branches in different places: #455 in the reconnect's dry run, and #457 in `writeConnection` and the Magic Connector.

## Validation

- The full check (`pnpm check`) passed after the merge.
- No smoke run: the resolution touches only the ADR. The pull request's CI runs the smoke and GUI suites.
- HealthyData: the branch's last smoke run used `7befee5`.

## Known limitations

#498, as before.
