# Commit summary: the read and the operations smoke call as their users, and Archi's labels are a table (#322)

Refs #322: the last two points of part 3 of the split of `tests/integration/smoke-suite.mjs`. It builds on `docs/commit-summaries/commit-summary-322-smoke-suite-trilibre-imports.md`; the issue holds the plan of the rest.

## Scope

- The read smoke and the operations smoke are modules of the suite like the others: they take the context, the read smoke calls as the reader and the operations smoke as the editor, and the lint rules of `tests/integration/smoke/` hold for both.
- The suite puts no session into the global `fetch` any more.
- What Archi shows for the labels of the kitchen sink is a reviewed table, in place of the renderer that the app-api itself uses.
- No step is added, removed, or renamed, and nothing of the app-api or the web changes.

## Changes

- **`tests/integration/smoke/read-smoke.mjs` and `operations-smoke.mjs`,** moved there with `git mv`. They export `readSmokeSteps(context)` and `operationsSmokeSteps(context)`.
  - A step reads the file of its model anew and takes the ID of an imported model from `shared`; the demo model has a fixed one. Before, the suite looked both up between the steps.
  - What a step gives to a later one goes through `shared`: the fingerprint of the dataset, the versions that the read models answered, and the rename that the next three steps of the operations smoke conflict with and undo.
  - The fingerprint is read as the test scripts, with their certificate, by the same code.
  - Both files are type-checked.
- **`tests/integration/smoke/archi-labels.mjs`** is the table: per label its view, its component, its expression, and the text that Archi shows. `expectedLabels` refuses a file whose label expressions are not those of the table.
- **`scripts/lib/app-api-session.mjs`:** `createSession` holds a session and renews it, without a patch of anything; the suite gives it to the admin's client. `useToken`, which lent a role's token to a part of the suite, is gone, and so is the list of tokens by role in `roles.mjs`.
- **What stays there for other scripts:** `installSession`, now on top of `createSession`, for the eight measure scripts, `make-formatting-model.mjs`, and `scripts/record-web-fixtures.mjs`. `measure-exchange.mjs`, `measure-reads.mjs`, and `measure-validation.mjs` take `reportedCalls` from its new place, and `scripts/healthydata-fingerprint.mjs` hands `datasetFingerprint` a client.
- **`scripts/typecheck-pending.json`** loses three files: the suite and the two smokes (46 to 43).
- **`scripts/lib/read-smoke.test.mjs`** (new): the table against the two files, against `core`, and against the app-api in process over Trilibre in memory; who calls; a model that no import gave; and what the read smoke keeps between its steps. The tests of the session and of the fingerprint follow their functions.
- `docs/testing.md` lists the modules and says where the labels come from. `AGENTS.md` and `docs/healthydata-authentication-plan.md` name the new path of the read smoke.

## The label oracle

- **What was wrong.** The expected labels came from `renderLabel` of `core`, which the app-api calls too, so an error in it passed. With the name of a class as Archi stores it in place of the one it shows, the step passed on "Shown name (AssignmentRelationship)". The app-api's own function that the oracle imported was never called, as no label of the two models uses `${documentation}`.
- **Where the texts come from.** Archi 5.5's own images of the two views show all three (`tests/gui/fixtures/archi-5.5/kitchen-sink/`), and its classes give them too:

| Component | Expression | What Archi shows | By |
| --- | --- | --- | --- |
| `id-av-label`, a business object | `${name}\n(${type})\n${property:Category}` | Business Object, (Business Object), and business, on three lines | `NameRenderer`, `TypeRenderer`, `PropertiesRenderer` |
| `id-av-specialization`, a business actor | `${name}: ${specialization}` | Customer: Customer | `NameRenderer`, `SpecializationRenderer` |
| `id-cv-assignment`, a connection | `${name} (${type})` | Shown name (Assignment relation) | `NameRenderer`, `TypeRenderer` |

- **Other models.** Of the model files in the repository, only the formatting model has labels besides, and the suite does not read it. The demo model has none.
- **Labels of folders.** A folder can have an expression too, which the model tree shows for what the folder holds. No folder of the two files has one, so the read smoke never checked such a text, though `docs/testing.md` said so. The code for it is gone; a folder with an expression is refused like any label that the table lacks. The unit tests of `core` and of the app-api's reader cover these texts, and the operations smoke asks for the preview of one.

## What differs

- **A model that is not there is said.** Without the kitchen sink, the suite left its steps out, and without Archisurance the whole operations smoke; only the floor of passed steps told. Each of those steps says now which model it misses.
- **No smoke runs as somebody else.** Without a token of the reader or the editor, its smoke ran as the admin. Its steps are skipped now, after the step that failed to sign the roles in.
- **The step on the versions** of a model needs those of its folders, its concepts, and its views, and is skipped when one of the three steps that read them failed. It compared what had been read until then before.

## Archi

Nothing ported. The table names the classes it was read from: `TextRenderer`, `AbstractTextRenderer`, `NameRenderer`, `TypeRenderer`, `SpecializationRenderer`, and `PropertiesRenderer` in `com.archimatetool.editor/src/com/archimatetool/editor/ui/textrender/`, and `ArchiLabelProvider`.

## Validation

- **The smoke suite before and after,** each on a fresh smoke stack with Trilibre at `337f3a1` (`origin/main`): 174 of 174 steps, none skipped, in both. A recorder outside the repository noted every call with its method, address, headers, body, caller, certificate, and status, and every assert that a step evaluated.
  - The names of the steps and their order are the same, and so are the 3,476 calls, step by step, with their caller and their status. The two smokes make 2,299 of them: 1,800 as the reader, 369 as the editor, and 130 as the test scripts, for the fingerprint.
  - The asserts are the same step by step, 10,048 before and 10,050 after: the two steps on the views have one more each, that the table has the labels of the file.
  - Only what every run makes anew differs: IDs, codes, generated passwords, the size of a zip, the order in which the read smoke asks for versions, and the order of calls that run side by side.
- **The source before and after:** 53 steps with the same names in the same order, 290 asserts of which 284 are the same text, and the same 30 time limits. Two asserts are those of the label oracle. Two of the other four name a variable otherwise. The last two say the same of what is there, and changed for the type check: without a losing answer, the one on two edits at once fails by its own message in place of a type error, and the one on the bytes of an image stands behind the check that the image is there.
- **34 mutations,** each found by a unit test, lint, or the type check. For the label oracle: `core` names a class as Archi stores it, or leaves the specialization out; the app-api leaves a label out, answers the expression, or loses the line breaks; the table lacks a label, has another text, or is not held against the file; a label more or one of a folder passes; and the step does not look at the labels. Of the rest: a smoke that calls as somebody else, a missing model that is not said, a changed dataset that passes, a fingerprint of one page or without its hash, a session that is not renewed, a smoke that leaves the suite, and a variable beside the steps.
- `pnpm check` with `CI=true` passes: 7,597 unit tests in 434 files (2 skipped) and 32 performance tests.
- Not run: the GUI tests, as nothing of the app-api or the web changes; `pnpm healthydata:fingerprint`, whose call of `datasetFingerprint` changed (the review ran it: `commit-summary-322-read-and-operations-smoke-review-fixes.md`); and the measure scripts and the two that write fixtures, which keep `installSession` as it was. Its unit tests cover it.

## Known limitations and follow-up

- Part 4 of #322: a shared module for the measure scripts, `make-formatting-model.mjs`, and `record-web-fixtures.mjs`, after which `installSession` goes.
