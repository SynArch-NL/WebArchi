# Commit summary: iteration 5, read decoding and the order of the model tree

## Scope

Workset 4 of iteration 5. It gives the read models of ADR-0011 their decoding without HealthyData:

- `packages/model-rdf` reads part of a stored model;
- `packages/core` labels and orders the model tree as Archi does;
- the generator adds Archi's default names of folders and views.

## Main changes

- **`packages/model-rdf`:**
  - **`triplesToObjects(triples, modelIri, subjects, options)` (new):** the objects of the given resources, with what they contain, from the triples of part of a model, with Archi's defaults as the whole read gives them. It shares the decoder of `triplesToModel` (`from-triples.ts`), in a partial mode:
    - a reference to a resource outside the triples resolves to the Archi ID in its IRI, so a view reads without the concepts it shows;
    - the connections that end at an object of the part are linked as its `targetConnections`;
    - a requested resource without triples fails with the new code `ResourceNotFound`;
    - with `withContents: false`, only the resources themselves are read and their lists of contained objects keep their defaults. That is how the model tree reads the nodes of a folder.
  - **`archiIdOf(modelIri, iri)` (new, `iris.ts`):** the decoded Archi ID in the IRI of a resource of the model, or `undefined` for anything else.
- **`packages/core`, `tree.ts` (new):**
  - **`defaultName`:** Archi's default name of a concept type, a folder, or a kind of view.
  - **`treeLabel`:** the name with its line breaks replaced by one space, or the default name when the name is empty.
  - **`relationshipTreeText`:** "label (source label - target label)".
  - **`compareTreeNodes` and `sortTreeNodes`:** folders first, top-level folders in model order, user folders and other nodes by label with `Intl.Collator('en')`, and the model order between equal nodes.
- **Generator:** reads the `messages.properties` of the UI providers of folders, ArchiMate views, sketches, and canvases. The generated `metamodel.ts` gains `TOOL_DEFAULT_NAMES` (Folder, View, Sketch, Canvas). The other generated files list the four new sources in their header; no triple of the semantic assets changes.
- **`THIRD_PARTY_NOTICES.md`:** the new sources of `metamodel.ts`, `tree.ts` as rebuilt from Archi, and the translated test case of `tree.test.ts`.
- `docs/todo.md`: workset 4 is done, and workset 5 is next.

## Archi sources

- **Rebuilt in `packages/core/src/tree.ts`:**
  - the comparator and the relationship text of `com.archimatetool.editor/…/views/tree/TreeModelViewer.java`;
  - `getLabel` and `getLabelNormalised` of `…/ui/ArchiLabelProvider.java`;
  - `isSet` and `normaliseNewLineCharacters` of `…/utils/StringUtils.java`.
- **Generated:** the default names of `…/ui/factory/model/messages.properties` (`FolderUIProvider_0`), `…/ui/factory/diagram/messages.properties` (`ArchimateDiagramModelUIProvider_0`), `…/ui/factory/sketch/messages.properties` (`SketchModelUIProvider_0`), and `com.archimatetool.canvas/…/canvas/factory/messages.properties` (`CanvasModelUIProvider_0`).
- **Translated test case:** `StringUtilsTests.testNormaliseNewLineCharacters` ("Hello\r\n\r\n\r\nWorld" becomes "Hello World").

## Deviations from Archi

- **The collator:** Archi sorts with Java's `Collator` for the default locale, WebArchi with `Intl.Collator('en')`. The two can differ for rare characters.
- **Equal labels:** nodes that compare equal keep the model order. Archi's stable sort keeps the order of the content provider, which for one folder is also the model order.

## Validation

- `pnpm check`: exit 0 (647 unit and contract tests, plus the performance budgets).
- **The oracle of the partial read** (`packages/model-rdf/test/partial-read.test.ts`): for every reference model (fourteen, including Archisurance and the kitchen sink), every folder, concept, and view read alone from its own triples, and those of what it contains, equals the same object in the read of the whole model. Further cases:
  - several views read at once;
  - every folder's contents read without their contents, as the tree will read them;
  - a missing resource;
  - `archiIdOf` for encoded IDs, other models, objects without an Archi ID, and invalid encodings.
- **The tree order** (`packages/core/test/tree.test.ts`): labels and default names, line breaks, top-level and user folders, collation with case and accents, and the model order between equal labels.
- **The generator test:** the new default names, and a missing one fails.
- **Smoke tests:** not affected. The read of a whole model takes the same path as before; only the partial mode is new, and the round-trip tests of all reference models pass. The generated Turtle changed only in its comments. The read routes follow in workset 6.
- **Preview:** `pnpm stack:preview:update` after the commit, because the app-api runs the changed `model-rdf` and `core`.

## Follow-up

Workset 5 builds the app-api read layer on `triplesToObjects` and `tree.ts`.
