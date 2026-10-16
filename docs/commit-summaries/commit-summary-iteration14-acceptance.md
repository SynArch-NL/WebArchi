# Commit summary: iteration 14, the acceptance

## Scope

Workset 9 of iteration 14 (copy, paste, generate view, and find): the acceptance of the iteration. The cases of Archi's `CopySnapshotTests` that the operation did not yet cover, generated views without overlap on the large model, the conflict of two browser sessions on a Replace All, the mutation measurements, and the golden images. The acceptance found that a replace could overwrite a rename made meanwhile by someone else; that is fixed here.

## Main changes

- **A replace reads the versions before the names** (`tree/treeFind.ts`, `views/viewFind.ts`):
  - Before, a Replace All read the names (the find read, or the view) and then the versions, so a rename by someone else in between was overwritten from the name read before it. The single Replace in the tree took the name from the tree as it was last read, which could be minutes old.
  - Now the versions come first. In the tree, a Replace or Replace All reads the matches, their versions, and then their names again (the find read), and renames from those names; a match that only matches in the second read is left out, as its version was not read first. In a view, the versions of the concepts and views that the matching components show come first, then the view; a component's version comes with the view read.
  - Any change after the versions were read now makes the edit conflict (409), which changes nothing and reads the model again, as other edits do. A single Replace whose match no longer matches finds the next match instead.
  - The comparable paths were checked: a rename in the tree or in the Main tab sends the name as typed, not one derived from a stored name; the direct edit in a view already compares the name it shows with the concept read when the edit starts.
- **The measurement of Generate View** (`tests/integration/measure-mutations.mjs`): each generated view is read before its inverse, and the measurement stops when two of its objects overlap; `measure` takes a check.

## Tests

- **`apps/app-api/test/paste.test.ts`,** through the snapshot read and `paste`:
  - `testDiagramCopyContainsAllConnectionsAndObjects`: every object (8) and connection (11) of the view of Archi's `testCopySnapshot.archimate` pasted into a new view;
  - `testNestedConnectionIsCopied`: a parent with its child and the connection between them, built through the operations, copied with the parent alone.

  The other cases (into the same view, a new view, and another model, with specializations and images) are there since workset 3.
- **`apps/web/test/findReplace.test.tsx`:** the reads of a Replace All in their order: in a view the versions, then the view, then the edit; in the tree the matches, their versions, the matches again, then the edit.
- **`tests/gui/specs/acceptance.spec.ts`:** two browser sessions on a copy of Archisurance. The second session renames "Customer" to "Customer Desk" while the first one's Replace All of "Customer" by "Patron" holds its last read; the whole Replace All meets the conflict as one edit, with the notice, and none of its renames is made. Once more, the Replace All goes through, the second session's name included. The export passes Archi's checker.

## Validation

- **`pnpm check`:** passed, with 1854 tests and the performance tests.
- **The GUI flows:** the new acceptance and `find-replace.spec.ts` (2 of 2) passed on the smoke stack rebuilt with this web, with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`). The full GUI suite runs at the close of the iteration (workset 10).
- **The mutation measurements** (`pnpm measure:mutations` on a clean smoke stack, [measurements/iteration14-mutations.md](../measurements/iteration14-mutations.md), "The acceptance, workset 9"): the generated view of the element with the most relationships has 16 objects on Archisurance and 14 on the large model (197,051 triples), none overlapping in any run, in 0.73 s and 0.74 s. A compound of ten renames, as a Replace All of ten matches, takes 0.21 s and 0.28 s. The other operations are as before.
- **The golden images** (`pnpm compare:archi`): all 38 views of Archisurance, the kitchen sink, the fan router's model, and the formatting model passed against Archi 5.5's images, with the same differing shares as before; this iteration changed nothing in the drawing.
- **The smoke suite** is not affected: no app-api route, contract, or operation changed since workset 6, where it passed 82 of 82 steps.
- **Preview:** updated with `pnpm stack:preview:update`, with the install profile `demo` and the imported models kept.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- A Replace All in the model tree reads the find read twice (27 calls each); a find read that answers the versions with the names would save one, at the cost of a change to the contract.
