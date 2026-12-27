// The add picker's choice of layer (#227), and its wait for the model's folders (#598), in the
// projects of a phone, a tablet, and a PC with touch, on a copy of Archisurance with an empty view
// of its own:
// - Add to View has no row of chips: one choice beside the search field, at least 44 by 44 pixels,
//   lists every layer, Relations, and Views; back closes the list and keeps the picker; a layer
//   chosen by a finger shows in the choice, leaves the search field unfocused, and narrows the
//   types to create;
// - New Element offers Relations but not Views, and the picker of `⊕` neither;
// - a new element asked for by two taps at one point, while the folders of the model are still being
//   read, is what the first tap chose: no row moves under the finger, and no other row is taken.
// The export passes Archi's checker after every flow.

import { expect, test, type Locator, type Page } from '../test.ts';

import {
  boxOf,
  deleteModel,
  exportPassesTheChecker,
  figure,
  holdFolders,
  importArchisurance,
  MUTATION_HEADERS,
  viewCanvas,
} from '../support.ts';
import { doubleTap, rulesReadByTouch, tap } from '../touch.ts';

const VIEW = 'id-touch-picker-view';
const LAYERED = '4056';

const EVERY_LAYER = [
  'All',
  'Strategy',
  'Business',
  'Application',
  'Technology & Physical',
  'Motivation',
  'Implementation & Migration',
  'Other',
];

let modelId = '';

/** Opens the list of the picker's layers, and answers the names of its entries. */
async function layersOf(page: Page, picker: Locator): Promise<string[]> {
  await picker.getByRole('button', { name: /Layers/ }).tap();
  const list = page.getByRole('listbox');
  await expect(list).toBeVisible();
  return (await list.getByRole('option').allTextContents()).map((text) => text.trim());
}

test.beforeEach(async ({ page, request }) => {
  modelId = await importArchisurance(request);
  const tree = await request.get(`/api/models/${modelId}/tree`);
  const views = (
    (await tree.json()) as { items: { id: string; folderType?: string }[] }
  ).items.find((item) => item.folderType === 'diagrams');
  const created = await request.post(`/api/models/${modelId}/operations`, {
    headers: MUTATION_HEADERS,
    data: {
      operation: {
        type: 'createView',
        folder: views?.id,
        viewType: 'ArchimateDiagramModel',
        id: VIEW,
        name: 'Picker view',
      },
    },
  });
  expect(created.status()).toBe(200);
  // The browser remembers the touch shell, as after a switch.
  await page.addInitScript(() => {
    window.localStorage.setItem('webarchi.shell', 'touch');
  });
});

test.afterEach(async ({ request }) => {
  if (modelId === '') {
    return;
  }
  await exportPassesTheChecker(request, modelId);
  await deleteModel(request, modelId);
  modelId = '';
});

test('chooses the layer of Add to View in one compact list that holds every layer', async ({
  page,
}) => {
  await page.goto(`/#/models/${encodeURIComponent(modelId)}/views/${VIEW}`);
  await expect(viewCanvas(page, VIEW)).toBeVisible();
  const canvas = await boxOf(viewCanvas(page, VIEW));
  await doubleTap(page, { x: canvas.x + 80, y: canvas.y + 80 });
  const picker = page.getByRole('dialog', { name: 'Add to View' });
  await expect(picker).toBeVisible();

  // No row of chips: one choice on the search field's row, large enough for a finger.
  await expect(picker.getByRole('group', { name: 'Layers' })).toHaveCount(0);
  const choice = picker.getByRole('button', { name: /Layers/ });
  const field = await boxOf(picker.getByRole('searchbox'));
  const box = await boxOf(choice);
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(Math.abs(box.y + box.height / 2 - (field.y + field.height / 2))).toBeLessThan(4);
  await expect(choice).toContainText('All');

  // Every layer, Relations, and Views; back closes the list and keeps the picker.
  expect(await layersOf(page, picker)).toEqual([...EVERY_LAYER, 'Relations', 'Views']);
  await page.goBack();
  await expect(page.getByRole('listbox')).toBeHidden();
  await expect(picker).toBeVisible();

  // A layer chosen shows in the choice and narrows the types to create.
  await layersOf(page, picker);
  await page.getByRole('option', { name: 'Implementation & Migration' }).tap();
  await expect(page.getByRole('listbox')).toBeHidden();
  await expect(choice).toContainText('Implementation & Migration');
  // A finger's choice leaves the search field unfocused, so that no screen keyboard covers the
  // list: also on the PC with a touch screen, whose first pointer is a mouse.
  await expect(picker.getByRole('searchbox')).not.toBeFocused();
  await picker.getByRole('searchbox').fill('Pilot');
  // The layer's five types, all of them shown: the rest of the model's types are not among them.
  await picker.getByRole('button', { name: 'Show all types' }).tap();
  await expect(picker.getByRole('button', { name: '"Pilot" as Work Package' })).toBeVisible();
  await expect(picker.getByRole('button', { name: '"Pilot" as Gap' })).toBeVisible();
  await expect(picker.getByRole('button', { name: '"Pilot" as Business Actor' })).toHaveCount(0);
});

test('offers New Element no views, and the picker of ⊕ neither relations nor views', async ({
  page,
}) => {
  await page.goto(`/#/models/${encodeURIComponent(modelId)}/views/${LAYERED}`);
  const client = figure(page, LAYERED, 'Client');
  await expect(client).toBeVisible();

  await page.getByRole('button', { name: 'New Element' }).tap();
  const creating = page.getByRole('dialog', { name: 'New Element' });
  expect(await layersOf(page, creating)).toEqual([...EVERY_LAYER, 'Relations']);
  await page.goBack();
  await expect(page.getByRole('listbox')).toBeHidden();
  await creating.getByRole('button', { name: 'Close' }).tap();
  await expect(creating).toBeHidden();

  const insurer = await boxOf(figure(page, LAYERED, 'Insurer'));
  await rulesReadByTouch(page, {
    x: insurer.x + insurer.width / 2,
    y: insurer.y + insurer.height / 2,
  });

  // Beside the line through Client's middle, so that the tap selects Client itself.
  const box = await boxOf(client);
  await tap(page, { x: box.x + box.width - 16, y: box.y + box.height / 2 });
  const plus = await boxOf(page.locator(`[data-view="${LAYERED}"] [data-connect-handle]`));
  await tap(page, { x: plus.x + plus.width / 2, y: plus.y + plus.height / 2 });
  const connecting = page.getByRole('dialog', { name: 'Connect from Client' });
  expect(await layersOf(page, connecting)).toEqual(EVERY_LAYER);
});

test('keeps the first of two taps at one point while the folders of the model are read', async ({
  page,
  request,
}) => {
  const releaseFolders = await holdFolders(page);
  await page.goto(`/#/models/${encodeURIComponent(modelId)}/views/${VIEW}`);
  await expect(viewCanvas(page, VIEW)).toBeVisible();
  const canvas = await boxOf(viewCanvas(page, VIEW));
  await doubleTap(page, { x: canvas.x + 80, y: canvas.y + 80 });
  const picker = page.getByRole('dialog', { name: 'Add to View' });
  await picker.getByRole('searchbox').fill('Client');
  // Client itself above the types to create, among which Grouping is the second.
  const existing = picker.getByRole('button', { name: 'Client, Business Actor', exact: true });
  await expect(existing).toBeVisible();
  const grouping = picker.getByRole('button', { name: '"Client" as Grouping' });
  // React Aria keeps an overlay that a touch opened transparent and out of reach for a moment, in
  // which a tap at its place counts as one outside it. The trial waits until the row takes taps.
  await grouping.tap({ trial: true });
  const before = await boxOf(grouping);
  await doubleTap(page, { x: before.x + before.width / 2, y: before.y + before.height / 2 });
  const waits = picker.getByRole('status');
  await expect(waits).toHaveText(
    'Reading the folders of the model, then creating "Client" as Grouping… Close to cancel.',
  );
  expect(await boxOf(grouping)).toEqual(before);

  // Nor is an element of the model taken meanwhile. The tap goes to its place, as Playwright would
  // wait for a row that takes taps.
  const row = await boxOf(existing);
  await tap(page, { x: row.x + row.width / 2, y: row.y + row.height / 2 });
  await expect(waits).toBeVisible();

  releaseFolders();
  await expect(picker).toBeHidden();
  await expect(figure(page, VIEW, 'Client')).toBeVisible();
  await expect
    .poll(async () => {
      const answer = await request.get(`/api/models/${modelId}/views/${VIEW}`);
      const { concepts } = (await answer.json()) as { concepts: { type: string; name: string }[] };
      return concepts.map(({ type, name }) => [type, name]);
    })
    .toEqual([['Grouping', 'Client']]);
});
