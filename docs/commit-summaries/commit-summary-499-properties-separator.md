# Commit summary: a label's values of one key put the separator only after a non-empty text (#499)

## Scope

A label expression `${properties:<separator>:<key>}` put its separator before every value but the first, also when the text joined so far was empty. Archi adds it only after a non-empty text, so for two properties with the key and the values `''` and `'b'`, Archi shows `b` and WebArchi showed `, b`: in the view, the label preview, the image of a view and the model tree, which all render with `packages/core`. This workset joins those values as Archi does and checks the other joins of the label renderers.

## Changes

- `packages/core/src/label-expressions.ts`: `joinBounded` takes `afterText`; with it, the separator comes only when the text joined so far is not empty (Archi's `if(!s.isEmpty()) s += separator`). `${properties:<separator>:<key>}` joins with it. The work counting of #484 is unchanged: each part still goes through `append`, which counts it and bounds it by the build length.
- The comparable places: `${properties}` and `${propertiesvalues}` join every property, with a line between every two, empty values included, as Archi's `getAllProperties` does (by index, not by text); they keep that join, and a test now pins it for an empty first value. `${property:<key>}` joins nothing. No other renderer joins values: `wordWrap` joins its own lines, unchanged. The web has no renderer of its own: its label preview asks the app-api, which renders with this package.

## Archi sources

Ported from `archi-master/com.archimatetool.editor/src/com/archimatetool/editor/ui/textrender/PropertiesRenderer.java`: `renderPropertiesValuesCustomList` (the separator after a non-empty text) and `getAllProperties` (the line between every two properties), read to compare. No deviation from Archi.

## Tests

- `packages/core/test/label-expressions.test.ts`: the values of one key with an empty first value (`b`; `b, c` after two empty ones), an empty value in the middle (`a, , b`) and at the end (`a, `), only empty values (an empty text), and text before the expression, which does not count (`xb`); all properties and all values keep their line between every two, an empty first value included (`\nb`).
- Mutations: without `afterText` for the values of one key, the test fails (`, b` for `b`); with the separator after a non-empty text for every join, the test fails on `${propertiesvalues}` with an empty first value.

## Validation

- `packages/core`: 534 unit tests passed.
- `pnpm check` passed: 5,735 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- No smoke run, and no HealthyData commit used: the change is inside `packages/core`'s renderer, and the read of the app-api does not change. CI runs the smoke suite.

## Known limitations

None.
