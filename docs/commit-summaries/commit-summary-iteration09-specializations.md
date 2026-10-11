# Commit summary: iteration 9, specializations

## Scope

Workset 11 of iteration 9 (the model edits API), on the branch `iteration09`. A concept gets an existing profile of the model as its specialization, or none, as Archi's `SetProfileCommand` gives it:

- only a specialization of exactly the class of the concept;
- at most one;
- the same profile again, or none when it has none, changes nothing.

The inverse gives the earlier profile back, or takes the new one away. Managing profiles (creating, renaming, deleting, images) stays in iteration 15.

## Archi sources

Archi's own code, MIT; only behaviour is taken over.

- **`editor/model/commands/SetProfileCommand`:**
  - `execute` clears the profiles and adds the new one, if any;
  - `undo` restores the old list;
  - `canExecute`: the profile is a specialization with a concept type equal to the class of the concept; a profile that the concept has as its primary one already, or none when it has none, is no command.
- **`propertysections/SpecializationSection`:** the combo offers the profiles of the concept's type and "none".

## Deviations

- **A profile that does not fit** (another concept type, or no specialization) is answered with 400 `NotApplicable`. Archi's combo never offers such a profile.
- **A missing profile** is answered with 404 `ObjectNotFound`.
- **Archi's undo restores the whole old list.** The stored model holds at most one profile per concept (the shape's `maxCount 1`, after Archi's model checker, which reports `MultipleProfiles`), so the inverse names one profile or none.

## Main changes

**`apps/app-api/src/models/operations.ts`:**

- `setSpecialization` changes the concept as the text operations do, through the partial mapping;
- before the change, it reads the profile and checks it (`SetProfileCommand.canExecute`);
- `NotApplicable` now also covers a profile that does not apply to the class.

**The contract:** `SetSpecializationOperation` with `target` (a concept), `profile` (optional), and `expected`.

**The generated client:** regenerated.

## Tests

**`apps/app-api/test/specializations.test.ts` (new)**, over Archisurance with four profiles added:

- a specialization is given, and the inverse takes it away, back to the earlier version;
- a specialization is replaced by another and by none, each undone by its inverse;
- the same specialization, or none when there is none, changes nothing;
- 404 for a missing profile; 400 `NotApplicable` for a profile of another class and for a profile that is no specialization;
- 409 for a stale version;
- the exported model holds the concept with its specialization.

**`tests/integration/operations-smoke.mjs`:**

- No reference model that Archi's checker accepts has a profile, and the API does not create profiles yet. So the step imports Archisurance with one profile, written with `writeArchimateFile`.
- It then gives the actor the specialization, and takes it away through the inverse, back to the earlier version.
- `smoke-suite.mjs` passes its import function and the writer to the operations smoke.

## Validation

- **`pnpm check`:** passed with 1128 tests and the 6 performance budgets. The web tests printed one `socket hang up` (ECONNRESET) without a failing test; this workset does not touch the web app.
- **Integration smoke:** 58/58 steps; the change took 374 ms, on a smoke stack rebuilt from clean.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a323979`.

## Known limitations and follow-up

- **The images of profiles,** and managing profiles in general, come with iteration 15.
- **Next:** workset 12 duplicates elements and views.
