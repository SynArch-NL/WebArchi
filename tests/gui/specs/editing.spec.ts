// Editing in the model tree and the properties (iteration 10), on a copy of Archisurance that
// each test imports and deletes again: never on the demo model.

import { expect, test, type Locator } from '../test.ts';

import {
  deleteModel,
  importArchisurance,
  openFolders,
  openModel,
  openSubmenu,
  propertiesTab,
  treeRow,
} from '../support.ts';

let modelId = '';

test.beforeEach(async ({ page, request }) => {
  modelId = await importArchisurance(request);
  await openModel(page, modelId);
});

test.afterEach(async ({ request }) => {
  await deleteModel(request, modelId);
});

test('renames in the tree with F2 and in the Main tab, and undoes and redoes it', async ({
  page,
}) => {
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  await treeRow(page, 'Client', 4).click();
  await page.keyboard.press('F2');
  const field = page.getByRole('textbox', { name: 'New name' });
  await expect(field).toHaveValue('Client');
  await field.fill('Client of Archisurance');
  await page.keyboard.press('Enter');
  await expect(treeRow(page, 'Client of Archisurance', 4)).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client of Archisurance (Business Actor)' }),
  ).toBeVisible();

  const undo = page.getByRole('button', { name: 'Undo Rename' });
  await undo.click();
  await expect(treeRow(page, 'Client', 4)).toBeVisible();
  await page.getByRole('button', { name: 'Redo Rename' }).click();
  await expect(treeRow(page, 'Client of Archisurance', 4)).toBeVisible();

  // The Name field of the Main tab, applied with Enter, and undone with Ctrl+Z outside the field.
  const name = page.getByRole('textbox', { name: 'Name:' });
  await name.fill('Policyholder');
  await name.press('Enter');
  await expect(treeRow(page, 'Policyholder', 4)).toBeVisible();
  await treeRow(page, 'Policyholder', 4).click();
  await page.keyboard.press('Control+z');
  await expect(treeRow(page, 'Client of Archisurance', 4)).toBeVisible();
  await expect(name).toHaveValue('Client of Archisurance');
});

test('cancels a rename with Escape, and keeps the name of a top-level folder', async ({ page }) => {
  await treeRow(page, 'Views', 2).click();
  await page.keyboard.press('F2');
  await expect(page.getByRole('textbox', { name: 'New name' })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Name:' })).toHaveAttribute('readonly', '');

  await treeRow(page, 'Layered View', 3).click();
  await page.keyboard.press('F2');
  await page.getByRole('textbox', { name: 'New name' }).fill('Dropped');
  await page.keyboard.press('Escape');
  await expect(treeRow(page, 'Layered View', 3)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
});

test('leaves Enter and Escape to a letter that is being composed (#621)', async ({ page }) => {
  // An accent alone, as a dead key composes it, and the keys as the browser sends those that the
  // input method takes.
  const cdp = await page.context().newCDPSession(page);
  const composes = async (field: Locator, keys: readonly string[]) => {
    await field.fill('Caf');
    await cdp.send('Input.imeSetComposition', { text: '´', selectionStart: 1, selectionEnd: 1 });
    for (const key of keys) {
      const taken = { key, code: key, windowsVirtualKeyCode: 229 };
      await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...taken });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...taken });
      await expect(field).toBeFocused();
      await expect(field).toHaveValue('Caf´');
    }
    // The letter ends the composition.
    await cdp.send('Input.insertText', { text: 'é' });
    await expect(field).toHaveValue('Café');
  };
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  await treeRow(page, 'Client', 4).click();
  await page.keyboard.press('F2');
  await composes(page.getByRole('textbox', { name: 'New name' }), ['Enter', 'Escape']);
  // The next Enter is the field's.
  await page.keyboard.press('Enter');
  await expect(treeRow(page, 'Café', 4)).toBeVisible();

  // The browser itself empties a search field at an Escape.
  await page.getByRole('button', { name: 'Search' }).click();
  await composes(page.getByRole('searchbox', { name: 'Filter the model tree' }), ['Escape']);
});

test('creates an element and a view from New ▸, renames them in place, and undoes and redoes', async ({
  page,
}) => {
  await openFolders(page, ['Business', 2]);
  await treeRow(page, 'Actors', 3).click({ button: 'right' });
  const newMenu = await openSubmenu(page, 'New');
  await newMenu.getByRole('menuitem', { name: 'Business Actor' }).click();
  const field = page.getByRole('textbox', { name: 'New name' });
  await expect(field).toHaveValue('Business Actor');
  await field.fill('Policyholder');
  await page.keyboard.press('Enter');
  await expect(treeRow(page, 'Policyholder', 4)).toBeVisible();
  await expect(treeRow(page, 'Policyholder', 4)).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('button', { name: 'Undo Rename' }).click();
  await expect(treeRow(page, 'Business Actor', 4)).toBeVisible();
  await page.getByRole('button', { name: 'Undo New Element' }).click();
  await expect(treeRow(page, 'Business Actor', 4)).toHaveCount(0);
  // The folder is selected, as Archi selects it when the new element goes.
  await expect(treeRow(page, 'Actors', 3)).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Redo New Element' }).click();
  await expect(treeRow(page, 'Business Actor', 4)).toHaveAttribute('aria-selected', 'true');

  // The tree is virtualised: with Business closed again, the Views folder is in sight.
  await treeRow(page, 'Business', 2).dblclick();
  await treeRow(page, 'Views', 2).click({ button: 'right' });
  const newInViews = await openSubmenu(page, 'New');
  await newInViews.getByRole('menuitem', { name: 'ArchiMate View' }).click();
  await expect(field).toHaveValue('New ArchiMate View');
  await page.keyboard.press('Enter');
  await expect(treeRow(page, 'New ArchiMate View', 3)).toBeVisible();
  await expect(
    page.locator('.dv-default-tab-content').filter({ hasText: 'New ArchiMate View' }),
  ).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo New ArchiMate View' }).click();
  await expect(treeRow(page, 'New ArchiMate View', 3)).toHaveCount(0);
  await expect(
    page.locator('.dv-default-tab-content').filter({ hasText: 'New ArchiMate View' }),
  ).toHaveCount(0);
});

test('moves by dragging onto a folder and by Cut and Paste, and undoes the move', async ({
  page,
  request,
}) => {
  const folderOf = async (id: string) => {
    const response = await request.get(`/api/models/${modelId}/tree-path/${id}`);
    const path = ((await response.json()) as { path: string[] }).path;
    return path.at(-1);
  };
  const idOf = async (name: string, type: string) => {
    const response = await request.get(
      `/api/models/${modelId}/search?text=${encodeURIComponent(name)}&types=${type}`,
    );
    const { matches } = (await response.json()) as { matches: { id: string; name: string }[] };
    const match = matches.find((each) => each.name === name);
    if (match === undefined) {
      throw new Error(`No ${name}`);
    }
    return match.id;
  };
  // Functions and Processes are small: every row stays in sight, so the drag never scrolls the
  // virtualised tree under the pointer.
  const asset = await idOf('Asset Management', 'BusinessFunction');
  const claims = await idOf('Claims Handling', 'BusinessFunction');
  const functions = await folderOf(asset);

  await openFolders(page, ['Business', 2], ['Functions', 3]);
  await treeRow(page, 'Asset Management', 4).dragTo(treeRow(page, 'Processes', 3));
  await expect(page.getByRole('button', { name: 'Undo Move Element' })).toBeEnabled();
  const processes = await folderOf(asset);
  expect(processes).not.toBe(functions);
  await expect(treeRow(page, 'Processes', 3)).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Undo Move Element' }).click();
  await expect(page.getByRole('button', { name: 'Redo Move Element' })).toBeEnabled();
  await expect.poll(() => folderOf(asset)).toBe(functions);

  await treeRow(page, 'Processes', 3).dblclick();
  await treeRow(page, 'Claims Handling', 4).click();
  await page.keyboard.press('Control+x');
  await treeRow(page, 'Processes', 3).click();
  await page.keyboard.press('Control+v');
  await expect(page.getByRole('button', { name: 'Undo Move Element' })).toBeEnabled();
  await expect.poll(() => folderOf(claims)).toBe(processes);
});

test('deletes with the question and its impact, and duplicates a view, each undone', async ({
  page,
}) => {
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  await treeRow(page, 'Client', 4).click();
  await page.keyboard.press('Delete');
  const dialog = page.getByRole('dialog', { name: 'Delete' });
  await expect(dialog).toContainText(
    'One or more of the elements you have selected is referenced in one or more Views.',
  );
  await expect(dialog).toContainText('Elements and relationships');
  await dialog.getByRole('button', { name: 'Yes' }).click();
  await expect(treeRow(page, 'Client', 4)).toHaveCount(0);
  // The item before it is selected, as Archi selects it.
  await expect(treeRow(page, 'Car', 4)).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Undo Delete Elements' }).click();
  await expect(treeRow(page, 'Client', 4)).toBeVisible();

  await treeRow(page, 'Business', 2).dblclick();
  await treeRow(page, 'Layered View', 3).click();
  await page.keyboard.press('Control+d');
  await expect(treeRow(page, 'Layered View (copy)', 3)).toHaveAttribute('aria-selected', 'true');
  const copyTab = page
    .locator('.dv-default-tab-content')
    .filter({ hasText: 'Layered View (copy)' });
  await expect(copyTab).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo Duplicate' }).click();
  await expect(treeRow(page, 'Layered View (copy)', 3)).toHaveCount(0);
  await expect(copyTab).toHaveCount(0);
});

test('edits documentation and a viewpoint in the Main tab, undone with their labels', async ({
  page,
}) => {
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  await treeRow(page, 'Client', 4).click();
  // The Main tab shows Client's own read before its field is edited, so that the read does not
  // arrive after the typing and set the field back.
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();
  const documentation = page.getByRole('textbox', { name: 'Documentation:' });
  await expect(documentation).toBeEditable();
  await documentation.fill('A client of Archisurance.');
  await documentation.press('Enter');
  await documentation.pressSequentially('Second line.');
  await documentation.press('Control+Enter');
  await expect(page.getByRole('button', { name: 'Undo Change Documentation' })).toBeEnabled();
  await expect(documentation).toHaveValue('A client of Archisurance.\nSecond line.');

  await treeRow(page, 'Business', 2).dblclick();
  await treeRow(page, 'Layered View', 3).click();
  const viewpoint = page.getByRole('combobox', { name: 'Viewpoint:' });
  await expect(viewpoint).toHaveValue('layered');
  await viewpoint.selectOption({ label: 'Organization' });
  await expect(page.getByRole('button', { name: 'Undo Viewpoint' })).toBeEnabled();
  await expect(viewpoint).toHaveValue('organization');
  await page.getByRole('button', { name: 'Undo Viewpoint' }).click();
  await expect(viewpoint).toHaveValue('layered');
});

test('adds, edits, and removes user properties in the Properties tab', async ({ page }) => {
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  await treeRow(page, 'Client', 4).click();
  await propertiesTab(page, 'Properties').click();
  const table = page.getByRole('table', { name: 'User properties' });
  await page.getByRole('button', { name: 'New', exact: true }).click();
  const name = page.getByRole('combobox', { name: 'Property name' });
  await name.fill('owner');
  await name.press('Tab');
  const value = page.getByRole('combobox', { name: 'Property value' });
  await value.fill('https://example.org/owner');
  await value.press('Enter');
  await expect(table.getByRole('row').nth(1)).toHaveText('↗ownerhttps://example.org/owner');
  await expect(page.getByRole('button', { name: 'Undo Set Property Value' })).toBeEnabled();

  await table.getByRole('row').nth(1).click();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(table.getByRole('row').nth(1)).toHaveText('No properties.');
  await page.getByRole('button', { name: 'Undo Remove Properties' }).click();
  await expect(table.getByRole('row').nth(1)).toHaveText('↗ownerhttps://example.org/owner');
});
