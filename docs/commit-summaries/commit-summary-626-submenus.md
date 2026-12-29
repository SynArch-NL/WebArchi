# Commit summary: the menus with submenus take a press and the keys as a user expects (#626)

Closes #626.

## Scope

Four defects of the classic shell's menus with submenus, all in `apps/web/src/menu/ContextMenu.tsx`: a press went to the submenu that lay over its item, the keys stopped after a press on the item of an open submenu and after the pointer went from one submenu to another, and a submenu did not open when what was under the pointer had just gone. The component is the one place of every such menu: New ▸, Import ▸, and Export ▸ of the model tree, Order ▸, Position ▸, and Connection Router ▸ of a view, and the Magic Connector's two levels.

## Main changes

- **One state for the whole menu.** Each list kept its own active entry and its own open submenu, and those of two lists could contradict each other. The menu now keeps one path: the place of the active entry in every list that shows. The submenu of an entry is open when the path goes on after it, and the last entry has the focus. The menu handles the keys once, at its root, for that last entry, so there is no list left that shows but takes no key.
- **A press gives no focus.** Only the path does. A press on the item of an open submenu, on a separator, or on a disabled entry leaves the focus where it is.
- **A submenu never lies over its item** (`besideItem`). It goes beside the item: to the right, or to the left where the right has no room, and the submenus of a submenu that went to the left go on to the left. Where neither side has room, as in a narrow window, it goes below or above the item, no higher than the room there. So a press or a tap where the pointer rests meets the item, which leaves the submenu open and chooses nothing.
- **An entry follows the moves of the pointer** (`onPointerMove`), not its arrival (`onPointerEnter`). When what was under the pointer has just gone, React tells of no arrival, but the move reaches the item.
- **A list without an entry that can be chosen** takes the focus itself, so Escape closes it.

The roles, `aria-haspopup`, `aria-expanded`, `aria-checked`, and the focus on the active entry are as they were, and so are the entries that an open menu keeps. The menus without submenus share the code and so gain two things: a press on a separator or a disabled entry no longer takes the keys away, and the third of the choices below.

No function of the component is over 150 lines any more: its entry leaves `eslint-suppressions.json`, and the total of `max-lines-per-function` in `scripts/lib/lint-listing.test.mjs` goes from 75 to 74.

## Choices

1. **Where a submenu without room goes: never over its item,** as the menus of the operating systems do, which Archi's menus are. Not chosen: to leave it over the item and to ignore a press just after it opened. That needs a time limit that is right for no user, and a second press would still choose an entry that the user did not see come.
2. **One path for the menu,** not a repair for each gesture in the lists that each held their own state. With one path the state in which no list takes the keys cannot come up.
3. **The moves of the pointer, not `pointerover`,** which would also tell of the item when what was under the pointer went. A first version used it, and in a narrow window Escape then opened the submenu of whatever entry lay under the resting pointer. A consequence: a menu that opens under a resting pointer starts at its first entry until the pointer moves, as the header of the component already said.

## Tests

- **`apps/web/test/contextMenu.test.tsx`:** the keys after a press and after a change of submenu, the pointer on and off the item of an open submenu, what comes under a resting pointer, a submenu with nothing to choose, and the eight cases of where a submenu lies.
- **The GUI flows:**
  - `connections.spec.ts`: in the Magic Connector's flow, a press on Business at the edge of the window, where its submenu shows, and then Arrow Down in it;
  - `tree.spec.ts`, new: from Import ▸ to Export ▸, a press on Export, and the arrows, Escape, and Enter after each;
  - `touch.spec.ts`, new: two taps on Export in a window without room beside it.
- **`openSubmenu` of `tests/gui/support.ts`** goes to the item in one jump, with Playwright's check that the item gets the pointer. The way over the edge of the menu and `force` (#610) worked round the first and the fourth defect. It still makes no press.
- `docs/testing.md`: how a flow opens a submenu, and the three flows.

## Archi

Nothing ported. Archi's menus are the native menus of the operating system (SWT), whose behaviour is the reference here. No deviation is added.

## Validation

**The defects in headless Chromium,** on the built web with its own recorded answers, without a stack (temporary tests, not committed):

| Gesture | Before | Now |
| --- | --- | --- |
| The pointer rests on Business at the edge of the window, then a press; and with a touch screen | failed 10 of 10 | 10 of 10 passed |
| The same on Export in a window of 380 px | failed 10 of 10 | 10 of 10 passed |
| A press on Export with its submenu open, then the keys | failed 10 of 10 | 10 of 10 passed |
| From Import to Export, then the keys | failed 10 of 10 | 10 of 10 passed |
| What was under the pointer goes as it moves to New | failed 7 of 10, and 6 of 20 as a flow | 10 of 10, and 40 of 40 as a flow |
| Escape in a narrow window with the pointer in the submenu | passed 3 of 3 | 10 of 10 passed |

The new flows of `tree.spec.ts` and `touch.spec.ts` failed 10 of 10 on the web as it was, and pass 10 of 10 now. The fifth gesture has no flow in the suite, as a flow would miss the defect in most runs; the unit tests hold it, as they move the pointer without an arrival.

**Mutations of `ContextMenu.tsx`,** each of which makes unit tests fail:

- a press that takes the focus (2 tests);
- one list used again for another submenu (1);
- the arrival of the pointer in place of its moves (13);
- a submenu at the right of its item only (6), or without going on to the left (1);
- no limit to the height below the item (2);
- a move on the item of an open submenu that starts the submenu again (1);
- no focus on a submenu with nothing to choose (1);
- no keys while the item of the open submenu has the focus (1).

**The checks:**

- `pnpm check` with `CI=true`: green, 8,371 unit tests passed and 2 skipped, and 32 performance tests. The run before it had one failure, a test of `packages/model-rdf/test/rename.test.ts` that ran into its limit of 5 s on a busy machine; it touches none of this, and passed alone and in the second run.
- One run on a fresh smoke stack with Trilibre at `origin/main` (`4dbfd38`): 174 of 174 smoke steps, and the 35 GUI flows of `connections.spec.ts`, `tree.spec.ts`, `touch.spec.ts`, `editing.spec.ts`, and `diagram-editing.spec.ts`.

**Not run:** the rest of the GUI suite, of which six more files open a submenu with the changed helper; the pull request's CI runs the whole suite. Only Chromium was used, as the GUI suite does.

## Known limitations and follow-up

- In a window without room on either side, a submenu lies over other entries of the menu below or above its item. Those come back with Escape or Arrow Left, or by moving to the item.
- The touch shell has none of these menus: there an entry that opens another menu closes the menu it is in.
