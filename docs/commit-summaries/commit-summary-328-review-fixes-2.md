# Commit summary: the second review's fixes of the small defects of the web app and the diagram engine (#328)

## Scope

The second review of the pull request for #328 ("Claude review", round 2) read the commit of the first round's fixes. Three findings held after the refutation, all P3; four candidates were refuted (a slow start that leaves the status on "Unavailable", an error while a loaded module is evaluated, the lost capture against a finger's pan and the pinch, and the mutation of the view's edits that has no test). All three are fixed here. The commit changes tests, one number in a commit summary, and one sentence of `docs/testing.md`; no runtime code.

## Changes

- **`review2-1`, `docs/commit-summaries/commit-summary-328-small-defects-web-diagram.md`:** the statement on the form controls that the first round corrected said that 18 of the 23 uses pass `readOnly`. Counted again from the syntax tree of `apps/web/src`: 23 uses of `TextInput`, `TextArea`, `NumberInput`, `StyleField`, and `TextField` (7, 7, 1, 5, 3), of which 17 pass `readOnly` (eight in `touch/ObjectDetails.tsx`, one in `touch/StyleFields.tsx`, seven in `touch/ViewDetails.tsx`, one in `workbench/properties/PropertiesPanel.tsx`), and the six without it are the four `StyleField`s and the two `TextField`s that the statement names. The number is now 17, and the statement says that it was corrected. The conclusion stands: no reader gets a field to type in. The number stood nowhere else.
- **`review2-2`, `apps/web/test/lazyImports.test.ts` (new):** nothing held that the four lazy screens take their import through `loaded`; without it a failed load of code gets "Try again" and "All models" again. The test reads every call of `lazy` in `apps/web/src` from the compiler's syntax tree, as `styles.test.ts` reads those of `cls`: every import inside one is the argument of `loaded`, every `lazy` names exactly one import where it stands (one behind a name could not be held), and the four screens are found by their paths. A fifth `lazy` is held the same way, which answers the limitation that the first round's summary names.
- **`review2-3`, `apps/web/test/health.test.tsx`:** nothing held `retry: false` of the health query, because the test's query client turns retries off for every query. A new test asserts the query's own option and renders the panel with a client that reads a failed query again, as the page's does: a refused read is asked once before the panel says "Unavailable".
- **`docs/testing.md`:** one sentence on `lazyImports.test.ts`, beside the one on `styles.test.ts`.

### Findings not fixed

None.

## Archi sources

None.

## Validation

- **`pnpm check`** (format, lint, typecheck, the generated files, the dependency rules, the unit and component tests), after the last change: passed; 308 test files, 3764 tests passed and 2 skipped, and the scripts' 6 files with 20 tests.
- **Each test fails without what it holds.** The mutations tried: `loaded(import(…))` replaced by `import(…)` in each of the four lazy screens, one at a time (`lazyImports.test.ts` fails each time, on the screens found and on the bare import); `retry: false` removed from `healthQuery` (the new test of `health.test.tsx` fails on the option, and with that expectation taken out on two requests where one is expected).
- **No smoke run and no GUI flow:** the commit changes no runtime code, no smoke step, and no GUI spec. The last stack run is the first round's, with HealthyData at `f6071c6`; no stack ran for this commit.
- **Not run:** the GUI suite, which CI runs.

## Known limitations and follow-up

- `lazyImports.test.ts` holds the calls of a function named `lazy`; React's `lazy` under another name would pass unread. The web app imports it by its own name everywhere.
- The open work of the first two summaries is unchanged: #367 and #368.
