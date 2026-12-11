# Commit summary: main merged into the capacity check of a `replaceModel` (#488)

## Scope

`main` merged in after pull request #491 (#487), which keeps an undo or a redo refused as busy in the web's history.

## Conflicts and how they were resolved

- `docs/adr/0010-models-per-dataset.md`: both sides changed the item on the work of a `replaceModel`.
  - The paragraph on the reading process's answers is `main`'s. It says that the web keeps a step refused as busy, and keeps a step that timed out for one more try (#487).
  - This branch's new item on the capacity check follows it unchanged.
- `docs/adr/README.md`: both sides changed the row "The work of a `replaceModel`". The row is this branch's, which records option 2 of #488. Its last sentence is `main`'s: an undo refused as busy stays in the web's history (#487).

## Validation

- `pnpm check` after the merge passed: 5,663 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- No smoke run for the merge: only documents conflicted. The branch's smoke run, with HealthyData `7befee5`, stands, and CI runs the suite on the merged head.

## Known limitations

None new.
