# Commit summary: iteration 13, the format operations

## Scope

Workset 3 of iteration 13 (formatting and presentation). The app-api gets the operations that change formats, with the rules of workset 2, and the two reads that the Label and Image tabs need:

- `setFormat`: the formats of a diagram component;
- `setLabelExpression`: the label expression of a diagram component or a folder;
- `setAppearanceDefaults`: the model's appearance defaults, which the model's read model answers;
- `addComponents` checks the formats of new components;
- the label preview and the model's images as reads.

No screen changes yet; the tabs of worksets 4 to 10 use these.

## Main changes

- **The contract** (`operations-contract.ts`, `read-contract.ts`, the generated OpenAPI and client):
  - `Formats`: the 25 formats, each optional, with the ranges and sets that the schema can say (colours as `#rrggbb` or `null`, integers within their ranges, the text alignments 1, 2, and 4, the nine label offsets), and `LegendOptions`;
  - `SetFormatOperation` on a component target, `SetLabelExpressionOperation` on a component or folder target, and `SetAppearanceDefaultsOperation` on the model;
  - `AppearanceDefaults`, answered by the model's read model as `appearance`;
  - `LabelPreviewQuery`, `LabelPreviewResponse`, and `ImagesResponse`.
- **The operations** (`operations.ts`):
  - `setFormat` refuses a format that the component does not have with 400 `NotApplicable` (`hasFormat`: Archi's section filters and the UI providers' exposed features), a value that the format does not take with 400 `InvalidFormat` (`formatValueProblem`, for what the schema cannot say: a group's border, a connection style with two lines, a font that is not SWT's string), and an image that the model does not hold with 404 `ObjectNotFound`. It writes with `writeFormats`, so that a value at its default leaves the model. The inverse names the same formats with their old values. The class of the component's concept is read for the junctions and groupings.
  - `setLabelExpression` refuses a junction, a legend, and an image object (`hasLabelExpression`), and stores the expression as the feature `labelExpression`, which an empty expression removes.
  - `setAppearanceDefaults` refuses a class without a default colour or figure with 400 `InvalidFormat` (`appearanceDefaultsProblem`) and stores the defaults as features of the model (`withAppearanceDefaults`), as the ARM settings are.
  - `addComponents` checks the values of the formats that a new component's class has, and its image. It does not refuse values of formats that the class does not show: Archi's own factory stores them, such as the text alignment of a new legend.
  - The new reason `InvalidFormat` answers 400.
- **The reads** (`reader.ts`, `read-models.ts`):
  - `GET /api/models/{modelId}/views/{viewId}/label-preview?component=…&expression=…` renders the expression for the component as the view renders its labels (`viewLabels`), with what the expression reaches; `null` for an empty expression. The reading of a view moved to `loadView`, which the view read and the preview share.
  - `GET /api/models/{modelId}/images` answers the path and size of every image of the model, the smallest first, as Archi's image gallery orders them.
- **Tests:**
  - `apps/app-api/test/format-operations.test.ts`: 20 cases of the three operations, their inverses, refusals, conflicts, compounds, and dry runs, of `addComponents` with formats, and of the two reads;
  - `round-trip.test.ts` exports the model after every type of operation, the three new ones among them, through Archi's checker;
  - `models.test.ts` expects the appearance defaults in the model's read model; `operations-app.ts` can store images with a model;
  - the web app's fixture of the model's read model has the appearance defaults.
- **Smoke:** a step of `tests/integration/operations-smoke.mjs` formats a goal, two goals at once, a label expression, and the appearance defaults; checks the view, the preview, the images, four refusals, and the export through Archi's checker; and undoes it all to the view and model it started from.
- **Measurements:** `tests/integration/measure-mutations.mjs` measures `setFormat` of one object, a compound of `setFormat` of ten objects, `setLabelExpression`, and `setAppearanceDefaults`.

## Archi sources

The operations follow the commands of Archi's property sections (`com.archimatetool.editor`): `FillColorCommand`, `LineColorCommand`, `LineWidthCommand`, `DiagramModelObjectAlphaCommand`, `DiagramModelObjectOutlineAlphaCommand`, `DiagramModelObjectLineStyleCommand`, `FontStyleCommand`, `FontColorCommand`, `TextAlignmentCommand`, `TextPositionCommand`, `BorderColorCommand`, `ConnectionLineTypeCommand`, `ConnectionTextPositionCommand`, `ConnectionTextRelativePositionCommand`, `EObjectFeatureCommand`, and `FeatureCommand`; `LabelRendererSection`; `ImageManagerDialog` (the gallery's order); and `ArchimateDiagramModelFactory` (what a new legend stores). Nothing is ported in this workset; the rules are those of workset 2.

## Deviations from Archi

- **One operation sets any formats of a component**, where Archi has a command per attribute; a selection is a compound, as Archi's sections make one `CompoundCommand`.
- **The inverse of a stored value that no control offers** (a colour that is not `#rrggbb`, from an imported file) is the default, because the inverse takes only values that the formats take.
- **The label preview** is new; Archi has none.

## Validation

- **Unit tests:** `pnpm test` passed in full: 1608 tests in 132 files, the 20 of `format-operations.test.ts`, the round trip, and `health.test.ts`, whose list of the documented routes has the two new reads.
- **`pnpm check`:** the generators (with the regenerated app-api client), typecheck, lint, format, dependency rules, `pnpm test`, and `pnpm test:performance` (6 tests) passed. A first run stopped on lint and format findings in the new test, and a second on the route list of `health.test.ts`; the steps after the fix were run on their own.
- **Smoke tests:** `pnpm smoke:integration` passed 78 of 78 steps on the smoke stack rebuilt with this workset, the new step of the format operations among them (`setFormat` 233 ms, the compound 183 ms, `setLabelExpression` 237 ms, `setAppearanceDefaults` 206 ms).
- **Measurements:** on a clean smoke stack, [measurements/iteration13-mutations.md](../measurements/iteration13-mutations.md): the format operations take 0.23 s to 0.25 s on Archisurance and 0.36 s to 0.48 s on the large model, within the mutation budget.
- **Preview:** not rolled out with this workset; the preview gets it with workset 4, the first that a user sees.
- **HealthyData:** `main` `a7c0f3a`, which `pnpm stack:test:up` confirmed as `origin/main` for the smoke stack.

## Known limitations and follow-up

- The label preview renders for a component; a folder's expression is previewed in workset 6, which decides how.
- The images are listed with their sizes; their bytes come from the image route, one per thumbnail.
