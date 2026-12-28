// Editing in a view (iteration 11): moving, resizing, nesting, creating, and dropping, a drag right after
// an Undo (#566), and what the user went on to as a new object shows (#602), on a copy of Archisurance
// that each test imports and deletes again, never on the demo model.

import { expect, test, type Page } from '../test.ts';

import {
  boxOf,
  closeFolders,
  deleteModel,
  figure,
  importArchisurance,
  openFolders,
  openModel,
  openSubmenu,
  readsAfterEdits,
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

/** Holds the reads of the view from now on, until what this gives is called. */
async function holdReads(page: Page): Promise<() => void> {
  let letRead: () => void = () => undefined;
  const mayRead = new Promise<void>((resolve) => {
    letRead = resolve;
  });
  await page.route(new RegExp(`/api/models/[^/]+/views/${LAYERED}$`), async (route) => {
    await mayRead;
    // The page gives a read up when a write follows it.
    await route.continue().catch(() => undefined);
  });
  return letRead;
}

test('moves a figure by dragging, undoes and redoes it, and moves the selection with the arrow keys', async ({
  page,
}) => {
  const client = figure(page, LAYERED, 'Client');
  const before = await placeOf(page, 'Client');
  const box = await boxOf(client);
  const afterTheReads = readsAfterEdits(page);
  // From the middle of the figure, 60 to the right and 36 down: whole grid steps at 100%.
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await drag(page, centre, { x: centre.x + 60, y: centre.y + 36 });
  const undo = page.getByRole('button', { name: 'Undo Move/Resize' });
  await expect(undo).toBeVisible();
  const moved = await placeOf(page, 'Client');
  expect(moved).not.toBe(before);
  // The view is read again after the edit; after that read, the figure stays where it was dragged.
  await afterTheReads();
  expect(await placeOf(page, 'Client')).toBe(moved);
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
  // The south-west handle is the seventh; it lies in the area also when the palette narrows it.
  const handle = await boxOf(handles.nth(6));
  const before = await boxOf(group);
  const centre = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
  await drag(page, centre, { x: centre.x - 48, y: centre.y + 24 });
  await expect(page.getByRole('button', { name: 'Undo Move/Resize' })).toBeVisible();
  // The view is read again after the edit: measured until the new size is drawn.
  await expect
    .poll(async () => (await group.boundingBox())?.width ?? 0)
    .toBeGreaterThan(before.width + 40);
  await expect
    .poll(async () => (await group.boundingBox())?.height ?? 0)
    .toBeGreaterThan(before.height + 16);
  // Undo gives the old size back.
  await page.getByRole('button', { name: 'Undo Move/Resize' }).click();
  await expect.poll(async () => (await group.boundingBox())?.width).toBe(before.width);
});

test('drags a figure into another group and out to the view, with undo', async ({ page }) => {
  const client = figure(page, LAYERED, 'Client');
  const services = figure(page, LAYERED, 'External Business Services');
  const before = await placeOf(page, 'Client');
  const box = await boxOf(client);
  const target = await boxOf(services);
  // Into the empty right part of the group "External Business Services": the group shows as the
  // drop target while the pointer is over it.
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const into = { x: target.x + target.width - 60, y: target.y + target.height - 30 };
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.down();
  await page.mouse.move(into.x, into.y, { steps: 8 });
  await expect(viewCanvas(page, LAYERED).locator('[data-drop-target]')).toHaveCount(1);
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Undo Move/Resize' })).toBeVisible();
  // Nested: Client is drawn after the group, with the group's objects.
  const order = async () =>
    viewCanvas(page, LAYERED)
      .locator(':scope > g > g:first-child > g')
      .evaluateAll((nodes) => nodes.map((node) => node.textContent.trim()));
  await expect.poll(order).toContain('Client');
  const nested = await order();
  expect(nested.indexOf('Client')).toBeGreaterThan(nested.indexOf('External Business Services'));
  expect(nested.indexOf('Client')).toBeGreaterThan(nested.indexOf('Claims Payment Service'));
  // Undo puts it back in its own group, at its old place.
  await page.getByRole('button', { name: 'Undo Move/Resize' }).click();
  await expect(client).toHaveAttribute('transform', before ?? '');

  // Out to the view: dropped far below everything, Client leaves its group.
  const canvas = await boxOf(viewCanvas(page, LAYERED));
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width - 40, canvas.y + canvas.height - 40, { steps: 8 });
  await expect(viewCanvas(page, LAYERED).locator('[data-drop-target]')).toHaveCount(0);
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Undo Move/Resize' })).toBeVisible();
  await expect.poll(async () => (await order()).at(-1)).toBe('Client');
  await page.getByRole('button', { name: 'Undo Move/Resize' }).click();
  await expect(client).toHaveAttribute('transform', before ?? '');
});

test('creates an element and a note from the palette, and undoes them', async ({ page }) => {
  const palette = page.getByRole('complementary', { name: 'Palette' });
  await expect(palette.getByRole('group', { name: 'Business' })).toBeVisible();
  const box = await boxOf(viewCanvas(page, LAYERED));
  // A new Business Actor at a click on the background, bottom right of the area, where the
  // Layered View shows nothing at 100%.
  await palette.getByRole('button', { name: 'Business Actor' }).click();
  await page.mouse.click(box.x + box.width - 160, box.y + box.height - 80);
  const actor = figure(page, LAYERED, 'Business Actor');
  await expect(actor).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo Create Element' })).toBeVisible();
  // The new object is selected, and the tool is back to selection.
  await expect(
    page.getByRole('heading', { level: 2, name: 'Business Actor (Business Actor)' }),
  ).toBeVisible();
  await expect(palette.getByRole('button', { name: 'Select' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // A note drawn to size.
  await palette.getByRole('button', { name: 'Note' }).click();
  await page.mouse.move(box.x + box.width - 320, box.y + box.height - 200);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 180, box.y + box.height - 130, { steps: 5 });
  await page.mouse.up();

  await expect(
    page
      .getByRole('tabpanel', { name: 'Properties' })
      .getByRole('heading', { level: 2, name: 'Note' }),
  ).toBeVisible();
  // Undo twice removes both again.
  await page.getByRole('button', { name: 'Undo Create Element' }).click();
  await expect(
    page
      .getByRole('tabpanel', { name: 'Properties' })
      .getByRole('heading', { level: 2, name: 'Note' }),
  ).toBeHidden();
  await page.getByRole('button', { name: 'Undo Create Element' }).click();
  await expect(actor).toHaveCount(0);
});

test('leaves an element of the tree that the user went on to, and its name, as a new note shows (#602)', async ({
  page,
}) => {
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  const box = await boxOf(viewCanvas(page, LAYERED));
  const letRead = await holdReads(page);
  const afterTheNote = readsAfterEdits(page);
  await page
    .getByRole('complementary', { name: 'Palette' })
    .getByRole('button', { name: 'Note' })
    .click();
  await page.mouse.click(box.x + box.width - 160, box.y + box.height - 80);
  await expect(page.getByRole('button', { name: 'Undo Create Element' })).toBeVisible();
  await treeRow(page, 'Client', 4).click();
  const properties = page.getByRole('tabpanel', { name: 'Properties' });
  const heading = properties.getByRole('heading', { level: 2, name: 'Client (Business Actor)' });
  await expect(heading).toBeVisible();
  const name = properties.getByRole('textbox', { name: 'Name:' });
  await name.fill('Half a na');
  const drawn = viewCanvas(page, LAYERED).locator(':scope > g > g:first-child > g');
  const before = await drawn.count();
  letRead();
  await afterTheNote();
  // The note is there, and nothing else happened: no selection, and no editor of its text.
  await expect(drawn).toHaveCount(before + 1);
  await expect(heading).toBeVisible();
  await expect(name).toBeFocused();
  await expect(name).toHaveValue('Half a na');
});

test('drops an element of the tree on the view with its connections, and undoes it', async ({
  page,
}) => {
  const canvas = viewCanvas(page, LAYERED);
  const connections = canvas.locator(':scope > g > g:nth-child(2) > g');
  const before = await connections.count();
  // Customer, a business role that the Layered View does not show, served by shown services.
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  const customer = treeRow(page, 'Customer', 4);
  await expect(customer).toBeVisible();
  const box = await boxOf(canvas);
  // Dropped bottom right of the area, where the view shows nothing at 100%.
  await customer.dragTo(canvas, {
    targetPosition: { x: box.width - 200, y: box.height - 100 },
  });
  const dropped = figure(page, LAYERED, 'Customer');
  await expect(dropped).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo Add Elements' })).toBeVisible();
  // The new object is selected, and its relationships to the shown services came along.
  await expect(
    page.getByRole('heading', { level: 2, name: 'Customer (Business Role)' }),
  ).toBeVisible();
  await expect.poll(() => connections.count()).toBeGreaterThan(before);
  await page.getByRole('button', { name: 'Undo Add Elements' }).click();
  await expect(dropped).toHaveCount(0);
  await expect.poll(() => connections.count()).toBe(before);
});

test('deletes from the view, keeps the children of a group, and deletes from the model with its question', async ({
  page,
}) => {
  const client = figure(page, LAYERED, 'Client');
  // Delete removes Client from the view without a question; Undo brings it back.
  await client.click({ position: { x: 8, y: 30 } });
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();
  await page.keyboard.press('Delete');
  await expect(client).toHaveCount(0);
  // The view is selected afterwards (the Hints panel has a heading of its own).
  await expect(
    page
      .getByRole('tabpanel', { name: 'Properties' })
      .getByRole('heading', { level: 2, name: 'Layered View' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Undo Delete from View' }).click();
  await expect(client).toBeVisible();

  // Delete from View (keep children) removes the group and leaves its services on the view.
  const group = figure(page, LAYERED, 'External Business Services');
  // Customer Information Service, whose label wraps, by a word of it.
  const service = viewCanvas(page, LAYERED)
    .locator(':scope > g > g:first-child > g')
    .filter({ hasText: 'Information' })
    .first();
  await group.click({ button: 'right', position: { x: 8, y: 8 } });
  await page
    .getByRole('menu', { name: 'View menu' })
    .getByRole('menuitem', { name: /^Delete from View \(keep children\)/ })
    .click();
  await expect(group).toHaveCount(0);
  await expect(service).toBeVisible();
  await page.getByRole('button', { name: 'Undo Delete from View (keep children)' }).click();
  await expect(group).toBeVisible();

  // Shift+Delete asks first, and deletes Client from the model: the tree loses it too.
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  await expect(treeRow(page, 'Client', 4)).toBeVisible();
  await client.click({ position: { x: 8, y: 30 } });
  await page.keyboard.press('Shift+Delete');
  const dialog = page.getByRole('dialog', { name: 'Delete' });
  await expect(dialog).toContainText('Are you sure you want to delete the selected element(s)?');
  await dialog.getByRole('button', { name: 'Yes' }).click();
  await expect(client).toHaveCount(0);
  await expect(treeRow(page, 'Client', 4)).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo Delete from Model' }).click();
  await expect(client).toBeVisible();
  await expect(treeRow(page, 'Client', 4)).toBeVisible();
});

test('stores a drag right after an Undo where it was dropped, before the view is read again (#566)', async ({
  page,
}) => {
  const group = figure(page, LAYERED, 'External Business Services');
  const service = viewCanvas(page, LAYERED)
    .locator(':scope > g > g:first-child > g')
    .filter({ hasText: 'Claims' })
    .first();
  const placeOfService = () => service.getAttribute('transform');
  const before = await placeOfService();
  const afterTheDelete = readsAfterEdits(page);
  await group.click({ button: 'right', position: { x: 8, y: 8 } });
  await page
    .getByRole('menu', { name: 'View menu' })
    .getByRole('menuitem', { name: /^Delete from View \(keep children\)/ })
    .click();
  await expect(group).toHaveCount(0);
  await afterTheDelete();

  // The reads of the view wait until the drag is made: only what the Undo shows at once is there.
  const letRead = await holdReads(page);
  const afterTheDrag = readsAfterEdits(page);
  await page.keyboard.press('Control+z');
  await expect(group).toBeVisible();
  expect(await placeOfService()).toBe(before);
  const box = await boxOf(service);
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await drag(page, centre, { x: centre.x + 24, y: centre.y + 12 });
  const dropped = await placeOfService();
  expect(dropped).not.toBe(before);
  await expect(page.getByRole('button', { name: 'Undo Move/Resize' })).toBeEnabled();
  letRead();
  await afterTheDrag();
  // What is stored is what was dropped, in the group: also in the view as it opens again.
  expect(await placeOfService()).toBe(dropped);
  await expect(page.getByText(/was not done|was not made/)).toHaveCount(0);
  await page.reload();
  await expect(group).toBeVisible();
  expect(await placeOfService()).toBe(dropped);
});

test('sends a figure to the back, aligns two figures, and restores a default size, each undone', async ({
  page,
}) => {
  const canvas = viewCanvas(page, LAYERED);
  const order = async () =>
    canvas
      .locator(':scope > g > g:first-child > g')
      .evaluateAll((nodes) => nodes.map((node) => node.textContent.trim()));
  const client = figure(page, LAYERED, 'Client');
  const insurant = figure(page, LAYERED, 'Insurant');
  // Client is the last child of its group: Send to Back puts it before Insurant in the paint order.
  const before = await order();
  expect(before.indexOf('Insurant')).toBeLessThan(before.indexOf('Client'));
  await client.click({ button: 'right', position: { x: 8, y: 30 } });
  const orderMenu = await openSubmenu(page, 'Order');
  await orderMenu.getByRole('menuitem', { name: 'Send to Back' }).click();
  await expect(page.getByRole('button', { name: 'Undo Send to Back' })).toBeVisible();
  await expect
    .poll(async () => {
      const now = await order();
      return now.indexOf('Client') < now.indexOf('Insurant');
    })
    .toBe(true);
  await page.getByRole('button', { name: 'Undo Send to Back' }).click();
  await expect.poll(order).toEqual(before);

  // Align Left: Insurant, selected first, takes the left of Client, the primary selection.
  const xOf = async (text: string) => {
    const transform = await figure(page, LAYERED, text).getAttribute('transform');
    return /translate\(([-\d.]+) /.exec(String(transform))?.[1];
  };
  const insurantX = await xOf('Insurant');
  expect(insurantX).not.toBe(await xOf('Client'));
  await insurant.click({ position: { x: 8, y: 30 } });
  await client.click({ position: { x: 8, y: 30 }, modifiers: ['Control'] });
  await expect(page.getByRole('heading', { level: 2, name: '(Multiple Selection)' })).toBeVisible();
  await client.click({ button: 'right', position: { x: 8, y: 30 } });
  const positionMenu = await openSubmenu(page, 'Position');
  await positionMenu.getByRole('menuitem', { name: 'Align Left' }).click();
  await expect(page.getByRole('button', { name: 'Undo Align Left' })).toBeVisible();
  await expect.poll(() => xOf('Insurant')).toBe(await xOf('Client'));
  await page.getByRole('button', { name: 'Undo Align Left' }).click();
  await expect.poll(() => xOf('Insurant')).toBe(insurantX);

  // Default Size with Ctrl+/: Client (90 by 40) takes the default 120 by 55 of a business actor.
  await client.click({ position: { x: 8, y: 30 } });
  const widthOf = async () => Math.round((await client.boundingBox())?.width ?? 0);
  expect(Math.round((await boxOf(client)).width)).toBeLessThan(100);
  await page.keyboard.press('Control+/');
  await expect(page.getByRole('button', { name: 'Undo Default Size' })).toBeVisible();
  await expect.poll(widthOf).toBeGreaterThan(110);
  await page.getByRole('button', { name: 'Undo Default Size' }).click();
  await expect.poll(widthOf).toBeLessThan(100);
});

test('renames in place with F2 and on a new element from the palette, and opens the Properties on a double click', async ({
  page,
}) => {
  const client = figure(page, LAYERED, 'Client');
  const editor = page.getByRole('textbox', { name: 'Label' });
  // F2 on the selected Client edits the name of its element: the tree shows the new name too (a
  // one-word name, which does not wrap in the figure).
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  await client.click({ position: { x: 8, y: 30 } });
  await page.keyboard.press('F2');
  await expect(editor).toHaveValue('Client');
  await editor.fill('Buyer');
  await editor.press('Enter');
  await expect(editor).toHaveCount(0);
  await expect(figure(page, LAYERED, 'Buyer')).toBeVisible();
  await expect(treeRow(page, 'Buyer', 4)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo Rename' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo Rename' }).click();
  await expect(client).toBeVisible();
  await expect(treeRow(page, 'Client', 4)).toBeVisible();

  // A new Business Role from the palette edits its name at once (EDIT_NAME_ON_NEW_OBJECT).
  const box = await boxOf(viewCanvas(page, LAYERED));
  await page
    .getByRole('complementary', { name: 'Palette' })
    .getByRole('button', { name: 'Business Role' })
    .click();
  await page.mouse.click(box.x + box.width - 160, box.y + box.height - 80);
  await expect(editor).toHaveValue('Business Role');
  await editor.fill('Agent');
  await editor.press('Enter');
  await expect(figure(page, LAYERED, 'Agent')).toBeVisible();
  // A new element goes to the top-level folder of its class (the Business folder itself), whose
  // own elements come after its open Actors folder, beyond the rendered rows.
  await closeFolders(page, ['Actors', 3]);
  await expect(treeRow(page, 'Agent', 3)).toBeVisible();

  // A double click beside the label shows the Properties; Escape leaves an editor without a change.
  await client.dblclick({ position: { x: 8, y: 34 } });
  await expect(page.getByRole('tab', { name: 'Properties', selected: true })).toBeVisible();
  await client.click({ position: { x: 8, y: 30 } });
  await page.keyboard.press('F2');
  await expect(editor).toHaveValue('Client');
  await editor.fill('Nobody');
  await editor.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(client).toBeVisible();
});

test('keeps every labelled line of a view clipped by its own route while a figure is dragged', async ({
  page,
}) => {
  // The Business Function View has labelled connections, such as "money" from Financial Handling.
  await treeRow(page, 'Business Function View', 3).dblclick();
  const canvas = viewCanvas(page, '3722');
  const financial = figure(page, '3722', 'Financial Handling');
  await expect(financial).toBeVisible();
  await expect(page.getByRole('img', { name: 'Outline of the active view' })).toBeVisible();
  /** The references of the view's lines whose clip path lies elsewhere in the page. */
  const foreignClips = () =>
    canvas.evaluate((svg) =>
      [...svg.querySelectorAll('[clip-path]')]
        .map((user) => /url\(#(.+)\)/.exec(user.getAttribute('clip-path') ?? '')?.[1] ?? '')
        .filter((id) => !svg.contains(document.getElementById(id))),
    );
  expect(await canvas.locator('clipPath').count()).toBeGreaterThan(0);
  expect(await foreignClips()).toEqual([]);
  // Halfway through a drag the outline still shows the old routes; the view's lines keep theirs.
  const box = await boxOf(financial);
  const start = { x: box.x + 10, y: box.y + box.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 120, start.y + 72, { steps: 6 });
  expect(await foreignClips()).toEqual([]);
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Undo Move/Resize' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo Move/Resize' }).click();
  await expect(page.getByRole('button', { name: 'Redo Move/Resize' })).toBeVisible();
});

test('drops an element of the tree on a view that is zoomed in, and undoes it', async ({
  page,
}) => {
  // At 150% a pixel of the window is a fraction of a unit of the model: the drop rounds it.
  await page.getByRole('button', { name: 'Zoom In' }).click();
  await expect(page.getByRole('button', { name: 'Normal (100%)' })).toHaveText('150%');
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  const canvas = viewCanvas(page, LAYERED);
  const box = await boxOf(canvas);
  for (const offset of [0, 37]) {
    await treeRow(page, 'Customer', 4).dragTo(canvas, {
      targetPosition: { x: box.width - 301 + offset, y: box.height - 113 },
    });
    await expect(page.getByRole('button', { name: 'Undo Add Elements' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Messages' }).getByRole('alert')).toHaveCount(0);
    await expect(figure(page, LAYERED, 'Customer')).toBeVisible();
    await page.getByRole('button', { name: 'Undo Add Elements' }).click();
    await expect(figure(page, LAYERED, 'Customer')).toHaveCount(0);
  }
});

// It times a resize against the read of the move before it, which beside the parallel workers came
// late: it runs alone (#232).
test(
  'resizes a figure right after moving it, while the view is read again, and undoes both',
  { tag: '@alone' },
  async ({ page }) => {
    const client = figure(page, LAYERED, 'Client');
    const before = await placeOf(page, 'Client');
    const widthOf = async () => Math.round((await client.boundingBox())?.width ?? 0);
    const box = await boxOf(client);
    const widthBefore = Math.round(box.width);
    const afterTheReads = readsAfterEdits(page);
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await drag(page, centre, { x: centre.x + 60, y: centre.y + 36 });
    await expect(client).not.toHaveAttribute('transform', before ?? '');
    const moved = await placeOf(page, 'Client');
    // At once, without waiting for the read that follows the move: the east handle, slowly, so
    // that the read comes during the resize. It goes on with the scene it started on.
    const east = await boxOf(viewCanvas(page, LAYERED).locator('[data-handle="primary"]').nth(3));
    const handle = { x: east.x + east.width / 2, y: east.y + east.height / 2 };
    await page.mouse.move(handle.x, handle.y);
    await page.mouse.down();
    await page.mouse.move(handle.x + 48, handle.y, { steps: 30 });
    await page.mouse.up();
    await expect.poll(widthOf).toBeGreaterThan(widthBefore + 30);
    // Both edits are stored: after the reads, the figure keeps its new place and size.
    await afterTheReads();
    await expect(page.getByRole('region', { name: 'Messages' }).getByRole('alert')).toHaveCount(0);
    expect(await placeOf(page, 'Client')).toBe(moved);
    expect(await widthOf()).toBeGreaterThan(widthBefore + 30);
    await page.getByRole('button', { name: 'Undo Move/Resize' }).click();
    await expect.poll(widthOf).toBe(widthBefore);
    await page.getByRole('button', { name: 'Undo Move/Resize' }).click();
    await expect(client).toHaveAttribute('transform', before ?? '');
  },
);
