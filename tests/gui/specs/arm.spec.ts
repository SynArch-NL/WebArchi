// ARM in a view (iteration 12): a nesting into an element's object offers new relationships from
// the parent to the child, as the model's ARM settings say, in the same edit as the nesting: after
// a move, a new element of the palette, and a drop of several elements from the model tree; and
// the settings in the model's properties. On a copy of Archisurance that each test imports and
// deletes again, never on the demo model.

import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

import {
  deleteModel,
  exportPassesTheChecker,
  figure,
  importArchisurance,
  openFolders,
  openModel,
  treeRow,
  viewCanvas,
} from '../support.ts';

const LAYERED = '4056';
/** Handle Claim, the business process that holds Register, Accept, Valuate, and Pay. */
const HANDLE_CLAIM = '556';

let modelId = '';

test.beforeEach(async ({ page, request }) => {
  modelId = await importArchisurance(request);
  await openModel(page, modelId);
  await treeRow(page, 'Layered View', 3).dblclick();
  await expect(figure(page, LAYERED, 'Handle Claim')).toBeVisible();
});

test.afterEach(async ({ request }) => {
  await deleteModel(request, modelId);
});

/** The middle of a figure, on the page. */
async function middleOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error('The figure has no box');
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A free place in Handle Claim, left of its label and above its processes. */
async function insideHandleClaim(page: Page) {
  const box = await figure(page, LAYERED, 'Handle Claim').boundingBox();
  if (box === null) {
    throw new Error('Handle Claim has no box');
  }
  return { x: box.x + 30, y: box.y + 10 };
}

/** The types of the relationships from Handle Claim to a concept. */
async function fromHandleClaim(request: APIRequestContext, conceptId: string) {
  const response = await request.get(`/api/models/${modelId}/concepts/${conceptId}/relations`);
  expect(response.ok()).toBe(true);
  const { items } = (await response.json()) as {
    items: { relationship: { type: string }; source: { id: string } }[];
  };
  return items
    .filter((item) => item.source.id === HANDLE_CLAIM)
    .map((item) => item.relationship.type);
}

/** Drags a figure by its middle to a point, in steps. */
async function dragTo(page: Page, locator: Locator, to: { x: number; y: number }) {
  const from = await middleOf(locator);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

test('offers a relationship when an element moves into another, and none once the settings stop it', async ({
  page,
  request,
}) => {
  // Its label runs over three lines: the figure by its ID.
  const service = viewCanvas(page, LAYERED).locator('[data-id="4080"]');
  await dragTo(page, service, await insideHandleClaim(page));
  const dialog = page.getByRole('dialog', { name: 'New Relationship' });
  await expect(dialog).toContainText(
    "Select a relationship type if you wish to create a new relationship between 'Handle Claim' and 'Customer Information Service'.",
  );
  await expect(
    dialog.getByRole('option', {
      name: 'Realization relation: Handle Claim realizes Customer Information Service',
    }),
  ).toHaveAttribute('aria-selected', 'true');
  await dialog.getByRole('button', { name: 'OK' }).click();
  // One edit: the move with the new relationship and its connection.
  await expect(page.getByRole('button', { name: 'Undo Move/Resize' })).toBeVisible();
  await expect.poll(() => fromHandleClaim(request, '1214')).toEqual(['RealizationRelationship']);
  await page.getByRole('button', { name: 'Undo Move/Resize' }).click();
  await expect.poll(() => fromHandleClaim(request, '1214')).toEqual([]);

  // The model's ARM settings: no offer when moving.
  await treeRow(page, 'Archisurance', 1).click();
  const properties = page.getByRole('tabpanel', { name: 'Properties' });
  await properties.getByRole('tab', { name: 'ARM' }).click();
  const offerOnMove = properties.getByRole('checkbox', {
    name: 'Offer to create new relation when moving an element to a new parent element',
  });
  await offerOnMove.click();
  await expect(page.getByRole('button', { name: 'Undo ARM Settings' })).toBeVisible();
  // The box shows the settings of the model as read, as the view editor uses them: once the model
  // is read again after the change, the move no longer offers a relationship.
  await expect(offerOnMove).not.toBeChecked();
  await dragTo(page, service, await insideHandleClaim(page));
  await expect(page.getByRole('button', { name: 'Undo Move/Resize' })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(await fromHandleClaim(request, '1214')).toEqual([]);
  await exportPassesTheChecker(request, modelId);
});

test('offers a relationship for a new element of the palette in an element, in its Create Element', async ({
  page,
  request,
}) => {
  const before = (await fromHandleClaim(request, HANDLE_CLAIM)).length;
  await page
    .getByRole('complementary', { name: 'Palette' })
    .getByRole('button', { name: 'Business Service', exact: true })
    .click();
  const inside = await insideHandleClaim(page);
  await page.mouse.click(inside.x, inside.y);
  const dialog = page.getByRole('dialog', { name: 'New Relationship' });
  await expect(
    dialog.getByRole('option', {
      name: 'Realization relation: Handle Claim realizes Business Service',
    }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'OK' }).click();
  // The new element's name is edited at once, after the dialog, as Archi does.
  const editor = page.getByRole('textbox', { name: 'Label' });
  await expect(editor).toBeFocused();
  await editor.press('Enter');
  await expect(page.getByRole('button', { name: 'Undo Create Element' })).toBeVisible();
  await expect
    .poll(async () => (await fromHandleClaim(request, HANDLE_CLAIM)).length)
    .toBe(before + 1);
  await page.getByRole('button', { name: 'Undo Create Element' }).click();
  await expect.poll(async () => (await fromHandleClaim(request, HANDLE_CLAIM)).length).toBe(before);
  await exportPassesTheChecker(request, modelId);
});

test('offers a relationship for each element dropped from the tree into an element, and copies a choice made with Ctrl', async ({
  page,
  request,
}) => {
  await openFolders(page, ['Business', 2], ['Information', 3]);
  await treeRow(page, 'Customer File', 4).click();
  await treeRow(page, 'Insurance Policy', 4).click({ modifiers: ['Control'] });
  const canvas = await viewCanvas(page, LAYERED).boundingBox();
  if (canvas === null) {
    throw new Error('The view has no box');
  }
  const inside = await insideHandleClaim(page);
  await treeRow(page, 'Insurance Policy', 4).dragTo(viewCanvas(page, LAYERED), {
    targetPosition: { x: inside.x - canvas.x, y: inside.y - canvas.y },
  });
  const dialog = page.getByRole('dialog', { name: 'New Relationships' });
  const ofFile = dialog.getByRole('combobox', { name: 'Relationship of Customer File' });
  const ofPolicy = dialog.getByRole('combobox', { name: 'Relationship of Insurance Policy' });
  await expect(ofFile.locator('option:checked')).toHaveText(
    'Access relation: Handle Claim accesses Customer File',
  );
  // (none) with Ctrl held goes to every row; then Access again for the policy alone.
  await page.keyboard.down('Control');
  await ofFile.selectOption({ label: '(none)' });
  await page.keyboard.up('Control');
  await expect(ofPolicy.locator('option:checked')).toHaveText('(none)');
  await ofPolicy.selectOption({ label: 'Access relation: Handle Claim accesses Insurance Policy' });
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByRole('button', { name: 'Undo Add Elements' })).toBeVisible();
  await expect.poll(() => fromHandleClaim(request, '675')).toEqual(['AccessRelationship']);
  expect(await fromHandleClaim(request, '674')).toEqual([]);
  await exportPassesTheChecker(request, modelId);
});
