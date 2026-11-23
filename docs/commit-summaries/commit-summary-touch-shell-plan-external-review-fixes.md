# Commit summary: fixes after the external review of the plan of the touch shell

## Scope

Documentation only, on `docs/83-touch-shell-plan`, after the external review of pull request #180 at `66adfd0`. It had three findings. Two survived the attempt to refute them and are fixed here; one was refuted and changes nothing.

## Changes

1. **The administration while the touch shell lacks it.** From T2 to T9, a switch on `#/admin/users` would keep a route that the touch shell cannot show. Section 2.8 of `docs/touch-shell-plan.md` now has a route that the touch shell does not have yet (the administration until T10) open in the classic shell, whichever shell the browser remembers, and the classic shell offers no switch on it until T10. The worksets table and issues #170 (T2) and #178 (T10) say the same.
2. **The picker's parts per issue.** T3 named "the picker of section 2.4", which includes relationships, views, and the view's own objects that T4 and T6 deliver, so their scopes overlapped. The picker's parts are now split:
   - T3 (#171): elements, existing and new, with the specializations;
   - T4 (#172): the model's relationships, which bring their ends;
   - T6 (#174): the view's own objects (Note, Group, Junction, Legend, view references) and the model's views, which become references.

   The worksets table and the three issues say so.

Refuted, not changed:

- **"The plan's commit summary should say fourteen decisions":** `commit-summary-touch-shell-plan.md` describes its own workset, `9803a17`, which had thirteen decisions and an index row for decisions 1 to 13. Decision 14 came with the review fixes, and `commit-summary-touch-shell-plan-review-fixes.md` records it. `AGENTS.md` keeps an earlier summary and changes it only when it is missing or factually incorrect about its workset, which this one is not.

## Archi sources

None.

## Validation

- `pnpm format:check` passes.
- **Not performed:** the code checks, the smoke suite, and the GUI suite, as no code, configuration, test, or fixture changed. No preview rollout. No HealthyData commit applies.

## Limitations and follow-up

None beyond those of `commit-summary-touch-shell-plan.md`.
