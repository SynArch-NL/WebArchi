# Analysis of the Archi codebase

Status: drawn up in iteration 1 (2026-10-06).

Source: the submodule `archi-master/` at upstream commit `2e3c423` (Archi 5.12.1, model version `5.0.0`, ArchiMate 3.2).

This document describes what Archi does and how, and assesses per part how WebArchi adopts it. The [development plan](development-plan.md) builds on it. Source references are relative to `archi-master/`.

## 0. Reading guide: adoption strategies

Every part gets one of these strategies. The choice is justified per case: Archi's code is a source of knowledge, not a template to follow blindly.

| Strategy | Meaning |
| --- | --- |
| **Generate** | Data from Archi source files (ecore, XML, HTML) is converted into WebArchi assets by a generator. Nothing is retyped by hand. |
| **Port** | The algorithm is translated to TypeScript in substance, with Archi's tests as test cases. Only for pure, well-delimited logic. |
| **Rebuild** | Archi's behaviour is the specification; the implementation is our own and fits a web architecture. |
| **Improve** | We deliberately depart from Archi, because a web environment or central storage allows a better solution. The reason is recorded. |
| **Defer** | Valuable, but after the core functionality. |
| **Drop** | Belongs to the desktop or Eclipse environment, or has no function in WebArchi. |

## 1. Size and structure

Archi consists of 23 Eclipse plug-ins with about 155,000 lines of Java (non-blank lines), plus 17 test plug-ins.

| Plug-in | Lines | Role in Archi | Strategy |
| --- | ---: | --- | --- |
| `com.archimatetool.model` | 47,057 | EMF model of ArchiMate, relationship rules, viewpoints, IDs, XMI persistence. About 7,000 lines are generated EMF helper classes (`ArchimateSwitch`, `ArchimateAdapterFactory`); most of the rest is generated getters/setters (`impl/`). | Generate + Port (see §3–§4) |
| `com.archimatetool.editor` | 75,347 | Workbench, model tree, properties, diagram editor (GEF), figures, commands, preferences, import/export infrastructure | Rebuild, with Port for core algorithms |
| `com.archimatetool.canvas` | 8,928 | Canvas editor (blocks, stickies, images) with its own EMF model | Defer |
| `org.opengroup.archimate.xmlexchange` | 3,207 | Import/export of the Open Group Exchange Format 3.1, with XSD validation | Port/Rebuild |
| `com.archimatetool.templates` | 3,251 | Creating models from and saving them as templates (`.architemplate`) | Rebuild |
| `com.archimatetool.export.svg` | 2,403 | Exporting views as SVG/PDF (Apache Batik/FOP) | Improve (the web renderer is SVG itself) |
| `com.archimatetool.jasperreports` | 2,053 | Reports through JasperReports | Drop |
| `com.archimatetool.hammer` | 1,989 | Validator with 8 checks | Port |
| `com.archimatetool.modelimporter` | 1,972 | Importing another model into an existing model (merge/update) | Port (later) |
| `com.archimatetool.zest` | 1,796 | Visualiser: relationship graph around an element | Improve |
| `com.archimatetool.csv` | 1,726 | CSV import/export | Port |
| `com.archimatetool.reports` | 703 | Static HTML report (StringTemplate) with view images | Improve |
| `com.archimatetool.help` | 682 (+ HTML) | Eclipse help, cheat sheets, 110 hint pages per concept | Generate (hints), Drop (Eclipse help) |
| `com.archimatetool.commandline` (+ 5 providers) | ±1,500 | Headless use: CSV, exchange, HTML report, model import | Drop in WebArchi; useful as a test oracle (§8) |
| `com.archimatetool.editor.browser` | 453 | Internal browser editor | Drop |
| `com.archimatetool.widgets`, `jdom`, `markdown` | ±675 | Helper libraries (including Markdown rendering of documentation) | Rebuild (Markdown), Drop (rest) |
| `com.archimatetool.editor.themes` | (CSS) | Light and dark Eclipse themes | Improve (CSS tokens) |

## 2. Archi's architecture and its translation to WebArchi

| Archi mechanism | How it works in Archi | WebArchi | Rationale |
| --- | --- | --- | --- |
| Eclipse RCP workbench | Perspectives, views, and editors (SWT) | Two shells in one web app (ADR-0020): the classic shell with dockable panels, and the touch shell with the view on the whole screen, sheets, and menus | Web platform. Archi's panel layout (model tree, editor, properties, outline, palette) remains the reference design of the classic shell. The touch shell takes Archi's functions, not its layout (the user, 2026-11-24); both shells share the open model, its edits, and the drawing of a view (touch-shell-plan §2.7, §2.8). |
| EMF model | Generated classes with containment, opposite references, and change notifications (adapters) | Typed, immutable TS objects in `packages/core`; persistence as RDF in OneDB | EMF does not exist in the browser. Containment and opposites (for example `sourceRelationships`) become derived indexes in the client store. |
| XMI resource (`.archimate`) | The working format; the model is a single file in memory | Import and export format only (`packages/archimate-io`) | The central storage is OneDB. The file remains fully supported for exchange with Archi (round-trip requirement). |
| GEF EditParts, EditPolicies, Requests, Tools | Model-view-controller per diagram object; policies decide which interactions are allowed | Own diagram engine (spike, decision C, see the ADR index) with the same concepts in simplified form: tools → interaction controller, policies → pure validation functions from `core`, requests → commands | The concepts are useful; the class hierarchy is tightly bound to GEF and is not adopted. |
| draw2d figures and layers | Imperative drawing on a `Graphics` context | Declarative SVG; the geometry per figure ported as a pure function (`packages/notation`) | The same shapes, but testable without a browser and also usable for SVG/PNG export. |
| `CommandStack` per model, dirty state, Save | Changes are first held in memory; Save writes the file | Client command stack. Every command is one app-api operation, recorded immediately (atomically) in OneDB; undo is an inverse operation. | Central storage and multiple users. "Save" disappears; "Save As" becomes "export". |
| Eclipse preference store | 15 preference pages: 12 in the editor plus Canvas, Validator, and Jasper (§6.4) | User settings; model-wide defaults separately | Preferences that affect model content (default figures, ARM) must be predictable for all users of a model. |
| Tabbed properties | 46 property sections in 8 tabs | Properties panel with the same tab layout | Familiar to Archi users. |
| Extension points, p2, dropins | 7 own extension points; installing plug-ins | No plug-in mechanism in the first phases | A web extension API (for example scripts in the style of jArchi) is a separate design question later. |
| Headless command line | CSV, exchange, HTML report, and import without UI | App-api operations; Archi CLI as a test oracle | See §8. |

## 3. Domain model

### 3.1 Concepts

- **61 element types**, grouped by layer:
  - Strategy 4: Resource, Capability, Value Stream, Course of Action;
  - Business 13;
  - Application 9;
  - Technology 13;
  - Physical 4;
  - Motivation 10;
  - Implementation & Migration 5;
  - Other: Location, Grouping, and Junction as a connector.

  The order per layer is in `ArchimateModelUtils.get*Classes()` and determines the palette and the menus.
- **11 relationship types:** Composition, Aggregation, Assignment, Realization, Serving, Access, Influence, Triggering, Flow, Specialization, Association.
- **Relationships are full concepts.** They have an ID, name, documentation, properties, and specializations, and can themselves be the source or target of a relationship. In the rules, a relationship as a concept is called `Relationship`.
- **Type-specific attributes:**
  - Access: `accessType` with 0 = write (default), 1 = read, 2 = access (unspecified), 3 = read/write;
  - Association: `directed`;
  - Influence: `strength` (free text);
  - Junction: `type`, and or or.

### 3.2 Model structure

| Class | Contents |
| --- | --- |
| `ArchimateModel` | `name`, `purpose`, `version` (model version, currently `5.0.0`), `metadata` (key/value), `profiles` (specializations), `folders` |
| `Folder` | `type`, `elements` (concepts, views, subfolders), `documentation`, `properties`. Fixed top-level folders per `FolderType`: strategy, business, application, technology, motivation, implementation_migration, other, relations, diagrams. Subfolders are free. |
| Concept (element/relationship) | `id`, `name`, `documentation`, `properties`, `features`, `profiles` |
| `Property` | `key`, `value`. Ordered; the same key may occur several times. |
| `Feature` | Internal name/value pairs for extensions without schema changes (§3.4) |
| `Profile` (specialization) | `name`, `conceptType`, `specialization`, `imagePath` |

### 3.3 Diagrams

| Class | Main attributes |
| --- | --- |
| `ArchimateDiagramModel` (view) | `viewpoint`, `connectionRouterType` (manual or Manhattan), `children` |
| `SketchModel` | `background`, with stickies and actors |
| `DiagramModelArchimateObject` | `archimateElement` (ref), `type` (figure 0 = rectangle with icon, 1 = the element's own ArchiMate shape), `bounds`, `fillColor`, `alpha`, `lineColor`, `lineWidth`, `font`, `fontColor`, `textAlignment`, `textPosition`, `imagePath`, `imagePosition`, plus features |
| `DiagramModelGroup`, `DiagramModelNote`, `DiagramModelImage`, `DiagramModelReference` | Visual objects without an ArchiMate concept. A note with the feature `legend` is a **legend**. A reference points to another view. |
| `DiagramModelConnection` / `…ArchimateConnection` | `source`/`target` (object or connection), `bendpoints`, `textPosition`, `type` (bitmask: line style and arrows), `archimateRelationship` (ref) |
| `Bounds` | `x`, `y` (relative to the parent), `width`, `height`; `-1` means default size |
| `DiagramModelBendpoint` | `startX`, `startY` (relative to the centre of the source), `endX`, `endY` (relative to the centre of the target) |

Enumerations: `textPosition` 0/1/2 = top/centre/bottom; `textAlignment` 1/2/4 = left/centre/right. The `type` of a connection is a bitmask: 0 = solid, 2 = dashed, 4 = dotted, and for arrows 1/8 = filled target/source, 16/32 = hollow, 64/128 = line.

### 3.4 Features

Visual and extension settings are stored as `feature` pairs, not as schema attributes:

| Feature | Meaning |
| --- | --- |
| `labelExpression` | Label expression per diagram object (§4.5) |
| `nameVisible` | Show the name |
| `textRelativePosition` | Position of the label on a connection |
| `gradient` | Gradient in the fill |
| `iconColor` | Colour of the icon |
| `iconVisible` | Show the icon: if no image / always / never |
| `imageSource` | Image from the specialization or a custom image |
| `lineAlpha` | Transparency of the line (outline) |
| `lineStyle` | Line style |
| `deriveElementLineColor` | Derive the line colour from the fill colour (on by default) |
| `hideJunctionArrows` | Hide arrows at junctions |
| `legend` | Legend settings (sorting, colour scheme, rows per column) on a note |

**Consequence for WebArchi:** the RDF mapping must keep unknown features generically (name/value), so that a round trip of models from newer Archi versions loses nothing.

### 3.5 Defaults that determine the notation

- **Default size** of an element: 120 × 55, configurable in Archi's preferences.
- **Fill colour per layer:**

  | Layer | RGB |
  | --- | --- |
  | Business | 255,255,181 |
  | Application | 181,255,255 |
  | Technology and Physical | 201,231,183 |
  | Motivation | 204,204,255 |
  | Strategy | 245,222,170 |
  | Implementation & Migration | 255,224,224 |

- **Other default colours:**
  - Group: 210,215,215;
  - view reference: 220,235,235;
  - other: white;
  - line: 92,92,92.

Source: `ui/factory/elements/AbstractArchimateElementUIProvider.java`, `ui/factory/AbstractGraphicalObjectUIProvider.java`, `preferences/PreferenceInitializer.java`.

## 4. Core algorithms

### 4.1 Relationship rules: Generate + Port

- **Source:** `com.archimatetool.model/model/relationships.xml` (ArchiMate 3.2), `relationships-keys.xml`, and `util/RelationshipsMatrix.java`. The file contains 62 source concepts (61 element types plus `Relationship`), 3,844 source/target combinations, and in total 11,569 allowed (source, target, relationship type) combinations.
- **Matrix:** per source and target concept there is a string of key letters (for example `fiortv`). The letters are: a = access, c = composition, f = flow, g = aggregation, i = assignment, n = influence, o = association, r = realization, s = specialization, t = triggering, v = serving. A lowercase letter means "derived". Uppercase letters are intended for "direct", but are not yet in the file; the code has TODOs for them.
- **Relationships as source or target:** all relationship types are merged in the matrix into the pseudo-concept `Relationship`.
- **Procedural rules** (`ArchimateModelUtils.isValidRelationship` and `isValidRelationshipStart`):
  - Two concepts may not get a relationship if one is already a relationship of the other (`hasDirectRelationship`).
  - **Junctions:**
    - all relationships of a junction must be of the same type;
    - for every relationship that runs through the junction, the combination of the final source and target must itself be valid;
    - exception: Grouping and Location may always have aggregation or composition to a junction (ArchiMate 3, Appendix B).
- **WebArchi:**
  - the generator converts the matrix into data: TTL for OneDB and a generated TS table for `core`;
  - the junction logic is ported as a pure function;
  - Archi's tests `RelationshipsMatrixTests` and `ArchimateModelUtilsTests` provide the test cases.
  - The app-api enforces the rules; the client uses the same function for immediate feedback, for example in the palette and the magic connector.

### 4.2 Viewpoints: Generate + Port

- **Source:** `model/viewpoints.xml` (25 viewpoints) and `viewpoints/ViewpointManager.java` / `Viewpoint.java`.
- **Collections:** a viewpoint lists concepts or collections such as `$BusinessElements$` and `$StructuralRelationships$`. Junction and Grouping are always allowed. An empty element list means "all elements"; the same applies to relationships.
- **Connections:** a connection is allowed if the relationship type is allowed and both source and target are allowed (recursively).
- **Use in the UI:** objects that are not allowed are dimmed ("ghosted") in the view. The palette and model tree filter on it.
- **Multilingual names:** viewpoint names are multilingual (`xml:lang`). OneDB has no language tags; translations therefore belong in i18n files, not in the data.

### 4.3 Geometry: bounds and bendpoints: Port

- **Source:** `editor/model/DiagramModelUtils.java` (MIT).
- **Bounds:** relative to the parent object. Absolute = the sum of the parent offsets; relative = the reverse calculation.
- **Bendpoints (`RelativeBendpoint` semantics):** bendpoint *i* (1-based) of *n* gets weight `w = i / (n + 1)`. The position is `(1 − w) · (sourceCentre + start) + w · (targetCentre + end)`. If the user moves the source or target, the bendpoints move along. This must be adopted exactly, including Archi's integer arithmetic, or imported views will look different:
  - bounds, `startX`/`startY`, and `endX`/`endY` are integers;
  - a centre is `x + width / 2` with Java **integer division**, which truncates towards zero (`DiagramModelUtils.getAbsoluteBendpointPositions`: `srcBounds.getX() + (srcBounds.getWidth() / 2)`; in TypeScript `x + Math.trunc(width / 2)`), so a width of 121 gives an offset of 60, not 60.5;
  - the weighted sum is computed in floating point and then **truncated towards zero** with `(int)` (`Math.trunc` in TypeScript), so −10.6 becomes −10, not −11 as `Math.floor` or `Math.round` would give;
  - the reverse (`createBendPointFromAbsolutePosition`) subtracts the same integer centre from the absolute position.

  In Archi, the on-screen position is computed by draw2d's `RelativeBendpoint` from the anchors' reference points (EPL-2.0, not in this repository). Whether that rounds identically to `DiagramModelUtils` is verified against Archi reference exports in iteration 6, not assumed.
- **`-1` as a size:** means default size, and is filled in on import through the compatibility rule `FixDefaultSizesHandler`.
- **Connection to connection:** the existing Archi code has TODOs here ("connections not yet supported"); the anchor lies at the middle of the connection. This is tested explicitly in the engine spike.

### 4.4 Nested objects and ARM: Port (rules) + Rebuild (dialog)

- **Hidden connections:** a connection is hidden if source and target are parent and child and the relationship type is in the configurable "hide" list (`DiagramModelUtils.shouldBeHiddenConnection`). This also works recursively for connections to connections.
- **ARM:** when a user drags an element into another element, `CreateNestedArchimateConnectionsWithDialogCommand` offers to create a relationship (type from the configurable list), or creates a missing connection for an existing relationship.
- **Preferences:** `USE_NESTED_CONNECTIONS`, `NEW_RELATIONS_TYPES`, and `HIDDEN_RELATIONS_TYPES`.
- **WebArchi:** the rules are ported to `core`; the dialog becomes our own UI flow. The ARM settings become model-wide settings, because they determine which relationships appear in the shared model.
- **An element that leaves another one** (decided by the user on 2026-12-27, issue [#604](https://github.com/SynArch-NL/WebArchi/issues/604)): a drag out of an element adds the connections that the view lacks between the two, for the relationships of the types that a nesting hides, in the same edit. Of the moves in a view, Archi adds missing connections only at one into an element (`ArchimateContainerLayoutPolicy`), so an element that a file nests without its hidden connection leaves its parent without a line there. The rules are those of ARM: none when the two have a connection of such a relationship in that direction already, and none when the settings use no implicit connections. The setting that offers new relationships at a move does not matter, as these exist already. Delete from View (keep children) adds none, as the parent leaves the view.

### 4.5 Label expressions: Port

- **Source:** `editor/ui/textrender/` (12 renderers, `TextRenderer.java`), with tests in `com.archimatetool.editor.tests`.
- **Placeholders:**
  - `${name}`, `${documentation}`/`${doc}`, `${type}`, `${specialization}`, `${content}`, `${viewpoint}`;
  - `${property:key}`, `${properties}`, `${propertiesvalues}`, `${properties:separator:key}`;
  - `${accessType}`, `${strength}`;
  - `${if:condition:text}` and `${nvl:…}`;
  - `${wordwrap:n:…}`.
- **Prefixes:** `$model`, `$view`, `$mfolder`, `$vfolder`, `$parent`, `$source`, `$target`, `$connection:source`/`:target`, and per relationship type (for example `$serving:target`).
- **WebArchi:** the grammar is ported as an isomorphic parser/evaluator in `core`, with Archi's renderer tests as test cases. The same label then appears in the browser, in SVG export, and after a round trip.

### 4.6 Copy and paste: Port the rules (exact behaviour), rebuild the actions

- **Source:** `diagram/actions/CopySnapshot.java` (776 lines; in its author's words "very horrible code").
- **Snapshot:** copying creates a snapshot, so that editing or deleting the original does not affect pasting.
- **New copies or references:** pasting creates new copies of the concepts if:
  - the target is a different model;
  - the original concept has been deleted;
  - the concept is already in the target view.

  In all other cases Archi pastes a reference to the same concept.
- **Paste Special:** depending on a preference, forces "by reference" (within the same model) or a clone.
- **Connections:** every connection between copied objects is taken along, selected or not, also one to a copied connection; a selected connection with an end outside the copy is left out.
- **Position:** based on the mouse position, or otherwise +10,+10 each time.
- **WebArchi:** pasting becomes one app-api operation (the snapshot plus the target view), so that pasting between models and users is transactional too. The app-api answers the snapshot as a read at the time of the copy and the web keeps it, so that no state outside the models is stored (refinement of iteration 14). The semantics above are the acceptance specification, with the deviations of the refinement of iteration 14: a pasted object takes the position it had when it was copied, and a concept that no longer exists is copied, also under Paste Special's "reference"; and Paste is not offered, and the app-api refuses it, when no top-level object of the copy can be pasted (issue #361). Two cases differ from Archi there: a view reference to the target view itself is left out, where Archi's `CopySnapshot.isValidPasteComponent` accepts a reference to any view of the target's model and so pastes it, because a view that refers to itself is refused by the app-api (`addComponents`, "would refer to its own view"); and a copy of view references to a view outside the target's model, with a connection between them, is not offered, where Archi's `canPasteToDiagram` offers it because a connection counts as a valid component, and then pastes nothing. The rules are ported to `core` (`copy-snapshot.ts`) with `CopySnapshotTests`.

### 4.7 Deleting: Rebuild

- **"Delete from model"** (tree or view) also deletes all relationships of the concept and all diagram objects that refer to it, across all views (`DeleteCommandHandler`).
- **"Delete from view"** only deletes the diagram object. **"Delete from view (keep children)"** deletes a container and keeps its children.
- **WebArchi:** the impact is first shown as a dry run (development agreements §7) and then executed as one transaction.

### 4.8 Generating a view: Improve

- **Source:** `tools/GenerateViewCommand.java`.
- **Archi:** the selected elements go in a column at x = 20, related elements in columns from x = 170, with fixed steps in y. Connections are added (optionally only to the selected elements), plus connections to connections. A viewpoint and a name are chosen in a dialog.
- **WebArchi:** the same selection and connection logic, but with automatic layout (for example ELK layered). The simple grid layout is a known weak point.

### 4.9 Integrity and compatibility: Port (on import)

- **`ModelChecker`:** checks on opening:
  - the folder structure;
  - that every object has an ID;
  - that relationship ends exist;
  - that diagram objects refer to existing concepts in the same model;
  - the consistency of connections.
- **Compatibility rules** convert older models:
  - `Archimate2To3Handler`: models from before Archi 4;
  - `Archimate32Handler`: model version 5.0.0;
  - `DefaultTextAlignmentHandler`: models older than 4.4.0;
  - `FixDefaultSizesHandler`: `-1` sizes;
  - `OutlineOpacityHandler`: 4.6.0.
- **WebArchi:** both become part of the `.archimate` import. What is stored in OneDB has always been migrated already; SHACL guards the structural integrity afterwards.

### 4.10 Identity: Port

New IDs are `id-` followed by a UUID without dashes (`util/UUIDFactory.java`). Older models contain short IDs (for example `650` in Archisurance). See development agreements §6 for the model scope in IRIs.

### 4.11 Validator (hammer): Port

Eight checks, each with tests:

- `InvalidRelationsChecker`
- `JunctionsChecker`
- `UnusedElementsChecker`
- `UnusedRelationsChecker`
- `EmptyViewsChecker`
- `NestedElementsChecker`
- `DuplicateElementChecker`
- `ViewpointChecker`

The results have three levels: Error, Warning, and Advice.

**WebArchi:** an app-api route that reports on the whole model, with the same checks and levels. The results are clickable to the tree and view.

### 4.12 Interaction tools: Rebuild

| Part | Archi source | Behaviour |
| --- | --- | --- |
| Magic connector | `diagram/tools/MagicConnectionCreationTool.java` (564 lines) | Draw a relationship from an element to an existing element or to empty space. A menu shows only valid relationship and element types. |
| Format painter | `diagram/tools/FormatPainterTool.java` | Copy formatting to other objects |
| Find/replace | `ui/findreplace/` | Find and replace in names, and in the text of notes in a view (tree and view) |
| Model tree search filter | `views/tree/search/` | Filter on name, documentation, property values, and specialization |
| Align, grid, and snap | `diagram/actions/*Grid*`, `SnapEditPartAdapter` | Grid, magnetic guides, alignment actions |
| Z-order, locking, default size, aspect ratio | `diagram/actions/` | Standard actions on diagram objects |
| Quick add | `NewElementHandler` | Quickly add a new element |

### 4.13 Figures and routing: Port (geometry) / Rebuild (rendering)

- **Size:** 104 figure classes (±11,500 lines).
- **Delegates:** figures use delegates (`RectangleFigureDelegate`, `RoundedRectangleFigureDelegate`, `EllipseFigureDelegate`, `ProcessFigureDelegate`, `ServiceFigureDelegate`, `CylinderFigureDelegate`, `ParallelogramFigureDelegate`, `BoxFigureDelegate`), plus icon drawings per element type.
- **Two variants per element type:** figure 0 (rectangle with a small icon) and figure 1 (the element's own shape).
- **Connections:** decorations per relationship type (arrowheads, diamond, circle, dashes) in `diagram/figures/connections/`.
- **Anchors:** `OrthogonalAnchor` and `LineConnectionAnchor` are Archi code (MIT), and can therefore be ported.
- **Licence boundary:** `ChopboxAnchor`, `EllipseAnchor`, `ManhattanConnectionRouter`, `FanRouter`, `BendpointConnectionRouter`, and `RelativeBendpoint` come from Eclipse draw2d. That library is licensed under **EPL-2.0** and is not in this repository. That code is not copied. The behaviour (Manhattan routing, chopbox intersection, the fan of straight connections between the same ends) is implemented by us and tested against reference exports and Archi's images. The bendpoint formula is already in Archi's own MIT code (§4.3).
- **Values that draw2d or GEF have too** (the owner, 2026-12-29, issue #312): a comment that names one of their classes beside a value says which of Archi's images shows the value, or that its source was not recorded.

## 5. File formats and exchange

| Format | Archi source | Characteristics | Strategy |
| --- | --- | --- | --- |
| `.archimate` (XMI) | `ArchimateResourceFactory`, `ArchiveManager` | See §5.1 and §5.2 | Port (`archimate-io`) |
| Open Group Exchange Format 3.1 | `org.opengroup.archimate.xmlexchange` (`XMLModelExporter`/`Importer`, `XMLTypeMapper`, XSDs) | `organizations` (folders), `propertyDefinitions`, `views` with nodes and connections in **absolute** coordinates, styles (RGBA, fonts), viewpoint names, `xml:lang`. Archi-specific formatting (label expressions, figure type) falls outside the format. | Port/Rebuild |
| CSV | `com.archimatetool.csv` | Three files: `elements.csv` (ID, Type, Name, Documentation, Specialization), `relations.csv` (+ Source, Target), `properties.csv` (ID, Key, Value). Options: delimiter, prefix, encoding, Excel compatibility. Import creates or updates by ID. | Port |
| Model import | `com.archimatetool.modelimporter` | Merge another model into the current one; options update, update-all, folder structure | Port (later) |
| Templates | `com.archimatetool.templates` | `.architemplate` = zip with `manifest.xml`, `model.archimate`, and thumbnails; new model from a template; save as template | Rebuild |
| HTML report | `com.archimatetool.reports` | StringTemplate generates a static site with a page per concept and per view, plus view images with image maps | Improve: the web app itself is the "report" (read-only access). A static export may follow later. |
| Images | `ImageExportProvider`, `export.svg` | PNG, JPEG, BMP, SVG, and PDF (through Batik/FOP); copy to the clipboard | Improve: SVG and PNG directly from the renderer, PDF later |
| Jasper | `com.archimatetool.jasperreports` | Report templates | Drop |

### 5.1 Structure of `.archimate`

- **Layout:** root `archimate:model` with `name`, `id`, and `version`. Concepts are `element` nodes with `xsi:type`, inside `folder` nodes. Views are also `element` nodes, with `child` nodes that can be nested.
- **Bounds:** a separate `bounds` element (`x`, `y`, `width`, `height`).
- **Connections:** a `sourceConnection` sits inside the source `child` and has `source`, `target`, and `archimateRelationship`. The target object carries a `targetConnections` attribute with a list of IDs.
- **Other parts:** `bendpoint`, `property` (`key`/`value`), `feature` (`name`/`value`), `documentation`, `purpose`, `content`, and `profile` as separate elements.

### 5.2 Archive format

A model with images is a zip with `model.xml` and the images under `images/`. `imagePath` refers to that path.

- **Image names** are not RFC 4122 UUIDs. `ArchiveManager.createArchiveImagePathname` uses an EMF id (`EcoreUtil.generateUUID()`: `_` followed by 22 characters, for example `_ad8YQI9BEfCZHKJivCqCyg`) and appends the extension of the source file **only if it had one**: `images/_ad8YQI9BEfCZHKJivCqCyg.png` or `images/_ad8YQI9BEfCZHKJivCqCyg`.
- **Recognition:** Archi recognises its own generated images with the pattern `^_[A-Za-z0-9+_/-]{22}.*$` (`ArchiveManager.isImageName`). WebArchi generates new image names in the same format, and keeps existing names unchanged, so that archives round-trip and Archi treats the images as its own.

## 6. User interface

### 6.1 Views (panels)

- Models (model tree)
- Properties
- Outline
- Navigator
- Palette
- Validator
- Hints
- Visualiser

### 6.2 Editors

- ArchiMate View
- Sketch
- Canvas
- Browser

### 6.3 Commands

About 57 in the editor plug-in, plus the import, export, validator, template, and visualiser commands of the other plug-ins. Grouped:

- **Model:** new, new from template, open, close, save, save as, duplicate, Properties Manager, Specializations Manager.
- **View:** zoom, full screen, Generate View, default size, Paste Special, z-order, text alignment and position, Delete from Model, Delete from View (keep children), Select in Model Tree, Select Objects of Same Type, Invert Connection, Delete Bendpoints, Quick Add, copy as image.
- **Import/export:** CSV, Open Exchange, model import, HTML report, Jasper.
- **Other:** validator, visualiser, hints, cheat sheets, manage plug-ins.

### 6.4 Preferences

| Page | Contents |
| --- | --- |
| General | General settings, including label expression settings |
| Appearance, Fonts, Colours | Display, fonts, colours |
| Diagram | Diagram settings, including paste behaviour |
| Default Figures | Default figure per element type |
| Legend | Legend settings |
| Connections, ARM | Connections and automatic relationship creation when nesting |
| Network Connections, System, Keys | Desktop-specific |
| Canvas, Validator, Jasper | Per plug-in |

### 6.5 Properties tabs

Main, Properties, Analysis (relationships and "used in views"), Appearance, Label, Figure, Image, and Legend.

## 7. Tests and test data in Archi

Reusable as specification and test cases. Only the test cases are translated, not the Java test code.

| Test plug-in | Relevant tests | Use in WebArchi |
| --- | --- | --- |
| `model.tests` (39) | `RelationshipsMatrix`, `ArchimateModelUtils`, `ViewpointManager`, `UUIDFactory`, `Bounds`, `DiagramModelBendpoint`, `LegendOptions`, `FeaturesEList` | `core`: rules, viewpoints, IDs, features |
| `editor.tests` (106) | `TextRenderer` (12 renderers), `DiagramModelUtils` (+ `NestedRelations`), `CopySnapshot`, `DeleteCommandHandler`, `ModelChecker`, `ModelCompatibility` + handlers, `ArchiveManager` | label expressions, geometry, ARM, pasting, deleting, import |
| `hammer.tests` (19) | All 8 checkers | validator |
| `xmlexchange.tests` (5) | Exporter, importer, utils, with `Archisurance.xml`, `Sample1.xml`, `bendpoint.test.xml` | exchange format |
| `csv.tests` (3) | Exporter/importer with 13 CSV fixtures | CSV |
| `modelimporter.tests` (3) | ModelImporter | merge |

**Test models:**

- `Archisurance.archimate` (2×);
- `testmodel1`, `compatibility_test1..3`, `model_zipped`;
- `testCopySnapshot`, `testDeleteHandler`, `testFindReplace`;
- `test.archimate` (importer, reports).

None of these models contains specializations, features, legends, or images in their current form. That requires our own "kitchen sink" reference model, made with Archi 5.x (see development plan, iteration 3).

## 8. Archi as a test oracle

Archi's headless command line (`com.archimatetool.commandline`) offers, among others:

- `--loadModel`, `--saveModel`, `--createEmptyModel`;
- `--csv.export` / `--csv.import`;
- `--xmlexchange.export` / `--xmlexchange.import`;
- `--html.createReport` (including images of all views);
- `--importModel`.

With it we can produce reference output for CSV, the exchange format, and view images, and test WebArchi against it.

There are two prerequisites: an Archi installation (Java), and on Linux a virtual display for rendering images. Reference output is therefore generated and recorded as a frozen fixture (subject to review), not regenerated on every CI run.

## 9. Licences and provenance

| Source | Licence | Consequence |
| --- | --- | --- |
| Archi code, help, hints, icons | MIT (© Phillip Beauvoir, Jean-Baptiste Sarrodie, The Open Group) | Porting and reuse are allowed, with the copyright and licence notice in `THIRD_PARTY_NOTICES.md` |
| Eclipse draw2d/GEF (dependency, not in the repository) | EPL-2.0 | Do not copy or translate code. Implement the behaviour ourselves (§4.13). |
| Open Group XSDs (in `xmlexchange/xsd`) | No licence notice in the files | Use for validation. Redistributed under the MIT licence of Archi's plug-in, which names The Open Group as a copyright holder (decided on 2026-10-18; the [ADR index](adr/README.md#other-decisions), "The XSDs of the Open Exchange Format"). |
| ArchiMate® and Archi® | Registered trademarks | See `AGENTS.md` and [the open issue on the product name](https://github.com/SynArch-NL/WebArchi/issues/81) (decision F) |

## 10. Overview: adoption per part

| Part | Strategy | Iteration in the plan |
| --- | --- | --- |
| Metamodel, layer grouping and order, defaults | Generate | 2 |
| Relationship rules (matrix + junctions) | Generate + Port | 2 |
| Viewpoints | Generate + Port | 2 |
| Hint texts per concept | Generate | 7 |
| `.archimate` import/export, archive, compatibility, ModelChecker, IDs | Port | 3 |
| RDF mapping and storage (no Archi equivalent) | new | 4 |
| Model library, model tree, search filter, properties (reading) | Rebuild | 5, 7 |
| Notation: figures, decorations, colours, fonts, label expressions | Port (geometry, grammar) / Rebuild | 6, 8 |
| Bendpoint and bounds geometry, hidden nested connections | Port | 6, 8 |
| Routing and anchors | Rebuild (own implementation, EPL boundary) | 6, 12 |
| Model edits (create, rename, delete with impact, folders, properties) | Rebuild | 9, 10 |
| Diagram editing (selection, move, resize, palette, z-order, grid, locking, direct edit) | Rebuild | 11 |
| Connections, magic connector, junctions, bendpoints, ARM | Rebuild + Port (rules) | 12 |
| Formatting, format painter, legend, default figures | Rebuild | 13 |
| Copy/paste, Paste Special, Generate View, find/replace, select actions | Port (rules) / Rebuild (actions) / Improve (layout) | 14 |
| Specializations, Properties Manager, images | Rebuild | 15 |
| Validator | Port | 16 |
| Exchange format, CSV, model import, templates | Port / Rebuild | 17 |
| Visualiser, navigator, HTML report | Improve | 18 |
| Sketch, Canvas | Defer | 19 |
| Jasper, p2/plug-ins, browser editor, Eclipse help, update check, network settings | Drop | n/a |
