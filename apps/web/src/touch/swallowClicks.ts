// What the browser sends after a finger's or pen's gesture that opened something under it, which
// the touch shell keeps from landing there: the click after the release, and during a long press
// the browser's own menu (#171, #191).

/**
 * How long after a finger's or pen's release its click is awaited, in milliseconds: the browser
 * sends it at once, as the page asks for no delay of a double tap.
 */
const CLICK_AFTER_RELEASE_MS = 400;

/**
 * Swallows the click that the browser sends after the release of a finger or pen whose gesture
 * opened something under it, such as the picker after a double tap or a menu after a long press:
 * the click would land on a row of what opened. A pen sends no `touchend` to cancel, so the click
 * itself is taken, before the page's handlers see it.
 */
export function swallowNextClick(): void {
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener('click', swallow, { capture: true, once: true });
  window.setTimeout(() => {
    window.removeEventListener('click', swallow, { capture: true });
  }, CLICK_AFTER_RELEASE_MS);
}

/**
 * Swallows what the browser sends for the finger or pen that is down now, whose long press opened
 * the view's menu under it: the browser's own context menu while it is held and just after its
 * release, wherever it lands (Firefox opens one at a finger's long press, also over the view's menu,
 * which then lies under the finger, outside the view), and the click after the release.
 */
export function swallowAfterLongPress(): void {
  const browserMenu = (event: MouseEvent) => {
    event.preventDefault();
  };
  window.addEventListener('contextmenu', browserMenu, { capture: true });
  const released = (event: PointerEvent) => {
    window.removeEventListener('pointerup', released, { capture: true });
    window.removeEventListener('pointercancel', released, { capture: true });
    if (event.type === 'pointerup') {
      swallowNextClick();
    }
    window.setTimeout(() => {
      window.removeEventListener('contextmenu', browserMenu, { capture: true });
    }, CLICK_AFTER_RELEASE_MS);
  };
  window.addEventListener('pointerup', released, { capture: true });
  window.addEventListener('pointercancel', released, { capture: true });
}
