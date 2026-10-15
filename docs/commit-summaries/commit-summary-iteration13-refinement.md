# Commit summary: iteration 13, refinement

## Scope

Workset 1 of iteration 13 (formatting and presentation; phase C, milestone M2). It is on the branch `iteration13`, made from `main` at `7b29a95`, which the user asked for on 2026-10-15 after the merge of iteration 12. The iteration is refined into twelve worksets. This workset changes documentation only.

## Sources studied

- **The agreements:**
  - `AGENTS.md` and `docs/development-agreements.md`: the GUI slice protocol (§11), mutations and undo (§7), and the budgets (§9);
  - ADR-0007 (the RDF mapping of attributes and features), ADR-0008, and ADR-0014 (one operation route, versions per object, and the inverse of every operation);
  - `docs/archi-analysis.md` §3.3 to §3.5, §4.5, §4.13, §6.4, and §6.5, and the iteration 13 entry of the development plan.
- **WebArchi today:**
  - `packages/core`:
    - the generated model types have every formatting attribute of Archi's ecore, and features are generic name and value pairs (`features.ts`: `getFeature`, `getFeatureValue`, `putFeature`, which removes a value equal to its default);
    - `label-expressions.ts` ports all ten of Archi's renderers with their prefixes, escapes, and recursion limit, with Archi's renderer tests;
    - the ARM settings are features of the model (`nested-relations.ts`: `ARM_FEATURES`, `armSettingsOf`, `withArmSettings`), the pattern for other model settings.
  - `packages/model-rdf`: the attributes are stored as `mdl:` predicates (`mdl:fillColor`, `mdl:alpha`, `mdl:figure`, `mdl:connectionStyle`, and so on), features as contained resources with `rdfs:label` and `mdl:value`; defaults are not stored.
  - `packages/notation` draws every format as Archi does (`resolveStyle`, `colours.ts`, `text.ts`, `figure-parts.ts`): fill, alpha, line opacity, gradient, the derived line colour, line width and style, icon colour and visibility, fonts parsed from SWT strings, text alignment and position, both figures, images and their positions, border types, connection line styles, labels, and offsets. Legends are drawn as plain notes. The defaults are Archi's inbuilt ones; there is no figure default per class.
  - `apps/app-api`: 34 operations and `compound`. None changes a format; `setArmSettings` alone writes features. `addComponents` takes a new component's JSON with its attributes unchecked. Labels are rendered on the server (`reader.ts`, `viewLabels`), and `GET /api/models/{modelId}/image` answers an image's bytes, but nothing lists a model's images.
  - `apps/web`: the properties panel shows the Appearance, Label, Figure, and Image tabs of a component read-only (`componentSections.tsx`), and applies an edit to a multi-selection as one compound (`edits.ts`). The workbench has no menu bar. The palette has no Legend tool and no Format Painter.
- **Archi sources** (Archi's own code, MIT; `com.archimatetool.editor` unless named otherwise):
  - `plugin.xml`, the registration of the property tabs and sections with their filters;
  - `propertysections/`: `FillColorSection`, `FillColorComposite`, `GradientComposite`, `FillOpacitySection`, `OpacityComposite`, `LineSection`, `LineSection2`, `LineColorComposite`, `LineWidthComposite`, `LineStyleComposite`, `BorderColorSection`, `BorderTypeSection`, `GroupBorderTypeSection`, `NoteBorderTypeSection`, `IconColorSection`, `TextAlignmentSection`, `FontSection`, `DiagramConnectionLabelSection`, `DiagramConnectionLabelPositionSection` and its composites, `DiagramConnectionLineStyleSection`, `JunctionConnectionArrowsSection`, `LabelRendererSection`, `DiagramFigureTypeSection`, `IconSection`, `ImageChooserSection`, `IconVisibleSection`, `ImageSourceSection`, `ImageManagerDialog`, `DiagramModelImageSection`, `LegendSection`, `ObjectFilter`, `AbstractECorePropertySection`, and `AbstractMultiControlSection`;
  - `ui/components/ColorChooser` and `FontChooser`;
  - `diagram/commands/`: `FillColorCommand`, `LineColorCommand`, `LineWidthCommand`, `DiagramModelObjectAlphaCommand`, `DiagramModelObjectOutlineAlphaCommand`, `DiagramModelObjectLineStyleCommand`, `FontStyleCommand`, `FontColorCommand`, `FontCompoundCommand`, `TextAlignmentCommand`, `TextPositionCommand`, `BorderColorCommand`, `ConnectionLineTypeCommand`, `ConnectionTextPositionCommand`, and `ConnectionTextRelativePositionCommand`; `model/commands/EObjectFeatureCommand` and `FeatureCommand`;
  - `diagram/actions/`: `FillColorAction`, `OpacityAction`, `OutlineOpacityAction`, `LineWidthAction`, `LineColorAction`, `FontAction`, `FontColorAction`, the text alignment and position actions, `DefaultEditPartSizeAction`, and `ResetAspectRatioAction`; `AbstractDiagramEditorActionBarContributor`, which puts the formatting actions in the Edit menu;
  - `diagram/tools/FormatPainterTool`, `FormatPainterInfo`, and `FormatPainterToolEntry`;
  - `diagram/figures/diagram/LegendFigure` and `LegendGraphics`, `diagram/editparts/diagram/LegendEditPart`, and `diagram/ArchimateDiagramModelFactory`;
  - `ui/factory/**`: the UI providers' `shouldExposeFeature`, `hasIcon`, `hasAlternateFigure`, default colours, sizes, alignments, and positions (`JunctionUIProvider`, `DiagramImageUIProvider`, `NoteUIProvider`, `DiagramModelReferenceUIProvider`, `GroupingUIProvider`);
  - `ui/ColorFactory`, `ui/FontFactory`, and `ui/FigureImagePreviewFactory`;
  - `preferences/IPreferenceConstants`, `PreferenceInitializer`, `ColoursPreferencePage`, `FontsPreferencePage`, `DiagramAppearancePreferencePage`, `DiagramFiguresPreferencePage`, and `LegendPreferencePage`;
  - `com.archimatetool.model`: `ILegendOptions`, `LegendOptions`, `FeatureOptions`, `IDiagramModelNote`, `ITextAlignment`, `ITextPosition`, `IIconic`, and the connection type constants of `IDiagramModelConnection`;
  - the help pages `properties_element_appearance`, `properties_relation_appearance`, `properties_note`, `properties_group`, `properties_viewref`, `view_legend`, `properties_legend`, `image_chooser`, and `prefs_diagram`.
- **The reference tests:**
  - `FormatPainterToolTests` (twelve formats painted on an element, five on a connection, none on a legend) and `FormatPainterInfoTests`;
  - `LegendOptionsTests`, `FeatureOptionsTests`, and `DiagramModelNoteTests`;
  - `NoteUIProviderTests`, `AllArchiMateElementUIProviderTests`, `AbstractGraphicalObjectUIProviderTests`, `FigureImagePreviewFactoryTests`, and `ArchimateDiagramModelFactoryTests`;
  - `ColorFactoryTests` and `FontFactoryTests`;
  - `DiagramModelObjectTests`, `DiagramModelArchimateObjectTests`, `DiagramModelImageTests`, and `FeaturesEListTests`.

  Archi has no tests of the property sections, the legend's layout, or Reset Image Aspect Ratio.
- **SWT** draws the colour and font dialogs. They are platform widgets, rebuilt as web controls; SWT's `FontData` string is the stored form of a font.

## Findings

- **Drawing formats is done; writing them is not.** The notation package already draws every format of the kitchen sink's appearance views within the tolerance of Archi's images. No operation changes a format, so this iteration is mostly the operations and the tabs.
- **One operation covers Archi's formatting commands.** Archi has one command per attribute, but every section applies an edit to every selected object as one `CompoundCommand`, and the Format Painter paints up to twelve formats in one. `setFormat` takes any of the formats of a component, and its inverse the old values of the same formats; a multi-selection is a compound of them. The label expression gets an operation of its own, because folders have one too.
- **Archi's filters decide which format a component has.** The UI providers expose features per class: a junction has only its fill, line, and opacities; an image object its opacities, border colour, line width and style; a legend hides its content, label expression, image, text alignment, text position, and border. The app-api refuses a format that the component does not have, as a section never offers it.
- **Defaults are stored as nothing.** A value equal to its default removes the attribute or feature (`FeaturesEList.putString`, the ecore defaults), and Archi's "Default" of a colour stores nothing. A font equal to the default view font and the font colour black are stored as nothing too (`FontCompoundCommand`).
- **Archi's defaults of new objects are workspace preferences** (the fill colour per class, the line colours, derived line colours, and the figure per class), and Archi draws an object without a colour in the preference's colour. In a shared model that would show one model differently to every user, and an exported model differently in Archi. With "Save the default colours for elements in the model file", Archi writes the default colours on every new object instead.
- **Fonts:** Archi stores SWT's `FontData.toString()`, a long platform form on Windows, and reads the short form `1|Arial|11.0|1|` on every platform: the kitchen sink holds it, and Archi 5.5 opened, drew, and saved it unchanged.
- **Legends are notes with a feature** (`display=15,rows=15,offset=0,color=1,sort=1` by default). The legend lists the concepts of its view, and their specializations, with the small icons of their classes, which the notation package already draws for figure 0. Archi 5.5, which made the reference images, has no legends; Archi 5.10's source draws them.
- **The Format Painter's state is Archi's global `FormatPainterInfo`**, a snapshot of the source; `FormatPainterTool` decides per pair of classes what is copied. It copies the image path with the image's bytes into another model's archive.
- **Archi's Label tab has no preview and no help** beyond a link to its wiki.

## Choices, with a default until the user decides otherwise

- **The appearance defaults are the model's.** They are stored as features of the model, as the ARM settings are, and give new objects explicit values, as Archi does with "Save the default colours for elements in the model file". An object without a colour keeps Archi's inbuilt colour, so Archi shows an exported model as WebArchi does. They are the colours of a legend's "User" scheme.
- **The other appearance preferences wait for a preferences dialog** (backlog): the default view font, gradient, size, text alignment and position of new objects, the word wrap of figures, and the legend's custom labels.
- **The formatting actions of Archi's Edit menu wait for a menu bar.** The Appearance tab sets the same formats.
- **The Label tab shows a preview** of the label, rendered by the app-api as the view shows it.
- **The Format Painter copies an image only within its model.**

## Worksets

1. this refinement;
2. the formatting rules in `core`, with Archi's tests;
3. the format operations of the app-api, the label preview, and the model's images;
4. the Appearance tab of objects;
5. the Appearance tab of connections and junctions;
6. the Label tab;
7. the Figure and Image tabs, and Reset Image Aspect Ratio;
8. the Format Painter;
9. legends;
10. the model's appearance defaults;
11. the acceptance, with a formatted reference model drawn by Archi;
12. the close.

## Main changes

- **`docs/todo.md`:**
  - iteration 13, with its worksets and the choices of the refinement;
  - an image of a legend from Archi 5.10 as a question for the user;
  - legends leave the backlog; the preferences dialog in the backlog takes the appearance preferences;
  - the next step.
- **`docs/development-plan.md`:** the refinement of iteration 13.

## Validation

- **`pnpm format:check` and `git diff --check`:** passed. This workset changes documentation only, so no tests were run.
- **Smoke tests:** not affected.
- **Preview:** no update needed for this workset.
- **HealthyData:** `main` `a7c0f3a`. `pnpm healthydata:check` was not run for this documentation-only workset.

## Known limitations and follow-up

- The user can revise the choices above at the iteration's check-in; until then the worksets follow them.
- Legends can be checked against Archi only with an image from Archi 5.10 (`docs/todo.md`, "Waiting for the user").
