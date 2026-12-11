# Commit summary: main merged into the undo kept when busy (#487)

## Scope

`main` merged in after pull request #486 (#470). Since #486, the undo and redo of an import wait for the reading process and can be refused as busy. #486 recorded the step that the web then lost as a known limit, which this branch removes.

## Changes

- `docs/adr/0010-models-per-dataset.md`: the known limit, that a step refused as busy is lost in the web, now says that the web keeps the step and says to try again (ADR-0014).
- `docs/adr/README.md`: the row "The work of a `replaceModel`" says the same.
- The merge itself had no conflict. `docs/adr/0014-operations-api.md` merged on its own.

## Validation

- `pnpm check` after the merge passed: 5,648 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- No smoke run for the merge: the documents changed and the code merged without a conflict. The branch's own smoke run, with HealthyData `7befee5`, stands; CI runs the suite on the merged head.

## Known limitations

None new.
