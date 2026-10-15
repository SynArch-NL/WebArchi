# Commit summary: iteration 14, the snapshot read and the paste operation

## Scope

Workset 3 of iteration 14 (copy, paste, generate view, and find). It adds the app-api part of copy and paste:

- a read that answers the snapshot of a selection in a view;
- the `paste` operation, which pastes a snapshot into a view of the same model or of another, on the rules of `core` from workset 2.

The GUI follows in workset 4.

## Main changes

- **The snapshot read** (`POST /api/models/{modelId}/views/{viewId}/snapshot`, `reader.snapshot`):
  - It takes the selected components and answers `CopySnapshot`: the model, the view's class, the top-level objects with everything nested in them and their absolute place, the connections between the copied objects, and the concepts and specializations they show, in full (documentation, properties, features).
  - It is a POST because a selection can be longer than a URL holds; it reads what the view read reads, and the concepts' contents, and changes nothing.
  - `core`'s `copySnapshot` takes the specializations too, and `CopySnapshot` holds them (`profiles`).
- **The `paste` operation** (`buildPaste`):
  - It checks the snapshot as it checks every object from the client: the classes of the metamodel, the texts, and the class of each part.
  - It refuses a view of another class, or a snapshot with nothing that the view can take, with 400 `NotApplicable`; an unknown view with 404.
  - It decides between references and copies for the whole paste from the stored model (`pasteMakesCopies`): another model, a concept that no longer exists, or a concept that the view shows already; Paste Special (`special`) as asked.
  - It makes the plan with `pastePlan`: new IDs (`createArchiId`), " (copy)" for elements within the model, copied relationships connected to the copies, view references outside the model left out.
  - Into another model, it matches a specialization by name and concept type or copies it, and copies images with their bytes. A path whose bytes the target holds stays; a path that the target holds with other bytes gets a new path; an image that the source no longer holds is left out.
  - It is built as the operations it consists of, over an overlay (as a compound is): the images and specializations as triples, a `restore` of the copied concepts into the top-level folders of their types, and an `addComponents` of the components, which checks them as it checks every new component; one change with one last change, "paste".
  - Its inverse is a compound: the delete of the components, then of the copied concepts. The answer names the pasted top-level objects (`pasted`), for the view to select.
- **The overlay** (`overlay.ts`): `apply` takes the subjects that a change creates and HealthyData does not hold, so that a later search through the overlay reads none of them. The paste names the resources of its restore and its `addComponents`, which refuse objects that are stored already, and of its images and specializations. A paste of the Layered View into itself as copies made 82 calls to HealthyData, 58 of them reads of a new concept or what it holds; it makes 24 now.
- **The contract:** `SnapshotRequest`, `CopySnapshot`, `PasteOperation`, and `pasted` in `OperationResult`; the OpenAPI document and the generated client.
- **Documentation:** `docs/testing.md` (the smoke step and the measured operations), `docs/measurements/iteration14-mutations.md`, and `docs/todo.md` (the question on a large paste, the next step).

## Tests

- **`apps/app-api/test/paste.test.ts`:**
  - The snapshot read on the Layered View: 37 objects and 28 connections, with the concepts in full; 404 for an unknown view.
  - The cases of `CopySnapshotTests` through the operation:
    - `testGetPasteCommand`: into a new view, as references;
    - `testCopiedObjectsHaveIdentifiersAndParents`: into the same view as copies named " (copy)", and into another model with new IDs, also when that model holds the same Archi IDs.
  - The offset, the inverse, and the redo.
  - The calls of a paste of copies: at most 30, so that the overlay reads no new resource.
  - Paste Special's "reference" and "duplicate"; a copy of a concept deleted after the copy.
  - Specializations copied with their image, or matched; an image under a path that the target holds with other bytes.
  - A view reference outside the model left out, and the snapshot with nothing else refused.
  - The refusals: a sketch, an unknown view, and a snapshot that is not one.
- **`apps/app-api/test/round-trip.test.ts`:** a paste of a group with its contents into its own view. The export passes Archi's checker and reads as the stored model.
- **`apps/app-api/test/health.test.ts`:** the new route in the OpenAPI document.
- **`tests/integration/operations-smoke.mjs`:** a copy of a view's components pasted into a new view of the model (references), undone, and into a second imported model (copies with new IDs).
- **`tests/integration/measure-mutations.mjs`:** the snapshot read and the paste of the largest view into itself (copies) and into an empty view (references).

## Deviations from Archi

- **A paste into another model keeps what it added when it is undone:** the specializations and the images stay, unused. Archi takes the specializations back and keeps the images.
- **An image is matched by its path,** not by its bytes under another path as Archi's archive does. A new path is `images/` with an Archi ID, where Archi uses EMF's UUID.
- **A view reference to the target view itself is left out.** `addComponents` refuses a view that shows itself; Archi pastes one.
- **A specialization that the model no longer has is left out of a copy within the model.**

## Validation

- **`pnpm check`:** passed, with 1795 tests and the performance tests.
- **The smoke suite** (`pnpm smoke:integration`, on a clean `webarchi-smoke` with this app-api): 79 of 79 steps passed. The new step pasted the first view of Archisurance with connections in 2192 ms within the model and in 1389 ms into another model.
- **The mutation measurements** (`pnpm measure:mutations` on a clean smoke stack, [measurements/iteration14-mutations.md](../measurements/iteration14-mutations.md)):
  - a paste of one object meets the budget: 0.34 s on Archisurance and 0.46 s on the large model;
  - the snapshot read of the largest view takes 0.10 s to 0.13 s;
  - a paste of a whole view is over the budget, as the duplicate of a view is: 1.39 s and 1.60 s as references, and 2.15 s and 2.79 s as copies. Nearly all of it is HealthyData's validation of the write.
  - Every other operation takes what it took in iteration 13.
- **HealthyData:** `main` `a7c0f3a`; `pnpm healthydata:check` confirmed it for both stacks.
- **Preview:** updated with `pnpm stack:preview:update`; the install profile `demo` and the imported models are kept, and the snapshot route answers.

## Known limitations and follow-up

- **A paste of a whole view is over the mutation budget,** as the duplicate of a view and the restore of a large delete are. It is a question for the user (`docs/todo.md`). A faster validation of large inserts in HealthyData would need the user's approval (backlog).
- The GUI of copy, cut, paste, and Paste Special follows in workset 4.
