# Commit summary: the review fixes of the editor's context (#315)

## Scope

The agent's review of pull request #594 at `093287b8`, which moves the context of the app-api's editor and the operations on one object to modules of their own (`commit-summary-315-editor-context-and-text.md`). Eleven candidates, two of them the same; ten findings after the refutation, none refuted. None is about wrong behaviour, and no code changes: tests, one rule of the architecture, comments, and documents do.

## The findings

- **No test noticed a part that reads the storage within a compound** (P2). Each part of the editor is given the context by itself, so one could be given another client than the rest. For the attributes and the properties the whole unit suite of the app-api passed with the client of the storage in place of the overlay. `apps/app-api/test/one-object-edits.test.ts` now sends each edit with its inverse as one compound: the inverse expects the version that the edit gives. Two mutants, one for each of the two parts.
- **No test noticed an edit that drops the other features of its object** (P2). A label expression, the appearance defaults, and the settings of the relationship manager rewrite the list of features. The figure and the model of the test have a feature beside those now, so the version after the inverse shows one that was lost. `setAppearanceDefaults` is in the table of edits too, which left it to its own test. Three mutants.
- **The documents said that every operation on a model that is gone says so** (P3). Five types look for a folder, a view, or an element first, and answer that the model has none. `docs/testing.md` and the rule of the mutant `editor-gone-model` say it.
- **The comment of the removed type `TextOperation` stayed behind in `operations.ts`** (P3). It is gone. Both reviews named it.
- **The checks of a request were said to come before anything is read** (P3). That holds for the size and the nesting. The rest is asked where the builder of the operation asks it, and an edit of one object compares the version first. The header of `request-checks.ts`, ADR-0014, and the first commit summary say so, and a test holds the order for a stale edit with a text that no file can hold.
- **"Exported for its test" was no longer why `ListPlaces` is exported** (P3). The comment says what the test counts.
- **A recorded size forbade the contract of the operations to grow** (P3). `scripts/lib/model-file-sizes.test.mjs` records the size of `operations.ts` alone, which the open steps of #315 make smaller, and keeps the limit of 1,000 lines for every other file. `operations-contract.ts` and `reader.ts` grow with the product, and no issue makes them smaller: they are listed with that reason and without a number. `AGENTS.md` and `docs/testing.md` follow.
- **The test of the rule `editor-parts-apart` had no part that imports the editor, and no import of a type** (P3). It has both, and takes from the configuration that an import of a type counts.
- **The rule and the header of `context.ts` did not describe what a part may import** (P3). They named the shared folder and the queries of a model, where the parts import more, and let a part import `model-import.ts` and `change-id.ts`, which build operations as the parts do. The rule refuses those two for a part now, and the texts say what is refused.
- **No document said how a part reaches another** (P3), which a paste, a reconnect, and a generated view will need. ADR-0014 says it: the editor hands it over, beside the context, as it does to `model-import.ts`; and a question about the stored model that builds nothing is shared. Nothing is built for it, as no part needs it yet.

## Archi

Nothing ported.

## Validation

- **Before the fixes,** in a copy of `093287b8`: the unit suite of the app-api (1,948 tests) with the mutations of the first two findings.
  - The attributes or the properties over the storage: no test failed. The formats: one, of the images. The texts: two, one of which counts calls and one of which makes random sequences.
  - The three edits that are stored as a feature, each with an empty list in place of the features: no test failed.
- The three guard files, 186 tests with the new cases, pass on the code from before the split too (`main` at `3628ff77`), so they hold what the editor answered there.
- `pnpm mutants` for the five new mutants, and for the two whose text changed: 7 killed.
- **The rule:** its test fails without the count of type imports, without the two modules, without the editor in the rule, and with type imports excepted.
- `pnpm check`, with `main` at `1ef18c0e` merged in: passed, with 6,910 unit tests (2 skipped) and the 32 timed tests.
- Not run: the smoke suite, as no code of the app changes; it runs in the pull request's CI.

## Known limitations and follow-up

- `reader.ts` has 2,641 lines and no issue that splits it; #315 names its shape, and its steps are about the editor.
- The four steps that are left, in #315.
