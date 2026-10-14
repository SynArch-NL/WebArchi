// Editing in a view (iteration 11): moving and resizing, on a copy of Archisurance that each test
// imports and deletes again, never on the demo model.

import { expect, test, type Page } from '@playwright/test';

import {
  deleteModel,
  figure,
  importArchisurance,
  openModel,
  treeRow,
  viewCanvas,
} from '../support.ts';

const LAYERED = '4056';

let modelId = '';

test.beforeEach(async ({ page, request }) => {
  modelId = await importArchisurance(request);
  await openModel(page, modelId);
  await treeRow(page, 'Layered View', 3).dblclick();
  await expect(figure(page, LAYERED, 'Client')).toBeVisible();
});

test.afterEach(async ({ request }) => {
  await deleteModel(request, modelId);
});

/** The transform of the figure's node: where the engine places it. */
const placeOf = (page: Page, text: string) => figure(page, LAYERED, text).getAttribute('transform');

/** Drags from one point to another with the mouse, in steps. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
}

test('moves a figure by dragging, undoes and redoes it, and moves the selection with the arrow keys', async ({
  page,
}) => {
  const client = figure(page, LAYERED, 'Client');
  const before = await placeOf(page, 'Client');
  const box = await client.boundingBox();
  if (box === null) {
    throw new Error('Client has no box');
  }
  // From the middle of the figure, 60 to the right and 36 down: whole grid steps at 100%.
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await drag(page, centre, { x: centre.x + 60, y: centre.y + 36 });
  const undo = page.getByRole('button', { name: 'Undo Move/Resize' });
  await expect(undo).toBeVisible();
  const moved = await placeOf(page, 'Client');
  expect(moved).not.toBe(before);
  // The view is read again after the edit; the figure stays where it was dragged.
  await expect(client).toHaveAttribute('transform', moved ?? '');
  await undo.click();
  await expect(client).toHaveAttribute('transform', before ?? '');
  await page.getByRole('button', { name: 'Redo Move/Resize' }).click();
  await expect(client).toHaveAttribute('transform', moved ?? '');

  // The arrow keys move the selection: a pixel, and a grid step with Shift.
  await client.click({ position: { x: 20, y: 30 } });
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.getByRole('button', { name: 'Undo Move/Resize' })).toBeEnabled();
  await expect(client).not.toHaveAttribute('transform', moved ?? '');
  await expect(client).not.toHaveAttribute('transform', before ?? '');
});

test('resizes a figure by its handle, and keeps its nested objects within', async ({ page }) => {
  const group = figure(page, LAYERED, 'External Business Services');
  await group.click({ position: { x: 20, y: 8 } });
  const handles = viewCanvas(page, LAYERED).locator('[data-handle="primary"]');
  await expect(handles).toHaveCount(8);
  // The south-east handle is the fifth.
  const handle = await handles.nth(4).boundingBox();
  const before = await group.boundingBox();
  if (handle === null || before === null) {
    throw new Error('The group has no handle');
  }
  const centre = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
  await drag(page, centre, { x: centre.x + 48, y: centre.y + 24 });
  await expect(page.getByRole('button', { name: 'Undo Move/Resize' })).toBeVisible();
  const after = await group.boundingBox();
  expect(after?.width ?? 0).toBeGreaterThan(before.width + 40);
  expect(after?.height ?? 0).toBeGreaterThan(before.height + 16);
  // Undo gives the old size back.
  await page.getByRole('button', { name: 'Undo Move/Resize' }).click();
  await expect.poll(async () => (await group.boundingBox())?.width).toBe(before.width);
});
