# Commit summary: iteration 17, the licence of the exchange XSDs

## Scope

The user's decision on the XSDs of the Open Exchange Format, which waited since workset 2 of iteration 17. Documentation only.

## Decision

The XSDs of The Open Group (`archimate3_Model.xsd`, `archimate3_View.xsd`, `archimate3_Diagram.xsd`) have no licence notice of their own. They are copied unchanged from Archi's plug-in `org.opengroup.archimate.xmlexchange`, whose `LICENSE.txt` is MIT with "Phillip Beauvoir, Jean-Baptiste Sarrodie, The Open Group" as copyright holders. The user accepted that licence as sufficient for redistributing them in the repository and the build, without asking The Open Group separately (2026-10-18, option 1 of the choices put to the user: accept, ask The Open Group, fetch them at installation, or drop the validation).

## Main changes

- **`docs/todo.md`:** the item leaves "Waiting for the user" and becomes a row of "Decisions taken"; the choices of the refinement say it was accepted.
- **`docs/development-plan.md`:** the result of iteration 17 records the decision instead of waiting for it.
- **`THIRD_PARTY_NOTICES.md`:** the row of `packages/exchange/src/generated/exchange-xsd.ts` names the decision.

## Validation

- `pnpm format:check` and `git diff --check`. No code changes, so no tests, smoke, or preview rollout were needed.

## Known limitations and follow-up

- The licence of WebArchi itself is still open in the backlog; at a public release, both are checked together with the trademark rules (decision F).
