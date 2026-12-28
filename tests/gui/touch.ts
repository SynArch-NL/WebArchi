// Fingers on the screen for the touch shell's specs (ADR-0020), through Chromium's touch input
// (`Input.dispatchTouchEvent`): drags of one finger or two, flicks, taps, double taps, and long
// presses, as a phone, a tablet, or a PC with touch gets them.

import { expect, type Page } from '@playwright/test';

/**
 * How long the fingers rest at the end of a drag before they lift. A drag that lifts while it
 * moves starts a fling in Chromium, also where the page does not scroll, and a tap during the
 * fling, which can last more than a second after a long, fast drag, only stops it and gets no
 * click, as for a person. Resting first, as a person placing something does, starts none. Part of
 * the gesture, as a person makes it, and no wait for a state of the page.
 */
export const REST_MS = 120;

/**
 * How long a long press holds the finger at least: longer than a long press takes (500 ms,
 * `LONG_PRESS_MS` of the engine), as a person holds it. Part of the gesture; the press then holds
 * on until the page shows its menu.
 */
const LONG_PRESS_HOLD_MS = 700;

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/** Fingers on the screen, moved in steps from where to where, resting before they lift. */
export async function touch(
  page: Page,
  fingers: readonly { readonly from: ScreenPoint; readonly to: ScreenPoint }[],
): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const at = (step: number) =>
    fingers.map((finger, index) => ({
      id: index + 1,
      x: finger.from.x + ((finger.to.x - finger.from.x) * step) / 6,
      y: finger.from.y + ((finger.to.y - finger.from.y) * step) / 6,
    }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let step = 1; step <= 6; step += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(step) });
  }
  await page.waitForTimeout(REST_MS);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(6) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** A drag of one finger. */
export function drag(page: Page, from: ScreenPoint, to: ScreenPoint): Promise<void> {
  return touch(page, [{ from, to }]);
}

/** A flick of one finger: a quick move that lifts while it moves, without the rest of a drag. */
export async function flick(page: Page, from: ScreenPoint, to: ScreenPoint): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const at = (step: number) => [
    { id: 1, x: from.x + ((to.x - from.x) * step) / 4, y: from.y + ((to.y - from.y) * step) / 4 },
  ];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let step = 1; step <= 4; step += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(step) });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** A tap of one finger. */
export async function tap(page: Page, at: ScreenPoint): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const point = [{ id: 1, x: at.x, y: at.y }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** A press of a pen, whose pointer events and click Chromium makes of a mouse's of the type `pen`. */
export async function penPress(page: Page, at: ScreenPoint): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const pen = { x: at.x, y: at.y, button: 'left', clickCount: 1, pointerType: 'pen' } as const;
  await cdp.send('Input.dispatchMouseEvent', { ...pen, type: 'mousePressed', buttons: 1 });
  await cdp.send('Input.dispatchMouseEvent', { ...pen, type: 'mouseReleased', buttons: 0 });
  await cdp.detach();
}

/** Two taps of one finger, soon enough and near enough for a double tap. */
export async function doubleTap(page: Page, at: ScreenPoint): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const point = [{ id: 1, x: at.x, y: at.y }];
  for (let count = 0; count < 2; count += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await cdp.detach();
}

/**
 * A finger held still for longer than a long press takes, and then until a menu shows, which every
 * long press of the shell opens. On a busy machine the page can run the timer of the long press
 * after the lift that a fixed hold sends; a lift then would end the press before it is one, so the
 * finger lifts only once the menu is there.
 */
export async function longPress(page: Page, at: ScreenPoint): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ id: 1, x: at.x, y: at.y }],
  });
  await page.waitForTimeout(LONG_PRESS_HOLD_MS);
  await expect(page.getByRole('menu').first()).toBeVisible();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/**
 * Waits, with the menu of an element open, until the touch shell has the relationship rules, as
 * `rulesRead` of `support.ts` waits in the classic shell (#565). Until then ARM asks nothing, and an
 * element that is selected shows no connect handle (`⊕`), also not once the rules come, until the
 * selection changes. The menu shows them, also when they come while it is open: it offers
 * `Connect…` where a connection may start. It stays open.
 */
export async function connectOffered(page: Page): Promise<void> {
  await expect(page.getByRole('menuitem', { name: 'Connect…', exact: true })).toBeVisible();
}

/**
 * Waits for the relationship rules as `connectOffered`, in the menu of a long press on an element,
 * which it closes again. The element stays selected, so the flow presses here another one than
 * that whose connect handle it uses next.
 */
export async function rulesReadByTouch(page: Page, onElement: ScreenPoint): Promise<void> {
  await longPress(page, onElement);
  await connectOffered(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
}
