# Commit summary: iteration 13, the formatting rules

## Scope

Workset 2 of iteration 13 (formatting and presentation). The pure rules of formatting come to `packages/core`, ported from Archi with its tests, so that the app-api (workset 3) and the web app (worksets 4 to 10) apply the same rules:

- which diagram component has which format;
- the values of every format, how each is stored, and its default;
- fonts as SWT's `FontData` strings;
- the options of a legend;
- the Format Painter;
- the model's appearance defaults and the formats that they give a new component;
- the size of Reset Image Aspect Ratio.

Nothing uses them yet; no API, screen, or stored data changes.

## Main changes

- **`packages/core/src/formats.ts`:**
  - `FORMAT_NAMES` and `Formats`: the 25 formats that Archi's Appearance, Figure, Image, and Legend tabs edit, as attributes of the ecore (`fillColor`, `alpha`, `lineWidth`, `font`, the figure and a plain connection's line style as `type`, …) or features (`gradient`, `lineAlpha`, `lineStyle`, `iconColor`, `iconVisible`, `imageSource`, `nameVisible`, `textRelativePosition`, `hideJunctionArrows`, `deriveElementLineColor`, `legend`).
  - `exposesFeature`, `hasIcon`, and `hasAlternateFigure`, as Archi's UI providers answer them: a junction exposes only its fill, line, and opacities; an image object its opacities, line, and border; a legend hides its content, label, image, alignment, position, and border; a view reference has no icon colour.
  - `hasFormat` and `formatsOf`: the filters of Archi's property sections combined with the exposed features; `hasLabelExpression`: the Label tab's filter, for components and folders.
  - `defaultFormat`, `readFormat`, and `readFormats`: a format's value with its default, features read as Java's `Integer.valueOf` and `Boolean.valueOf` read them, and a line style at -1 read as the class's (dashed for a grouping).
  - `writeFormat` and `writeFormats`: a colour, font, or image set to `null` is removed; a feature at its default is removed and otherwise keeps its place; a legend's options always stay stored; colours are written in lower case.
  - `formatValueProblem`: the values that Archi's controls offer (colours as `#rrggbb`, the ranges and sets of the numbers, a connection style with at most one line, one target arrow, and one source arrow, valid fonts and legend options).
  - `aspectRatioSize`: `ResetAspectRatioAction`'s size, in Java's single precision with truncation.
- **`packages/core/src/fonts.ts`:** `parseFontData` reads SWT's short and long (Windows) forms; `fontDataString` writes the short form `1|Arial|11.0|1|`, which Archi reads on every platform; `isDefaultViewFont` is Segoe UI 9, which Archi's font dialog stores as no font.
- **`packages/core/src/legend-options.ts`:** `parseLegendOptions`, `legendOptionsString`, `clampLegendOptions`, and `isValidLegendOptions` (`LegendOptions`), with `parseFeatureInteger`, `parseFeatureBoolean`, and `parseFeatureString` (`FeatureOptions`).
- **`packages/core/src/format-painter.ts`:** `isPaintable` and `paintedFormats`, the formats that painting one component onto another changes, per interface that both have and only those that the target exposes. Fill colours are compared as shown, and the source's shown colour is written.
- **`packages/core/src/appearance-defaults.ts`:** the model's appearance defaults as features of the model (`appearance.fillColour.<class>`, `appearance.elementLineColour`, `appearance.connectionLineColour`, `appearance.deriveElementLineColours`, `appearance.figure.<class>`), with `appearanceDefaultsOf`, `withAppearanceDefaults`, `appearanceDefaultsProblem`, and `newComponentFormats`: the explicit formats that a new component gets.
- **Tests:** `formats.test.ts`, `fonts.test.ts`, `legend-options.test.ts`, `format-painter.test.ts`, and `appearance-defaults.test.ts`, 62 cases.
- **`THIRD_PARTY_NOTICES.md`:** the five modules with their Archi sources and tests.

## Archi sources ported

- `com.archimatetool.editor`:
  - `propertysections/`: the `Filter` classes of `FillColorSection`, `FillOpacitySection`, `BorderColorSection`, `LineSection`, `LineSection2`, `GroupBorderTypeSection`, `NoteBorderTypeSection`, `IconColorSection`, `TextAlignmentSection`, `FontSection`, `DiagramConnectionLabelSection`, `DiagramConnectionLabelPositionSection`, `DiagramConnectionLineStyleSection`, `JunctionConnectionArrowsSection`, `DiagramFigureTypeSection`, `IconSection`, `IconVisibleSection`, `ImageSourceSection`, `DiagramModelImageSection`, and `LegendSection`, and the values of their composites;
  - `ui/factory/`: `IObjectUIProvider`, `AbstractGraphicalObjectUIProvider`, `elements/AbstractArchimateElementUIProvider`, `elements/JunctionUIProvider`, `elements/GroupingUIProvider`, `diagram/DiagramImageUIProvider`, `diagram/NoteUIProvider`, and `diagram/DiagramModelReferenceUIProvider`;
  - `diagram/tools/FormatPainterTool` (`createCommand`, `isPaintableObject`);
  - `diagram/ArchimateDiagramModelFactory`, `diagram/commands/AddDiagramModelReferenceCommand`, `diagram/commands/FontCompoundCommand`, and `diagram/actions/ResetAspectRatioAction`;
  - `ui/ColorFactory` (`setDefaultColors`, the preference keys) and `ui/FontFactory` (the default view font);
  - `preferences/ColoursPreferencePage` and `DiagramFiguresPreferencePage` (the classes).
- `com.archimatetool.model`: `ILegendOptions`, `impl/LegendOptions`, `impl/FeatureOptions`, `IDiagramModelNote`, and `impl/FeaturesEList` (`getInt`, `getBoolean`).
- **The tests translated:** `LegendOptionsTests`, `FeatureOptionsTests`, the legend tests of `DiagramModelNoteTests`, `FormatPainterToolTests`, the exposed features of `NoteUIProviderTests` and `AllArchiMateElementUIProviderTests`, the defaults of `DiagramModelObjectTests`, and `testCreateDiagramModelArchimateObject` of `ArchimateDiagramModelFactoryTests`.

## Deviations from Archi

- **The component is a plain value** that says what it is (its class, its concept's class, and whether a note is a legend), instead of an EMF object with a UI provider. The sketch and canvas classes have no formats; WebArchi does not edit them.
- **The Format Painter gives the formats that change**, for one `setFormat`, instead of a compound command. The default fill colours come from the caller, so `core` holds no colours of the notation. The image path is copied only within the source's model (`copyImage`); Archi copies the image's bytes into another model's archive.
- **The test of the connection's label position** uses 2, the target, where Archi's test sets 3, which no control offers and `formatValueProblem` refuses.
- **The appearance defaults are the model's** (refinement of iteration 13). They give a new component explicit values only where the model sets them; Archi with "Save the default colours in the model file" writes every default colour, also one equal to its inbuilt colour, which draws the same.
- **A font is written in SWT's short form**, which every platform reads; Archi writes the long form of its platform.

## Validation

- **Unit tests:** the 62 new cases pass, and `packages/core` passes in full (297 tests in 23 files).
- **`pnpm check`:** the generators, typecheck, lint, format, dependency rules, and `pnpm test` (1585 tests in 130 files) passed. One test worker of the web app did not start in time (`markdown.test.ts`, a time-out of Vitest's pool under load, not a failed test), which stopped the check before the performance tests; that file (3 tests) and `pnpm test:performance` (6 tests) then passed on their own.
- **Smoke tests:** not affected; nothing outside `packages/core` uses the new modules yet.
- **Preview:** no update needed; nothing that the preview runs changes.
- **HealthyData:** `main` `a7c0f3a`; no stack was used.

## Known limitations and follow-up

- The notation package keeps its own reading of fonts and features for drawing (`text.ts`, `figures.ts`). It reads `deriveElementLineColor` as on unless it is `false`, where Java's `Boolean.valueOf` reads anything but `true` as off; a value other than `true` or `false` does not occur in Archi's files.
- The operations of workset 3 use these rules in the app-api; the tabs of worksets 4 to 10 use them in the web app.
