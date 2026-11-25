// The touch shell (ADR-0020, issue #170), in the projects of a phone, a tablet, and a PC with
// touch: a model and a view opened from the picker, the view moved by a finger and pinched by two,
// an element selected by a tap and read in the details sheet; a browser that remembers no shell
// starting in it, named Modern UI (#179); and, on the PC, the switch between the shells that keeps
// the view, its selection, and the command stack of the open model.

import { expect, test, type Page } from '@playwright/test';

import {
  boxOf,
  DEMO_MODEL,
  figure,
  openWorkbench,
  treeRow,
  viewCanvas,
  viewRoot,
} from '../support.ts';
import { touch } from '../touch.ts';

const LAYERED = '4056';

/** The viewport of the open view, from the transform of its root (d3-zoom's form). */
async function viewportOf(page: Page) {
  const value = (await viewRoot(page, LAYERED).getAttribute('transform')) ?? '';
  const match = /translate\(([^,]+),([^)]+)\) scale\(([^)]+)\)/.exec(value);
  return match === null
    ? { x: 0, y: 0, k: 1 }
    : { x: Number(match[1]), y: Number(match[2]), k: Number(match[3]) };
}

test.describe('in the touch shell', () => {
  test.beforeEach(async ({ page }) => {
    // The browser remembers the touch shell, as after a switch.
    await page.addInitScript(() => {
      window.localStorage.setItem('webarchi.shell', 'touch');
    });
  });

  test('opens a view from the picker, moves and pinches it, and reads a tapped element', async ({
    page,
  }, testInfo) => {
    await page.goto(`/#/models/${DEMO_MODEL}`);
    const picker = page.getByRole('dialog', { name: 'Views' });
    await expect(picker).toBeVisible();
    await picker.getByRole('button', { name: 'Layered View', exact: true }).tap();
    const client = figure(page, LAYERED, 'Client');
    await expect(client).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Archisurance, Layered View: Choose a View' }),
    ).toBeVisible();

    // A finger on the background moves the view; it selects nothing.
    const box = await boxOf(viewCanvas(page, LAYERED));
    const before = await viewportOf(page);
    const start = { x: box.x + box.width * 0.5, y: box.y + 16 };
    await touch(page, [{ from: start, to: { x: start.x - 60, y: start.y + 40 } }]);
    await expect.poll(async () => (await viewportOf(page)).x).toBeCloseTo(before.x - 60, 0);
    const moved = await viewportOf(page);
    expect(moved.y).toBeCloseTo(before.y + 40, 0);
    expect(moved.k).toBeCloseTo(before.k, 5);

    // Two fingers spread to twice their distance: twice the scale.
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await touch(page, [
      { from: { x: centre.x - 40, y: centre.y }, to: { x: centre.x - 80, y: centre.y } },
      { from: { x: centre.x + 40, y: centre.y }, to: { x: centre.x + 80, y: centre.y } },
    ]);
    await expect.poll(async () => (await viewportOf(page)).k).toBeCloseTo(moved.k * 2, 2);

    // `⤢` fits the view again, so that the element is on the screen to tap.
    await page.getByRole('button', { name: 'Fit' }).tap();
    await expect.poll(async () => (await viewportOf(page)).k).toBeCloseTo(before.k, 2);
    await client.tap();
    const sheet = page.getByRole('complementary', { name: 'Details' });
    await expect(sheet.getByRole('heading', { level: 2 })).toHaveText('Client (Business Actor)');
    const actions = page.getByRole('toolbar', { name: 'Actions of Client' });
    await expect(actions).toBeVisible();
    await sheet.getByRole('button', { name: 'Show the details' }).tap();
    await expect(sheet.getByRole('heading', { name: 'Model Relations' })).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Layered View' })).toBeVisible();
    // Below 1024 px the expanded sheet covers the bottom, and the action bar and `⤢` give way to
    // it until it folds (#186); from 1024 px the sheet is a panel, left of which the bar keeps.
    if (testInfo.project.name === 'touch-pc') {
      await expect(actions).toBeVisible();
      const panel = await boxOf(sheet);
      const bar = await boxOf(actions);
      expect(bar.x + bar.width).toBeLessThanOrEqual(panel.x);
    } else {
      await expect(actions).toBeHidden();
      await expect(page.getByRole('button', { name: 'Fit' })).toBeHidden();
      await sheet.getByRole('button', { name: 'Hide the details' }).tap();
      await expect(actions).toBeVisible();
    }
  });
});

test('starts in Modern UI when the browser remembers no shell', async ({ page }) => {
  // A browser that remembers nothing, unlike the suite's storage state, which remembers the classic
  // shell for the classic flows.
  await page.addInitScript(() => {
    window.localStorage.removeItem('webarchi.shell');
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Models' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'More', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Signed in as Administrator' })).toHaveCount(0);
});

test('switches from the classic shell and back with the view, its selection, and Undo', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'touch-pc', 'The classic shell runs on the PC.');
  // The suite's storage state remembers the classic shell; a switch changes it.
  await openWorkbench(page);
  await treeRow(page, 'Layered View', 3).dblclick();
  const client = figure(page, LAYERED, 'Client');
  await expect(client).toBeVisible();
  const before = await client.getAttribute('transform');
  // An edit in the classic shell: Client moved by the mouse, and selected.
  const box = await boxOf(client);
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + 36, { steps: 6 });
  await page.mouse.up();
  const undo = page.getByRole('button', { name: 'Undo Move/Resize' });
  await expect(undo).toBeVisible();
  const moved = await client.getAttribute('transform');
  expect(moved).not.toBe(before);
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();

  // To the touch shell: the same view, with Client selected and where it was moved.
  await page.getByRole('button', { name: 'Signed in as Administrator' }).click();
  await page.getByRole('menuitem', { name: 'Modern UI' }).click();
  const sheet = page.getByRole('complementary', { name: 'Details' });
  await expect(sheet.getByRole('heading', { level: 2 })).toHaveText('Client (Business Actor)');
  await expect(client).toHaveAttribute('transform', moved ?? '');
  expect(new URL(page.url()).hash).toBe(`#/models/${DEMO_MODEL}/views/${LAYERED}`);

  // And back: the same view and selection, and Undo of the classic shell's move.
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Classic Interface' }).click();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();
  await expect(page.locator('.dv-default-tab', { hasText: 'Layered View' })).toBeVisible();
  await expect(undo).toBeVisible();
  await undo.click();
  await expect(client).toHaveAttribute('transform', before ?? '');
});
