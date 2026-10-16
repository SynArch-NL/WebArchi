# Commit summary: iteration 15, specializations in the app-api

## Scope

Workset 4 of iteration 15 (specializations, the Properties Manager, and images), on the branch `iteration15`. The app-api manages the specializations (profiles) of a model as Archi's Specializations Manager does:

- a specialization is an object with a version of its own, addressed as `{ kind: 'profile', id }`, which the versions route answers too;
- `createProfile`, `setProfile` (name, concept type, image), and `deleteProfile`, with Archi's rules and their inverses;
- the specializations read answers each with its usage, for the manager's Instances column;
- the manager's OK is one compound of these operations.

## Archi sources

Archi's own code, MIT; only behaviour is taken over, with the rules of `core` (workset 2).

- **`tools/ProfilesManagerDialog`** (`com.archimatetool.editor`): `isValidProfileNameAndType`, `canHaveImage`, the Name column (a name that differs only in case is accepted), the Restricted To column (the types offered, no change while a concept has the specialization), and `okPressed` with its `ChangeProfileCommand` (the changed copy swapped in, its ID and concepts kept), `AddListMemberCommand` (appended to the model's list), and `DeleteProfileCommand` (the concepts lose it first; its undo restores the places).
- **`model/util/ArchimateModelUtils`** (`com.archimatetool.model`): `findProfilesUsage`.
- **`model/commands/SetProfileCommand`:** a concept of another class does not take a specialization.

## Main changes

- **The contract:**
  - `ProfileTarget` and `VersionedTarget` (a target or a specialization), which the versions of a result and a conflict name;
  - `CreateProfileOperation` (`id`, `name`, `conceptType`, an optional `imagePath`, and for the inverse of a delete `specialization`, `features`, `position`, and `concepts` with the versions they expect), `SetProfileOperation` (`name`, `conceptType`, `imagePath` or `null`), and `DeleteProfileOperation`;
  - `ProfilesResponse` and `GET /api/models/:modelId/profiles`; the versions route takes the IDs of specializations;
  - the reason codes `InvalidName` and `ProfileInUse` (400).
- **`apps/app-api/src/models/operations.ts`:**
  - `buildCreateProfile`: a concept type that a specialization can restrict to (400 `UnknownType`), a valid name among the others of the type (400 `InvalidName`), an image only for an element type other than Junction (400 `NotApplicable`) that the model holds (404), an ID that the model does not have (409 `ObjectExists`), and a free place when one is given (400 `InvalidIndex`); written at the end of the model's list or at its place, and given to concepts of its type at the versions they expect;
  - `buildSetProfile`: the same rules for the result, and no new concept type while a concept has it (400 `ProfileInUse`); a type without images refuses a specialization that keeps one;
  - `buildDeleteProfile`: its concepts lose it, written again with the partial mapping, and the inverse is a `createProfile` at its place with those concepts and their new versions;
  - `rewriteConcepts`, which writes concepts with a change and checks their versions in a few searches, for the create and the delete.
- **`apps/app-api/src/models/reader.ts`:** the specializations read (their graphs, what they own, and the concepts that refer to them, in three calls besides the check of the read), and specializations in the versions route.
- **The web app:** `VersionedTarget` in `editing/targets.ts`, which the own versions of the command stack take, so that the answer of a specialization's edit types; a create in the tree ignores a specialization's version.
- **The generated client:** regenerated.

## Deviations from Archi

- **A specialization's edits are operations of their own,** each with a version; Archi's manager edits copies and swaps them in on OK. The manager's OK is one compound, so it is one edit, as in Archi, and a specialization changed by someone else meanwhile makes it conflict as a whole.
- **Archi's dialog removes the image** when the type becomes a relationship or Junction; the operation refuses a type without images while the specialization keeps one, so the client sends the removal with it.
- **The inverse of a delete gives the specialization back** with its features and `specialization` flag, as Archi's undo restores the object itself.

## Tests

- **`apps/app-api/test/profile-operations.test.ts` (new):** the read in the model's order with usage and versions, and the versions route; a create at the end and its inverse, and the redo; the refusals of a blank name, a name taken without case, an unknown type, an image for a relationship and a Junction, a missing image, and IDs in use; a rename in case only and its inverse, a taken name, a stale version; a type change of an unused specialization with an image and its inverse; a type change in use, onto a taken name, an image for a relationship, and a type without images while an image stays; no change; a delete that takes the specialization from two concepts and an inverse that gives it back at its place with the earlier versions; a stale delete, and an undo that meets a rename of a concept meanwhile; the manager's compound and its inverse; the export with the specialization's image.
- **`round-trip.test.ts`:** the three operations among the operations of every type. **`health.test.ts`:** the new route. **`moves.test.ts`:** the type of a created object.
- **`tests/integration/read-smoke.mjs`:** the specializations of the demo model and the kitchen sink against their files, with their usage and versions.
- **`tests/integration/operations-smoke.mjs`:** a specialization created, renamed, given to the actor, refused a taken name and a type change in use, deleted and given back, and everything undone.
- **`tests/integration/measure-mutations.mjs`:** `createProfile`, a rename, and the delete of a specialization of twenty elements, each with its inverse.

## Validation

- **`pnpm check`:** the generators, typecheck, lint, format, and dependency rules passed; `pnpm test` passed 1919 of 1920 tests in 158 files, and `pnpm test:performance` its 6 budgets. The one that failed, a test of the view's menu in `views.test.tsx`, timed out under load and passes on its own, here and on the commit before this workset; it touches no specialization. A first run stopped on two findings of lint in the new tests and measurements, and a run before it on a machine with 330 MB of free memory (the WSL machine of Docker held 13.7 GB with the stacks of another project beside ours); after the smoke stack was taken down and up again, the runs went as usual.
- **Smoke tests:** `pnpm smoke:integration` passed 86 of 86 steps on a smoke stack rebuilt with this workset, among them the specializations read of the demo model (0 in 4 calls) and of the kitchen sink (4 in 5 calls), and the new operations step: `createProfile` 342 ms, `setProfile` 283 ms, `setSpecialization` 240 ms, `deleteProfile` 325 ms, its inverse `createProfile` 329 ms; every operation within the mutation budget.
- **Preview:** rolled out with `pnpm stack:preview:update`, its data and install profile `demo` kept.
- **HealthyData:** `main` `a7c0f3a`, which the smoke stack confirmed as `origin/main`.

## Known limitations and follow-up

- **Next:** workset 5, property keys in the app-api.
