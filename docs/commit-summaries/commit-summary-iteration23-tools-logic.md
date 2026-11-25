# Commit summary: the model's tools shared by both shells (iteration 23, T8, workset 1)

## Scope

This is the first workset of #176 (T8), on the branch `feat/176-touch-shell-tools` from `main` at `37686d1`, the merge of #195.

From T8 on, the touch shell has the model's tools (`docs/touch-shell-plan.md` §2.7):

- Find/Replace;
- the Validator;
- the hints;
- the Properties Manager and the Specializations Manager;
- the model's images;
- the model's appearance defaults and ARM settings.

That logic lived in the classic shell. As for T5 to T7, this workset moves it to shared modules without a change of behaviour. The touch shell follows in the next workset of the same pull request.

## Changes

- **Find/Replace:**
  - `workbench/findReplace.ts` moves to `model/findReplace.ts`, unchanged.
  - `workbench/FindReplaceDialog.tsx` moves to `dialog/FindReplaceDialog.tsx`, with its style. It now takes `canEdit` as a property, which the workbench gives it.
  - `workbench/views/viewFind.ts` moves to `views/viewFind.ts`, unchanged.
  - The model tree's provider becomes the shared find of a model (`model/modelFind.ts`, `useModelFind`). It takes the first selected object and what showing a match is. The tree's `useTreeFind` gives its selection and reveals the matches at their folders.
- **The Validator:**
  - `workbench/validator/validation.ts` moves to `model/validation.ts`, with the level icons (`LEVEL_ICONS`).
  - `rules.ts` moves to `model/validatorRules.ts`.
  - `ValidatorPreferences.tsx` moves to `dialog/ValidatorPreferences.tsx`, with its styles in a module of its own.
- **The hints:** the key of an object's hint (`hintKey`) and the read of the hints (`hintsQuery`) move to `model/hints.ts`.
- **The managers:** `PropertiesManager.tsx`, `SpecializationsManager.tsx`, and `ManagerDialogs.tsx` move to `dialog/`, with `Managers.module.css`. They now take the model as a property, where they asked the workbench for it. The chooser's drop-down (`MenuButton`) moves to `menu/MenuButton.tsx`, with its style, for the Specializations Manager and the classic properties panel.
- **The appearance defaults:**
  - the groups of the colours;
  - each item's colour, and whether the model sets it;
  - the defaults with a colour or a figure changed, and the edit of them.

  These move from `workbench/properties/AppearanceDefaultsTabs.tsx` to `model/appearanceDefaults.ts`. The ARM settings' logic was shared already (`model/armSettings.ts`).
- The classic files, the tests, and `THIRD_PARTY_NOTICES.md` follow the new places. The tests of the managers give the model, and the test of the hint key names only what it reads.

## Behaviour

Nothing can be observed in the classic shell:

- The moved code is the classic shell's.
- The workbench gives the dialogs what they asked it for before.
- The model tree's find gives the same first object and reveals the same matches.

## Archi sources

Nothing is newly ported. The moved code keeps its references to Archi's sources:

- TreeModelViewerFindReplaceProvider and FindReplaceDialog;
- ValidatorView and ValidatorPreferencePage;
- HintsView's `getHintForObject`;
- UserPropertiesManagerDialog and SpecializationsManagerDialog;
- ColoursPreferencePage and DiagramFiguresPreferencePage.

## Validation

The workset was validated alone, before the touch shell's workset was in the tree:

- **`pnpm check`** passed:
  - 3093 unit tests, with 1 skipped, in 266 files, and the performance tests;
  - the moved code's tests from their new places: Find/Replace, the view's find, the Validator, the hints, and both managers.
- **The smoke stack**, with HealthyData at `origin/main` `2bd69b6`:
  - the integration smoke suite: 151 of 151 steps;
  - the full GUI suite: 168 passed and 4 skipped.

  That HealthyData's build needs the fix of #196, its own ignore file for the Dockerfile, which was in the tree for the run and is not part of this commit. Since the run, only two comments changed: a CSS comment went with the chooser's style into `menu/MenuButton.module.css`.

## Limitations and follow-up

- The touch shell on this code is the next workset of #176.
