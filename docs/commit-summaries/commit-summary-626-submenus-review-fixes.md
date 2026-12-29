# Commit summary: the review fixes of the menus with submenus (#626)

The own review of [the change](commit-summary-626-submenus.md) had two findings (P3), none refuted, both fixed here. It compared the menus with those of `main` in Chromium and found no other difference in normal use.

## Findings

1. **A submenu below or above its item whose height is limited ended 15 px outside the window, with its scroll bar.** The scroll bar comes with the limit, after the width was measured, and made the list wider to the right. Such a submenu is placed by its right edge now, so it grows to the left.
2. **Several rules of the keys and of `aria-expanded` had no test.** One test sends the keys in turn now: Arrow Right on an entry without a submenu, Arrow Left in the menu itself, End and Home, Escape from a submenu, after which its item is not expanded, and Space.

The constant of the two submenus in the test file has its name back.

## Validation

- `apps/web/test/contextMenu.test.tsx`: 23 tests pass. Six one-line changes, the five of the second finding and a submenu that is not placed by its right edge, each fail at least one.
- In Chromium with visible scroll bars, on the built web with recorded answers: New ▸ of the folder Business in a window of 450 by 420 lies from 185 to 435; before, from 215 to 465.
- `pnpm check` passes: 8,377 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite and the GUI suite run in the pull request's CI.

## Archi

Nothing ported.

## Known limitations and follow-up

Those of the first summary.
