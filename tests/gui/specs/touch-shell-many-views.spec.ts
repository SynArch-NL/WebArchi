// The view picker of the touch shell past one answer of the search (#183), in the project of a
// phone, on a generated model of 5,001 views of one name, "Capability map", and a view "Map"
// after them in the order of the model tree:
// - without a name, the picker lists the first 5,000 views and says so; "More views" reads the
//   others; scrolled to the end, the list shows "Map" last and the last view of the one name
//   before it; "capability" typed filters the views read; and the last view of the one name opens;
// - "map" typed, which every view's name holds, asks the app-api, which answers 5,000 of 5,002;
//   "More views" reads the last two, and "Map" opens.
// The list is virtual (#280): it holds only the rows in sight, fewer than 200, whatever it lists,
// and names its size and each row's place in it. So is the folder view's list of the folder that
// holds all these views (#307).
// The search reads a page the same way in every project, so it runs on the phone alone, and after
// the parallel flows (`touch-phone-alone` in `playwright.config.ts`), as its import of 5,002 views
// and their reads would load the stack under them.

import { expect, test, type Locator } from '../test.ts';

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

/** The most rows that the virtual list holds in the page, whatever it lists (#280). */
const IN_PAGE = 200;

/** Scrolls the picker to the end of its list, where the virtual list puts its last rows. */
async function scrollToEnd(list: Locator): Promise<void> {
  await list.evaluate((element) => {
    let scroller = element.parentElement;
    while (scroller !== null && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) {
      scroller = scroller.parentElement;
    }
    scroller?.scrollTo({ top: scroller.scrollHeight });
  });
}

/** The row at a place of the list, counted from 1, once it is in the page. */
const rowAt = (list: Locator, place: number) =>
  list
    .locator(`:scope > li[aria-posinset="${String(place)}"]`)
    .getByRole('button')
    .first();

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
  await expect(rows.first()).toHaveAttribute('aria-setsize', '5000');
  expect(await rows.count()).toBeLessThan(IN_PAGE);
  await picker.getByRole('button', { name: 'More views (2)' }).click();
  await expect(rows.first()).toHaveAttribute('aria-setsize', '5002', { timeout: 60_000 });
  expect(await rows.count()).toBeLessThan(IN_PAGE);
  await expect(picker.getByText(/^The first .* views are shown/)).toHaveCount(0);
  await expect(picker.getByRole('button', { name: /^More views/ })).toHaveCount(0);
  // Scrolled to the end: "Map" last, and the last view of the one name before it.
  await scrollToEnd(list);
  await expect(rowAt(list, SAME_NAME + 1)).toHaveText('Map');
  await expect(rowAt(list, SAME_NAME)).toHaveText(NAME);
  expect(await rows.count()).toBeLessThan(IN_PAGE);
  // A name typed filters the views read, with the rows in sight alone in the page.
  await picker.getByRole('searchbox', { name: 'Search the views' }).fill('capability');
  await expect(rows.first()).toHaveAttribute('aria-setsize', String(SAME_NAME));
  expect(await rows.count()).toBeLessThan(IN_PAGE);
  await scrollToEnd(list);
  const last = rowAt(list, SAME_NAME);
  await expect(last).toHaveText(NAME);
  await last.click();
  await expect(page).toHaveURL(new RegExp(`/views/id-cap-${String(SAME_NAME)}$`));

  // The folder view at the folder of the 5,002 views, whose list is virtual as the picker's is.
  await page.getByRole('button', { name: 'Folders' }).click();
  const folders = page.getByRole('dialog', { name: 'Folders' });
  await folders.getByRole('button', { name: 'Views', exact: true }).click();
  const items = folders.getByRole('list', { name: 'Views' });
  const shown = items.locator(':scope > li');
  await expect(shown.first()).toHaveAttribute('aria-setsize', '5002', { timeout: 60_000 });
  expect(await shown.count()).toBeLessThan(IN_PAGE);
  await scrollToEnd(items);
  const map = items.locator(`:scope > li[aria-posinset="${String(SAME_NAME + 1)}"]`);
  await expect(map.getByRole('button', { name: 'Map', exact: true })).toBeVisible();
  expect(await shown.count()).toBeLessThan(IN_PAGE);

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
  await expect(rows.first()).toHaveAttribute('aria-setsize', '5002', { timeout: 60_000 });
  await scrollToEnd(list);
  await picker.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page).toHaveURL(/\/views\/id-map$/);
});
