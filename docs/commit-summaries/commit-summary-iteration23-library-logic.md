# Commit summary: the library's models, imports, and exports shared by both shells (iteration 23, T9, workset 1)

## Scope

This is the first workset of #177 (T9), on the branch `feat/177-touch-shell-library` from `main` at `d85f5da`, the merge of #201. The touch shell's library and its open model get the classic shell's models, exchange, and templates. This workset moves what of them still lived in the classic library to shared modules, without a change of behaviour.

The dialogs themselves were shared already. The exchange and template dialogs are in `exchange/` and `templates/`, with their logic in modules of their own:

- the URL builders and the remembered options in `exchange/exportExchange.ts`, `exchange/csv.ts`, and `exchange/importModel.ts`;
- the templates and their thumbnails in `templates/templatesApi.ts` and `templates/thumbnails.ts`.

The touch shell uses them as they are. The issue's bullet on moving their logic out of the classic components therefore needs no move.

## Changes

- **The import report** (`ImportReport.tsx`: "Error in model" and the warnings of an accepted import) moves from `library/` to `exchange/`. `ImportModelDialog` shows it too, and the touch shell may not import from `library/` (`.dependency-cruiser.cjs`). Its style `.report` moves with it to `ExchangeDialogs.module.css`.
- **The import of a model file** as a new model moves from `ModelLibrary.tsx` to `exchange/fileImport.ts` (`useFileImport`). It covers:
  - the warnings shown before the model opens;
  - the refusal shown once;
  - the problems of a failed file.

  `ImportReports` shows its dialogs.
- **The exports of a whole model** move to `exchange/modelExports.ts`: the menu's entries (`MODEL_EXPORTS`), the download of the `.archimate` file, and `exportModel`, which opens the dialog of the other formats.
- **A new model**, empty or from a template, moves to `model/newModel.ts` (`useNewModel`), with the mark that its workbench renames it (`markCreated`, `wasCreated`, `forgetCreated`). That mark was `library/newModel.ts`.
- **The classic library** (`library/ModelLibrary.tsx`) uses the shared code, as does the classic model tree for the mark.

## Behaviour

Nothing can be observed in the classic shell. The library shows the same statuses, dialogs, and menus, from the same state.

## Archi sources

Nothing is newly ported. The moved import report keeps its reference to Archi's ModelChecker (`archi-master/com.archimatetool.editor/src/com/archimatetool/editor/model/ModelChecker.java`).

## Validation

- **`pnpm check`** passed: 3123 unit tests, with 1 skipped, and the performance tests. The library's tests (`library.test.tsx`, `create.test.tsx`), with the import report, the templates, and the exports, pass unchanged.
- **The smoke stack and the GUI suite** run on the next workset, which ends the pull request. There, the classic library's flows (`library.spec.ts`, `exchange.spec.ts`, `csv.spec.ts`, `templates.spec.ts`, `import-results.spec.ts`) cover the moved code.
