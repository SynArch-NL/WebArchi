// The model without a view in the touch shell (#173, touch-shell-plan §2.6), in the projects of a
// phone, a tablet, and a PC with touch, on copies of Archisurance with an empty view:
// - the search over the model finds CIS by its documentation, whose sheet edits its properties and
//   generates a view for it, which opens;
// - the folder view, from its button in the bar (#191), creates a folder in the Application folder
//   and renames it in its sheet; `New Element`, from `+` in the bar, creates an element without a
//   view, which moves into the new folder and is added to the view;
// - in the folder view, an element moves onto a subfolder by the drag of its handle, and another by
//   `Move To…` in its menu at a long press, through the folder chooser; on the PC a third by the
//   same menu at a right click;
// - on a tablet and a PC, where the view shows beside the folder view, an element dragged out of it
//   onto the view is added with its connection; without a view, one dropped beside it asks for a
//   view generated for it, which a cancel leaves out and an OK opens (#194).
// After every flow the export passes Archi's checker.

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import {
  boxOf,
  deleteModel,
  exportPassesTheChecker,
  figure,
  importArchisurance,
  MUTATION_HEADERS,
} from '../support.ts';
import { doubleTap, drag, longPress, type ScreenPoint } from '../touch.ts';

const VIEW = 'id-touch-model-view';
/** CIS, the application service documented as "Customer Information Service". */
const CIS = '1407';
/** The top-level Application folder of Archisurance, and the Actors folder of Business. */
const APPLICATION = '4a8e833a';
const ACTORS = 'fa63373b';

let modelId = '';

/** A new, empty view to open. */
async function createView(request: APIRequestContext) {
  const tree = await request.get(`/api/models/${modelId}/tree`);
  const views = (
    (await tree.json()) as { items: { id: string; folderType?: string }[] }
  ).items.find((item) => item.folderType === 'diagrams');
  const answer = await request.post(`/api/models/${modelId}/operations`, {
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
  expect(answer.status()).toBe(200);
}

async function openView(page: Page) {
  // The browser remembers the touch shell, as after a switch.
  await page.addInitScript(() => {
    window.localStorage.setItem('webarchi.shell', 'touch');
  });
  await page.goto(`/#/models/${encodeURIComponent(modelId)}/views/${VIEW}`);
  await expect(page.locator(`[data-view="${VIEW}"] > div > svg`)).toBeVisible();
}

/** The items of a folder as stored. */
async function folderItems(
  request: APIRequestContext,
  folderId: string,
): Promise<{ id: string; kind: string; text: string }[]> {
  const answer = await request.get(`/api/models/${modelId}/tree/${folderId}`);
  return ((await answer.json()) as { items: { id: string; kind: string; text: string }[] }).items;
}

test.afterEach(async ({ request }) => {
  if (modelId === '') {
    return;
  }
  await exportPassesTheChecker(request, modelId);
  await deleteModel(request, modelId);
  modelId = '';
});

test('finds an element by its documentation, edits its properties, and generates a view for it', async ({
  page,
  request,
}) => {
  modelId = await importArchisurance(request);
  await createView(request);
  await openView(page);

  // The search finds CIS by its documentation only.
  await page.getByRole('button', { name: 'Search the Model' }).tap();
  const search = page.getByRole('dialog', { name: 'Search the Model' });
  await search.getByRole('searchbox').fill('Information Service');
  await search.getByRole('button', { name: 'Filters' }).tap();
  const options = search.getByRole('group', { name: 'Filter options' });
  await options.getByRole('checkbox', { name: 'Name', exact: true }).tap();
  await options.getByRole('checkbox', { name: 'Documentation', exact: true }).tap();
  const matches = search.getByRole('list', { name: 'Matches' });
  await expect(matches.getByRole('button')).toHaveCount(1);
  await matches.getByRole('button', { name: /^CIS/ }).tap();

  // Its sheet comes over the search; a new property is named and given a value.
  const sheet = page.getByRole('dialog', { name: /^CIS/ });
  await expect(sheet.getByRole('textbox', { name: 'Documentation' })).toHaveValue(
    'Customer Information Service',
  );
  await sheet.getByRole('button', { name: 'New', exact: true }).tap();
  const key = sheet.getByRole('combobox', { name: 'Name of property 1' });
  await expect(key).toBeFocused();
  await key.fill('Owner');
  await key.press('Enter');
  const value = sheet.getByRole('combobox', { name: 'Value of Owner' });
  await value.fill('Sales');
  await value.press('Enter');
  await expect
    .poll(async () => {
      const answer = await request.get(`/api/models/${modelId}/concepts/${CIS}`);
      return ((await answer.json()) as { properties: unknown[] }).properties;
    })
    .toEqual([{ key: 'Owner', value: 'Sales' }]);

  // Generate View For… makes a view of CIS, which opens.
  await sheet.getByRole('button', { name: 'Generate View For…' }).tap();
  const generate = page.getByRole('dialog', { name: 'Generate View' });
  await generate.getByRole('button', { name: 'OK' }).tap();
  await expect(page.getByRole('button', { name: /Generated View for CIS/ })).toBeVisible();
  await expect(search).toBeHidden();
  await expect(
    page.locator('[data-view] > div > svg').getByText('CIS', { exact: true }),
  ).toBeVisible();
});

test('creates a folder and an element without a view, moves the element, and adds it to the view', async ({
  page,
  request,
}) => {
  modelId = await importArchisurance(request);
  await createView(request);
  await openView(page);

  // The folder view, from its button in the bar: New ▸ Folder in the Application folder, renamed in
  // its sheet.
  await page.getByRole('button', { name: 'Folders' }).tap();
  const search = page.getByRole('dialog', { name: 'Folders' });
  await search.getByRole('button', { name: 'Application', exact: true }).tap();
  await search.getByRole('button', { name: 'New', exact: true }).tap();
  await page.getByRole('menuitem', { name: 'Folder', exact: true }).tap();
  const folderSheet = page.getByRole('dialog', { name: 'New Folder' });
  const folderName = folderSheet.getByRole('textbox', { name: 'Name' });
  await folderName.fill('Portals');
  await folderName.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Portals' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Portals' }).getByRole('button', { name: 'Close' }).tap();
  await expect(search.getByRole('button', { name: 'Portals', exact: true })).toBeVisible();
  const portals = (await folderItems(request, APPLICATION)).find((item) => item.text === 'Portals');
  expect(portals).toBeDefined();

  // New Element from `+` in the bar: a named application component, in the Application folder,
  // without a view.
  await search.getByRole('button', { name: 'Close' }).tap();
  await expect(search).toBeHidden();
  await page.getByRole('button', { name: 'New Element' }).tap();
  const picker = page.getByRole('dialog', { name: 'New Element' });
  await picker.getByRole('searchbox').fill('Claims Portal');
  await picker.getByRole('button', { name: 'Show all types' }).tap();
  await picker
    .getByRole('button', { name: '"Claims Portal" as Application Component', exact: true })
    .tap();
  const sheet = page.getByRole('dialog', { name: /^Claims Portal/ });
  await expect(sheet.getByRole('textbox', { name: 'Name' })).toHaveValue('Claims Portal');
  await expect
    .poll(async () =>
      (await folderItems(request, APPLICATION)).some((item) => item.text === 'Claims Portal'),
    )
    .toBe(true);

  // Move To… the new folder.
  await sheet.getByRole('button', { name: 'Move To…' }).tap();
  const chooser = page.getByRole('dialog', { name: 'Move Claims Portal' });
  await chooser.getByRole('button', { name: 'Portals' }).tap();
  await chooser.getByRole('button', { name: 'Move to Portals' }).tap();
  await expect
    .poll(async () => (await folderItems(request, portals?.id ?? '')).map((item) => item.text))
    .toEqual(['Claims Portal']);

  // Add to Current View closes the sheet, and the view shows it.
  await sheet.getByRole('button', { name: 'Add to Current View' }).tap();
  await expect(sheet).toBeHidden();
  await expect(figure(page, VIEW, 'Claims Portal')).toBeVisible();
});

test('moves elements in the folder view by a drag, and by Move To… from their menu', async ({
  page,
  request,
}, testInfo) => {
  modelId = await importArchisurance(request);
  await createView(request);
  await openView(page);

  // A folder Partners in the Actors folder of Business.
  await page.getByRole('button', { name: 'Folders' }).tap();
  const folders = page.getByRole('dialog', { name: 'Folders' });
  await folders.getByRole('button', { name: 'Business', exact: true }).tap();
  await folders.getByRole('button', { name: 'Actors', exact: true }).tap();
  await folders.getByRole('button', { name: 'New', exact: true }).tap();
  await page.getByRole('menuitem', { name: 'Folder', exact: true }).tap();
  const folderName = page.getByRole('dialog', { name: 'New Folder' }).getByRole('textbox', {
    name: 'Name',
  });
  await folderName.fill('Partners');
  await folderName.press('Enter');
  await page.getByRole('dialog', { name: 'Partners' }).getByRole('button', { name: 'Close' }).tap();
  const partnersRow = folders.getByRole('button', { name: 'Partners', exact: true });
  await expect(partnersRow).toBeVisible();
  const partners = (await folderItems(request, ACTORS)).find((item) => item.text === 'Partners');
  expect(partners).toBeDefined();
  const inPartners = async () =>
    (await folderItems(request, partners?.id ?? '')).map((item) => item.text).sort();

  // Client by the drag of its handle onto Partners.
  const handle = await boxOf(folders.getByRole('button', { name: 'Drag Client' }));
  const target = await boxOf(partnersRow);
  await drag(
    page,
    { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 },
    { x: target.x + target.width / 2, y: target.y + target.height / 2 },
  );
  await expect.poll(inPartners).toEqual(['Client']);

  // Archisurance by Move To… in its menu at a long press, through the folders to Partners.
  const row = await boxOf(folders.getByRole('button', { name: 'Archisurance', exact: true }));
  await longPress(page, { x: row.x + row.width / 2, y: row.y + row.height / 2 });
  await page.getByRole('menuitem', { name: 'Move To…' }).tap();
  const chooser = page.getByRole('dialog', { name: 'Move Archisurance' });
  await chooser.getByRole('button', { name: 'Actors', exact: true }).tap();
  await chooser.getByRole('button', { name: 'Partners', exact: true }).tap();
  await chooser.getByRole('button', { name: 'Move to Partners' }).tap();
  await expect.poll(inPartners).toEqual(['Archisurance', 'Client']);

  // On the PC, a right click opens the same menu.
  if (testInfo.project.name === 'touch-pc') {
    await folders
      .getByRole('button', { name: 'Customer Relations', exact: true })
      .click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Move To…' }).click();
    const again = page.getByRole('dialog', { name: 'Move Customer Relations' });
    await again.getByRole('button', { name: 'Actors', exact: true }).click();
    await again.getByRole('button', { name: 'Partners', exact: true }).click();
    await again.getByRole('button', { name: 'Move to Partners' }).click();
    await expect.poll(inPartners).toEqual(['Archisurance', 'Client', 'Customer Relations']);
  }
});

/** A point beside the folder view, on the stage: right of it when there is room, or else below it. */
async function besideFolders(page: Page): Promise<ScreenPoint> {
  // The panel that holds the dialog, which clips its long list: the dialog itself reaches below.
  const box = await boxOf(page.getByRole('dialog', { name: 'Folders' }).locator('xpath=..'));
  const width = page.viewportSize()?.width ?? 0;
  return width - (box.x + box.width) > 120
    ? { x: box.x + box.width + 80, y: box.y + box.height / 2 }
    : { x: box.x + box.width / 2, y: box.y + box.height + 24 };
}

/**
 * Drags the row of an element by its handle from the folder view to a point beside it, once its
 * folder is read: the panel grows with the list, so the point is measured after that.
 */
async function dragRow(page: Page, name: string) {
  const row = page
    .getByRole('dialog', { name: 'Folders' })
    .getByRole('button', { name: `Drag ${name}` });
  await expect(row).toBeVisible();
  const handle = await boxOf(row);
  await drag(
    page,
    { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 },
    await besideFolders(page),
  );
}

test('drags an element out of the folder view onto the view, or into a view generated for it', async ({
  page,
  request,
}, testInfo) => {
  test.skip(
    testInfo.project.name === 'touch-phone',
    'On a phone, the folder view covers the view.',
  );
  modelId = await importArchisurance(request);
  await createView(request);
  await openView(page);

  // Insurant in the view first, through the picker.
  const canvas = await boxOf(page.locator(`[data-view="${VIEW}"] > div > svg`));
  await doubleTap(page, { x: canvas.x + 60, y: canvas.y + 60 });
  const picker = page.getByRole('dialog', { name: 'Add to View' });
  await picker.getByRole('searchbox').fill('Insurant');
  await picker.getByRole('button', { name: 'Insurant, Business Role', exact: true }).tap();
  await expect(figure(page, VIEW, 'Insurant')).toBeVisible();

  // Client, dragged out of the folder view onto the view, comes with its assignment to Insurant.
  await page.getByRole('button', { name: 'Folders' }).tap();
  const folders = page.getByRole('dialog', { name: 'Folders' });
  await folders.getByRole('button', { name: 'Business', exact: true }).tap();
  await folders.getByRole('button', { name: 'Actors', exact: true }).tap();
  await dragRow(page, 'Client');
  await expect(folders).toBeHidden();
  await expect(figure(page, VIEW, 'Client')).toBeVisible();
  await expect
    .poll(async () => {
      const answer = await request.get(`/api/models/${modelId}/views/${VIEW}`);
      const { view } = (await answer.json()) as {
        view: { children?: { sourceConnections?: unknown[] }[] };
      };
      return (view.children ?? []).flatMap((child) => child.sourceConnections ?? []).length;
    })
    .toBe(1);

  // Without a view, Client dropped beside the folder view asks for a view generated for it.
  // The views of the model's folder of views, where a generated view goes.
  const tree = await request.get(`/api/models/${modelId}/tree`);
  const diagrams = (
    (await tree.json()) as { items: { id: string; folderType?: string }[] }
  ).items.find((item) => item.folderType === 'diagrams');
  const views = async () =>
    (await folderItems(request, diagrams?.id ?? '')).filter((item) => item.kind === 'view').length;
  const before = await views();
  await page.goto(`/#/models/${encodeURIComponent(modelId)}`);
  await page.getByRole('dialog', { name: 'Views' }).getByRole('button', { name: 'Close' }).tap();
  const generate = async () => {
    await page.getByRole('button', { name: 'Folders' }).tap();
    await folders.getByRole('button', { name: 'Business', exact: true }).tap();
    await folders.getByRole('button', { name: 'Actors', exact: true }).tap();
    await dragRow(page, 'Client');
    const question = page.getByRole('dialog', { name: 'Generate View' });
    await expect(question).toContainText('Client');
    return question;
  };
  // Cancel leaves the model as it was.
  await (await generate()).getByRole('button', { name: 'Cancel' }).tap();
  expect(await views()).toBe(before);
  // OK generates the view, which opens.
  await (await generate()).getByRole('button', { name: 'OK' }).tap();
  await expect(page).toHaveURL(/\/views\//);
  await expect.poll(views).toBe(before + 1);
  await expect(page.locator('[data-view] > div > svg')).toBeVisible();
});
