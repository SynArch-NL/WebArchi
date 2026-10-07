# Commit summary: iteration 3, the `.archimate` parser

## Scope

Workset 4 of iteration 3: the new isomorphic package `packages/archimate-io` with a parser that reads the XML of a `.archimate` file into the in-memory model of `packages/core`, with Archi's outcome for problems in the file: the same files are rejected, the same problems are reported as warnings, and older type names are read as Archi reads them. The archive format, the compatibility handlers, and the model checker follow in worksets 5 to 7.

## Main changes

- **Generator** (`scripts/lib/archi-metamodel.mjs`, `metamodel-typescript.mjs`, `model-types-typescript.mjs`):
  - reads two more Archi sources: the legacy type names and the legacy `relationship` attribute of `ConverterExtendedMetadata.java`, and `ModelVersion.VERSION`; it checks that every legacy name maps to an existing concrete class or feature;
  - the generated `metamodel.ts` gains `ARCHIMATE_FILE_NAMESPACE` (the namespace of `archimate.ecore`), `ARCHI_MODEL_VERSION`, `LEGACY_TYPE_NAMES`, and `LEGACY_ATTRIBUTE_NAMES`;
  - the classes that a reference typed `EObject` may hold (`Folder.elements`: concepts and views) are now one table, `EOBJECT_REFERENCE_TYPES`, generated as `allowedTypes` on the reference; the model types use the same table, so `model-types.ts` is unchanged;
  - the Turtle assets only gain two source lines in their header comment.
- **`packages/core`:** `createModel` takes its version from `ARCHI_MODEL_VERSION`.
- **`packages/archimate-io`** (new; runtime dependencies `@webarchi/core` and `saxes`):
  - `xml-mapping.ts`: the XML name of classes and features (`xmlName ?? name`), whether a feature is an XML attribute or a child element, the class for an `xsi:type` including legacy names, and the features of a class by XML name. `xmlFeatureOrder` gives the order in which Archi writes features: those without an XML kind in the ecore first (`bounds`, `metadata`), then those with one, each in `allFeatures` order. Files saved by Archi show this order (`bounds` before `feature`, `sourceConnection`, and `child`), which `allFeatures` alone does not give;
  - `parse.ts`: `parseArchimateXml(xml)` streams the XML with saxes and builds objects with the defaults of `createObject`. It resolves ID references after reading (EMF's deferred IDREF resolution) and checks the class of every referenced object;
  - `issues.ts`: the problems, split as in `ModelCompatibility.isCatastrophicException`:
    - **errors** reject the file with `ArchimateParseError`: `XmlError` (including a DOCTYPE, which Archi's parser settings forbid), `NotAModel`, `UnknownPackage` (for example a canvas model), `UnknownClass`, `UnresolvedReference`;
    - **warnings**: `UnknownFeature` (an unknown attribute or element is left out), `IllegalValue` (a value that cannot be read keeps its default; an object or reference of the wrong class is left out), `LaterModelVersion`;
    - messages follow EMF's texts where Archi's tests check them (`Feature 'x' not found.`, `Class 'x' is not found or is abstract.`, and so on); every problem has its line and column;
  - `version.ts`: `versionNumberAsInt` and `compareVersionNumbers`, ported from Archi's `StringUtils`, including Java's split and int arithmetic; `java-values.ts` reads integers as `Integer.parseInt` and booleans as EMF does.
- **Tests** (85 in `packages/archimate-io`, 4 more for the generator):
  - all six test models in `archi-master/tests` that Archi opens are read without warnings. Every start tag and text element of the file matches the model in order, every attribute value matches, and every attribute that is not written has its default;
  - the compatibility models give the outcome of `ModelCompatibilityTests`: two unknown features and a later version for test 1; an unknown package and class for test 2; three unknown classes for test 3. The two models with a canvas are rejected;
  - `StringUtilsTests` for version numbers, translated, plus Java edge cases;
  - inline models for defaults, text elements, CDATA and character references, line ends in attributes, every legacy name, value conversion, unknown features, references (forward, many, wrong class, duplicate IDs, empty, several IDs), classes that a container cannot hold, unknown, abstract, and foreign classes, root elements, XML errors, and the model version.
- **Documentation:** `THIRD_PARTY_NOTICES.md` (new sources and ported parts), `docs/testing.md` (the package reads Archi's test models), `docs/todo.md`.

## Affected Archi sources

- Generated from: `com.archimatetool.model/src/com/archimatetool/model/util/ConverterExtendedMetadata.java` and `com.archimatetool.model/src/com/archimatetool/model/ModelVersion.java`.
- Ported:
  - `ModelCompatibility` (`checkErrors`, `isCatastrophicException`, `isLaterModelVersion`) in `com.archimatetool.editor/…/model/compatibility/ModelCompatibility.java`;
  - the load options of `ArchimateResourceFactory` (extended metadata, deferred IDREF resolution, no DOCTYPE);
  - `StringUtils.compareVersionNumbers` and `versionNumberAsInt` in `com.archimatetool.editor/…/utils/StringUtils.java`.
- Tests translated: `ModelCompatibilityTests` and `StringUtilsTests`. The test models are read from the submodule, not copied.
- EMF's XML loading (`XMLHandler`, extended metadata) is rebuilt from its behaviour as seen in Archi's files and tests; no EMF (EPL) code was used.

## Deviations from Archi

| Archi | WebArchi | Reason |
| --- | --- | --- |
| `OrJunction` of old models becomes an and-junction | It becomes a junction of type `or` | Keeps the meaning of the model; Archi loses it |
| `Folder.elements` accepts any object (`EObject`) | Only concepts and views; any other object is left out with a warning | The typed model; Archi never writes anything else there |
| An object of the wrong class for its container is created but not attached, and references to it still resolve | The object is left out; references to it are left out with a warning | No references to objects outside the model |
| A feature may sometimes appear in another XML form than Archi writes | Only the form that Archi writes is read; any other form is an unknown feature | Predictable reading; Archi's own files always use that form |
| A non-ASCII digit counts as a digit in `Integer.parseInt` | Only ASCII digits | No practical difference for model files |

## Validation

- `pnpm check` (generator check of 6 files, typecheck, lint, format, depcruise, 306 unit tests) with its own exit code: passed.
- Node loads `@webarchi/archimate-io` from its TypeScript sources and reads Archisurance without warnings.
- **Smoke tests:** not affected. No app uses the new package yet, the app-api and web are unchanged apart from the unchanged value of `createModel`'s version, and the Docker images install only their own workspace packages. No stack test was run; HealthyData was not involved (the script-managed clone is at `e4bbfa1`, `origin/main`). **Preview:** no update needed.

## Limitations and follow-up

- Workset 5 adds reading from bytes: the zip archive with images, and plain XML decoded as UTF-8.
- The parser does not add missing default folders and does not fix older models; the compatibility handlers (workset 6) and the model checker (workset 7) do, as in Archi.
- An object without an ID gets an empty ID, which the model checker reports.
- `xmlFeatureOrder` is inferred from Archi's files. No reference model holds `metadata`, so its place before the folders is still to be confirmed in workset 8, for example with the Archi desktop installed locally.
