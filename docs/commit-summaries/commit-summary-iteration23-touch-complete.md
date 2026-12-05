# Commit summary: the touch shell checked complete, named Modern UI, and the first shell (iteration 23, T11, first pull request)

## Scope

This is the first pull request of #179 (T11), on the branch `feat/179-touch-shell-complete` from `main` at `09656d5`, the merge of #205. It refers to the issue and does not close it: the measurement of the plan's section 2.13 needs #73 of the performance plan, and closes T11 after it. #74 was done before (#190).

It also takes two decisions of the user of 2026-11-25:

- the touch shell is named "Modern UI" in the interface;
- Modern UI is the first shell of every browser that remembers none.

They replace the plan's first choice by a coarse pointer (decisions 15 and 16 of `docs/touch-shell-plan.md`).

## Changes

- **The check of every row of the plan's section 2.7:** a table after it names each row's GUI flow in the touch projects. Where a function has none, it names the unit test or the classic flow of the shared code that covers it, or the reason why there is none.
- **The grey of a concept outside the open view's viewpoint,** which the check found missing in the folder view:
  - The folder view now greys such a concept, as the classic tree does (`touch/Browse.tsx`, `touch/FolderView.tsx`, `touch/TouchModel.tsx`).
  - It uses Archi's filter as `model/treeItems.ts` has it (TreeViewpointFilterProvider): an element whose type the viewpoint does not allow, and a relationship whose source or target type it does not allow.
- **Modern UI:**
  - The switch in the classic shell's user menu and the loading text name the touch shell "Modern UI" (`packages/texts`). The switch back in `⋯` stays "Classic Interface".
  - A browser that remembers no shell, or whose stored value is unknown or cannot be read, starts in it, whatever its pointer (`shells/shell.ts`). A switch to the classic shell is remembered.
  - The stored value stays `touch`, so that a browser keeps what it remembered before.
- **The tests of the classic shell remember the classic shell:**
  - the unit tests that render the app in it, by `useClassicShell()` (`apps/web/test/render.tsx`);
  - the GUI suite's storage state, which the global setup writes;
  - its contexts without a session, by `SIGNED_OUT` (`tests/gui/auth.ts`).

  The touch shell's flows remember the touch shell, as before.
- **A WebKit run of the touch flows** (`tests/gui/playwright.webkit.config.ts`, `pnpm test:gui:webkit`): WebKit's iPhone 14 and iPad, under the touch projects' names. It cannot run yet, for two reasons:
  - The host lacks WebKit's libraries, which need root.
  - The flows' gestures (`tests/gui/touch.ts`) use Chromium's touch input, so in WebKit only the flows of plain taps run as they are.

  Both are #206.
- **Documents of the plan's section 7:**
  - `docs/testing.md`: the first shell in the GUI suite, the WebKit run, and the new flows;
  - `README.md`: the roadmap;
  - `docs/archi-analysis.md` §2: the workbench as two shells;
  - the plan: §2.7's check, §2.8's switch and first choice, decisions 15 and 16, the table of issues, and T11's result;
  - `docs/adr/README.md`: the index row of the plan's decisions.

## Archi sources

The grey of the folder view uses Archi's TreeViewpointFilterProvider (`archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/TreeViewpointFilterProvider.java`), as ported in `model/treeItems.ts` before. Nothing is newly ported.

## The agent's review before the pull request

The agent's own review at high effort ran on the work before it was committed. Each finding was first refuted where possible:

1. **The WebKit run cannot pass as written,** as the flows' gestures use Chromium's touch input. **Fixed in the documents**, which said it was ready. The gestures in WebKit are #206.
2. **The documents called the WebKit run ready.** **Fixed** with finding 1.
3. **The workset had no commit summary.** **Fixed:** this is it.
4. **The plan's §2.8 named the classic shell's switch `Touch interface`.** **Fixed:** Modern UI.
5. **No test covered an unknown stored value, or a storage that cannot be read.** **Fixed:** `touchShell.test.tsx`.
6. **No GUI flow checked the first shell with a mouse,** as the desktop project skips the touch flows. **Fixed:** `shell-choice.spec.ts` on the desktop, with a switch to the classic interface remembered after a reload, and the classic menu's "Modern UI".
7. **The grey was tested for an element only, not for a relationship.** **Fixed:** `touchMenus.test.tsx`.
8. **The tests of the handover switched to the touch shell while it was already shown.** **Fixed:** they start from the classic shell.
9. **The classic shell's setup was copied into three unit tests.** **Fixed:** `useClassicShell()`. The touch flows' own setup of the touch shell is kept per flow, as before.
10. **TouchModel read the view's viewpoint its own way.** Kept: it reads it as `TouchView` does.

## Validation

- **`pnpm check`** passed: 3150 unit tests, with 1 skipped, in 271 files, and the performance tests.
- **The smoke stack**, with HealthyData at `origin/main` `ebe153d`:
  - every touch shell flow and the new `shell-choice.spec.ts`: 77 passed and 5 skipped;
  - the full GUI suite: 204 passed and 5 skipped. Its classic flows now remember the classic shell;
  - the integration smoke suite, on the work before the review's fixes, which change no contract: 150 of 151 steps. The one failure is the contract step, which HealthyData's `ebe153d` broke for every branch; #207 (#208) follows it, and passed 151 of 151 there.
- **The WebKit run** did not run (#206).
- **The preview** is rolled out after the merge, for the user's check on a tablet and a phone, which T11's acceptance asks for.

## Limitations and follow-up

- The measurement of section 2.13 after #73, which closes T11.
- The WebKit run (#206).
