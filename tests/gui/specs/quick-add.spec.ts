// Quick Add (iteration 14, workset 8): Shift+A over a view opens a popup at the pointer with a
// filter; the chosen entry is created as the palette creates it, with its top left at the pointer,
// its name edited in place, and ARM's question in an element. On a copy of Archisurance that each
// test imports and deletes again, never on the demo model. After every flow the export passes
// Archi's checker.

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import {
  deleteModel,
  exportPassesTheChecker,
  figure,
  importArchisurance,
  openModel,
  treeRow,
  viewCanvas,
} from '../support.ts';

const LAYERED = '4056';
/** Handle Claim, the business process that holds Register, Accept, Valuate, and Pay. */
const HANDLE_CLAIM = '556';

let modelId = '';

test.beforeEach(async ({ page, request }) => {
  modelId = '';
  modelId = await importArchisurance(request);
  await openModel(page, modelId);
  await treeRow(page, 'Layered View', 3).dblclick();
  await expect(figure(page, LAYERED, 'Handle Claim')).toBeVisible();
});

test.afterEach(async ({ request }) => {
  if (modelId === '') {
    return;
  }
  await exportPassesTheChecker(request, modelId);
  await deleteModel(request, modelId);
});

/** Moves the pointer to a point of the page over the view, and presses Shift+A. */
async function quickAddAt(page: Page, at: { x: number; y: number }) {
  await page.locator(`[data-view="${LAYERED}"]`).focus();
  await page.mouse.move(at.x, at.y);
  await page.keyboard.press('Shift+A');
  const popup = page.getByRole('dialog', { name: 'Quick Add New Element' });
  await expect(popup).toBeVisible();
  return popup;
}

/** The objects of the view that show a concept of a type, from the app-api. */
async function objectsOfType(request: APIRequestContext, type: string) {
  const response = await request.get(`/api/models/${modelId}/views/${LAYERED}`);
  expect(response.ok()).toBe(true);
  const { concepts } = (await response.json()) as {
    concepts: { id: string; type: string; name: string }[];
  };
  return concepts.filter((concept) => concept.type === type).map((concept) => concept.name);
}

test('adds an element at the pointer as a Create Element, and its name in place', async ({
  page,
  request,
}) => {
  const actors = (await objectsOfType(request, 'BusinessActor')).length;
  const canvas = await viewCanvas(page, LAYERED).boundingBox();
  if (canvas === null) {
    throw new Error('The view has no box');
  }
  // Above the first group, where the view shows nothing.
  const at = { x: canvas.x + canvas.width - 140, y: canvas.y + 4 };
  const popup = await quickAddAt(page, at);
  const box = await popup.boundingBox();
  expect(box?.x).toBeCloseTo(at.x, -1);
  await popup.getByRole('textbox', { name: 'Filter' }).fill('BuAc');
  await expect(popup.getByRole('option')).toHaveText(['Business Actor']);
  await popup.getByRole('textbox', { name: 'Filter' }).press('Enter');
  await expect(popup).toHaveCount(0);

  const editor = page.getByRole('textbox', { name: 'Label' });
  await expect(editor).toBeFocused();
  await editor.fill('Broker');
  await editor.press('Enter');
  await expect(figure(page, LAYERED, 'Broker')).toBeVisible();
  // Its top left is at the pointer.
  const placed = await figure(page, LAYERED, 'Broker').boundingBox();
  expect(placed?.x).toBeCloseTo(at.x, -1);
  expect(placed?.y).toBeCloseTo(at.y, -1);
  await expect.poll(() => objectsOfType(request, 'BusinessActor')).toContain('Broker');

  // Undo takes the element and its name back in two steps, as Archi's command stack does.
  await page.getByRole('button', { name: 'Undo Rename' }).click();
  await page.getByRole('button', { name: 'Undo Create Element' }).click();
  await expect(figure(page, LAYERED, 'Broker')).toHaveCount(0);
  await expect
    .poll(async () => (await objectsOfType(request, 'BusinessActor')).length)
    .toBe(actors);
});

test('adds the chosen entry into the element under the pointer, with the question of ARM', async ({
  page,
  request,
}) => {
  const handleClaim = await figure(page, LAYERED, 'Handle Claim').boundingBox();
  if (handleClaim === null) {
    throw new Error('Handle Claim has no box');
  }
  const popup = await quickAddAt(page, { x: handleClaim.x + 30, y: handleClaim.y + 10 });
  const filter = popup.getByRole('textbox', { name: 'Filter' });
  await filter.fill('Business Ser');
  await expect(popup.getByRole('option')).toHaveText(['Business Service']);
  await filter.press('ArrowDown');
  await popup.getByRole('listbox').press('Enter');

  const dialog = page.getByRole('dialog', { name: 'New Relationship' });
  await expect(
    dialog.getByRole('option', {
      name: 'Realization relation: Handle Claim realizes Business Service',
    }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'OK' }).click();
  const editor = page.getByRole('textbox', { name: 'Label' });
  await expect(editor).toBeFocused();
  await editor.press('Enter');
  await expect(page.getByRole('button', { name: 'Undo Create Element' })).toBeVisible();
  const relations = await request.get(`/api/models/${modelId}/concepts/${HANDLE_CLAIM}/relations`);
  const { items } = (await relations.json()) as {
    items: { relationship: { type: string }; target: { name: string } }[];
  };
  expect(
    items.some(
      (item) =>
        item.relationship.type === 'RealizationRelationship' &&
        item.target.name === 'Business Service',
    ),
  ).toBe(true);
});
