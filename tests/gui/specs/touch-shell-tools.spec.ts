// The model's tools in the touch shell (#176, touch-shell-plan §2.7), in the projects of a phone, a
// tablet, and a PC with touch, on copies of Archisurance that each test imports and deletes again:
// - Find/Replace in the model renames every "Client" to "Patron" by Replace All, and the folder view
//   shows the matches, marked in their folders (#307);
// - the Validator, from `⋯`, shows a possible duplicate's element in its sheet, and its count
//   beside `⤢`;
// - "About this type" of a selected element shows its hint;
// - the Properties Manager renames a property key across the model;
// - the Specializations Manager adds a specialization with an image from a file;
// - the model's sheet changes a default fill colour.
// After every flow the export passes Archi's checker.

import { readFileSync } from 'node:fs';

import { expect, test, type APIRequestContext, type Page } from '../test.ts';

import {
  boxOf,
  deleteModel,
  detailsRead,
  exportPassesTheChecker,
  figure,
  importArchisurance,
  MUTATION_HEADERS,
} from '../support.ts';
import { tap } from '../touch.ts';

const LAYERED = '4056';
/** Client, the business actor, and two roles of Archisurance. */
const CONCEPTS = ['1337', '521', '1368'];
const PNG = new URL(
  '../../../archi-master/tests/com.archimatetool.editor.tests/testdata/img/img3.png',
  import.meta.url,
);

let modelId = '';

async function openModel(page: Page, viewId?: string) {
  // The browser remembers the touch shell, as after a switch.
  await page.addInitScript(() => {
    window.localStorage.setItem('webarchi.shell', 'touch');
  });
  await page.goto(
    `/#/models/${encodeURIComponent(modelId)}${viewId === undefined ? '' : `/views/${viewId}`}`,
  );
  if (viewId !== undefined) {
    await expect(page.locator(`[data-view="${viewId}"] > div > svg`)).toBeVisible();
  }
}

/** Chooses an entry of the bar's `⋯`. */
async function more(page: Page, name: string) {
  await page.getByRole('button', { name: 'More', exact: true }).tap();
  await page.getByRole('menuitem', { name, exact: true }).tap();
}

/** The names of the model's concepts that hold a text, by the find read. */
async function named(request: APIRequestContext, text: string): Promise<number> {
  const answer = await request.get(
    `/api/models/${modelId}/find?text=${encodeURIComponent(text)}&matchCase=true`,
  );
  return ((await answer.json()) as { matches: unknown[] }).matches.length;
}

test.beforeEach(async ({ request }) => {
  modelId = await importArchisurance(request);
});

test.afterEach(async ({ request }) => {
  if (modelId === '') {
    return;
  }
  await exportPassesTheChecker(request, modelId);
  await deleteModel(request, modelId);
  modelId = '';
});

test('replaces a name in the model, and shows an issue of the Validator on its object', async ({
  page,
  request,
}) => {
  await openModel(page, LAYERED);
  const clients = await named(request, 'Client');
  expect(clients).toBeGreaterThan(0);

  // Find/Replace in the model: Replace All renames every match as one Rename.
  await more(page, 'Find/Replace in Model…');
  const dialog = page.getByRole('dialog', { name: 'Find/Replace' });
  await dialog.getByRole('combobox', { name: 'Find:' }).fill('Client');
  await dialog.getByRole('checkbox', { name: 'Case Sensitive' }).check();
  await dialog.getByRole('combobox', { name: 'Replace With:' }).fill('Patron');
  await dialog.getByRole('button', { name: 'Replace All' }).tap();
  await expect.poll(() => named(request, 'Client')).toBe(0);
  expect(await named(request, 'Patron')).toBe(clients);
  // The matches show in the folder view, at the folder of the first with its row marked (#307), over
  // which the dialog stays usable: it closes first.
  const folders = page.getByRole('dialog', { name: 'Folders' });
  await expect(
    folders.getByText(`${String(clients)} matches found, marked in their folders.`),
  ).toBeVisible();
  const marked = folders.locator('[aria-current="true"]');
  await expect(marked.first()).toContainText('Patron');
  await dialog.getByRole('button', { name: 'Close' }).tap();
  await expect(dialog).toBeHidden();
  // The model's own folders tell where the others are: together, all of them.
  await folders
    .getByRole('navigation', { name: 'Folders' })
    .getByRole('button', { name: 'Model', exact: true })
    .tap();
  const inFolders = folders.getByText(/^Found: \d+$/);
  await expect(inFolders.first()).toBeVisible();
  const counts = (await inFolders.allTextContents()).map((text) =>
    Number(text.slice('Found: '.length)),
  );
  expect(counts.reduce((sum, count) => sum + count, 0)).toBe(clients);
  await folders.getByRole('button', { name: 'Close' }).tap();
  await expect(folders).toBeHidden();

  // The Validator: a possible duplicate shows its element's sheet; the count stays beside `⤢`.
  await more(page, 'Validate Model');
  const validator = page.getByRole('dialog', { name: 'Validator' });
  const warnings = validator.getByRole('list', { name: /^Warnings/ });
  await expect(warnings).toBeVisible();
  const issue = warnings.getByRole('listitem').first();
  const object = (await issue.getByRole('button').first().textContent()) ?? '';
  await issue.getByRole('button', { name: 'Explanation' }).tap();
  await expect(issue.getByRole('button', { name: 'Explanation' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await issue.getByRole('button').first().tap();
  await expect(validator).toBeHidden();
  expect(object).not.toBe('');
  await expect(page.getByRole('dialog').first()).toBeVisible();
  await page.getByRole('dialog').first().getByRole('button', { name: 'Close' }).first().tap();
  await expect(page.getByRole('button', { name: /^The Validator: \d+ issues$/ })).toBeVisible();
});

test('reads the hint of a type, and renames a property key in the Properties Manager', async ({
  page,
  request,
}) => {
  // Properties of three concepts: "Owner" twice, "Status" once.
  const operations = [];
  for (const [index, id] of CONCEPTS.entries()) {
    const concept = await request.get(`/api/models/${modelId}/concepts/${id}`);
    const { version } = (await concept.json()) as { version: string };
    operations.push({
      type: 'addProperty',
      target: { kind: 'concept', id },
      key: index < 2 ? 'Owner' : 'Status',
      value: `value ${String(index)}`,
      expected: version,
    });
  }
  const added = await request.post(`/api/models/${modelId}/operations`, {
    headers: MUTATION_HEADERS,
    data: { operation: { type: 'compound', operations } },
  });
  expect(added.status()).toBe(200);
  await openModel(page, LAYERED);

  // "About this type" of Client in the details sheet.
  const client = await boxOf(figure(page, LAYERED, 'Client'));
  await tap(page, { x: client.x + client.width - 12, y: client.y + client.height / 2 });
  await page
    .getByRole('toolbar', { name: 'Actions of Client' })
    .getByRole('button', { name: 'Details' })
    .tap();
  const details = page.getByRole('complementary', { name: 'Details' });
  await detailsRead(details);
  await details.getByRole('button', { name: 'About this type' }).tap();
  await expect(details.getByRole('article', { name: 'Hint: Business Actor' })).toBeVisible();
  await detailsRead(details);
  await details.getByRole('button', { name: 'Hide the details' }).tap();

  // The Properties Manager renames "Owner" to "Responsible" in every concept.
  await more(page, 'Properties Manager…');
  const manager = page.getByRole('dialog', { name: 'Properties Manager' });
  await manager.getByRole('textbox', { name: 'New Name of Owner' }).fill('Responsible');
  await manager.getByRole('button', { name: 'OK' }).tap();
  await expect
    .poll(async () => {
      const answer = await request.get(`/api/models/${modelId}/property-key-usage`);
      const items = ((await answer.json()) as { items: { key: string; count: number }[] }).items;
      return Object.fromEntries(items.map(({ key, count }) => [key, count]));
    })
    .toEqual({ Responsible: 2, Status: 1 });
});

test('adds a specialization with an image, and changes a default colour of the model', async ({
  page,
  request,
}) => {
  await openModel(page, LAYERED);

  // The Specializations Manager: a new specialization with an image from a file.
  await more(page, 'Specializations Manager…');
  const manager = page.getByRole('dialog', { name: 'Specializations Manager' });
  await manager.getByRole('button', { name: 'New' }).tap();
  await manager.getByRole('textbox', { name: 'Name of Specialization 1' }).fill('Customer');
  await manager.getByRole('button', { name: 'Image menu' }).tap();
  await page.getByRole('menuitem', { name: 'Choose Image...' }).tap();
  const gallery = page.getByRole('dialog', { name: 'My Images' });
  await gallery.getByLabel('Open from File...').setInputFiles({
    name: 'customer.png',
    mimeType: 'image/png',
    buffer: readFileSync(PNG),
  });
  await expect(gallery).toBeHidden();
  await manager.getByRole('button', { name: 'OK' }).tap();
  await expect
    .poll(async () => {
      const answer = await request.get(`/api/models/${modelId}/profiles`);
      const items = ((await answer.json()) as { items: { name: string; imagePath?: string }[] })
        .items;
      return items.find((each) => each.name === 'Customer')?.imagePath ?? '';
    })
    .toMatch(/^images\/_.{22}\.png$/);

  // The model's sheet: the default fill colour of a business actor.
  await more(page, 'Model Properties');
  const sheet = page.getByRole('dialog', { name: /Archisurance/ });
  await sheet.getByRole('button', { name: 'Business elements' }).tap();
  const actor = sheet.locator('input[type="color"]').and(sheet.getByLabel('Business Actor'));
  await actor.fill('#ff8800');
  await expect
    .poll(async () => {
      const answer = await request.get(`/api/models/${modelId}`);
      const model = (await answer.json()) as {
        appearance?: { fillColours?: Record<string, string> };
      };
      return model.appearance?.fillColours?.BusinessActor;
    })
    .toBe('#ff8800');
});
