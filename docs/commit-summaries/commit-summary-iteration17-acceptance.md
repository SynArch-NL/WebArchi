# Commit summary: iteration 17, the acceptance

## Scope

Workset 13 of iteration 17 (exchange): the acceptance of the iteration against its criteria in the development plan: the translated tests, the round trips, the budgets of the exports and the writes, the full smoke and GUI suites on a clean smoke stack, and the golden images. The comparison with Archi 5.5's command line waits for the user's reference exports.

## Main changes

- **`tests/integration/measure-exchange.mjs`** also measures the CSV export of Archisurance and the large model, and Save As Template of Archisurance (without thumbnails and with 17), the download of that template, and a new model from it, each deleted again.
- **`tests/gui/specs/selection.spec.ts`:** the model tree's menu of a selection of views and of a folder with Import ▸, Export ▸ (workset 4 and 9), and Save As Template... (workset 12). The flow had not run since workset 4, as the worksets ran the GUI flows they touched; the full suite found it.
- **`docs/measurements/iteration17-exchange.md`:** the measurements of the acceptance.

## Acceptance

- **The translated tests pass** (`pnpm check`): `XMLExchangeUtilsTests`, `XMLModelExporterTests`, and `XMLModelImporterTests` with `Sample1.xml` and `bendpoint.test.xml` (`packages/exchange/test/archi-tests.test.ts`); `CSVExporterTests` and `CSVImporterTests` with the 13 CSV fixtures (`csv-exporter.test.ts`, `csv-importer.test.ts`); `ModelImporterTests` with `test.archimate` (`packages/archimate-io/test/import-model.test.ts`). Archi has no tests of its templates plug-in; WebArchi's tests cover the manifest, the thumbnails, Archi's installed template, and the new IDs.
- **The round trips:** Archisurance and the kitchen sink through the exchange format pass `checkModel` (`packages/exchange/test/import.test.ts`), and through a template file and `modelFromTemplate` with new IDs only (`template.test.ts`); an exchange export validates against the XSDs; in the smoke suite, an exchange file imports and a second round trip changes nothing, and a template of the demo model gives "(new) Archisurance" through Archi's checker.
- **The budgets** ([measurements/iteration17-exchange.md](../measurements/iteration17-exchange.md)): the exports of Archisurance within 0.33 s of 0.5 s in all three formats, those of the large model within 5.1 s of 10 s; the import of an exchange file, Save As Template, and a new model from a template within 2.6 s of 5 s; the import into an empty model 6.1 to 7.5 s, above the 5 s (waiting for the user).
- **The smoke suite:** 98 of 98 steps on a clean smoke stack (`stack:test:down` and `up`) with HealthyData `main` `a7c0f3a`.
- **The GUI suite:** 102 of 103 Playwright tests on the same stack, the golden images of `visual.spec.ts` among them; the one failure was the outdated menu of `selection.spec.ts`, which passes after the change. The whole suite runs again in workset 14.
- **Archi 5.5's command line:** not compared. The reference exports of Archisurance and the kitchen sink in the exchange format and as CSV wait for the user (`docs/todo.md`); WebArchi's exports are checked by Archi's own tests, the XSDs, and the round trips meanwhile.

## Validation

- `pnpm check` passed (2195 tests in 187 files and the 10 performance tests); the Playwright flow `selection.spec.ts` on the smoke stack; the measurements above. HealthyData `main` `a7c0f3a`.

## Known limitations and follow-up

- The comparison with Archi 5.5's command line follows once the user provides its exports; any difference is then fixed or recorded as a deviation.
- The import into a model above the import budget waits for the user's decision.
