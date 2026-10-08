# Commit summary: iteration 3, canonical comparison and round trips

## Scope

Workset 9 of iteration 3: the canonical comparison of two models in `packages/core`, a generator of complete, valid models for property-based tests, and the round trips that the acceptance of iteration 3 asks for: import, export, and import again give a canonically equal model, for every reference model and for generated models.

## Main changes

- **`packages/core/src/compare.ts`:** `compareModels(left, right, options)` returns the differences between two models, each with its path, such as `folders[id-2].elements[a1].name`, and both values. `modelsEqual` is the boolean form.
  - Objects in lists are matched by ID where every object has a unique one. Missing and extra objects are named, and a different order is one difference. Lists without IDs (bounds, bendpoints, properties, features) are compared by position.
  - Every list counts in order by default, because the file and the storage keep it. With `ignoreUnshownOrder` the comparison leaves out the order of the lists that Archi does not show in order (`UNSHOWN_ORDER_FEATURES`):
    - the subfolders and elements of a folder, which Archi's model tree sorts by name (`TreeModelViewer`; top folders keep their order);
    - target connections, which follow from source connections;
    - features, which Archi finds by name;
    - the profiles of a concept and of the model, which are referenced by ID.
  - The children of views (their z-order), connections, bendpoints, and properties always count in order.
- **`@webarchi/core/testing`** (`packages/core/testing/model-arbitrary.ts`, a new package export): fast-check arbitraries of models that pass the model checker:
  - concepts in their top folder or a subfolder, and relationships between existing concepts (relationships to relationships included);
  - profiles with and without images, metadata, properties, and features;
  - views with nested ArchiMate objects, groups, notes, view references, and images, ArchiMate connections whose ends show the relationship's ends, plain connections, and bendpoints;
  - random values of its type for every attribute, with text that is biased towards the characters that XML has to escape, and image paths that are mostly in `images/`.

  Iteration 4 (RDF round trip) and workset 11 (large model) can use it too. `fast-check` stays a devDependency; the export is for tests only.
- **Writer:** an archive now holds only images whose path is in `images/`. Archi reads no others from an archive, and an image path such as `model.xml` would clash with the model entry; Archi's own save fails on that with a duplicate entry. The property test found this.
- **Tests** (24 new, 418 in total):
  - comparison: equal models, a changed value with its path, missing, extra, and changed objects, positions and single contained objects, order in both modes (with view children always ordered), and an empty string against an absent value;
  - generator: 200 models pass the model checker;
  - round trips of the reference models through import, export, and import: the six readable test models, `compatibility_test1`, `model_zipped` with its images, and the three fixtures as input and as saved by Archi;
  - round trips of generated models: XML with LF and CRLF (equal model, and writing what was read gives the same text), and archives with images (equal model, the same images, `MissingImage` exactly for the paths without an image).

  The property tests have an explicit timeout of 30 s.
- **Documentation:** `docs/testing.md` (the three kinds of round-trip models and the generator) and `docs/todo.md`.

## Affected Archi sources

- Studied for the order decisions: `TreeModelViewer` (the sorter of the model tree) in `com.archimatetool.editor/src/com/archimatetool/editor/views/tree/`. Nothing was ported.

## Deviations from Archi

| Archi | WebArchi | Reason |
| --- | --- | --- |
| Writes every used image path as an archive entry and fails on a duplicate entry | Writes only paths in `images/` | Archi reads no other entries back, and `model.xml` must stay the model |

## Validation

- `pnpm check` (generator check, typecheck, lint, format, depcruise, 418 unit tests) with its own exit code: passed.
- A sample of 300 generated models was inspected. In total they held 134 ArchiMate connections, 325 plain connections, 1,150 ArchiMate objects, 91 bendpoints, and 3,483 properties, and none failed the model checker. The weights of the generator were adjusted until connections were common.
- **Smoke tests:** not affected. No app uses `archimate-io` or the new core functions yet. No stack test was run; HealthyData was not involved (the script-managed clone is at `e4bbfa1`, `origin/main`). **Preview:** no update needed.

## Limitations and follow-up

- The generator does not yet make sketch views, connections to connections, or legends; the reference models and fixtures cover those, and the kitchen sink model (workset 10) will too.
- Iteration 4 uses `compareModels` for the round trip through OneDB.
