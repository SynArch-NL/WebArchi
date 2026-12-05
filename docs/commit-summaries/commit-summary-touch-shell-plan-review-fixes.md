# Commit summary: review fixes of the plan of the touch shell

## Scope

Documentation only, on `docs/83-touch-shell-plan`, after the agent's own review of pull request #180 (`commit-summary-touch-shell-plan.md`). The change is a documentation change with design decisions, so the review took the lighter form. Reviewers looked for correctness and consistency against the code and the other documents, and every finding was then checked by trying to refute it. Nine findings came up: seven survived and are fixed here; two were refuted and change nothing.

## Changes

1. **The unit of the iteration's steps.** T1 to T11 were called worksets, the size table's unit for one commit with its summary, so "eleven worksets" and XL disagreed. They are now issues, one pull request each, each holding one or more worksets:
   - `docs/touch-shell-plan.md`: section 3 is "Issues", and the column of section 2.7 is "Issue";
   - `docs/development-plan.md`: the size reads "XL, more than fifteen worksets; split after the design into eleven issues";
   - ADR-0020, the commit summary of the plan, and the bodies of issues #169 to #179 say issues too.
2. **The double click.** Section 0 keeps the user's words ("should create an object directly"). The new decision 14, the agent's reading, makes the double tap or double click open the picker at that spot, as an object needs its type and the picker chooses it and names the object in one step. Section 2.12 and the ADR index point to it.
3. **#74 before T3.** The development plan's dependencies of iteration 23 now name #74 before T3, as the plan's section 4 and issue #171 do, besides #73 and #74 for T11's measurement.
4. **Ctrl+click.** Section 2.3's mouse column selects several with Ctrl or Shift and a click, as the classic shell does.
5. **The engine's options.** Section 2.9 makes every gesture an option of the engine that a shell turns on. The classic shell turns on the pinch and the two fingers only, and keeps its handles and hit areas; issue #169 says so too.
6. **The boundary between the shells.** Section 2.8 forbids only the classic shell's own screens (`workbench/`, `library/`, `admin/`). The other folders are shared, `session/` with the sign-in and the forced password change and `dialog/` among them, or are split into shared logic and each shell's own presentation by the issue that first needs them; issue #170 follows.
7. **The count of decisions** in `commit-summary-touch-shell-plan.md`: six of the user, two of the agent approved by the user, and five of the agent. It was "eight of the user and five of the agent", which is not what section 5 shows. That summary also names the issues correctly now. With decision 14, the plan has fourteen decisions.

Refuted, not changed:

- **"Phase F has no milestone in section 2":** Phase A has none either. The iteration's goal says what a user can do afterwards, and a new product milestone would be a decision the user did not ask for.
- **"'Iteration 23, next' in the README contradicts 'decided when the work starts'":** the user decided it on 2026-11-22, when the work started. #74 runs beside the iteration and does not change which iteration is next.

## Archi sources

None.

## Validation

- `pnpm format:check` passes.
- **Not performed:** the code checks, the smoke suite, and the GUI suite, as no code, configuration, test, or fixture changed. No preview rollout. No HealthyData commit applies.

## Limitations and follow-up

None beyond those of `commit-summary-touch-shell-plan.md`.
