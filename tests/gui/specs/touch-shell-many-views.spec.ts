// The view picker of the touch shell past one answer of the search (#183), in the project of a
// phone, on a generated model of 5,001 views of one name, "Capability map", and a view "Map"
// after them in the order of the model tree:
// - without a name, the picker lists the first 5,000 views and says so; "More views" reads the
//   others, and the last view of the one name opens;
// - "map" typed, which every view's name holds, asks the app-api, which answers 5,000 of 5,002;
//   "More views" reads the last two, and "Map" opens.
// The search reads a page the same way in every project, so it runs on the phone alone, and after
// the parallel flows (`touch-phone-alone` in `playwright.config.ts`), as its import of 5,002 views
// and their reads would load the stack under them.

import { expect, test } from '@playwright/test';

import { MUTATION_HEADERS } from '../auth.ts';
import { deleteModel } from '../support.ts';

/** How many views of the one name: one more than an answer of the search holds. */
const SAME_NAME = 5001;
const NAME = 'Capability map';

/** The model, as Archi saves one: the views of the one name in order, and "Map" last. */
function manyViews(): string {
  const views = Array.from(
    { length: SAME_NAME },
    (_, index) =>
      `    <element xsi:type="archimate:ArchimateDiagramModel" name="${NAME}" id="id-cap-${String(index + 1)}"/>`,
  );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Many views" id="id-many-views" version="5.0.0">',
    '  <folder name="Strategy" id="id-strategy" type="strategy"/>',
    '  <folder name="Business" id="id-business" type="business"/>',
    '  <folder name="Application" id="id-application" type="application"/>',
    '  <folder name="Technology &amp; Physical" id="id-technology" type="technology"/>',
    '  <folder name="Motivation" id="id-motivation" type="motivation"/>',
    '  <folder name="Implementation &amp; Migration" id="id-implementation" type="implementation_migration"/>',
    '  <folder name="Other" id="id-other" type="other"/>',
    '  <folder name="Relations" id="id-relations" type="relations"/>',
    '  <folder name="Views" id="id-views" type="diagrams">',
    ...views,
    '    <element xsi:type="archimate:ArchimateDiagramModel" name="Map" id="id-map"/>',
    '  </folder>',
    '</archimate:model>',
  ].join('\n');
}

let modelId = '';

test.afterEach(async ({ request }) => {
  if (modelId !== '') {
    await deleteModel(request, modelId);
    modelId = '';
  }
});

test('reaches every view of a model with more views than one answer holds (#183)', async ({
  page,
  request,
}) => {
  // The import of 5,002 views and their reads take longer than a flow of Archisurance.
  test.setTimeout(240_000);
  const imported = await request.post('/api/models/import?fileName=many-views.archimate', {
    headers: { ...MUTATION_HEADERS, 'content-type': 'application/octet-stream' },
    data: Buffer.from(manyViews(), 'utf8'),
    timeout: 180_000,
  });
  expect(imported.status(), await imported.text()).toBe(201);
  modelId = ((await imported.json()) as { id: string }).id;

  await page.addInitScript(() => {
    window.localStorage.setItem('webarchi.shell', 'touch');
  });
  const modelScreen = `/#/models/${encodeURIComponent(modelId)}`;
  await page.goto(modelScreen);
  const picker = page.getByRole('dialog', { name: 'Views' });
  const list = picker.getByRole('list', { name: 'All views' });
  const rows = list.locator(':scope > li');
  // Without a name: the first 5,000, and the others on request.
  await expect(
    picker.getByText(
      'The first 5,000 of 5,002 views are shown; type a name, or read more at the end.',
    ),
  ).toBeVisible({ timeout: 60_000 });
  await expect(rows).toHaveCount(5000);
  await picker.getByRole('button', { name: 'More views (2)' }).click();
  await expect(rows).toHaveCount(5002, { timeout: 60_000 });
  await expect(picker.getByText(/^The first .* views are shown/)).toHaveCount(0);
  await expect(picker.getByRole('button', { name: /^More views/ })).toHaveCount(0);
  // The last view of the one name, before "Map".
  await expect(rows.nth(SAME_NAME).getByRole('button').first()).toHaveText('Map');
  const last = rows
    .nth(SAME_NAME - 1)
    .getByRole('button')
    .first();
  await expect(last).toHaveText(NAME);
  await last.click();
  await expect(page).toHaveURL(new RegExp(`/views/id-cap-${String(SAME_NAME)}$`));

  // A fresh read of the model's screen, whose views are not all read: the name goes to the app-api.
  await page.goto(modelScreen);
  await page.reload();
  await expect(picker.getByText(/^The first 5,000 of 5,002 views/)).toBeVisible({
    timeout: 60_000,
  });
  const named = page.waitForResponse(
    (response) => response.url().includes('/search?text=map&') && response.ok(),
    { timeout: 60_000 },
  );
  await picker.getByRole('searchbox', { name: 'Search the views' }).fill('map');
  await named;
  await expect(
    picker.getByText(
      'The first 5,000 of 5,002 views are shown; type a name, or read more at the end.',
    ),
  ).toBeVisible();
  await expect(picker.getByRole('button', { name: 'Map', exact: true })).toHaveCount(0);
  await picker.getByRole('button', { name: 'More views (2)' }).click();
  await picker.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page).toHaveURL(/\/views\/id-map$/);
});
