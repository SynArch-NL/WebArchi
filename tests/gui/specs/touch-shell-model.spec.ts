// The model without a view in the touch shell (#173, touch-shell-plan §2.6), in the projects of a
// phone, a tablet, and a PC with touch, on copies of Archisurance with an empty view:
// - the search over the model finds CIS by its documentation, whose sheet edits its properties and
//   generates a view for it, which opens;
// - Browse creates a folder in the Application folder and renames it in its sheet; `New Element`
//   creates an element without a view, which moves into the new folder and is added to the view.
// After every flow the export passes Archi's checker.

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import {
  deleteModel,
  exportPassesTheChecker,
  figure,
  importArchisurance,
  MUTATION_HEADERS,
} from '../support.ts';

const VIEW = 'id-touch-model-view';
/** CIS, the application service documented as "Customer Information Service". */
const CIS = '1407';
/** The top-level Application folder of Archisurance. */
const APPLICATION = '4a8e833a';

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
  await expect(page.locator(`[data-view="${VIEW}"] > svg`)).toBeVisible();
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
  await expect(page.locator('[data-view] > svg').getByText('CIS', { exact: true })).toBeVisible();
});

test('creates a folder and an element without a view, moves the element, and adds it to the view', async ({
  page,
  request,
}) => {
  modelId = await importArchisurance(request);
  await createView(request);
  await openView(page);

  // Browse: New ▸ Folder in the Application folder, renamed in its sheet.
  await page.getByRole('button', { name: 'Search the Model' }).tap();
  const search = page.getByRole('dialog', { name: 'Search the Model' });
  await search.getByRole('button', { name: 'Browse' }).tap();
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

  // New Element: a named application component, in the Application folder, without a view.
  await search.getByRole('button', { name: 'New Element' }).tap();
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

  // Add to Current View closes the search, and the view shows it.
  await sheet.getByRole('button', { name: 'Add to Current View' }).tap();
  await expect(search).toBeHidden();
  await expect(figure(page, VIEW, 'Claims Portal')).toBeVisible();
});
