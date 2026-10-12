// The acceptance of iteration 10 (development plan): the editing flow of the model tree in one
// test (create, rename, move, undo, redo, delete), and the conflict of two browser sessions that
// edit the same object, for an edit and for an undo. On a copy of Archisurance that the tests
// import and delete again: never on the demo model.

import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';

import {
  deleteModel,
  importArchisurance,
  openFolders,
  openModel,
  propertiesTab,
  treeRow,
} from '../support.ts';

let modelId = '';

test.beforeEach(async ({ request }) => {
  modelId = await importArchisurance(request);
});

test.afterEach(async ({ request }) => {
  await deleteModel(request, modelId);
});

/** The ID of a concept of the copy, by its name and type. */
async function idOf(request: APIRequestContext, name: string, type: string): Promise<string> {
  const response = await request.get(
    `/api/models/${modelId}/search?text=${encodeURIComponent(name)}&types=${type}`,
  );
  const { matches } = (await response.json()) as { matches: { id: string; name: string }[] };
  const match = matches.find((each) => each.name === name);
  if (match === undefined) {
    throw new Error(`No ${name}`);
  }
  return match.id;
}

/** The folder that an object is in, by the app-api's tree path; none once it is deleted. */
async function folderOf(page: Page, id: string): Promise<string | undefined> {
  const response = await page.request.get(`/api/models/${modelId}/tree-path/${id}`);
  if (response.status() === 404) {
    return undefined;
  }
  return ((await response.json()) as { path: string[] }).path.at(-1);
}

test('creates, renames, moves, undoes, redoes, and deletes in the model tree', async ({
  page,
  request,
}) => {
  await openModel(page, modelId);
  await openFolders(page, ['Business', 2], ['Functions', 3]);

  // Create: a business function in Functions, renamed in place.
  await treeRow(page, 'Functions', 3).click({ button: 'right' });
  await page.getByRole('menuitem', { name: /^New/ }).click();
  await page
    .getByRole('menu', { name: 'New' })
    .getByRole('menuitem', { name: 'Business Function' })
    .click();
  const field = page.getByRole('textbox', { name: 'New name' });
  await expect(field).toHaveValue('Business Function');
  await field.fill('Accept Claims');
  await field.press('Enter');
  await expect(treeRow(page, 'Accept Claims', 4)).toHaveAttribute('aria-selected', 'true');

  // Rename again with F2.
  await page.keyboard.press('F2');
  await page.getByRole('textbox', { name: 'New name' }).fill('Accept Claim Forms');
  await page.keyboard.press('Enter');
  await expect(treeRow(page, 'Accept Claim Forms', 4)).toBeVisible();
  const id = await idOf(request, 'Accept Claim Forms', 'BusinessFunction');
  const functions = await folderOf(page, id);

  // Move: Cut and Paste into Processes.
  await page.keyboard.press('Control+x');
  await treeRow(page, 'Processes', 3).click();
  await page.keyboard.press('Control+v');
  await expect(page.getByRole('button', { name: 'Undo Move Element' })).toBeEnabled();
  await expect.poll(() => folderOf(page, id)).not.toBe(functions);
  const processes = await folderOf(page, id);

  // Undo the move, then redo it.
  await page.getByRole('button', { name: 'Undo Move Element' }).click();
  await expect.poll(() => folderOf(page, id)).toBe(functions);
  await page.getByRole('button', { name: 'Redo Move Element' }).click();
  await expect.poll(() => folderOf(page, id)).toBe(processes);

  // Delete, with the question answered by the keyboard: Yes has the focus, and Enter is its own.
  await treeRow(page, 'Accept Claim Forms', 4).click();
  await page.keyboard.press('Delete');
  const dialog = page.getByRole('dialog', { name: 'Delete' });
  await expect(dialog).toContainText('Are you sure you want to delete the selected element(s)?');
  await expect(dialog.getByRole('button', { name: 'Yes' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => folderOf(page, id)).toBeUndefined();
  await expect(treeRow(page, 'Accept Claim Forms', 4)).toHaveCount(0);

  // The whole history undone, back to the model as it was imported. The stack runs the steps in
  // turn, so a click while one runs undoes the one below it.
  for (const label of [
    'Undo Delete Element',
    'Undo Move Element',
    'Undo Rename',
    'Undo Rename',
    'Undo New Element',
  ]) {
    await page.getByRole('button', { name: label }).click();
  }
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  await expect.poll(() => folderOf(page, id)).toBeUndefined();
});

/** A second browser session on the same model, as another user would have it. */
async function secondSession(browser: Browser, baseURL: string | undefined): Promise<Page> {
  const context = await browser.newContext(baseURL === undefined ? {} : { baseURL });
  return context.newPage();
}

async function selectClientIn(page: Page): Promise<void> {
  await openModel(page, modelId);
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  await treeRow(page, 'Client', 4).click();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();
}

test('two sessions edit the same concept: the later edit and an undo meet the conflict', async ({
  page,
  browser,
  baseURL,
}) => {
  const other = await secondSession(browser, baseURL);
  try {
    await selectClientIn(page);
    await selectClientIn(other);
    await propertiesTab(page, 'Main').click();
    await propertiesTab(other, 'Main').click();

    // The first session renames Client.
    const name = page.getByRole('textbox', { name: 'Name:' });
    await name.fill('Client of Archisurance');
    await name.press('Enter');
    await expect(treeRow(page, 'Client of Archisurance', 4)).toBeVisible();

    // The second session still shows Client: its rename meets the change of the first.
    const otherName = other.getByRole('textbox', { name: 'Name:' });
    await expect(otherName).toHaveValue('Client');
    await otherName.fill('Customer of Archisurance');
    await otherName.press('Enter');
    const notice = other.getByRole('region', { name: 'Messages' }).getByRole('alert');
    await expect(notice).toContainText(
      'Rename was not done: what it changes was changed since it was read, perhaps by someone else. The model has been read again.',
    );
    // It has read the model again: the name of the first session shows, and nothing to undo.
    await expect(otherName).toHaveValue('Client of Archisurance');
    await expect(other.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();

    // Now the second session renames it on the version it read again.
    await otherName.fill('Customer of Archisurance');
    await otherName.press('Enter');
    await expect(other.getByRole('button', { name: 'Undo Rename' })).toBeEnabled();

    // The undo of the first session meets the change of the second, and leaves the history.
    await page.getByRole('button', { name: 'Undo Rename' }).click();
    await expect(page.getByRole('region', { name: 'Messages' }).getByRole('alert')).toContainText(
      'Undo Rename was not possible, so it has left the undo history: what it changes was changed since it was read, perhaps by someone else',
    );
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await expect(name).toHaveValue('Customer of Archisurance');
  } finally {
    await other.context().close();
  }
});
