# Commit summary: iteration 3, the model checker

## Scope

Workset 7 of iteration 3: Archi's `ModelChecker` as `checkModel` in `packages/core`, and its report in the result of `loadArchimateFile`.

Archi runs the checker before it saves a model and refuses to save while it finds a problem (`EditorModelManager.saveModel`); it does not run it on open. WebArchi checks at import, so that the app-api (iteration 4) can refuse a broken model before storing it. The serialiser (workset 8) will refuse to write one, as Archi's save does.

## Main changes

- **`packages/core/src/model-checker.ts`:** `checkModel(model)` returns a list of problems. Each has a code, Archi's message, and the ID of the object concerned. The checks:
  - an empty identifier on any identifiable object, labelled with its name or the default name of its concept type;
  - the source and target of relationships: missing or orphaned;
  - the element of an ArchiMate diagram object: missing or orphaned;
  - the ends of every diagram connection: missing;
  - for ArchiMate connections:
    - the relationship: missing or orphaned;
    - the relationship's own ends: orphaned;
    - the diagram components at either end must show the relationship's source and target;
  - concepts and views must be in the top folder of their type or one of its subfolders;
  - a folder may only hold concepts and views;
  - a concept has at most one specialization profile, which must be a profile of the model with the concept's type;
  - **new in WebArchi:** an identifier that more than one object uses.

  References are IDs here, so "orphaned" means that no object of the model has the ID. The messages are Archi's own, so users of both tools see the same text.
- **`loadArchimateFile`** returns `modelCheck` with the problems of the loaded model, after the compatibility handlers and the default folders.
- **Tests** (21 new):
  - `ModelCheckerTests`, translated: identifiers, folders for elements, relationships, and views; relationships; diagram objects; connections; ArchiMate connections; folder children; profiles; multiple profiles;
  - duplicate identifiers;
  - all six readable test models of Archi pass the checker (`checkAll` on Archisurance in Archi's tests);
  - a model with a relationship in the Business folder is reported.
- **Documentation:** `THIRD_PARTY_NOTICES.md` and `docs/todo.md`. The next step in the todo no longer says that Archi checks every model it opens.

## Affected Archi sources

- Ported: `com.archimatetool.editor/src/com/archimatetool/editor/model/ModelChecker.java` and the `ModelChecker_*` messages of `messages.properties` in that folder.
- Tests translated: `ModelCheckerTests`.

## Deviations from Archi

| Archi | WebArchi | Reason |
| --- | --- | --- |
| Checks before saving | Checks at import as well; the serialiser follows in workset 8 | A broken model should not reach storage |
| `checkDiagramComponentInstanceCount` compares the diagram components with the reference count that Archi's EMF adapters keep | Left out | WebArchi keeps no such cache; the references themselves are checked |
| Duplicate identifiers are not checked | `DuplicateIdentifier` | IDs become IRIs in OneDB (iteration 4) and must be unique |
| A connection end is checked for being set | Also for being an object of the model | References are IDs, which can point nowhere |
| The label of an unnamed object is the default name of its UI provider | The default name of its concept type, or else its class name | The default names of concepts are generated (iteration 2); views and diagram objects get theirs with the notation |
| The extension hook `checkObject` | Left out | No plug-ins |

## Validation

- `pnpm check` (generator check, typecheck, lint, format, depcruise, 374 unit tests) with its own exit code: passed.
- Node loads `@webarchi/core` from its sources with the new module.
- **Smoke tests:** not affected. The app-api loads core but uses none of the new functions, and no app uses `archimate-io` yet. No stack test was run; HealthyData was not involved (the script-managed clone is at `e4bbfa1`, `origin/main`). **Preview:** no update needed.

## Limitations and follow-up

- The serialiser (workset 8) refuses a model with problems.
- The app-api's import (iteration 4) decides how to report the problems to the user.
