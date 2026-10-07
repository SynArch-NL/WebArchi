# Commit summary: iteration 3, the compatibility handlers

## Scope

Workset 6 of iteration 3: the five compatibility handlers that Archi runs on every model it opens, and the load sequence of `EditorModelManager.loadModel`: read the file, run the handlers, then add the missing default folders. It also corrects how the parser of workset 4 treats an object without an ID.

## Main changes

- **`packages/core`:**
  - `addDefaultFolders` (`model.ts`): inserts the default folders that a model misses, each at its place in Archi's order (`ArchimateModel.setDefaults`);
  - `mapModel` (`model.ts`): a copy of a model in which every contained object is replaced by a transform, children before their container. Unchanged parts stay the same objects, so an untouched model stays identical;
  - `features.ts`: `getFeature`, `getFeatureValue`, and `putFeature`, as in Archi's `FeaturesEList`. A value equal to the default removes the feature, an existing feature keeps its place, and a new one is appended;
  - the doc comment of `visitModel` now says that it visits in feature order, as EMF's `eAllContents` does, and not in file order (workset 4 showed the difference).
- **`packages/archimate-io/src/compatibility.ts`:** the five handlers in the order of Archi's `plugin.xml`. Each decides on the model version as it was read:
  - `FixDefaultSizesHandler` (before 3.0.0): a width or height of -1 becomes the size that the object then had. That is the default size of its kind, or the size that holds its children. ArchiMate objects use the legacy 120×55, junctions 15×15, groups 400×140, notes 185×80 (legends 210×320), view references 120×55, sketch stickies 135×70, and sketch actors 75×100. Images keep -1×-1 but count as 200×150 in a container;
  - `Archimate2To3Handler` (before 4.0.0):
    - adds the default folders;
    - merges the `Connectors` folder into Other and `Derived Relations` into Relations;
    - renames `Technology` to `Technology & Physical`;
    - moves locations from the Business folder tree to Other, and meanings and values to Motivation, subfolders first as in EMF;
  - `DefaultTextAlignmentHandler` (before 4.4.0): centred groups and groupings become left aligned;
  - `OutlineOpacityHandler` (exactly 4.0.1 or 4.4.0): the feature `lineAlpha` gets the fill opacity;
  - `Archimate32Handler` (before 5.0.0): the figure type of 13 element classes swaps between 0 and 1 in the first views folder.
- **`packages/archimate-io/src/load.ts`:** `loadArchimateFile(bytes, options)` reads the file, runs the handlers, and adds the default folders. It returns the model, the warnings, the images, and the names of the handlers that ran. The model version is not changed; saving sets it (workset 8).
- **Correction to workset 4:** an object without an `id` attribute now gets a new Archi-style ID instead of an empty one. Archi's constructors give every identifiable object an ID, so a loaded model never has empty IDs. `ParseOptions.newId` (also in `ReadOptions`) makes the IDs predictable in tests.
- **Tests** (27 new):
  - the handler order and the version ranges of all five handlers, with the version lists of Archi's tests;
  - the size cases of `FixDefaultSizesHandlerTests` and every kind of object;
  - a complete ArchiMate 2 folder conversion, text alignment, outline opacity with existing features (`testSetDefaultOutlineOpacity`), and the figure swap, including a second views folder;
  - the load pipeline on Archisurance (unchanged), on a model without folders, on an old model, and on the zipped model;
  - `FeaturesEListTests` (the string cases), `addDefaultFolders`, and `mapModel`.
- **Documentation:** `THIRD_PARTY_NOTICES.md` and `docs/todo.md`.

## Affected Archi sources

- Ported:
  - `FixDefaultSizesHandler`, `Archimate2To3Handler`, `DefaultTextAlignmentHandler`, `OutlineOpacityHandler`, and `Archimate32Handler` in `com.archimatetool.editor/src/com/archimatetool/editor/model/compatibility/handlers/`, in the order of `com.archimatetool.editor/plugin.xml`;
  - the default sizes of `IGraphicalObjectUIProvider`, `GroupUIProvider`, `NoteUIProvider`, `DiagramImageUIProvider`, `DiagramModelReferenceUIProvider`, `JunctionUIProvider`, `SketchStickyUIProvider`, and `SketchActorUIProvider`;
  - the load sequence of `EditorModelManager.loadModel`;
  - `ArchimateModel.setDefaults` and `FeaturesEList.putString`, `getString`, and `getFeature` in `com.archimatetool.model`.
- Tests translated: `FixDefaultSizesHandlerTests`, `ArchiMate2To3HandlerTests`, `OutlineOpacityHandlerTests`, and `FeaturesEListTests`.
- The size union of draw2d's `Dimension` is a maximum per side, written here without draw2d (EPL) code.

## Deviations from Archi

| Archi | WebArchi | Reason |
| --- | --- | --- |
| The subfolders of `Connectors` and `Derived Relations` are added to the *elements* of the target folder, and their properties and features too | Subfolders become subfolders of the target folder; the properties and features of the removed folder are dropped | The typed model; Archi's result is not a valid model |
| A `Connectors` or `Derived Relations` folder that is itself the target folder is removed with its contents | It is kept | No loss of data |
| A diagram object without bounds stops the handler with an exception | It is left as it is and counts as -1×-1 in its container | The model can still be opened; Archi never wrote such objects |
| An ArchiMate object without an element stops `Archimate32Handler` | It is skipped | As above |

## Validation

- `pnpm check` (generator check, typecheck, lint, format, depcruise, 353 unit tests) with its own exit code: passed.
- Node loads `@webarchi/archimate-io` from its sources and opens the zipped test model with `loadArchimateFile`.
- **Smoke tests:** not affected. No app uses the package yet, and the core changes only add functions. No stack test was run; HealthyData was not involved (the script-managed clone is at `e4bbfa1`, `origin/main`). **Preview:** no update needed.

## Limitations and follow-up

- The model checker (workset 7) still has to run at the end of `loadArchimateFile`.
- No reference model of an older Archi version is in `archi-master/tests`, so the handlers are tested with models written in the tests. The kitchen sink model (workset 10) is current; old models from users would be a useful extra fixture.
- The legacy default sizes live in the compatibility module. The notation package (later iterations) will own the current default sizes of figures, which also depend on preferences.
