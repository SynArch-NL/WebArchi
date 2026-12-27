# Commit summary: tests hold what the editor answers for images, specializations, and property lists (#315)

Refs #315. The guard tests that the issue asks for before the second part of `apps/app-api/src/models/operations.ts` moves; the move is the next commit (`commit-summary-315-editor-images-and-profiles.md`).

## Scope

The operations on images (`addImage`, `deleteImage`), on specializations (`createProfile`, `setProfile`, `deleteProfile`), and on the properties of several objects (`changePropertyKeys`, `setPropertyLists`). No code changes.

## Changes

- **`apps/app-api/test/image-profile-property-edits.test.ts`,** over one model that holds everything that these operations keep, also what an imported model may hold and no new edit makes: an image that is missing, a name that two specializations have, and a concept with a specialization of another type.
  - Each of 18 edits answers the version of every object that it changes and the inverse in full. The inverse leaves the stored content of the model as it was, triple for triple but for the last change, by itself and with the edit in one compound.
  - An edit that sets what is stored changes nothing, and a change of keys reads no objects but those with a changed key.
  - Each refusal is held to its status, code, and words, and writes nothing. A conflict names every object that changed.

## Archi

Nothing ported.

## Validation

- The 87 tests pass on the code as it is.
- **Mutations:** 170 one-line changes to the code that moves, each run against the test files of the operation that it changes. 72 went unnoticed. With the new tests, 12 are left, none of which changes an answer for a model that an edit or an import stores. Two change what a search asks of Trilibre: the class of the objects that show an image to delete, and the model of the concepts that have a specialization. The 12:
  - three leave out a filter that repeats what the search before it asked, such as the class among the resources with the bytes of an image, and one leaves the model out of the search for the concepts that have a specialization, whose IRI names the model;
  - four leave out one of two checks of the same thing: that an image is no user of itself, by its class and by its IRI, and that each object is read once;
  - four concern what nothing stores: another resource at the IRI of an image, properties of a specialization, an object without triples, and a concept that names a specialization before it exists.
- Not run for this commit: the smoke suite, as nothing but tests is added.

## Known limitations and follow-up

- None from this commit.
