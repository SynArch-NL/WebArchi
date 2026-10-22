# Commit summary: a context menu keeps the entries it opened with

## Scope

A bug fix on branch `fix/context-menu-stable-entries`, from `main` at `ff73b1e` (the merge of pull request #28), on the user's request: the cause of the flaky GUI test `tests/gui/specs/exchange.spec.ts:79`, "exports from the model tree's Export menu with the options kept for the next time". It failed twice in CI with `locator.dispatchEvent: Test timeout of 60000ms exceeded` while the other 102 GUI tests passed (run 39609073999 of pull request #26 on 2026-10-21, run 39851022727 of pull request #28 on 2026-10-22, the second with the machine's smoke lock and nothing heavy beside it), and passed on both reruns.

## Cause

The traces of both failures (the `smoke-evidence` artifact of the first attempt) show the same sequence:

1. The test opens the demo model, waits for its heading only, and right-clicks the model in the tree while the tree still reads the model's folders (the row shows "Archisurance Reading…"; the read of `/api/models/demo-archisurance/tree` took 300 ms in the first run). The model is open but has no folders yet, so the menu offers Collapse and no Expand.
2. `TreeRows` computes the menu's entries again on every render. When the folders arrived just after the click on Export ▸, the model could open further (`hasExpandableNodes`) and the menu got Expand, one row above everything below it.
3. `ContextMenu` keeps its item in focus and its open submenu by their index in the entries. With one entry added before them, that index named Import ▸, the row above Export ▸, which now also lay under the pointer. Import ▸ was open instead of Export ▸ (in the second run the Export submenu was open first and then replaced), so the test waited for the Export submenu until its timeout.

This was a bug in the web, not in the test: a user who opened the model tree's menu while the tree was reading saw the rows move down under the pointer, and got Import ▸ where Export ▸ was opened, or the item above the one aimed at.

## Changes

- `apps/web/src/menu/ContextMenu.tsx`: a menu keeps the entries it opened with until it closes, as Archi fills a menu when it shows and does not change it while it is open (`TreeModelView.hookContextMenu`: a `MenuManager` with `setRemoveAllWhenShown(true)`, filled in its menu listener). The documentation of `entries` says so.
- `apps/web/test/contextMenu.test.tsx`: a menu that gets an entry added before its open submenu keeps its items, the open submenu, and the item in focus, and chooses the item in focus. Before the fix it showed the added entry.
- `tests/gui/specs/tree.spec.ts`: a GUI test holds back the read of the model's folders until Export ▸ is open, then releases it. The menu keeps the items it opened with, Export ▸ stays open, and its first item keeps the focus. Before the fix it failed with Expand added to the items.
- `tests/gui/specs/exchange.spec.ts` is unchanged: it opens the menu as a user may, while the tree reads.
- `docs/testing.md`: the tree's GUI tests name the menu while the tree reads.
- `docs/todo.md`: this workset.

Comparable paths checked (`AGENTS.md`, "Bugs and regression control"):

- Every context menu of the web goes through `ContextMenu`, so the fix applies to all of them: the model tree, the view editor's menu and the Magic Connector's menu, the Validator, the Properties table, the format menus of the properties panel, and the library's Export menu. None of them needs entries that change while it is open. The view editor already took its menu's state when the menu opened. Each caller's actions act on the current state and check it, as their keys do, so an entry kept from the opening does nothing wrong.
- The other GUI tests that right-click the model in the tree (`import-model.spec.ts`, `csv.spec.ts`, `templates.spec.ts`) open the model with `openModel`, which waits until the Views folder is open. The model's folders are then read before the menu opens. Only `exchange.spec.ts:79` opened the menu while the tree read.

No Archi source was ported; the behaviour follows Archi's menus.

## Validation

HealthyData `main` `b23f8a2` (the merge of HealthyData pull request #35), verified with `pnpm healthydata:check`. Every stack run below used a clean smoke stack (`pnpm stack:test:down` and `pnpm stack:test:up`) under the machine's smoke lock.

Before the fix (the web of `ff73b1e`):

- `exchange.spec.ts:79` with `--repeat-each 20`: 3 of 20 failed, with the same error and the same page as in CI (Import ▸ open, no Export submenu).
- A temporary test (not committed) with the steps of `exchange.spec.ts:79` and the tree's read held back until after the click on Export ▸: failed with the same error.
- The new GUI test failed (Expand added to the items), and the new unit test failed.

After the fix:

- The temporary test with the held read: passed.
- The new GUI test: passed.
- `exchange.spec.ts:79` with `--repeat-each 40`: 40 of 40 passed. With the 3 in 20 failures before the fix, all 40 passing by chance would have a probability of about 0.85^40, or 0.15 %.
- The smoke suite (`pnpm smoke:integration`): 101 of 101 steps passed.
- The full GUI suite (`pnpm test:gui`), once: 104 of 104 passed, the new test included.
- After the full suite, the new GUI test got a wait for the menu before it reads the items, and the check that the menu opened without Expand. On a clean smoke stack again, that final version passed 10 of 10 (`--repeat-each 10`), `tree.spec.ts` and `exchange.spec.ts` passed 8 of 8, and `exchange.spec.ts:79` passed 20 of 20 more (`--repeat-each 20`).
- `pnpm check` under the machine's smoke lock before this commit: passed (unit tests 2,293 of 2,293, performance tests 10 of 10).
- The unit test file `apps/web/test/contextMenu.test.tsx`: 7 of 7 passed with the fix; without it, the new test failed.

## Known limitations and follow-up

- A menu opened while the tree is still reading has no Expand until it is opened again, because it shows the entries as they were at its opening.
- The preview was not rolled out, at the user's instruction for this task. `AGENTS.md` asks for `pnpm stack:preview:update` after a change to the web, so that waits for the user.
