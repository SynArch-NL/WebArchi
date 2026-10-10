# Commit summary: iteration 8, label expressions in views

## Scope

Workset 11 of iteration 8, part 1, on the branch `iteration08`. The components of a view show the text of their label expressions, as Archi renders them:

- Archi's grammar of label expressions is ported to `core`, with Archi's tests;
- the app-api renders the label of every component with an expression in the view read model;
- the views draw those labels.

Part 2 follows in its own commit: the expressions of folders, which give the labels of concepts and views in the model tree.

## Archi sources

- **`com.archimatetool.editor/…/ui/textrender/`:**
  - `TextRenderer`: `render`, `renderWithExpression`, the expression feature, the expression of the nearest folder (`getFormatExpressionFromAncestorFolder`), the supported objects, the escapes, the repetition until the text stays the same, and the recursion and error texts;
  - `AbstractTextRenderer` (`getActualObject`, `getObjectFromPrefix`) and `ITextRenderer` (the prefixes);
  - the renderers `NameRenderer`, `DocumentationRenderer`, `TypeRenderer`, `SpecializationRenderer`, `PropertiesRenderer`, `TextContentRenderer`, `RelationshipRenderer`, `ViewpointRenderer`, `IfRenderer`, and `WordWrapRenderer`.
- **Their tests** in `archi-master/tests/com.archimatetool.editor.tests/…/ui/textrender/` are ported to `packages/core/test/label-expressions.test.ts`, on the same two models as `TextRendererTests`.
- **Where Archi shows the text:**
  - `AbstractTextControlContainerFigure.setText`: the text instead of the name;
  - `NoteFigure.setText`: instead of the content;
  - `AbstractDiagramConnectionFigure.setText`: instead of the name, and only when the name shows.
- **`com.archimatetool.markdown/…/MarkdownConverter.toText`:** `${documentation}` shows documentation in Markdown as text.
  - It is written with commonmark-java's `TextContentRenderer` (BSD-2-Clause, version 0.30.0 as Archi bundles it), which is ported onto markdown-it.
  - A link shows its destination and HTML shows nothing, Archi's own rules.
- **The default names of diagram components** (`Note`, `Group`, `Connection`, `Image`, `View Reference`, `Actor`, `Sticky`) for `${type}`: the messages of their UI providers in `ui/factory/diagram/` and `ui/factory/sketch/`, now generated with those of folders and views.

## Main changes

### Core

- **`packages/core/src/label-expressions.ts`** (new):
  - `renderLabel` and `renderLabelExpression`: the port of `TextRenderer`;
  - `labelExpressionOf`, `ancestorFolderExpression`, and `supportsLabelExpression`;
  - `wordWrap` and `isJavaBlank`;
  - `LabelContext`: what the expressions reach (objects by ID, containers, the relationships of a concept, the model), with `labelContext` for a whole model in memory;
  - `LabelOptions.documentationText`: the conversion of Markdown is the caller's, so that core needs no Markdown parser.
- **`scripts/lib/archi-metamodel.mjs`:** the default names of the diagram components, by the UI provider that names each. `TOOL_DEFAULT_NAMES` in `packages/core/src/generated/metamodel.ts` is regenerated.

### App-api

- **`models/markdown-text.ts`** (new): `markdownText`, documentation as text, as Archi converts it.
- **`models/reader.ts`:** the view read model has `labels`, the rendered text by component ID.
  - A view without label expressions costs no further HealthyData call.
  - Otherwise the reader reads what its expressions name, and what the property values that they show name in turn:
    - the properties of the concepts;
    - the model and its properties;
    - the folders of the concepts and of the view, with their properties;
    - the relationships of the concepts, with their other ends and their properties.
  - It renders the labels with the context of what it read.
- **`models/read-contract.ts`:** `ViewContent.labels`.
- **The OpenAPI contract and the client:** regenerated.
- **ADR-0011:** the labels of a view, their calls, and their query plan.
- **Dependencies:** `markdown-it` and `markdown-it-ins` in the app-api, the versions that the web app uses, with the type declaration of `markdown-it-ins`.

### Notation and web

- **`packages/notation/src/scene.ts`:** `SceneResources.labels`. The rendered label replaces the name of an object, a group, or a reference, and the content of a note. It replaces the name of a connection only when the name shows.
- **`apps/web/src/workbench/views/ViewEditor.tsx`:** passes the labels of the view to the scene.

### Tests

- **`packages/core/test/label-expressions.test.ts`** (new): Archi's tests of `TextRenderer`, `AbstractTextRenderer`, and every renderer. Added:
  - the escapes;
  - the error text for a missing concept;
  - Java's blanks against a non-breaking space;
  - Archi's word wrap edge case.
- **`apps/app-api/test/markdown-text.test.ts`** (new): 30 cases of Markdown against the text that commonmark-java 0.30 makes of them with Archi's settings:
  - **`fixtures/markdown-text/`** holds the cases, the recorded texts, the Java program that recorded them with the jars of `archi-master`, and a README;
  - **the first case** is that of Archi's own test of documentation with Markdown.
- **`apps/app-api/test/reader.test.ts`:**
  - the labels of every view of the kitchen sink against the oracle: core's renderers on the whole model in memory;
  - a model whose expressions reach everything:
    - the model, its purpose in Markdown, and its properties;
    - a property key from another expression;
    - the folders of a concept and a view with their properties;
    - a parent group;
    - `$connection:source` through a plain connection;
    - relationships that the view does not show;
    - a specialization and the viewpoint;
    - an empty expression and a junction.
- **`packages/notation/test/scene.test.ts`:** rendered labels replace names and content, and a hidden connection name stays hidden.
- **`scripts/lib/archi-metamodel.test.mjs`:** the default names of the diagram components.
- **`tests/integration/read-smoke.mjs`:**
  - the labels of every view of both models, against core's renderers on the file's model;
  - the call bound of a view with label expressions is 8 higher.
- **The web fixtures** (`apps/web/test/fixtures/archisurance.ts`) are recorded again: every view gets `labels`, empty for Archisurance.

## Comparison with Archi

- **The three label expressions of the kitchen sink's views,** enlarged beside Archi's images, render the same texts:
  - the name, the type, and a property on three lines;
  - the name and the specialization;
  - the name and type of a connection.
- **The Appearance view** went from 6.27% of the drawing differing to 6.20%; its two labels sit on the same pixels as Archi's.
- **The Connection appearance view** went from 9.16% to 9.47%.
  - Its connection label is now Archi's longer text, "Shown name (Assignment relation)", in the same place.
  - Archi draws its Arial 9 italic about 6 pixels wider than the browser over those 32 characters, the known difference of text metrics (`docs/measurements/iteration08-archi-images.md`).
- **The median** over all views stays 3.63%.

## Deviations from Archi

- **Archi's test of documentation with Markdown** expects the lines that continue a list item without indentation. commonmark-java 0.30, which Archi ships, indents them, as a run of the library shows. WebArchi follows the library, which is what Archi shows.
- **markdown-it parses two things otherwise than commonmark-java,** as the web app's rendering of documentation already does:
  - a single tilde is not strikethrough;
  - an address that starts with "www." without a scheme is not a link, so its text stays as it is, where Archi writes `http://www…`.
- **Relationships for a connection prefix:** where several relationships of a concept match a prefix such as `$serving:target`, Archi takes the first in model order. The app-api does not know that order and takes the first by ID.

## Validation

- **`pnpm check`:** passed with 999 tests:
  - the generate check;
  - typecheck, lint, and format;
  - dependency rules;
  - tests and performance.
- **`pnpm compare:archi`:** 32 views against the smoke stack, rebuilt with this code, with HealthyData at `main` `a896b3c`.
- **Integration smoke:** 45/45 steps on the smoke stack, rebuilt with this code, including the labels of every view of both models.
- **GUI tests:** 21/21 passed on that stack.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- **Folders' label expressions** in the model tree follow in part 2 of this workset.
- **What a property value names** is read for one more round: a value that shows a value that names yet another part of the model, which the expressions do not name, renders that part empty.
- **Label expressions are not editable yet;** that comes with the editing iterations, which can render in the browser with the same code.
