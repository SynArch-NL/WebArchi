# Commit summary: the editor's context and its operations on one object are modules of their own (#315)

Refs #315: the first of five steps in which `apps/app-api/src/models/operations.ts` is split along its dispatch, after the shared queries (`commit-summary-315-model-queries.md`) and the guard tests (`commit-summary-315-editor-guard-tests.md`).

## Scope

- What the parts of the editor share, in modules of its own, and one object with it that every part takes.
- The operations on the texts, the attributes, the properties, and the formats of one object, the function `changeText` of 430 lines.
- No answer, no error, and no call to Trilibre changes, nor their order.

## Changes

- **`apps/app-api/src/models/editor/`,** what the parts share:
  - `errors.ts`: `OperationError` with its codes, a failure of the storage and of the metamodel as one, and what a message calls a target;
  - `request-checks.ts`: what is asked of an operation by itself, whatever the model holds, and of its inverse before anything is written;
  - `list-places.ts`: `ListPlaces`;
  - `context.ts`: the context that a part takes (`EditorContext`: the client, the queries, the base IRI, the actor, the snapshot, the last change, and the installed rules and viewpoints), what a part answers (`Built`), and `isModel` and `assertModel`, the check that the model is stored, which was written out 15 times;
  - `stored-checks.ts`: the checks of an image and of a specialization, which more than one part asks;
  - `object-edit.ts`: the edit of one object, from its snapshot to the change.
- **`apps/app-api/src/models/editor/parts/`,** one module per group of operations: `text.ts`, `attributes.ts`, `properties.ts`, and `format.ts`.
- **`operations.ts`** goes from 6,281 lines to 5,027. Its dispatch names every type, where the text operations were the rest, so an operation without a part fails the type check.
- **The direction:** nothing in `editor/` imports a part or the editor (`editor-parts-apart` in `.dependency-cruiser.cjs`, with its test in `scripts/lib/architecture-rules.test.mjs`).
- **Lists:** one long function fewer in the editor (`eslint-suppressions.json`, 9 there and 75 in all) and eight casts through `unknown` fewer (27 and 163). No entry is new.
- **File sizes:** `scripts/lib/model-file-sizes.test.mjs` records the size of the files of `apps/app-api/src/models`, as the issue asks: at most 1,000 lines, but three files with a number of their own that only goes down.
- `scripts/lib/mutants.mjs`: five new mutants, and two that follow `ListPlaces`.
- ADR-0014 has the design ("The editor in parts"). `AGENTS.md` and `docs/testing.md` name the two checks, and two plans the new places of `snapshot` and `lastChange`.

## What is not a pure move

`git diff --color-moved --color-moved-ws=allow-indentation-change` marks the rest as moved.

- **The check of the model:** ten builders and the snapshot call `assertModel`. The delete of objects keeps its own words and calls `isModel`, as do the delete of a model and the two dependency objects of `model-import.ts` and `change-id.ts`.
- **`changeText` is cut in four,** one function per part, each with its cases as they were. The helpers of its cases (`old`, `requireClass`, `requireInterface`) are made by `editedObject` in `object-edit.ts`, and a message takes the target from there. The question whether an object has properties stands at the top of the property operations, in place of a set of their types.
- **`buildText` is cut in two:** what every edit of one object does is `buildObjectEdit`, and the reads that only some need are in the parts, at the same moment, between the check of the version and the change.
- **`checkImage` and `checkProfile` take the client** as a parameter, and the parts take what they need from the context in place of the closure.
- **The dependency object of `model-import.ts`** takes the rules from the context, whose function is the same as the one written out there.
- **Eight casts through `unknown`** are gone: the fields of an object are read from a copy (`{ ...object }`), and the features and the properties have their type.
- **The import** of `OperationError` in `apps/app-api/src/routes/operations.ts`, and that of `ListPlaces` in two tests.

## Archi

Nothing new ported. The names of the Archi sources moved with the code: `RenameCommandHandler`, `AbstractECorePropertySection`, and `ArchimateModelSection` to `text.ts`; the sections of the relationships and the junction, and `SetProfileCommand`, to `attributes.ts` (and to `stored-checks.ts` for `canExecute`); `UserPropertiesSection` to `properties.ts`; `LabelRendererSection` and the format sections to `format.ts`; `EObjectFeatureCommand` to `object-edit.ts`.

## Validation

- The guard tests pass before and after the move, as do the tests from before: only two imports of a moved name change in them.
- **Mutations:** the 115 one-line changes of the guard tests' summary, made again in the moved code: the same are noticed, and the same four are left. The call of `assertModel`, taken out of each builder in turn, is noticed in all but that of a create, as before.
- `pnpm mutants` for the five new mutants and the two that moved: 7 killed.
- `pnpm check`: passed, with 6,785 unit tests (2 skipped) and the 32 timed tests.
- **The smoke suite** on a clean smoke stack with Trilibre `main` at `0c7ab0c`: 173 of 173 steps.
- Not run: the GUI flows, which run in CI; nothing of the web or of the contract changes.

## Known limitations and follow-up

- The four steps that are left, in #315. Images, profiles, and the property keys are next; `parts/properties.ts` is where the property keys go.
- `createModelEditor` and `builderFor` stay on the list of long functions until the last step.
