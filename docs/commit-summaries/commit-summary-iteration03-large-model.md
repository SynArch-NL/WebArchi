# Commit summary: iteration 3, the large model and the import budget

## Scope

Workset 11 of iteration 3: a generated large model and the import performance budget. Measuring at larger sizes found a crash in the serialiser for folders with very many objects. That is fixed here, together with the same pattern in two other places.

## Main changes

- **`buildLargeModel`** (`packages/core/testing/large-model.ts`, exported from `@webarchi/core/testing`, which now has an index for both test helpers): a deterministic large model from a seeded random generator (mulberry32), the same on every machine.
  - Its default size `LARGE_MODEL_SIZE` is that of a large real repository: 10,000 elements of every type in 20 user folders per layer, and 20,000 relationships of a type that Archi's rules allow between random elements.
  - It has 400 views. Each shows 40 related elements (a start element and its neighbours), with their connections, 10 % bendpoints, nesting in a third of the views, a note, and a group.
  - About 30 % documentation and 50 % properties, as in real models.
  - In total about 63,000 identifiable objects and 10.4 MB of XML; it passes the model checker. Iteration 4 can use it for its storage measurements.
- **The import budget** (`packages/archimate-io/test/performance.test.ts`):
  - The large model is frozen through its fingerprint, the SHA-256 of its XML, plus its size and number of objects. A change of the generator or the serialiser must update it deliberately.
  - The budgets, with what the development machine measured:

    | Step | Budget | Measured |
    | --- | --- | --- |
    | Import (`loadArchimateFile`, with the model checker) | 5 s | 0.7 s alone, 1.1 s during `pnpm check` |
    | Write (`writeArchimateFile`) | 3 s | 0.25 s |
    | Model checker | 2 s | 0.1 s |

  - The import also has to be complete: no warnings, no checker problems, and a canonically equal model.
  - The budgets are recorded in `docs/development-agreements.md` §9 and `docs/testing.md`.
- **Scaling:** at twice and five times the size (21 MB and 53 MB, up to about 315,000 objects) import took 1.4 s and 3.9 s, and writing 0.5 s and 1.5 s. Both grow linearly, and every round trip was canonically equal.
- **Fix: very large lists.** The serialiser collected the lines of an element with `push(...lines)`. A folder with more than about 100,000 lines of content exceeded the JavaScript limit on call arguments and crashed with `RangeError: Maximum call stack size exceeded`; that happened at twice the large model.
  - The serialiser now writes all lines into one list, with one pass for the attributes and one for the contents.
  - The same pattern was in `containedObjects` in core (a folder with very many objects) and in `Archimate2To3Handler` (very many locations, meanings, or values). Both now push one object at a time.
  - The other spreads in the repository were checked and are bounded: 200 bytes in `decode.ts`, page sizes in the HealthyData clients, per batch in the installer, and a handful per element in the generator.
  - Regression tests with 150,000 objects in one folder cover the serialiser (with a read back), `containedObjects`, and the ArchiMate 2 handler. The first two were confirmed to fail on the old code with this error.
- **Documentation:** `docs/testing.md` (the large model and the budget), `docs/development-agreements.md` (the budget), `docs/todo.md`.

## Affected Archi sources

None; the large model and the budget are WebArchi's own.

## Validation

- `pnpm check` (generator check, typecheck, lint, format, depcruise, 435 unit tests) with its own exit code: passed.
- The measurements above, in Node 24 on the development machine (Windows 11), one run each after building the model.
- **Smoke tests:** not affected. No app uses `archimate-io` yet. The core change only makes `containedObjects` push one object at a time, with the same result. No stack test was run; HealthyData was not involved (the script-managed clone is at `e4bbfa1`, `origin/main`). **Preview:** no update needed.

## Limitations and follow-up

- The budget is for `archimate-io` in Node. The app-api import into OneDB (iteration 4) gets its own budgets from the measurements of that iteration, with this model as one of the inputs.
- The test measures one run, so a CI runner that is much slower than expected could exceed the budget. The margin is five to twenty times the measured time.
