// The edits of the touch shell (#171, touch-shell-plan §2.3 to §2.5), in the projects of a phone, a
// tablet, and a PC with touch, on copies of Archisurance that each test imports and deletes again:
// the picker adds an element of the model and a new one, a double tap renames, a selected element
// moves and resizes while a drag on one that is not selected moves the view, Delete from View and
// Delete from Model, undo and redo, ARM for a new element in another, and selecting several. After
// every flow the export passes Archi's checker.

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import {
  boxOf,
  deleteModel,
  detailsRead,
  exportPassesTheChecker,
  figure,
  importArchisurance,
  MUTATION_HEADERS,
  viewCanvas,
  viewRoot,
} from '../support.ts';
import { connectOffered, doubleTap, drag, longPress, tap, type ScreenPoint } from '../touch.ts';

const VIEW = 'id-touch-edits-view';

let modelId = '';

/** A new, empty view in the model to edit. */
async function createView(request: APIRequestContext, model: string) {
  const tree = await request.get(`/api/models/${model}/tree`);
  const views = (
    (await tree.json()) as { items: { id: string; folderType?: string }[] }
  ).items.find((item) => item.folderType === 'diagrams');
  const created = await request.post(`/api/models/${model}/operations`, {
    headers: MUTATION_HEADERS,
    data: {
      operation: {
        type: 'createView',
        folder: views?.id,
        viewType: 'ArchimateDiagramModel',
        id: VIEW,
        name: 'Touch view',
      },
    },
  });
  expect(created.status()).toBe(200);
}

/** A point of the view's canvas, from its top left. */
async function onCanvas(page: Page, x: number, y: number): Promise<ScreenPoint> {
  const box = await boxOf(viewCanvas(page, VIEW));
  return { x: box.x + x, y: box.y + y };
}

async function middleOf(page: Page, text: string): Promise<ScreenPoint> {
  const box = await boxOf(figure(page, VIEW, text));
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A point near the right edge of a figure, away from a connection through its middle. */
async function rightOf(page: Page, text: string): Promise<ScreenPoint> {
  const box = await boxOf(figure(page, VIEW, text));
  return { x: box.x + box.width - 16, y: box.y + box.height / 2 };
}

/** Opens the picker by a double tap on an empty spot, and finds or names an element. */
async function pick(page: Page, at: ScreenPoint, text: string) {
  await doubleTap(page, at);
  const picker = page.getByRole('dialog', { name: 'Add to View' });
  await expect(picker).toBeVisible();
  await picker.getByRole('searchbox').fill(text);
  return picker;
}

/** Adds the element of the model with this name at a point. */
async function addExisting(page: Page, at: ScreenPoint, name: string, type: string) {
  const picker = await pick(page, at, name);
  await picker.getByRole('button', { name: `${name}, ${type}`, exact: true }).tap();
  await expect(picker).toBeHidden();
  await expect(figure(page, VIEW, name)).toBeVisible();
}

/** Creates an element of a type with this name, from the picker opened at a press. */
async function createNamed(
  page: Page,
  picker: ReturnType<Page['getByRole']>,
  name: string,
  type: string,
) {
  await picker.getByRole('button', { name: 'Show all types' }).tap();
  await picker.getByRole('button', { name: `"${name}" as ${type}`, exact: true }).tap();
  await expect(picker).toBeHidden();
}

/** The undo offered after an edit. */
const undoOffer = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });

/** The action of a menu, which a phone shows as a sheet. */
const menuItem = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true });

test.beforeEach(async ({ page, request }) => {
  modelId = await importArchisurance(request);
  await createView(request, modelId);
  // The browser remembers the touch shell, as after a switch.
  await page.addInitScript(() => {
    window.localStorage.setItem('webarchi.shell', 'touch');
  });
  await page.goto(`/#/models/${encodeURIComponent(modelId)}/views/${VIEW}`);
  await expect(
    page.getByRole('button', { name: 'Archisurance, Touch view: Choose a View' }),
  ).toBeVisible();
  await expect(viewCanvas(page, VIEW)).toBeVisible();
});

test.afterEach(async ({ request }) => {
  if (modelId === '') {
    return;
  }
  await exportPassesTheChecker(request, modelId);
  await deleteModel(request, modelId);
  modelId = '';
});

test('adds, renames, moves, resizes, and deletes elements, with undo and redo', async ({
  page,
}, testInfo) => {
  // An element of the model, and a new one named in the same step, without its name to edit.
  await addExisting(page, await onCanvas(page, 40, 40), 'Client', 'Business Actor');
  const picker = await pick(page, await onCanvas(page, 40, 200), 'Broker');
  await createNamed(page, picker, 'Broker', 'Business Actor');
  await expect(figure(page, VIEW, 'Broker')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Label' })).toBeHidden();
  // The type used last comes first the next time.
  await doubleTap(page, await onCanvas(page, 260, 360));
  const again = page.getByRole('dialog', { name: 'Add to View' });
  await expect(again.getByRole('button').filter({ hasText: /^\+/ }).first()).toHaveText(
    /Business Actor$/,
  );
  await again.getByRole('button', { name: 'Close' }).tap();
  await expect(again).toBeHidden();

  // A double tap on an element renames it in place.
  await doubleTap(page, await middleOf(page, 'Broker'));
  const label = page.getByRole('textbox', { name: 'Label' });
  await expect(label).toBeVisible();
  await label.fill('Broker Inc');
  await label.press('Enter');
  const broker = figure(page, VIEW, 'Broker Inc');
  await expect(broker).toBeVisible();
  await expect(undoOffer(page)).toBeVisible();

  // The selected element moves with a finger; Undo in the bar puts it back.
  const before = await broker.getAttribute('transform');
  const from = await middleOf(page, 'Broker Inc');
  await drag(page, from, { x: from.x + 60, y: from.y + 40 });
  await expect(broker).not.toHaveAttribute('transform', before ?? '');
  const moved = await broker.getAttribute('transform');
  // Undo once the move is on the stack: beside the parallel workers its answer comes late, and a
  // tap before it would undo the rename (#232).
  await page.getByRole('button', { name: 'Undo Move/Resize', exact: true }).tap();
  await expect(broker).toHaveAttribute('transform', before ?? '');
  // Redo is in the bar, and in `⋯` on a phone.
  if (testInfo.project.name === 'touch-phone') {
    await page.getByRole('button', { name: 'More', exact: true }).tap();
    await page.getByRole('menuitem', { name: /^Redo / }).tap();
  } else {
    await page.getByRole('button', { name: /^Redo / }).tap();
  }
  await expect(broker).toHaveAttribute('transform', moved ?? '');

  // A drag on an element that is not selected moves the view, and leaves the element.
  const client = figure(page, VIEW, 'Client');
  const clientAt = await client.getAttribute('transform');
  const viewBefore = await viewRoot(page, VIEW).getAttribute('transform');
  const onClient = await middleOf(page, 'Client');
  await drag(page, onClient, { x: onClient.x + 40, y: onClient.y + 30 });
  await expect(viewRoot(page, VIEW)).not.toHaveAttribute('transform', viewBefore ?? '');
  await expect(client).toHaveAttribute('transform', clientAt ?? '');

  // The handle at the bottom right of the selection resizes it.
  const sized = await boxOf(broker);
  await drag(
    page,
    { x: sized.x + sized.width - 1, y: sized.y + sized.height - 1 },
    { x: sized.x + sized.width + 50, y: sized.y + sized.height + 30 },
  );
  await expect.poll(async () => (await boxOf(broker)).width).toBeGreaterThan(sized.width + 30);
  await undoOffer(page).tap();
  await expect.poll(async () => (await boxOf(broker)).width).toBeCloseTo(sized.width, 0);

  // Delete from View in the menu of a long press, undone by the message's Undo.
  await longPress(page, await middleOf(page, 'Client'));
  await menuItem(page, 'Delete from View').tap();
  await expect(client).toHaveCount(0);
  await undoOffer(page).tap();
  await expect(figure(page, VIEW, 'Client')).toBeVisible();

  // Delete from Model in the action bar's `⋯`, with the question and what it takes along.
  await tap(page, await middleOf(page, 'Broker Inc'));
  await page
    .getByRole('toolbar', { name: 'Actions of Broker Inc' })
    .getByRole('button', {
      name: 'More actions',
    })
    .tap();
  await menuItem(page, 'Delete from Model').tap();
  const question = page.getByRole('dialog', { name: 'Delete' });
  await expect(question).toContainText('Broker Inc');
  await question.getByRole('button', { name: 'Yes' }).tap();
  await expect(broker).toHaveCount(0);
});

test('nests a new element in another with ARM, and selects several', async ({ page }) => {
  await addExisting(page, await onCanvas(page, 40, 40), 'Client', 'Business Actor');
  // `Add…` at a long press on Client puts the new element in it, and ARM asks for the
  // relationship.
  const inClient = await boxOf(figure(page, VIEW, 'Client'));
  await longPress(page, { x: inClient.x + 12, y: inClient.y + inClient.height - 12 });
  await connectOffered(page);
  await menuItem(page, 'Add…').tap();
  const picker = page.getByRole('dialog', { name: 'Add to View' });
  await picker.getByRole('searchbox').fill('Helper');
  await createNamed(page, picker, 'Helper', 'Business Role');
  const arm = page.getByRole('dialog', { name: 'New Relationship' });
  await expect(arm).toBeVisible();
  await arm.getByRole('button', { name: 'OK' }).tap();
  await expect(arm).toBeHidden();
  const helper = figure(page, VIEW, 'Helper');
  await expect(helper).toBeVisible();
  await tap(page, await middleOf(page, 'Helper'));
  const sheet = page.getByRole('complementary', { name: 'Details' });
  await sheet.getByRole('button', { name: 'Show the details' }).tap();
  await expect(sheet.getByRole('heading', { name: 'Model Relations' })).toBeVisible();
  await expect(sheet.getByText('Client', { exact: false }).first()).toBeVisible();
  await detailsRead(sheet);
  await sheet.getByRole('button', { name: 'Hide the details' }).tap();

  // Another element beside them, then two selected by taps in `Select Several`.
  await addExisting(page, await onCanvas(page, 40, 260), 'Insurant', 'Business Role');
  await tap(page, await onCanvas(page, 300, 420));
  await longPress(page, await onCanvas(page, 300, 420));
  await menuItem(page, 'Select Several').tap();
  await expect(page.getByRole('status').filter({ hasText: 'Tap to add or remove' })).toBeVisible();
  // Client's assignment to Insurant runs down through Helper's middle: Helper is tapped beside it.
  await tap(page, await middleOf(page, 'Insurant'));
  await tap(page, await rightOf(page, 'Helper'));
  await expect(page.getByRole('toolbar', { name: 'Actions of 2 selected objects' })).toBeVisible();
  // A tap on a selected element takes it out.
  await tap(page, await rightOf(page, 'Helper'));
  await expect(page.getByRole('toolbar', { name: 'Actions of Insurant' })).toBeVisible();
  // A drag on an empty spot draws a marquee that adds what it encloses: from below and right of
  // Client and Helper, as the banner covers the top of a phone's view, up past Client.
  const client = await boxOf(figure(page, VIEW, 'Client'));
  await drag(
    page,
    { x: client.x + client.width + 140, y: client.y + client.height + 80 },
    { x: client.x - 20, y: client.y - 20 },
  );
  await expect(page.getByRole('toolbar', { name: 'Actions of 3 selected objects' })).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).tap();
  await expect(page.getByRole('status').filter({ hasText: 'Tap to add or remove' })).toBeHidden();
});

test('a mouse opens the picker by a double click, and the menu by a right click', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'touch-pc', 'The PC has a mouse.');
  const empty = await onCanvas(page, 60, 60);
  await page.mouse.dblclick(empty.x, empty.y);
  const picker = page.getByRole('dialog', { name: 'Add to View' });
  await expect(picker).toBeVisible();
  await picker.getByRole('searchbox').fill('Client');
  await picker.getByRole('button', { name: 'Client, Business Actor', exact: true }).click();
  await expect(figure(page, VIEW, 'Client')).toBeVisible();
  const on = await middleOf(page, 'Client');
  await page.mouse.click(on.x, on.y, { button: 'right' });
  await expect(menuItem(page, 'Rename')).toBeVisible();
  await page.keyboard.press('Escape');
  // Shift+A opens the picker too.
  await page.locator(`[data-view="${VIEW}"]`).focus();
  await page.keyboard.press('Shift+A');
  await expect(picker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
});
