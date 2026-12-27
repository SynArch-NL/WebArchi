# Commit summary: a GUI flow opens a submenu with the pointer alone (#610)

Closes #610.

## Scope

The Magic Connector's flow in `tests/gui/specs/connections.spec.ts` failed now and then at its click on Business while the code was correct. The submenu of Business has no room beside its item and lies over it. Playwright's click moves the pointer and then presses; when the page showed the submenu between the two, the submenu took the press, and every retry after that. The flow now opens a submenu in a way that has no such race, and so does every other flow that opened one with a click. Tests and their document change; the menus do not.

## Main changes

- **`tests/gui/support.ts`:** `openSubmenu(page, name)`, new. It moves the pointer over the edge of the menu to the submenu's item, as a mouse goes, waits until the submenu shows, and returns it. It makes no press. A submenu that is open already, by a press or a key, stays as it is.
- **The flows that clicked an item with a submenu,** 13 tests in ten specs, use it:
  - the Magic Connector's two levels and Connection Router ▸ (`connections.spec.ts`);
  - New ▸, Order ▸, and Connection Router ▸ (`acceptance.spec.ts`), New ▸ (`editing.spec.ts`, `visual.spec.ts`), Order ▸ and Position ▸ (`diagram-editing.spec.ts`), and Position ▸ (`formatting.spec.ts`);
  - Import ▸ (`csv.spec.ts`, `import-model.spec.ts`) and Export ▸ (`exchange.spec.ts`, `tree.spec.ts`).
- **`docs/testing.md`,** "GUI tests": that a flow opens a submenu with this helper, and why.

## Choices

- **The pointer alone, not a press as well.** With one gesture there is no order to get wrong. A press as a second way would hide it when the pointer no longer opens a submenu. The old flows hid that too, as a click does both. The press is held by the web's unit tests, which click the item without a pointer that arrives first, and since the review also after one (`apps/web/test/contextMenu.test.tsx`).
- **Over the edge of the menu, not in one jump.** The first version of the helper jumped to the item, and failed once on the smoke stack at New ▸. That run left no trace of the pointer, but the same failure came back without a stack, and there its cause showed: the tree had just read the folder and taken away its "Reading…", which was under the pointer. The browser then reports that the pointer enters the item without having left anything, and React passes that over, so the menu does not hear of it. After the edge, the pointer leaves something that is there.
- **No check by Playwright that the item gets the pointer** (`force`), as the submenu may take the item's place at once. When something else lies over the item, no submenu opens and the helper fails, with a message that names the submenu.

## The comparable places

- **The touch shell** has no such place: an entry that opens another menu closes the menu it is in, nothing opens by resting, and its flows tap. They stay as they are.
- **The measurements and the comparison with Archi's images** open no menu.

## Archi

Nothing ported.

## Validation

**In headless Chromium, without a stack.** The built web ran on its own recorded answers (`apps/web/test/mocks/handlers.ts`), up to the operation or the dialog that a menu's choice asks for. These tests were temporary and are not committed. The load was 15 to 25 on 16 processors.

| The Magic Connector's menu, 20 runs each where no number is given | The old click | `openSubmenu` |
| --- | --- | --- |
| The pointer opens the submenu, 300 ms, then the press or the next step | 20 blocked: the menu Business "subtree intercepts pointer events" | 20 passed |
| A press opens it, while the page gets nothing of the pointer's arrival | not run | 20 passed |
| As the flow is, no order forced | 39 of 40 passed, 1 failed as in #610 | 20 passed |

- **What was under the pointer goes at the moment that the pointer moves:** one jump to New ▸ opened nothing in 17 of 40 runs, and over the edge New ▸ opened in 40 of 40. With answers that come up to 250 ms late, one jump failed in 6 of 200 runs and the helper in none of 400.
- **Every submenu that the suite opens,** with such late answers and the final helper: 20 of 20 runs for each of Order ▸, Position ▸, Connection Router ▸, Import ▸ (both entries), and Export ▸, and 40 of 40 for New ▸.
- **The helper hides no defect:** with the pointer's arrival kept from the page, and with an element laid over the window, it fails, and names the submenu.
- **The press is held:** with the press on an item no longer opening its submenu, the test of Order ▸ in `apps/web/test/views.test.tsx` fails.

**On the smoke stack,** one run, with the first version of the helper and Trilibre at `origin/main` (`337f3a1`):

- the smoke suite: 174 of 174 steps passed;
- the Magic Connector's flow: 20 of 20 as it is committed, and 20 of 20 in a temporary copy in which a press opened both submenus before the pointer could;
- the changed flows, 14 runs with the two themes of `visual.spec.ts`: 13 passed, and "the editing states" failed in the light theme at New ▸, which led to the way over the edge.

**Not run:** the final version of the helper on the smoke stack. The pull request's CI runs the smoke suite and the whole GUI suite with it.

`pnpm check` passes: 7,325 unit tests (2 skipped) and 32 performance tests.

## Known limitations and follow-up

The menus are as they were, as #610 leaves them out:

- a press on an item that its submenu covers chooses what lies there;
- a submenu does not open by the pointer when what was under it went just before, until the pointer leaves the item and comes back. A press opens it.
