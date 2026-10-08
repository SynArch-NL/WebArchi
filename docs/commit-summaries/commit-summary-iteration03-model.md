# Commit summary: iteration 3, the in-memory model

## Scope

Workset 3 of iteration 3: the typed, immutable in-memory model of an Archi model in `packages/core`, generated from `archimate.ecore`, with the helpers that the parser, the serialiser, and the RDF mapping need: objects with Archi's defaults, the order of features in Archi's files, default folders, folder placement, and an index.

## Main changes

- **Generator:**
  - `scripts/lib/model-types-typescript.mjs` (new) renders `packages/core/src/generated/model-types.ts`: one interface per ecore class. Abstract classes (and concrete classes that others extend, such as `BusinessObject` and `DiagramModelConnection`) get a `<Name>Base` interface with their own features that extends the bases of their supertypes; concrete classes carry the discriminator `eClass`; `Any<Name>` is the union of the concrete classes of a class with subtypes; `ModelObject`, `ModelObjectByClass`, and `ModelClassName` cover all of them. Containment references hold the contained objects, other references the IDs (as in `.archimate`); attributes without a default are optional; transient features are left out. Empty marker interfaces are kept on purpose, with `no-empty-object-type` switched off for this generated file only.
  - `scripts/lib/archi-metamodel.mjs` reads two more Archi sources: the folder type labels of the model's `messages.properties` and, from `impl/ArchimateModel.java`, the default folders (`addDefaultFolders`) and the folder rules (`getDefaultFolderForObject`). Every class now also records its `featureOrder`: the declaration order of its own features, attributes and references mixed.
  - The generated `metamodel.ts` gains `FOLDER_TYPES` (with labels), `FolderTypeName`, `DEFAULT_FOLDERS`, `DEFAULT_FOLDER_RULES`, and `featureOrder` per class. The Turtle assets only gain two source lines in their header comment.
- **`packages/core/src/model.ts`** (new):
  - `allSuperTypes` and `allFeatures`: the order in which Archi's files list attributes and elements, following EMF's behaviour (supertypes depth first, each once at its first place; own features in declaration order), implemented from that behaviour without EMF code;
  - `createObject`: a new object of a concrete class with Archi's defaults (Archi-style ID, attribute defaults, empty lists), overridable; `createModel`: a model with the nine default folders in Archi's order and labels;
  - `defaultFolderType`, `topFolder`, `folderTypeLabel`;
  - `containedObjects`, `visitModel` (file order), `indexModel` (objects by ID, containers, duplicate IDs), `conceptRef`, and `relationshipGraphOf`, which gives the relationship rules of iteration 2 the relationships of a model.
- **Tests** (`packages/core/test/model.test.ts`): the supertype and feature order; every `xsi:type` element of Archi's `Archisurance.archimate` (over 500) has its attributes in the order of `allFeatures`; defaults of concepts, diagram objects, bounds, folders, and profiles; unset attributes; abstract classes refused; default folders and labels; the folder of every concept type and of views; the index, duplicate IDs, the visit order, and the relationship graph with the rules. The generator tests cover the new parsers, labels, folder rules, and errors.
- **`THIRD_PARTY_NOTICES.md`:** the generated model types, `model.ts`, and the new sources of `metamodel.ts`.

## Affected Archi sources

Relative to `archi-master/com.archimatetool.model/` at `fbfa447`:

- generated from: `model/archimate.ecore` (model types, feature order), `src/com/archimatetool/model/messages.properties` (folder labels), `src/com/archimatetool/model/impl/ArchimateModel.java` (default folders, folder rules);
- ported: `ArchimateModel.addDefaultFolders` and `getDefaultFolderForObject` (through the generated tables).

## Deviations from Archi

| Archi | WebArchi | Reason |
| --- | --- | --- |
| Mutable EMF objects with containment, opposites, and adapters | Immutable plain objects; references as IDs; containers and indexes derived with `indexModel` | Same objects in the browser, the app-api, and the RDF mapping; no EMF |
| `getDefaultFolderForObject` adds missing default folders as a side effect | `defaultFolderType` only answers; adding folders is up to the caller | No hidden changes on a read |

## Validation

- `pnpm check` (generator check of 6 files, typecheck, lint, format, depcruise, 217 unit tests) with its own exit code: passed.
- Node loads `@webarchi/core` from its TypeScript sources (including `export type *`), and the app-api started from source against the smoke HealthyData loaded the metamodel and reported `ok`.
- **Smoke tests:** not affected; the app-api only gains unused modules from core, and its start was checked as above. **Preview:** no update needed.

## Limitations and follow-up

- The parser (workset 4) and the serialiser (workset 8) build on `allFeatures` and `createObject`.
- Canvas models (`canvas.ecore`) are not part of the model types; iteration 19 decides on them.
