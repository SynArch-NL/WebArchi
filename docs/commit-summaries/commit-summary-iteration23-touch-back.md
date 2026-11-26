# Commit summary: back in the touch shell first cancels what is under way (#220)

## Scope

Issue #220, in milestone Iteration 23. The branch is `fix/220-back-cancels` from `main` at `9b54a1b`, the merge of #221.

In Modern UI, the touch shell, a phone's back button or gesture always navigated back. For example, back during a rename in place stored the typed name, because the name editor commits on blur, and went from the view to the overview of the views. The user decided on 2026-11-26 that back stays back, also for what is under way: it cancels actions and edits first (`touch-shell-plan.md`, decision 17).

## Changes

- **The layers of back** (`apps/web/src/shells/backLayers.tsx`, new). Something under way on the screen is a layer.
  - Each open layer has an entry of its own in the browser's history, above the entry of the screen and with its address. Back from it changes no route.
  - Back cancels the topmost layer, as Escape does, one layer per press.
  - A layer that closes otherwise takes its entry away again, so the next back leaves the screen at once.
  - An entry records how many layers it stands for, at the address it was made at (`layersOf`). The layers keep that number equal to the number of open layers whenever one opens or closes, and after each move through the history:
    - an entry left behind by a closed layer is passed at once, also when forward reaches it;
    - a layer that stays open after back, such as a busy dialog, gets its entry again;
    - after a reload, the entries of the layers that the reload closed are passed.
  - The touch shell provides the layers (`BackLayersProvider` in `touch/TouchShell.tsx`). Without the provider, a layer has no entry: the classic shell's back is unchanged.
- **What takes part:**
  - every react-aria overlay of the touch shell, by `<BackLayer />` within it (`touch/BackLayer.tsx`), which closes it by its own state, as Escape or a tap outside does. The overlays are:
    - the pickers and sheets: Add, the folder view, the search, Move To…, New View, an object's sheet, Add Multiple of the properties, the relationship questions after `⊕`, the Validator, and the view picker;
    - the `⋯` menus;
  - the point menu in both its forms (`touch/PointMenu.tsx`);
  - every modal `<dialog>` that Modern UI opens, shared with the classic shell. Back sends it its `cancel` event, as Escape does (`useDialogBackLayer`, in `useModalDialog` and in the dialogs with their own copy):
    - the questions (`ConfirmDialog`), with the exchange dialogs, ARM, and Generate View For… built on it;
    - the font and image choosers;
    - the Properties and Specializations Managers;
    - the template dialogs;
    - the access, account, and user dialogs;
  - the shared context menu (`menu/ContextMenu.tsx`) and Find/Replace;
  - the name editor in place (`views/LabelEditor.tsx`): back cancels without storing;
  - a typing in a field (`model/draft.ts`): back ends it without applying it, and the field shows the stored text again;
  - the details sheet where it covers the view, below 1024 px (`touch/TouchModel.tsx`): back folds it. The panel beside the view from 1024 px is not a layer.
- **The overview of the views** is the screen of a model without a view, not a layer. Back leaves it for the library. A view that opens, as by forward or a link, now closes it. Before, forward from the overview left it open over the view. Over a view, the view picker is a layer (`overView` in `touch/ViewPicker.tsx`).
- **A screen opened from a layer's entry takes that entry's place** (`navigate` in `routing.ts`). A picker that chooses a view therefore leaves no entry behind between the two views.
- **Documents:**
  - `docs/touch-shell-plan.md`: back in §2.2, decision 17, and the risk of the entries in §6;
  - `docs/adr/README.md`: the row of the plan's decisions;
  - `docs/testing.md`: the new GUI flow.

## Archi sources

None. Archi is a desktop application without a back button; this is the touch shell's own behaviour (decision 17).

## Tests

- **`apps/web/test/backLayers.test.ts`** (new): the entries over a history that the test moves through as a browser would:
  - an open layer's entry and its cancel by back;
  - the entry taken away when a layer closes otherwise;
  - several layers, the topmost first;
  - a layer that stays open;
  - a layer that opens while a move is under way;
  - an entry that a navigation left behind;
  - forward;
  - a reload;
  - no entries without the provider;
  - an entry's number at its own address only.
- **`apps/web/test/touchEdits.test.tsx`:** in the touch shell, back cancels a rename and keeps the view, which the next back leaves, and closes a menu and a dialog. Both tests fail without the provider.
- **`apps/web/test/render.tsx`:** each test starts with the history state of a new page. The test DOM keeps a state across changes of the hash, which a browser does not.
- **`tests/gui/specs/touch-shell-back.spec.ts`** (new), in the three touch projects:
  - a rename cancelled by back;
  - the `⋯` menu, a picker, and a dialog closed by back;
  - three nested layers closed one at a time;
  - a typing ended by back, and the covering sheet folded;
  - nothing left behind after Escape or a dialog's own button;
  - forward.

## The agent's review before the pull request

The agent's own review at high effort ran on the work before it was committed. Each finding was first refuted where possible:

1. **react-aria in the classic shell's bundle.** `BackLayer`, the only user of react-aria in the shared module, pulled react-aria into the bundle that the classic shell loads, through `routing.ts` and the shared dialogs.
   - **Fixed:** `BackLayer` moved into `touch/BackLayer.tsx`.
   - The production build now has react-aria in the touch shell's chunk only.
2. **A navigation while a move of the layers is under way could be undone by that move.** **Refuted:** no path was found where a layer closes and a navigation follows in the same task:
   - the navigations from a layer run in its handler, before the commit that closes it;
   - the others run after a request to the app-api.
3. **No GUI flow went back from a modal `<dialog>`.** **Fixed:** the flow closes the dialog of the CSV export by back.
4. **The overview's closing when a view opens was not in the issue.** **Fixed:** the issue's scope names it.
5. **An entry pushed again for a layer that stays open has no user activation.** Chrome's back button may skip such an entry. **Kept:** there is no tap to push it with. The plan's risks name it (§6).
6. **The typing's state in `useDraft` renders also in the classic shell.** **Refuted:** it renders once when a typing starts and once when it ends, not on every key.

## Validation

- **`pnpm check`** passed: 3177 unit tests, with 1 skipped, and the performance tests.
- **The smoke stack before the review's fixes**, with HealthyData at `origin/main` `f6071c6`:
  - `touch-shell-back.spec.ts`: 12 of 12;
  - the integration smoke suite: 151 of 151 steps;
  - the full GUI suite: 218 passed and 5 skipped.
- **After the review's fixes**, with the same HealthyData:
  - the web's unit tests: 568 passed;
  - every touch shell flow (`touch-shell`, the back flow with its dialog included): 88 passed and 5 skipped.

## Known limitations and follow-up work

- **Chrome's back button may skip an entry that the page added without a tap.** The layers' entries come from taps. A layer that opens by itself long after one has its entry from that tap.
- **Real devices were not checked.** On Chrome for Android, back on a modal `<dialog>` closes it as the browser's own close request; the layer then takes its entry away. That path was not run on a device.
- **Back in Browse goes to no parent folder.** It closes the folder view, as for every sheet; going up a folder by back was not part of #220.
