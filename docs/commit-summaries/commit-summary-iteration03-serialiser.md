# Commit summary: iteration 3, the serialiser

## Scope

Workset 8 of iteration 3: writing a model as a `.archimate` file in exactly the form that Archi saves, plain XML or a zip archive with images. The exact form was established with the Archi desktop installed locally as a black box. This workset also corrects a default value that Archi's Java code sets differently from the ecore.

## How Archi's output was established

Archi 5.5.0 (Windows) has a command line that loads a model as Archi opens one and saves it (`--loadModel`, `--saveModel`). Four probe models were saved with it:

- **Archisurance** comes back byte for byte identical, so the files of Archi's tests are Archi's current output.
- **Line separator:** EMF writes the one of the platform, so CRLF on Windows.
- **Order:** the features without an XML kind (`bounds`, `metadata`) come first, as `xmlFeatureOrder` assumed. Values equal to their default are left out, but an empty string for an attribute without a default (`fillColor=""`) is kept.
- **Escaping in attributes:** `&` `<` `"` and line feed, carriage return, and tab as character references; `>` and `'` stay as they are.
- **Escaping in text:** `&` `<` `"` and carriage return; a line feed becomes the line separator; `>` is escaped only after `]]`.
- **`xsi:type`** is written where an object's class differs from the type of its feature. The xsi namespace is declared only when it is used.
- **Control characters:** in an XML 1.1 file Archi writes them as character references.
- **Text position of connections:** `textPosition="1"` on a connection is left out. Archi's Java code (`DiagramModelConnection.TEXT_POSITION_EDEFAULT`) has 1 (middle) as the default, where the ecore has 0.

The probes and Archi's output are frozen fixtures in `packages/archimate-io/test/fixtures/archi-5.5/`, with a README on how they were made.

## Main changes

- **Generator:** `scripts/lib/archi-metamodel.mjs` reads the `*_EDEFAULT` constants of every class in `impl/` (with the `int` constants of the model interfaces). Where one differs from the ecore, the Java default wins, because Archi runs that code. A different default for an inherited feature fails the generator. Today only `DiagramModelConnection.textPosition` changes, from 0 to 1. The Turtle assets only gain two source lines in their header comment.
- **Correction to workset 4:** a connection without `textPosition` in the file is now read as 1 (middle), as in Archi; it was read as 0 (at the source).
- **`packages/archimate-io/src/write.ts`:**
  - `serializeArchimateXml(model, options)` writes the XML as described above, with the model version that Archi writes (`5.0.0`). The line separator is LF unless `lineSeparator: '\r\n'` is asked for. Characters that XML 1.0 forbids (control characters, unpaired surrogates) are left out;
  - `writeArchimateFile(model, images, options)` refuses a model with model-checker problems (`ArchimateWriteError`), as Archi's save does. It writes a zip archive with `model.xml` and the images that the model uses, in the order of first use, when it uses any of the given images, and plain XML otherwise. The archive gets a fixed entry time, so the same model always gives the same bytes;
  - `imagePathsOf(model)`.
- **Tests** (20 new, 394 in total):
  - the six readable test models of Archi are written byte for byte as Archi saved them;
  - the three fixtures: Archi's saved file read and written again gives the same bytes. The input opened with `loadArchimateFile` and written gives what Archi saved, apart from the random IDs of the added folders. This covers the compatibility handler, the legacy names, and the default folders;
  - the line separator, the model version and namespaces, defaults and empty strings, escaping including `]]>`, forbidden characters, and supplementary characters;
  - the text position default;
  - plain XML or an archive with only the used images, the same bytes twice, a read and write and read of `model_zipped.archimate`, and the refusal of a broken model;
  - the generator's reading and use of Java defaults.
- **Documentation:** `THIRD_PARTY_NOTICES.md` and `docs/todo.md`.

## Affected Archi sources

- Generated from: `com.archimatetool.model/src/com/archimatetool/model/impl/*.java` (`*_EDEFAULT`) and the `int` constants of `com.archimatetool.model/src/com/archimatetool/model/I*.java`.
- Ported: `ArchiveManager.saveModel` and `saveModelToArchiveFile`, and the version and check of `EditorModelManager.saveModel`, in `com.archimatetool.editor`.
- EMF's XML output is rebuilt from Archi's saved files; no EMF (EPL) code was used.

## Deviations from Archi

| Archi | WebArchi | Reason |
| --- | --- | --- |
| Line separator of the platform | LF, or CRLF on request | The same bytes everywhere; Archi reads both |
| The XML version of the file it read (1.1 stays 1.1) | Always XML 1.0 | The format Archi writes for its own models |
| Control characters as character references (XML 1.1) | Characters that XML 1.0 forbids are left out | They cannot be read back from XML 1.0, by Archi or WebArchi |
| Images in the order of a hash set | In the order of first use | Deterministic archives |
| Archive entries with the save time | A fixed entry time | Deterministic archives |
| The command line saves without the model checker | Always checked | As Archi's normal save |

## Validation

- `pnpm check` (generator check, typecheck, lint, format, depcruise, 394 unit tests) with its own exit code: passed.
- Archi 5.5.0 desktop (command line) was used to produce the fixtures, as described above.
- **Smoke tests:** not affected. No app uses `archimate-io` yet, and the default change only affects the generated TypeScript tables. No stack test was run; HealthyData was not involved (the script-managed clone is at `e4bbfa1`, `origin/main`). **Preview:** no update needed.

## Limitations and follow-up

- Archi's folder format for Git (images in a folder next to the model) is not written; the archive covers the same content.
- Workset 9 adds the semantic comparison of models and property-based round trips.
- The kitchen sink model (workset 10) will be checked against Archi in the same way, in the desktop by the user as agreed (decision R).
