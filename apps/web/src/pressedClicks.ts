// What the click of a finger or a pen presses, in both shells (#663): the control that its press
// began on, and no other. A press can bring something under the finger before it is released, or
// right then: one beside a text that is edited in a view stores it, and the message with "Undo" or
// the action bar comes there; a tap on a figure shows its bar; a double tap and a long press open a
// picker, an editor, or a menu; and the keyboard of a phone closes and moves the page. The browser
// gives the click to what lies there by then, so that one tap would do two things, of which the
// user meant and saw the first.
//
// So a click that went to another control does not reach the page. The one that was pressed gets it
// instead, if it is still there, as React Aria does for its own controls: they press themselves when
// they get none.
//
// - A mouse is left out: the browser gives its click to what holds both the press and the release.
// - A click without a press of a finger goes where it went: one of the keys, of a screen reader, or
//   of the page itself, and the one that a label passes on to its field. Nor does a press without a
//   click, as one that scrolls, take one that comes later.
// - A browser may choose a control beside the finger by itself, as WebKit takes the nearest one. So
//   only a press whose place another control covers by then counts.
// - The second press of a double tap in a view belongs to the view as the first one does, also when
//   something came between the two, as that message does when the app-api answered.

import { isDoubleTap, LONG_PRESS_MS } from '@webarchi/diagram';

/** What a click presses: the nearest one around where it lands. A view's canvas is one too. */
const CONTROL = 'a, button, input, select, textarea, label, summary, [role], [tabindex]';

/** How long after the release of a finger or a pen its click comes at most, in milliseconds. */
const CLICK_AFTER_RELEASE_MS = 400;

/** The last press of a finger or a pen. */
interface Press {
  readonly pointerId: number;
  readonly at: { readonly x: number; readonly y: number };
  readonly control: Element | null;
  /** It is the second one of a double tap, so that the next one is not. */
  readonly second: boolean;
  readonly pressedAt: number;
  releasedAt?: number;
  /** Its click came, so that the next one is not its own. */
  clicked?: true;
}

const controlOf = (at: EventTarget | null) => (at instanceof Element ? at.closest(CONTROL) : null);

/** Whether another control lies by now where the press was. */
const isCovered = ({ at, control }: Press) =>
  controlOf(document.elementFromPoint(at.x, at.y)) !== control;

/** Whether a screen reader made it, whose place says nothing (React Aria: `isVirtualPointerEvent`). */
const isVirtual = (event: PointerEvent) => event.width === 0 && event.height === 0;

/** Whether a press is the second one of a double tap in a view, `last` being the press before it. */
const isSecondTap = (event: PointerEvent, at: Press['at'], last: Press | undefined) =>
  last?.releasedAt !== undefined &&
  last.control?.matches('[data-view]') === true &&
  last.control.isConnected &&
  !last.second &&
  last.releasedAt - last.pressedAt < LONG_PRESS_MS &&
  isDoubleTap({ time: last.releasedAt, at: last.at }, { time: event.timeStamp, at });

/** Gives each click to the control that was pressed, for as long as the page is there. */
export function keepClicksToTheirPress(): void {
  let press: Press | undefined;
  const pressed = (event: PointerEvent) => {
    const last = press;
    press = undefined;
    if (event.pointerType === 'mouse' || isVirtual(event)) {
      return;
    }
    const { pointerId, timeStamp: pressedAt } = event;
    const at = { x: event.clientX, y: event.clientY };
    const second = isSecondTap(event, at, last);
    const covered = second && last !== undefined && isCovered(last);
    const control = covered ? last.control : controlOf(event.target);
    press = { pointerId, at, control, second, pressedAt };
  };
  const released = (event: PointerEvent) => {
    if (press?.pointerId === event.pointerId) {
      press.releasedAt = event.timeStamp;
    }
  };
  const clicked = (event: MouseEvent) => {
    if (event.detail === 0 || press?.releasedAt === undefined || press.clicked) {
      return;
    }
    press.clicked = true;
    if (
      event.timeStamp - press.releasedAt > CLICK_AFTER_RELEASE_MS ||
      controlOf(event.target) === press.control ||
      !isCovered(press)
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (press.control?.isConnected === true) {
      press.control.dispatchEvent(new MouseEvent('click', event));
    }
  };
  window.addEventListener('pointerdown', pressed, true);
  window.addEventListener('pointerup', released, true);
  window.addEventListener('click', clicked, true);
}
