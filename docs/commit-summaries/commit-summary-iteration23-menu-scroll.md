# Commit summary: the touch shell's `⋯` menu scrolls when it is taller than the screen (#204)

## Scope

A fix of #204, on the branch `fix/204-touch-menu-scroll` from `main` at `5c8e290`.

The bar's `⋯` grew with T8 to T10: the model's tools, the exchange and template entries, Access…, and the account. On a phone it became taller than the screen. Its last entries, such as Sign Out and Classic Interface, fell below the bottom edge and could not be reached. The user reported it from a phone, on the preview.

## Changes

- **The touch shell's popovers** (`touch/Touch.module.css`, `.popover`) scroll within the screen:
  - React Aria gives a popover the height that is left beside its trigger, inline, but its content ran past that height.
  - It now scrolls within it, without passing the scroll on to the page.
  - A scroll bar that takes room keeps a gutter of its own, so that the labels keep their width and the menu gets no horizontal scroll bar.

  This holds for the bar's `⋯` and for every menu that opens as a popover at a point (`PointMenu` on a tablet and a PC). The menu sheet that a phone shows for a long press already scrolled, and is unchanged.
- **The GUI flow** `touch-shell-menus.spec.ts` opens the bar's `⋯` in a model that the admin owns, with a view. A finger swipes the menu up until its last entry, Classic Interface, is in the viewport, while the page itself does not scroll. On the phone, the flow first checks that the menu is taller than the screen and that its last entry is out of sight, and afterwards that the menu itself scrolled.
- **Documents:** `docs/testing.md`, the flow's line.

## Comparable places

Every popover of the touch shell takes the class `.popover`, so the fix holds for all of them. The phone's menu sheet (`.menuSheet`) and the sheets (`.picker`) already bound their height and scroll. The classic shell's menus are its own (`menu/ContextMenu.tsx`), and keep within the window.

## Archi sources

None.

## The agent's review before the pull request

The agent's own review at high effort ran on the change before it was committed. Each finding was first refuted where possible:

1. **The flow's step could pass without the fix.** A scroll by script can scroll the page instead of the menu. **Fixed:** a finger swipes the menu, and the flow checks that the page did not scroll and that the menu did.
2. **The step did not check that the menu is taller than the screen.** **Fixed:** on the phone it does, before the swipe.
3. **The step scrolled by script, not by touch.** **Fixed:** by the swipe of finding 1.
4. **The fallback `max-height` never applied,** as React Aria always gives the popover its height inline, and its comment said otherwise. **Fixed:** the fallback is gone, and the comment says what holds.
5. **The fallback bounded the menu by the whole screen,** not by the room beside its trigger. **No change needed** once the fallback is gone (finding 4).
6. **A classic scroll bar could take the width of the labels,** and give the menu a horizontal scroll bar. **Fixed:** the scroll bar keeps a gutter of its own, and the menu does not scroll sideways.
7. **The change had no commit summary.** **Fixed:** this is it.

## Validation

- **`pnpm check`** passed: 3148 unit tests, with 1 skipped, and the performance tests.
- **The smoke stack**, with HealthyData at `origin/main` `51735d8`: the new step in `touch-shell-menus.spec.ts` passed, 3 of 3, and then every touch shell flow (`touch-shell*.spec.ts`), 73 passed and 5 skipped, in the three touch projects.
- **No integration smoke run:** the change is a style of the web and a GUI step, without a contract.

## Limitations and follow-up

None.
