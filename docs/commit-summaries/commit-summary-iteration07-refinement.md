# Commit summary: iteration 7, refinement

## Scope

Workset 1 of iteration 7 (workbench, model tree, and properties, read-only), on the branch `iteration07` from `main` at `432f48c`, which the user asked for on 2026-10-10. The iteration is refined into eleven worksets. Documentation only.

## Sources studied

- `docs/development-plan.md` (iteration 7, and what iterations 5 and 6 left to it);
- the GUI slice protocol of the development agreements §11 and the open decision G of §12;
- technology choices §4;
- archi-analysis §6 (user interface);
- the read contracts of the app-api (`apps/app-api/src/models/read-contract.ts`).
- **Archi sources:**
  - the model tree: `views/tree/TreeModelViewer`, `TreeViewpointFilterProvider`, and `views/tree/search/SearchFilter` and `SearchWidget`;
  - labels and icons: `ui/ArchiLabelProvider`, `ui/IArchiImages`, the UI providers, and the 148 icon files of `img/archimate/`;
  - the properties: `propertysections/` (`AbstractNameDocumentationSection`, `UserPropertiesSection`, `SpecializationSection`, `ViewpointSection`, `UsedInViewsSection`, `UsedInRelationshipsSection`) and the property tabs of the editor's `plugin.xml`;
  - the hints: `com.archimatetool.help`, its `plugin.xml` (109 hint registrations) and `hints/` (110 pages).

## Findings

- **Most contracts exist.** The read models of iteration 5 and the import and export of iteration 4 cover the model library, the tree, the properties of the model, concepts, and views, the analysis, and the search. Missing:
  - the documentation and properties of a folder;
  - the types of a relationship's ends in a tree node, which the viewpoint filter needs;
  - a limit with a count on the search (backlog of iteration 5);
  - a typed web client with fixtures for the mock step of the GUI slices.
- **Archi's viewpoint filter in the tree** greys, by default, every concept that the viewpoint of the active view does not allow. A relationship is greyed when either of its ends is not allowed.
- **Licences:**
  - Archi's icons (editor plug-in) and hint pages (help plug-in) are MIT and are used with attribution, copied or converted by generators.
  - The libraries of technology choices §4 are all permissive.
- **The editor area can show views now.** The own engine of ADR-0012 and the notation exist, so the workbench opens views read-only in tabs; iteration 8 completes the rendering. JointJS leaves the web app first.
- **Decision G.** The GUI is built in English with an i18n structure, the recommended option. ADR-0013 proposes it at the close.

## Worksets

1. this refinement;
2. the removal of JointJS;
3. the contracts of the workbench;
4. the workbench shell;
5. the model tree;
6. the tree filters;
7. the properties panel;
8. views in the editor area;
9. the hints panel;
10. GUI tests;
11. the close.

## Main changes

- `docs/todo.md`:
  - iteration 7 with its worksets;
  - the preview's install profile;
  - the reference exports and decision G under "Waiting for the user";
  - the next step.
- `docs/development-plan.md`: the refinement of iteration 7.

## Validation

- `pnpm format:check` and `git diff --check`: passed. Documentation only, so no tests were run.
- **Smoke tests:** not affected. **Preview:** no update needed.
- **HealthyData:** `main` `a896b3c`.
