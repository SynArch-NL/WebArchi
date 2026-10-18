# Commit summary: iteration 17, the exchange format

## Scope

Workset 2 of iteration 17 (exchange): the Open Group Exchange Format 3.1 as pure, isomorphic conversions, ported from Archi with its tests. The routes of the app-api (workset 3) and the GUI (workset 4) follow.

## Main changes

- **A new package `packages/exchange`** (`@webarchi/exchange`), isomorphic and independent of storage, for the formats of this iteration: the exchange format now, CSV and templates in later worksets. It depends on `core`, `archimate-io`, and `notation`, `saxes`, and `xmllint-wasm`; the architecture rule for isomorphic packages covers it (`.dependency-cruiser.cjs`).
- **`writeExchangeXml(model, options)`** (`src/exchange/export.ts`), a port of `XMLModelExporter`:
  - the root `model` in the namespace `http://www.opengroup.org/xsd/archimate/3.0/` with the schema location of 3.1, and the Dublin Core namespace and location only with metadata;
  - the name (always), the purpose as documentation, the properties, the metadata (15 Dublin Core terms in the order of Archi's dialog, only those with a value);
  - the elements per top folder in Archi's order (each folder's own concepts before its sub-folders'), the relationships with `accessType` (always), `modifier`, and `isDirected`;
  - the folders as `organizations` (an option, `organizations: true`), sketch views left out;
  - the property keys as `propertyDefinitions`, numbered `propid-n` in the order found in the model and sorted by key, with `specialization` for the first specialization of a concept;
  - the ArchiMate views: nodes of type `Element`, `Container`, and `Label` (notes, and view references with `viewRef` to an ArchiMate view) in absolute coordinates shifted by the view's negative offset (`negativeOffsetForDiagram`, Archi's `getNegativeOffsetForDiagram`); styles with fill and line colour (alpha as a percentage) and the font with its colour, Archi's inbuilt defaults where an object has none; connections of type `Relationship` and `Line` with absolute bendpoints, none for an end on a connection; nested connections left out;
  - `xml:lang` on every text when a language is given; the prefix `id-` for an ID that starts with a digit (`exchangeId`);
  - the output of JDOM's pretty format (`src/xml/write.ts`): CRLF, two spaces, `<name />` for empty text, JDOM's escaping, text trimmed.
- **`parseExchangeXml(text, options)`** (`src/exchange/import.ts`), a port of `XMLModelImporter`: IDs kept, the default folders and the sub-folders of the organizations by name, the text in the language asked or else the first, relative coordinates again, attachments as midpoint bendpoints, the line width clamped to 1 to 3, a plain line between ArchiMate components or to a connection dropped, nested connections added for every relationship between nested elements that the view does not draw, the relationship's ends set by its connection as `connect` does, and Archi's messages for a file it refuses ("No Elements found", "Element for type: {0} not found.", "Co-ordinate value not found", "View not found for reference: ", and the others). It reads the XML into a small element tree on saxes (`src/xml/read.ts`) and refuses a DOCTYPE.
- **`validateExchangeXml(text)`** (`src/exchange/validate.ts`), a port of `XMLValidator`: libxml2 through `xmllint-wasm`, with the Diagram XSD and the Dublin Core XSD behind one schema that imports both, the W3C's `xml.xsd` resolved to its local copy, and Archi's tolerance of an element of an unknown namespace in a strict wildcard; the answer names each problem and its line.
- **The XSDs** (`src/generated/exchange-xsd.ts`) are copied unchanged from Archi's plug-in by `scripts/generate-exchange-xsd.mjs` (`pnpm generate:exchange-xsd`, part of `pnpm generate:check`).
- **`THIRD_PARTY_NOTICES.md`:** the ported files, the copied XSDs with the licence they come with, and the translated tests.
- **Documentation:** `docs/testing.md` (the tests of the package and its budgets), `docs/development-agreements.md` §9 (the budgets).

## Archi sources

`org.opengroup.archimate.xmlexchange`: `XMLModelExporter`, `XMLModelImporter`, `XMLTypeMapper`, `XMLValidator`, `XMLExchangeUtils`, `IXMLExchangeGlobals`, `wizard/ExportToXMLPageMetadata` (the Dublin Core terms), and the XSDs of `xsd/`; `com.archimatetool.editor`: `model/DiagramModelUtils` (`getAbsoluteBounds`, `getRelativeBounds`, `getAbsoluteBendpointPositions`, `createBendPointFromAbsolutePosition`, `hasDiagramModelArchimateConnection`), `diagram/ArchimateDiagramModelFactory`, and `ui/ColorFactory`; `com.archimatetool.model`: `impl/DiagramModelArchimateConnection` and `impl/DiagramModelConnection` (`connect`, `reconnect`); `com.archimatetool.jdom`: `JDOMUtils.write2XMLFile`, whose output (JDOM 2.0.6, `Format.getPrettyFormat()`) is rebuilt from its behaviour.

## Deviations from Archi

- **A package of its own,** where the refinement put the formats in `archimate-io`: the exchange format needs the notation's default colours and geometry, and `notation`'s tests already depend on `archimate-io`.
- **The default font** of an object without one is Archi's default view font on Windows (Segoe UI 9), where Archi writes its platform's; an option names another.
- **Defaults are stored as nothing on import:** a fill, line, or font colour, an opacity, or a font equal to Archi's inbuilt default is not stored, where Archi stores the value that the file states; both look the same, and a model exported and imported again exports the same.
- **A relationship type among the elements, or an element type among the relationships,** is refused with the message of an unknown type, where Archi fails with a ClassCastException; a number that is not one is refused with a message, where Archi fails with a NumberFormatException; text characters that XML does not allow are left out, where JDOM refuses the text.
- **No option to copy the XSD files** next to the export: a browser downloads one file.

## Tests

- **Archi's tests, translated** (`test/archi-tests.test.ts`): `XMLExchangeUtilsTests.testGetNegativeOffsetForDiagram`, `XMLModelExporterTests.testExportModel` (Archisurance with Archi's metadata validates; its check of the copied XSD files is left out), and the four tests of `XMLModelImporterTests` with `Sample1.xml` and `bendpoint.test.xml` from the submodule.
- **WebArchi's tests:** the form of an export of a small model with something of every kind (`test/fixtures/small-model.xml`, checked line by line against `XMLModelExporter`), CRLF, the options, the order of the metadata, the ID prefix, escaping, sketch views and references, groups, bendpoints and the negative offset (`test/export.test.ts`); the import of all of that, languages, organizations, attachments, `connect`, dropped lines, groups and references, Archi's messages, and the DOCTYPE (`test/import.test.ts`); validation (`test/validate.test.ts`); the round trips of Archisurance and the kitchen sink keep every relationship, ArchiMate view, and element object with its ID, pass the model checker, and change nothing on a second round trip.
- **Performance** (`test/large-model.performance.ts`, in `pnpm test:performance`): the large model writes in 1.0 s (budget 3 s), validates in 3.5 s (10 s), and reads in 2.2 s (5 s).

## Validation

- `pnpm check`: passed, 2065 tests in 171 files and the 10 performance tests (generators, typecheck, lint, formatting, architecture rules, tests, and budgets).
- **Smoke tests:** not affected; nothing of the app-api or the web changes.
- **Preview:** no update needed; nothing that runs in a stack changes.
- **HealthyData:** no stack tests in this workset; `main` `a7c0f3a` as at the close of iteration 16.

## Known limitations and follow-up

- The comparison with the output of Archi 5.5's command line waits for the reference exports of the user (workset 13).
- The routes (workset 3) and the GUI (workset 4) follow.
