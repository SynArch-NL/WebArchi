// Touch on a view of the classic shell (touch-shell-plan §2.9, issue #169): two fingers pinch the
// view around their centre, through Chromium's touch input, which the browser turns into the
// pointer events that the engine reads.

import { expect, test, type Page } from '@playwright/test';

import { boxOf, figure, openWorkbench, treeRow, viewCanvas, viewRoot } from '../support.ts';

const LAYERED = '4056';

test.use({ hasTouch: true });

/** The viewport of the open view, from the transform of its root (d3-zoom's form). */
async function viewportOf(page: Page) {
  const value = (await viewRoot(page, LAYERED).getAttribute('transform')) ?? '';
  const match = /translate\(([^,]+),([^)]+)\) scale\(([^)]+)\)/.exec(value);
  return match === null
    ? { x: 0, y: 0, k: 1 }
    : { x: Number(match[1]), y: Number(match[2]), k: Number(match[3]) };
}

test('pinches the view around the centre of two fingers, and moves nothing', async ({ page }) => {
  await openWorkbench(page);
  await treeRow(page, 'Layered View', 3).dblclick();
  const client = figure(page, LAYERED, 'Client');
  await expect(client).toBeVisible();
  const clientAt = await client.getAttribute('transform');
  const box = await boxOf(viewCanvas(page, LAYERED));
  // The first finger lands on a figure, which a press of the classic shell selects and starts to
  // drag; the second finger ends that drag and pinches with the first.
  const figureBox = await boxOf(client);
  const centre = {
    x: figureBox.x + figureBox.width / 2 + 60,
    y: figureBox.y + figureBox.height / 2,
  };
  const before = await viewportOf(page);
  const cdp = await page.context().newCDPSession(page);
  const fingers = (spread: number) => [
    { x: centre.x - spread, y: centre.y, id: 1 },
    { x: centre.x + spread, y: centre.y, id: 2 },
  ];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(60) });
  for (let spread = 70; spread <= 120; spread += 10) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(spread) });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  // Twice as far apart: twice the scale, and the point of the model under the fingers' centre
  // stays there.
  await expect.poll(async () => (await viewportOf(page)).k).toBeCloseTo(before.k * 2, 2);
  const after = await viewportOf(page);
  const local = { x: centre.x - box.x, y: centre.y - box.y };
  expect((local.x - after.x) / after.k).toBeCloseTo((local.x - before.x) / before.k, 0);
  expect((local.y - after.y) / after.k).toBeCloseTo((local.y - before.y) / before.k, 0);
  // No figure moved, and nothing was saved.
  await expect(client).toHaveAttribute('transform', clientAt ?? '');
  await expect(page.getByText('Saving…')).toHaveCount(0);
});
