// The browser's own menu of a finger's or pen's long press, which the touch shell keeps from the page
// while its own menu of that press opens under the finger (#171, #191). Where the click of the press
// goes is the rule of `pressedClicks.ts`.

/** How long after the release of a long press the browser's menu may still come, in milliseconds. */
const MENU_AFTER_RELEASE_MS = 400;

/**
 * Keeps the browser's own context menu away for the finger or pen that is down now, whose long press
 * opened the view's menu under it: while it is held and just after its release, wherever it lands
 * (Firefox opens one at a finger's long press, also over the view's menu, which then lies under the
 * finger, outside the view).
 */
export function keepBrowserMenuAway(): void {
  const browserMenu = (event: MouseEvent) => {
    event.preventDefault();
  };
  window.addEventListener('contextmenu', browserMenu, { capture: true });
  const released = () => {
    window.removeEventListener('pointerup', released, { capture: true });
    window.removeEventListener('pointercancel', released, { capture: true });
    window.setTimeout(() => {
      window.removeEventListener('contextmenu', browserMenu, { capture: true });
    }, MENU_AFTER_RELEASE_MS);
  };
  window.addEventListener('pointerup', released, { capture: true });
  window.addEventListener('pointercancel', released, { capture: true });
}
