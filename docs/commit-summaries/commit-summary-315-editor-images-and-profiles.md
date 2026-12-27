# Commit summary: the editor's operations on images, specializations, and property lists are parts of their own (#315)

Refs #315: the second of five steps in which `apps/app-api/src/models/operations.ts` is split along its dispatch, after the context and the operations on one object (`commit-summary-315-editor-context-and-text.md`) and the guard tests for this step (`commit-summary-315-image-profile-property-guards.md`).

## Scope

- The operations on images, on specializations, and on the properties of several objects, each in a part of the editor.
- What they share with another part or with the paste, beside the parts.
- No answer, no error, and no call to Trilibre changes, nor their order.

## Changes

- **`apps/app-api/src/models/editor/parts/`:**
  - `images.ts`: the new image and the delete of one;
  - `profiles.ts`: the new, the changed, and the deleted specialization, with the concepts that are written again;
  - `properties.ts`, which had the operations on the properties of one object, has the change of keys across the model and its inverse too.
- **`apps/app-api/src/models/editor/`,** what the parts share:
  - `stored-images.ts`: whether a resource is an image, its bytes, and the path of the image with the same bytes, which the paste asks as well;
  - `owned-resources.ts`: `ownedByContainer`, which the specializations and the property lists use.
- **`operations.ts`** goes from 5,026 lines to 4,059.
- **Lists:** five casts through `unknown` fewer in the editor (`eslint-suppressions.json`, 22 there and 158 in all). No entry is new, and no function of the new modules reaches the limit of 150 lines. The recorded size of `operations.ts` is 4,100.
- `scripts/lib/mutants.mjs`: 14 new mutants, and six that follow the code.
- ADR-0014 ("The editor in parts") and `docs/testing.md` name the new parts and their tests.

## What is not a pure move

`git diff --color-moved --color-moved-ws=allow-indentation-change` marks the rest as moved.

- **The builders are functions of their module** that take the context first, where they were closures over it. A part still gives the editor one function per group of operations (`buildImage`, `buildProfile`, `buildPropertyLists`), which hands each type to its builder, and the dispatch names the types by group.
- **`profilesOfModel`, `conceptsWithProfile`, and `pathOfBytes`** take the client as a parameter, as `checkImage` does. The actor and the base of the IRIs come from the context.
- **`ownTriples(…)`** was `client.triplesOfSubject(…)` by another name; the new image was its last user, and it is gone.
- **`isImageResource`** is asked in `checkImage` too, which had the same test written out.
- **Five casts through `unknown`** are gone: a specialization is read from a copy of the object (`{ ...object }`), the new one is cast without `unknown`, the changed one has a type with the three attributes that it sets, and the specializations of a concept are read by a cast without `unknown` at two places, where one is given and where one is taken away.

## Archi

Nothing new ported. The names of the Archi sources moved with the code: `ArchiveManager` to `images.ts` and `stored-images.ts`; `ProfilesManagerDialog`, `AddListMemberCommand`, `ChangeProfileCommand`, and `DeleteProfileCommand` to `profiles.ts`; `UserPropertiesManagerDialog`, `RenamePropertyKeyCommand`, and `DeletePropertyKeyCommand` to `properties.ts`.

## Validation

- **The same operations over the old and the new code:** 20 sequences of random operations on four models, 10,372 requests in all, by themselves, as compounds, several at once, undone and redone, with a storage that fails now and then. The answers, the 60,914 calls to Trilibre with what they send and their order, and the stored triples at the end are equal. The comparison is not in the repository; two reads swapped in one builder make it differ.
- The guard tests pass before and after the move, and the tests from before pass unchanged.
- **Mutations:** the 170 one-line changes of the guard tests' summary, made again in the moved code: the same 12 are left.
- `pnpm mutants` for the 14 new mutants, the six that moved, and that of the context of the properties: 21 killed.
- `pnpm check`: passed, with 7,426 unit tests (2 skipped) and the 32 timed tests.
- **The smoke suite** on a clean smoke stack with Trilibre `main` at `f1d63cd`: 174 of 174 steps.
- Not run: the GUI flows, which run in CI; nothing of the web or of the contract changes.

## Known limitations and follow-up

- The three steps that are left, in #315: the model tree with the relationship rules, the view, and the paste with the generated view.
- `reader.ts` has the test of an image's class written out as well. It is no part of the editor, and its split is no step of #315.
