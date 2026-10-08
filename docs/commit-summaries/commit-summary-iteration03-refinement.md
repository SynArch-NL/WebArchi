# Commit summary: iteration 3, refinement

## Scope

Workset 2 of iteration 3: the Archi sources for `.archimate` reading and writing were studied, and iteration 3 is refined into twelve worksets in `docs/todo.md`.

## Main changes

- **`docs/todo.md`:** worksets 3 to 12 of iteration 3 (in-memory model, parser, archive format, compatibility handlers, ModelChecker, serialiser, canonical comparison and round trips, kitchen sink model, large model and performance budget, close) and the next step.
- **`docs/development-plan.md`, iteration 3:** a refinement section with the findings that shape the worksets.

## Archi sources studied

Relative to `archi-master/` at `fbfa447`, nothing ported yet:

- `com.archimatetool.model/src/com/archimatetool/model/util/ArchimateResourceFactory.java`, `ArchimateXMLProcessor.java`, `ConverterExtendedMetadata.java`, `ArchimateResource.java`, `ModelVersion.java`, `impl/ArchimateModel.java` (default folders and folder placement);
- `com.archimatetool.editor/src/com/archimatetool/editor/model/compatibility/**` (`ModelCompatibility` and the five handlers), the handler order in `com.archimatetool.editor/plugin.xml`, `model/ModelChecker.java`, `model/impl/ArchiveManager.java`;
- the test models in `tests/com.archimatetool.editor.tests/testdata/models/` and `tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate`.

## Validation

- Documentation only: `git diff --check` and the relative Markdown links checked.
- **Smoke tests:** not affected. **Preview:** no update needed.

## Limitations and follow-up

- Workset 10 needs the user: opening, checking, and saving the kitchen sink model in Archi 5.x desktop.
