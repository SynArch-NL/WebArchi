# Commit summary: iteration 3, the kitchen sink model

## Scope

Workset 10 of iteration 3: the kitchen sink model of decision R. WebArchi writes it as `.archimate`; the user then opened, checked, and saved it in Archi 5.5 desktop, and the saved file is now the frozen fixture. Building the model surfaced a behaviour of Archi that the parser and serialiser did not follow yet: the name of an ArchiMate diagram object or connection is not stored.

## The model

`packages/archimate-io/test/fixtures/kitchen-sink/kitchen-sink.ts` builds the model with fixed, readable IDs. Its images are PNG files made in the builder, so the fixture needs no image files. It holds:

- **Concepts:**
  - every element type, with a property and documentation that holds escaping characters, non-ASCII characters, an empty line, and an indented line;
  - every relationship type, including the four access types, influence with strength, and directed and undirected associations;
  - an and-junction with triggering and an or-junction with flow;
  - relationships to relationships: a grouping that aggregates an assignment, and an association from a business object to a flow;
  - four specializations, two with an image, one of them for a relationship.
- **Folders:** a user folder in Business, Relations, and Views, with documentation and a property.
- **Views:**
  - nine element views with both figures of every element (the junction has one);
  - **Relationships:** every relationship, nesting, bendpoints, and connections to connections;
  - **Appearance:**
    - fill, line, and font, alignment and text position, opacity, and gradient;
    - the line styles, icon visibility and colour, and label expressions;
    - a specialization image in the middle and as fill, and a custom image;
    - tabbed and rectangle groups, three note borders, and a legend;
    - a view reference and an image object;
  - **Connection appearance:** line width, colour, and font, the text positions, `textRelativePosition`, `nameVisible`, a label expression, and `lineAlpha`;
  - **Manhattan routing**, with a viewpoint;
  - **Viewpoint: Application Cooperation**;
  - a **sketch view** with actors, nested stickies, a group, and connections with arrows and a bendpoint.
- **Model:** a purpose, properties (one with an empty value), a feature, and metadata.

`write-kitchen-sink.ts` writes `kitchen-sink.archimate`; the README in the folder describes the files.

## Checks before and by the user

- WebArchi:
  - the model passes the model checker;
  - every relationship is valid under Archi's relationship rules, junctions included;
  - the round trip gives an equal model.
- The Archi 5.5 command line (as in workset 8) saved the written file byte for byte the same, `model.xml` and images.
- The user opened it in Archi 5.5 desktop without any message and checked every view against a checklist; everything looked right. The empty line in the note text is part of the test text. The user saved it with File > Save As as `kitchen-sink.saved.archimate`. It is identical to what WebArchi wrote, apart from CRLF line ends, and its images are the same bytes.

## Main changes

- **Delegated names:** the name of an ArchiMate diagram object or connection is the name of its element or relationship (`getName` and `setName` in Archi's `DiagramModelArchimateObject` and `DiagramModelArchimateConnection`). On load, `setName` runs before the reference is resolved, so Archi drops the value; it never writes it. WebArchi now does the same:
  - `DELEGATED_FEATURES` and `isDelegatedFeature` in `packages/core/src/model.ts`;
  - the parser ignores such a name without a warning;
  - `xmlFeatureOrder`, and so the serialiser, leaves it out;
  - `compareModels` does not compare it;
  - the model generator does not set it.
- **Fixtures and tests:** the builder, the written file, and the saved file in `packages/archimate-io/test/fixtures/kitchen-sink/`. `test/kitchen-sink.test.ts` (9 tests) checks:
  - the model checker, the rules, and the coverage of elements, figures, relationships, views, diagram object classes, and features;
  - the round trip;
  - that the saved file is what WebArchi writes, that it opens as the built model, and that the committed written file is still what the builder makes;
  - delegated names.

  A parser test covers delegated names in a file.
- **Documentation:** `THIRD_PARTY_NOTICES.md` (delegated names), `docs/testing.md` (the kitchen sink fixture), `docs/todo.md`.

## Affected Archi sources

- Ported: the delegated `getName` and `setName` of `com.archimatetool.model/src/com/archimatetool/model/impl/DiagramModelArchimateObject.java` and `DiagramModelArchimateConnection.java`.
- Used as reference for the model: the feature names of the model interfaces (`IDiagramModelObject`, `IDiagramModelArchimateObject`, `IDiagramModelConnection`, `IDiagramModelNote`), the legend options of `LegendOptions`, the label expressions of `ui/textrender/`, and `hasAlternateFigure` of the element UI providers.

## Validation

- `pnpm check` (generator check, typecheck, lint, format, depcruise, 428 unit tests) with its own exit code: passed.
- The Archi 5.5 command line and Archi 5.5 desktop (by the user), as described above.
- **Smoke tests:** not affected. No app uses `archimate-io` yet, and core only gains the delegated features and their use in `compareModels`. No stack test was run; HealthyData was not involved (the script-managed clone is at `e4bbfa1`, `origin/main`). **Preview:** no update needed.

## Limitations and follow-up

- The kitchen sink has no canvas view; canvas models are rejected until iteration 19.
- The large generated model and the import performance budget follow in workset 11.
