// The view moved and zoomed by a mouse and a trackpad (#686), the same in both shells, so that the flow
// of each shell (`views.spec.ts` and `touch-shell.spec.ts`) takes the same steps:
// - after a click on an element, and nothing else that gives the view the focus, the space bar held and
//   a drag that begins on an element move the view. The elements stay in their places, the selection
//   stays, and nothing is written;
// - a scroll moves the view by as much as it scrolls, in both directions, and keeps the scale; with Ctrl,
//   as a trackpad's pinch comes to the page too, it zooms around the pointer. The browser, which would
//   scroll or zoom the page by it, does neither. Over what moves with the view, the editor of a label and
//   the touch shell's action bar, a scroll goes on;
// - a click shows no ring around the view, also one that comes from a field, nor does a menu that is
//   closed by the mouse; one that is closed by a key does, and so does the keyboard that moves the focus
//   there.

import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';

import { figure, middleOf, viewRoot } from './support.ts';

declare global {
  interface Window {
    /** Whether each wheel event since `recordWheel` was kept from the browser. */
    webarchiWheelKept?: boolean[];
  }
}

/** Where an open view shows, from the transform of its root (d3-zoom's form). */
async function viewportOf(root: Locator): Promise<{ x: number; y: number; k: number }> {
  const value = (await root.getAttribute('transform')) ?? '';
  const match = /translate\(([^,]+),([^)]+)\) scale\(([^)]+)\)/.exec(value);
  return match === null
    ? { x: 0, y: 0, k: 1 }
    : { x: Number(match[1]), y: Number(match[2]), k: Number(match[3]) };
}

/** Waits until the view shows where it is expected, within half a pixel. */
async function showsAt(root: Locator, at: { x: number; y: number; k: number }) {
  await expect
    .poll(
      async () => {
        const shown = await viewportOf(root);
        return (
          Math.abs(shown.x - at.x) < 0.5 &&
          Math.abs(shown.y - at.y) < 0.5 &&
          Math.abs(shown.k - at.k) < 0.001
        );
      },
      `the view shows at ${JSON.stringify(at)}`,
    )
    .toBe(true);
}

/** Notes in the page, after everything that listens there, whether a scroll is left to the browser. */
async function recordWheel(page: Page): Promise<void> {
  await page.evaluate(() => {
    const kept: boolean[] = [];
    window.webarchiWheelKept = kept;
    window.addEventListener('wheel', (event) => kept.push(event.defaultPrevented), {
      passive: true,
    });
  });
}

/** Whether the page itself is where it was, at its own size. */
const pageOf = (page: Page) =>
  page.evaluate(() => [window.scrollX, window.scrollY, window.visualViewport?.scale]);

/** Holds the space bar and drags from the middle of an element: the view moves, by as much. */
export async function dragsTheViewFrom(page: Page, root: Locator, element: Locator): Promise<void> {
  const from = await middleOf(element);
  const shown = await viewportOf(root);
  await page.mouse.move(from.x, from.y);
  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(from.x + 50, from.y + 30, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  await showsAt(root, { x: shown.x + 50, y: shown.y + 30, k: shown.k });
}

/**
 * Moves and zooms the open view of a model by the mouse. The view shows two elements, `Client`, which
 * the user clicks, and `Insurant`; `selected` finds what the shell shows of the selection of Client, and
 * `bar` what it shows over the view beside it.
 */
export async function movesTheViewByTheMouse(
  page: Page,
  request: APIRequestContext,
  {
    modelId,
    viewId,
    selected,
    bar,
  }: { modelId: string; viewId: string; selected: Locator; bar?: Locator },
): Promise<void> {
  const host = page.locator(`[data-view="${viewId}"]`);
  const root = viewRoot(page, viewId);
  const client = figure(page, viewId, 'Client');
  const insurant = figure(page, viewId, 'Insurant');
  const stored = async (): Promise<unknown> =>
    (await request.get(`/api/models/${modelId}/views/${viewId}`)).json();
  await expect(client).toBeVisible();
  const before = await stored();
  const places = [await client.getAttribute('transform'), await insurant.getAttribute('transform')];
  const written: string[] = [];
  page.on('request', (sent) => {
    if (sent.method() !== 'GET') {
      written.push(`${sent.method()} ${new URL(sent.url()).pathname}`);
    }
  });

  // The click gives the view the keys, without a ring.
  await client.click();
  await expect(selected).toBeVisible();
  await expect(host).toBeFocused();
  await expect(host).toHaveCSS('outline-style', 'none');

  // The space bar and a drag from the selected element, and from one that is not selected, which goes
  // also after a key ended the editor of a label.
  const editor = page.getByRole('textbox', { name: 'Label', exact: true });
  await dragsTheViewFrom(page, root, client);
  await page.keyboard.press('F2');
  await expect(editor).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(host).toBeFocused();
  await dragsTheViewFrom(page, root, insurant);

  // A scroll over an element, down and to the right: the view goes up and to the left by as much.
  await recordWheel(page);
  const page0 = await pageOf(page);
  const pointer = await middleOf(insurant);
  await page.mouse.move(pointer.x, pointer.y);
  let shown = await viewportOf(root);
  let scrolls = 0;
  const scroll = async (deltaX: number, deltaY: number) => {
    await page.mouse.wheel(deltaX, deltaY);
    scrolls += 1;
  };
  await scroll(0, 60);
  await showsAt(root, { ...shown, y: shown.y - 60 });
  await scroll(45, 0);
  await showsAt(root, { ...shown, x: shown.x - 45, y: shown.y - 60 });
  await scroll(-45, -60);
  await showsAt(root, shown);
  // Over what moves with the view: the touch shell's bar, and the editor of the label of Client.
  const goesOnOver = async (what: Locator) => {
    const over = await middleOf(what);
    await page.mouse.move(over.x, over.y);
    await scroll(0, 60);
    await showsAt(root, { ...shown, y: shown.y - 60 });
    await scroll(0, -60);
    await showsAt(root, shown);
  };
  if (bar !== undefined) {
    await goesOnOver(bar);
  }
  await page.keyboard.press('F2');
  await expect(editor).toBeFocused();
  await goesOnOver(editor);
  // A press beside it ends it unchanged. The view gets the focus from a field then, for which a browser
  // shows the ring of itself.
  await insurant.click();
  await expect(editor).toHaveCount(0);
  await expect(host).toBeFocused();
  await expect(host).toHaveCSS('outline-style', 'none');
  await client.click();
  await expect(selected).toBeVisible();
  await page.mouse.move(pointer.x, pointer.y);

  // With Ctrl: larger, with the same point of the view under the pointer, and back.
  shown = await viewportOf(root);
  const svg = await root.evaluate((g) => {
    const box = (g as SVGGElement).ownerSVGElement?.getBoundingClientRect();
    return { x: box?.x ?? 0, y: box?.y ?? 0 };
  });
  const at = { x: pointer.x - svg.x, y: pointer.y - svg.y };
  await page.keyboard.down('Control');
  await scroll(0, -100);
  await expect.poll(async () => (await viewportOf(root)).k / shown.k).toBeGreaterThan(1.1);
  const larger = await viewportOf(root);
  expect(larger.k / shown.k).toBeLessThan(1.25);
  await showsAt(root, {
    x: at.x - ((at.x - shown.x) / shown.k) * larger.k,
    y: at.y - ((at.y - shown.y) / shown.k) * larger.k,
    k: larger.k,
  });
  await scroll(0, 100);
  await showsAt(root, shown);
  await page.keyboard.up('Control');
  // The browser got none of these to scroll or zoom the page by.
  const kept = await page.evaluate(() => window.webarchiWheelKept ?? []);
  expect(kept).toEqual(Array.from({ length: scrolls }, () => true));
  expect(await pageOf(page)).toEqual(page0);

  // Nothing but the view moved.
  await expect(selected).toBeVisible();
  expect([
    await client.getAttribute('transform'),
    await insurant.getAttribute('transform'),
  ]).toEqual(places);
  expect(written).toEqual([]);
  expect(await stored()).toEqual(before);

  // The menu of a right click gives the view the focus back: without a ring when the mouse closed it,
  // and with one when a key did.
  const entry = page.getByRole('menuitem', { name: 'Select Objects of Same Type' });
  for (const [close, ring] of [
    [() => entry.click(), 'none'],
    [() => page.keyboard.press('Escape'), 'solid'],
  ] as const) {
    await client.click({ button: 'right' });
    await expect(entry).toBeVisible();
    await expect(host).not.toBeFocused();
    await close();
    await expect(entry).toHaveCount(0);
    await expect(host).toBeFocused();
    await expect(host).toHaveCSS('outline-style', ring);
  }
  // The keyboard that leaves the view and comes back shows the ring.
  await page.keyboard.press('Shift+Tab');
  await expect(host).not.toBeFocused();
  await page.keyboard.press('Tab');
  await expect(host).toBeFocused();
  await expect(host).toHaveCSS('outline-style', 'solid');
}
