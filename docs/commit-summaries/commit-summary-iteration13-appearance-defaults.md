# Commit summary: iteration 13, the model's appearance defaults

## Scope

Workset 10 of iteration 13 (formatting and presentation). The model's appearance defaults, edited in the model's properties and given to every new object and connection as Archi's factory gives them its preferences. It follows the GUI slice protocol (development agreements §11):

- **Screen intent:** a modeller chooses the default colours and figures of a model once, and every object and connection that is then made in its views takes them. Archi's reference: the preference pages `ColoursPreferencePage` and `DiagramFiguresPreferencePage`, with `ArchimateDiagramModelFactory`, `AddDiagramModelReferenceCommand`, `ColorFactory.setDefaultColors`, and the UI providers' `getDefaultSize` and `getDefaultTextAlignment`.
- **Information architecture:** the model's properties have two tabs after ARM: **Colours**, "Default colours for objects:" with Archi's groups (Strategy elements to Implementation & Migration elements, Other elements with the junction, Diagram objects with Note, Group, and Legend), the element and connection line colours, each with its colour and marked * when the model sets it, Edit... (or a double click) and Reset, and "Derive element line colours from fill colours (default for new objects)"; and **Figures**, "Select the default figures to use when creating new elements.", with the two figures of every element class that has two, the default one outlined.
- **Contract matrix:** each change is one `setAppearanceDefaults` of the model (workset 3), labelled "Appearance Defaults"; the new objects and connections carry their formats in the existing `addComponents`. No contract changes.

## Main changes

- **`packages/core/src/appearance-defaults.ts`:**
  - `providerFormats`: what the UI providers give a new component whatever the model's defaults: a note, a legend, a group, and a grouping are aligned to the left (`NoteUIProvider`, `GroupUIProvider`, `GroupingUIProvider`); elements and connections take the stored defaults;
  - `newComponent`: a new component with its provider's formats and then the model's (`newComponentFormats` of workset 2), written as the model stores them.
- **The paths that make components in the web app**, each with the model's appearance defaults as the view editor reads them with the model:
  - the palette (`ViewEditor.tsx`): a new element's object with its figure, colours, and the default size of that figure (a function or a principle as its own figure is a square of 55, as `AbstractArchimateElementUIProvider.getDefaultSize` gives it), a note, a group, and a legend with their left alignment and colours;
  - a connection drawn with a relationship tool or the plain connection (`drawConnection.ts`), with the connection line colour;
  - the Magic Connector's new element and its connection (`magicConnector.ts`), with the size of the element's figure;
  - a drop from the model tree (`treeDrop.ts`): the objects of the elements, with the size of their figures, the view references, and the connections that the drop adds.
- **`properties/AppearanceDefaultsTabs.tsx`** (new): the Colours and Figures tabs. Archi's own colour of an item is its inbuilt one (a legend's is a note's); choosing it, or Reset, stores nothing. The browser's colour picker takes the place of SWT's colour dialog. The previews of the Figures tab are those of the Figure tab (workset 7), now made once per page (`figurePreview`).
- **i18n:** the texts of both preference pages and the label of the edit.
- **Tests:**
  - `packages/core/test/appearance-defaults.test.ts`: the providers' formats of every kind (Archi's `ArchimateDiagramModelFactoryTests` for notes and groups), and a new component with both, or as it is under Archi's defaults;
  - `apps/web/test/appearanceDefaults.test.tsx` (5 cases): the tabs after ARM, the groups and items of Colours, a colour chosen with Edit..., marked, reset, and Archi's own colour stored as nothing, the line colours and the derived line colours, and a default figure chosen and chosen back;
  - `apps/web/test/views.test.tsx`: a new Business Function of the palette with the model's figure, colour, and square size, and a new note aligned to the left;
  - `apps/web/test/treeDrop.test.ts`, `drawConnection.test.ts`, `magicConnector.test.ts`: the model's figure, colours, and line colours on the components of a drop, a drawn connection, and the Magic Connector; nothing under Archi's defaults;
  - `tests/gui/specs/formatting.spec.ts`: a flow that chooses Business Function's colour in the Colours tab and its figure in the Figures tab, makes a Business Function from the palette, checks its stored colour, figure, and size, and checks the export with Archi's checker.

## Archi source files

`com.archimatetool.editor/src/com/archimatetool/editor/`: `preferences/ColoursPreferencePage.java`, `preferences/DiagramFiguresPreferencePage.java`, their `messages.properties`, `diagram/ArchimateDiagramModelFactory.java`, `diagram/commands/AddDiagramModelReferenceCommand.java`, `diagram/commands/CreateNestedArchimateConnectionsWithDialogCommand.java` (its connections take no defaults), `diagram/policies/ArchimateDNDEditPolicy.java`, `ui/ColorFactory.java`, `ui/factory/elements/AbstractArchimateElementUIProvider.java` (`getDefaultSize` by figure), `ui/factory/diagram/NoteUIProvider.java`, `ui/factory/diagram/GroupUIProvider.java`, and `ui/factory/elements/GroupingUIProvider.java`. `THIRD_PARTY_NOTICES.md` names them.

## Deviations from Archi

- **The defaults are the model's,** stored as its features (refinement of iteration 13), not the preferences of a workspace; a change is an edit of the model with Undo, where Archi's preferences apply on OK.
- **New components always get the model's colours as explicit values,** as Archi does with "Save the default colours for elements in the model file"; the option is not offered. A class without a colour of the model keeps Archi's inbuilt colour, stored as nothing.
- **Not here:** the folder and theme colours and the colour schemes to import and export, which are preferences of Archi's application, not of a model; the tree's Expand All and Collapse All (each group opens on its own).

## Archi's behaviour kept

- **The connections that ARM adds take no defaults:** Archi's `CreateNestedArchimateConnectionsWithDialogCommand` makes them without the factory. The plan named ARM among the paths; it keeps Archi's behaviour.

## Bugs fixed

- **A new note and a new grouping were centred** where Archi's factory aligns them to the left (found in workset 9). Every path that makes them now applies `providerFormats`; a new group already had it.

## Validation

- **`pnpm check`:** passed in full: the generators, typecheck, lint, format, dependency rules, `pnpm test` (1679 tests in 140 files), and `pnpm test:performance` (6 tests).
- **GUI:** on the smoke stack rebuilt with this workset, `formatting.spec.ts` passed (9 flows, the new one included), and so did the specs whose flows make objects and connections: `diagram-editing.spec.ts`, `arm.spec.ts`, `connections.spec.ts`, and `views.spec.ts` (31 flows).
- **Smoke tests:** not affected and not run: this workset changes `core` and the web app only; the app-api, its contracts, and the smoke steps are unchanged.
- **Preview of workset 9:** rolled out after its commit with `pnpm stack:preview:update`, its data kept, HealthyData `a7c0f3a` (not in that commit's summary, which was written before).
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- The default font, gradient, size, and text alignment and position of new objects, and the word wrap, wait for a preferences dialog (backlog), as the refinement decided.
