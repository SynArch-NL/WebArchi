# Commit summary: fixes of the review of Import CSV closes (#678)

Refs #678. The review of pull request #679, of [the dialog that closes](commit-summary-678-import-csv-closes.md), had one finding, at P3, and it is fixed.

- **An import that was answered after the user left its model closed whatever exchange dialog was open by then,** such as Export CSV in the library, with what was entered in it. It was so before this change, which added one more, short way into it: a user who may only read by then and leaves while the files are still read. A dialog that opened since stays now (`closeExchangeDialog` in `apps/web/src/exchange/exchangeDialogs.ts`, which `ExchangeDialogs.tsx` tells which one). So it holds for all five exchange dialogs, and in both shells, which show the same ones.

## Archi

Nothing ported.

## Tests

- `importModel.test.tsx`: for Import Model and Import CSV, the user presses Import, leaves the model, and opens Export CSV. The import is answered, and Export CSV stays. Both fail when a dialog closes whichever is open.

## Validation

- `pnpm check`: green, 9,817 tests. After it only this summary changed.
- The smoke suite and the GUI suite run in the pull request's CI. The first commit had them on a smoke stack with Trilibre `main` at `fd524bf`: 174 of 174 steps, and the GUI flows `csv` and `import-model`.

## Known limitations

- A user who leaves the model while its import runs and comes back before the answer sees the import's dialog again, empty, and the answer closes it. It was so before, and at most a file chosen anew in that moment has to be chosen once more. No work is planned for it.
