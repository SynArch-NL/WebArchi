# Commit summary: iteration 15, refinement

## Scope

Workset 1 of iteration 15 (specializations, the Properties Manager, and images; phase D, milestone M3). The user merged pull request #18 of iteration 14 (`c2805b3`) and asked on 2026-10-16 to go on with iteration 15. This workset is on the branch `iteration15`, made from `main` at `c2805b3`. It refines the iteration into ten worksets and changes documentation only.

## Sources studied

- **The agreements:**
  - `AGENTS.md` and `docs/development-agreements.md`: storage limits (§3), mutations and undo (§7), the budgets (§9), and the GUI slice protocol (§11);
  - ADR-0007 (the mapping of specializations, properties, and images, and decision K), ADR-0011 (the image route), and ADR-0014 (one operation route, versions per object, and the inverse of every operation);
  - `docs/archi-analysis.md` §3.2, §3.4, §5.2, §6.3, and §10, and the iteration 15 entry of the development plan.
- **WebArchi today:**
  - **Storage** (`packages/model-rdf`, `packages/semantic-install`): `mdl:Profile` at `<model>/profile/<id>` with its name, concept type, `specialization` flag, and optional image path, referred to by `mdl:profile` (at most one per concept, by the shapes); `mdl:Property` at `<owner>/property/<index>`, the model's metadata entries at `<model>/metadata/entry/<index>`, an empty key not stored; `mdl:Image` at `<model>/image/<path>` with its path and either its SVG source or its bytes, at most 2 MiB, checked only when a whole model is mapped.
  - **`packages/archimate-io`:** archives are read and written as Archi does (`model.xml` and `images/`, only the images in use written); `createImagePath`, `imageFormat`, and `addImage` port Archi's archive manager, but `imageFormat` and `addImage` refuse SVG, and no production code uses them.
  - **`apps/app-api`:**
    - 39 operations and `compound`: `setSpecialization`, and `createElement` and `createRelationship` with a specialization; `addProperty`, `setProperty`, `removeProperty`, `moveProperty`, `sortProperties`, and `setProperties` on one object; `setFormat` with an image that the model holds; a paste into another model that matches or copies specializations and copies images, naming a moved image `images/id-…`.
    - A specialization has no version and is no operation target; the model's read lists the specializations without the `specialization` flag or their usage.
    - The images read lists every stored image with its size; the image route serves an image as immutable for a year, so a path never gets other bytes.
    - The property keys read lists the keys that are more than white space, without their usage, and counts the metadata entries too.
  - **`apps/web`:** the specialization combo (without " ... "), the Specializations group of the palette and the specializations in New ▸ (with the class's icon), the Properties tab of the model, folders, concepts, and views (with "Manage... comes with iteration 15" in its header), the read-only properties of a group, note, image, or plain connection, and the image gallery with the model's own images.
- **Archi sources** (Archi's own code, MIT; `com.archimatetool.editor` unless named otherwise):
  - `tools/ProfilesManagerDialog` and its messages, `actions/ShowProfilesManagerHandler`, and `plugin.xml` (the Tools menu);
  - `propertysections/SpecializationSection`, `UserPropertiesSection`, `UserPropertiesManagerDialog`, `ImageChooserSection`, `ImageManagerDialog`, `IconSection`, `IconVisibleSection`, `ImageSourceSection`, and `DiagramModelImageSection`; `model/commands/SetProfileCommand`;
  - `model/IArchiveManager`, `model/impl/ArchiveManager`, `ByteArrayStorage`, and `EditorModelManager`; `ui/ImageFactory`;
  - `diagram/ArchimateDiagramEditorPalette`, `diagram/ArchimateDiagramModelFactory`, `diagram/figures/IconicDelegate`, `views/tree/actions/TreeModelViewActionFactory`, and `diagram/actions/NewElementHandler`;
  - `com.archimatetool.model`: `IProfile`, `IProfiles`, `IMetadata`, `archimate.ecore`, and `util/ArchimateModelUtils`;
  - the help page `image_chooser`.
- **The reference tests:** `ArchiveManagerTests`, `ByteArrayStorageTests`, `IArchiveManagerTests`, `ImageFactoryTests`, `ModelCheckerTests` (profiles), `ProfileTests`, `ArchimateModelUtilsTests`, `ArchimateConceptTests`, and `DiagramModelArchimateObjectTests`. Archi has no tests of the managers, the specialization combo, the gallery, the image sections, or the palette.

## Findings

- **The Specializations Manager edits a working copy and applies it as one "Change Specializations":** changed specializations keep their IDs, new ones are appended, and deleted ones are first taken from their concepts. A name is accepted when it differs only in case, or when it is not blank and unique per concept type ignoring case; anything else is refused without a message. The type of a specialization in use cannot change; only element types other than Junction can have an image. Delete always asks.
- **The Properties Manager** counts every property in the model by its exact key, the empty key included, and applies renames first and then deletes, per property, as one "Change Properties". A rename onto an existing key merges the two; nothing is validated. It also counts the model's metadata entries, whose delete fails in Archi, as their container has no user properties.
- **Archi keeps image bytes once:** bytes that the model holds already keep their path, whatever the file's name; a path in use gets a new one of Archi's form with the file's extension in lower case. Archi takes any file its image library can read, with no limit of size. Its gallery shows the images in use of the open models that have any, the smallest first, and "Open from File..."; the images in use are saved, the others dropped.
- **A specialization's image** is drawn by an element whose image source is "From Specialization" (the default), in place of its own image; it is also the specialization's icon in the palette and New ▸, fitted into 16 pixels. Relationships and Junctions have none.
- **WebArchi's gaps:** a specialization needs a version of its own to be an operation target, and the inverse of a delete must give it back to its concepts; the 2 MiB of decision K is checked only for a whole model; images are written only by an import and a paste; the properties of diagram components are read-only in the web although the app-api edits them.

## Choices, with a default until the user decides otherwise

- **The managers are in the model tree's menu,** after Generate View For..., where Archi's Tools menu has them; Manage... and " ... " open them as in Archi.
- **An image is at most 2 MiB,** a PNG, JPEG, GIF, BMP, TIFF, or ICO file by its first bytes, or an SVG file as text.
- **The gallery shows every image that the model holds, used or not, and deletes one that no object uses;** the export writes only the images in use, as Archi saves them.
- **The gallery offers the images of the library's other models.**
- **Set Image with a new file is one edit,** whose undo takes the image away again.
- **The Specializations Manager conflicts as a whole** when one of its specializations changed meanwhile.
- **The Properties Manager changes user properties only,** not the model's metadata entries.
- **The Properties tab of a group, note, image, or plain connection becomes editable.**

## Worksets

1. this refinement;
2. the rules in `core`, with Archi's tests;
3. images in the app-api;
4. specializations in the app-api;
5. property keys in the app-api;
6. images in the GUI;
7. the Specializations Manager;
8. the Properties Manager;
9. the acceptance;
10. the close.

## Main changes

- **`docs/todo.md`:**
  - iteration 15, with its worksets and the choices of the refinement;
  - the merge of iteration 14;
  - the next step.
- **`docs/development-plan.md`:** the goal, the acceptance, and the refinement of iteration 15.

## Validation

- **`pnpm check`:** passed on the new branch before this workset, as a baseline: 1864 tests in 154 files and the 6 performance budgets.
- **`pnpm format:check` and `git diff --check`:** passed. This workset changes documentation only, so no tests were run after it.
- **Smoke tests:** not affected.
- **Preview:** no update needed for this workset.
- **HealthyData:** `main` `a7c0f3a`, the revision of `origin/main` on 2026-10-16. `pnpm healthydata:check` was not run for this documentation-only workset.

## Known limitations and follow-up

- The user can revise the choices above at the iteration's check-in; until then the worksets follow them.
- The size of the iteration grows from M to L: the managers, the upload, and the operations behind them make ten worksets.
