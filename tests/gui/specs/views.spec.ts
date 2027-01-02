// Views in the editor area: opening, selecting, linking with the tree, the outline, the
// viewpoint filter of the tree, the view moved by the space bar and a scroll (#686), and the export as
// an image.

import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '../test.ts';

import { movesTheViewByTheMouse } from '../move-view.ts';
import {
  boxOf,
  deleteModel,
  figure,
  importArchisurance,
  openFolders,
  openModel,
  openWorkbench,
  propertiesTab,
  selectClient,
  treeRow,
  viewCanvas,
  viewRoot,
} from '../support.ts';

const LAYERED = '4056';

test.beforeEach(async ({ page }) => {
  await openWorkbench(page);
});

test('opens a view from the tree in a tab, and shows what a press selects', async ({ page }) => {
  await treeRow(page, 'Layered View', 3).dblclick();
  await expect(page.locator('.dv-default-tab', { hasText: 'Layered View' })).toBeVisible();
  const client = figure(page, LAYERED, 'Client');
  await expect(client).toBeVisible();
  await client.click({ position: { x: 8, y: 30 } });
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();
  // The selection's border and eight handles.
  await expect(viewCanvas(page, LAYERED).locator(':scope > g > g:nth-child(4) > rect')).toHaveCount(
    9,
  );
  // The tree is not linked by default.
  await expect(treeRow(page, 'Layered View', 3)).toHaveAttribute('aria-selected', 'true');
});

test('shows the properties of a group pressed in a view, and the figure of a concept', async ({
  page,
}) => {
  await treeRow(page, 'Layered View', 3).dblclick();
  const group = figure(page, LAYERED, 'External Business Services');
  await expect(group).toBeVisible();
  await group.click({ position: { x: 8, y: 8 } });
  await expect(
    page.getByRole('heading', { level: 2, name: 'External Business Services' }),
  ).toBeVisible();
  await propertiesTab(page, 'Appearance').click();
  // The Appearance tab is editable (iteration 13): the group's border is a choice.
  await expect(page.getByRole('combobox', { name: 'Border' })).toHaveValue('0');
  await expect(page.getByRole('combobox', { name: 'Border' }).locator('option:checked')).toHaveText(
    'Tabbed',
  );
  await propertiesTab(page, 'Main').click();
  await expect(page.getByLabel('Name:')).toHaveValue('External Business Services');
  // A concept's figure adds its own tabs to the concept's.
  await figure(page, LAYERED, 'Client').click({ position: { x: 8, y: 30 } });
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();
  await propertiesTab(page, 'Figure').click();
  // The figure is chosen from the two previews (iteration 13).
  await expect(
    page
      .getByRole('radiogroup', { name: 'Figure Type' })
      .getByRole('radio', { name: 'The box with an icon' }),
  ).toHaveAttribute('aria-checked', 'true');
});

test('keeps the selection while the background pans, and a click there selects the view', async ({
  page,
}) => {
  await treeRow(page, 'Layered View', 3).dblclick();
  await figure(page, LAYERED, 'Client').click({ position: { x: 8, y: 30 } });
  const handles = viewCanvas(page, LAYERED).locator(':scope > g > g:nth-child(4) > rect');
  await expect(handles).toHaveCount(9);
  // At 10% the view is small in the middle of the area, so its corner is background.
  for (let step = 0; step < 4; step += 1) {
    await page.getByRole('button', { name: 'Zoom Out' }).click();
  }
  await expect(page.getByRole('button', { name: 'Normal (100%)' })).toHaveText('10%');
  const box = await boxOf(viewCanvas(page, LAYERED));
  const corner = { x: box.x + box.width - 20, y: box.y + box.height - 20 };
  const root = viewRoot(page, LAYERED);
  const before = await root.getAttribute('transform');
  // The background pans with the space bar held (Archi's help: Navigating a View); a plain drag
  // on the background is a marquee. The canvas takes the keys once it has the focus.
  await page.locator(`[data-view="${LAYERED}"]`).focus();
  await page.keyboard.down('Space');
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.down();
  await page.mouse.move(corner.x - 120, corner.y - 60, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  await expect(root).not.toHaveAttribute('transform', before ?? '');
  await expect(handles).toHaveCount(9);
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();

  await page.mouse.click(corner.x, corner.y);
  await expect(handles).toHaveCount(0);
  await expect(
    page.getByRole('heading', { level: 2, name: 'Layered View', exact: true }),
  ).toBeVisible();
});

test('moves the view by the space bar after a click, and by a scroll, and zooms it with Ctrl (#686)', async ({
  page,
  request,
}) => {
  const modelId = await importArchisurance(request);
  try {
    await openModel(page, modelId);
    await treeRow(page, 'Layered View', 3).dblclick();
    await movesTheViewByTheMouse(page, request, {
      modelId,
      viewId: LAYERED,
      selected: page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
    });
  } finally {
    await deleteModel(request, modelId);
  }
});

/** Exports the open view with an item of its export menu, and reads the file. */
async function exportView(page: Page, item: string) {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await page
    .getByRole('group', { name: 'Export View As Image' })
    .getByRole('button', { name: item })
    .click();
  const download = await downloading;
  return { name: download.suggestedFilename(), bytes: readFileSync(await download.path()) };
}

test('exports the view as an SVG image and as PNG images at 100% and 200%', async ({ page }) => {
  await treeRow(page, 'Layered View', 3).dblclick();
  await expect(figure(page, LAYERED, 'Client')).toBeVisible();

  const svg = await exportView(page, 'SVG image');
  expect(svg.name).toBe('Layered View.svg');
  const text = svg.bytes.toString('utf8');
  expect(text).toContain('>Client<');
  const size = /<svg [^>]*width="([0-9]+)" height="([0-9]+)"/.exec(text);
  const width = Number(size?.[1]);
  const height = Number(size?.[2]);
  expect(width).toBeGreaterThan(100);

  for (const scale of [1, 2]) {
    const png = await exportView(page, `PNG image (${String(scale * 100)}%)`);
    expect(png.name).toBe('Layered View.png');
    expect(png.bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
    // The size in the header of the image, after the signature and the length and type of IHDR.
    expect([png.bytes.readUInt32BE(16), png.bytes.readUInt32BE(20)]).toEqual([
      width * scale,
      height * scale,
    ]);
    // A drawn view does not compress like an empty white image.
    expect(png.bytes.length).toBeGreaterThan(20_000 * scale);
  }
});

test('links the view and the tree with "Link to Editor"', async ({ page }) => {
  await treeRow(page, 'Layered View', 3).dblclick();
  await page.getByRole('button', { name: 'Link to Editor' }).click();
  await figure(page, LAYERED, 'Client').click({ position: { x: 8, y: 30 } });
  await expect(treeRow(page, 'Client', 4)).toHaveAttribute('aria-selected', 'true');
  await openFolders(page, ['Processes', 3]);
  await treeRow(page, 'Handle Claim', 4).click();
  await expect(viewCanvas(page, LAYERED).locator(':scope > g > g:nth-child(4) > rect')).toHaveCount(
    9,
  );
});

test('opens a view from "Used in Views" with the concept selected', async ({ page }) => {
  await selectClient(page);
  await propertiesTab(page, 'Analysis').click();
  await page
    .getByRole('list', { name: 'Used in Views:' })
    .getByRole('button', { name: 'Layered View' })
    .dblclick();
  await expect(viewCanvas(page, LAYERED).locator(':scope > g > g:nth-child(4) > rect')).toHaveCount(
    9,
  );
});

test('moves the view from the outline', async ({ page }) => {
  await treeRow(page, 'Layered View', 3).dblclick();
  await expect(figure(page, LAYERED, 'Client')).toBeVisible();
  const root = viewRoot(page, LAYERED);
  const before = await root.getAttribute('transform');
  const outline = page.getByRole('img', { name: 'Outline of the active view' });
  const box = await boxOf(outline);
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.9);
  await expect(root).not.toHaveAttribute('transform', before ?? '');
});

test("greys in the tree what the active view's viewpoint does not allow", async ({ page }) => {
  await treeRow(page, 'Organisation Structure View', 3).dblclick();
  await expect(
    page.locator('.dv-default-tab', { hasText: 'Organisation Structure View' }),
  ).toBeVisible();
  await openFolders(page, ['Business', 2], ['Processes', 3]);
  await expect(treeRow(page, 'Handle Claim', 4).locator('span[class*="ghost"]')).toBeVisible();
  await openFolders(page, ['Actors', 3]);
  await expect(treeRow(page, 'Client', 4).locator('span[class*="ghost"]')).toHaveCount(0);
});

test('selects several figures with Ctrl and a marquee, and opens the menu of the selection', async ({
  page,
}) => {
  await treeRow(page, 'Layered View', 3).dblclick();
  const client = figure(page, LAYERED, 'Client');
  await expect(client).toBeVisible();
  await client.click({ position: { x: 8, y: 30 } });
  await figure(page, LAYERED, 'External Business Services').click({
    position: { x: 8, y: 8 },
    modifiers: ['Control'],
  });
  await expect(page.getByRole('heading', { level: 2, name: '(Multiple Selection)' })).toBeVisible();
  const handles = viewCanvas(page, LAYERED).locator(':scope > g > g:nth-child(4) > rect');
  await expect(handles).toHaveCount(18);
  // The last selected is the primary selection, with dark handles.
  await expect(viewCanvas(page, LAYERED).locator('[data-handle="primary"]')).toHaveCount(8);
  // Ctrl+A selects every object and connection of the view.
  await page.keyboard.press('Control+a');
  await expect.poll(() => handles.count()).toBeGreaterThan(18);
  // A plain click selects one again, and the menu of the selection has Archi's items; Select in
  // Model Tree shows the concept.
  await client.click({ position: { x: 8, y: 30 } });
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();
  await expect(handles).toHaveCount(9);
  await client.click({ button: 'right', position: { x: 8, y: 30 } });
  const menu = page.getByRole('menu', { name: 'View menu' });
  await expect(menu.getByRole('menuitem', { name: /^Delete from Model/ })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /^Delete from View/ })).not.toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await menu.getByRole('menuitem', { name: 'Select in Model Tree' }).click();
  await expect(treeRow(page, 'Client', 4)).toHaveAttribute('aria-selected', 'true');
  // A click on the background selects nothing; a marquee from the background around the whole
  // view, small at 10%, selects every object and connection.
  for (let step = 0; step < 4; step += 1) {
    await page.getByRole('button', { name: 'Zoom Out' }).click();
  }
  await expect(page.getByRole('button', { name: 'Normal (100%)' })).toHaveText('10%');
  const box = await boxOf(viewCanvas(page, LAYERED));
  await page.mouse.click(box.x + box.width - 20, box.y + box.height - 20);
  await expect(handles).toHaveCount(0);
  await expect(
    page.getByRole('heading', { level: 2, name: 'Layered View', exact: true }),
  ).toBeVisible();
  await page.mouse.move(box.x + box.width - 20, box.y + box.height - 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y + 20, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => handles.count()).toBeGreaterThan(18);
  await expect(page.getByRole('heading', { level: 2, name: '(Multiple Selection)' })).toBeVisible();
});
