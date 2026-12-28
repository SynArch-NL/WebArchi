// A question that comes over an open sheet of the touch shell (#618), in the projects of a phone, a
// tablet, and a PC with touch, on a copy of Archisurance with a view of Handle Claim and elements
// beside it. A question follows a read, so a sheet can open before it comes: here the read is held
// until the search over the model is open, with a text typed in it.
// - One press answers ARM's question, by a finger, a mouse, and a pen;
// - Escape and back answer it with None, and leave the sheet;
// - one press answers the question of Delete from Model, and ARM's over the `⋯` menu.
// Each time the sheet, or the menu, is there after the answer as it was before it.
// The export passes Archi's checker after every flow.

import { expect, test, type APIRequestContext, type Page, type Request } from '../test.ts';

import {
  boxOf,
  deleteModel,
  exportPassesTheChecker,
  fromHandleClaim,
  HANDLE_CLAIM,
  importArchisurance,
  middleOf,
  MUTATION_HEADERS,
  viewCanvas,
} from '../support.ts';
import { drag, penPress, rulesReadByTouch, tap, type ScreenPoint } from '../touch.ts';

const VIEW = 'id-touch-questions-view';
/** The elements beside Handle Claim, which has no relationship with them. */
const CUSTOMER_FILE = '674';
const INSURANCE_POLICY = '675';
const DAMAGE_CLAIM = '673';
/** What the search shows, typed before the question comes. */
const TYPED = 'Insurance';

let modelId = '';

const objectId = (element: string) => `o-${element}`;
const shown = (page: Page, element: string) =>
  viewCanvas(page, VIEW).locator(`[data-id="${objectId(element)}"]`);
const arm = (page: Page) => page.getByRole('dialog', { name: 'New Relationship' });
const search = (page: Page) => page.getByRole('dialog', { name: 'Search the Model' });
const searchText = (page: Page) => search(page).getByRole('searchbox');

/** A new view with Handle Claim, large enough to nest in, and the other elements under it. */
async function createView(request: APIRequestContext) {
  const operation = async (body: unknown) => {
    const answer = await request.post(`/api/models/${modelId}/operations`, {
      headers: MUTATION_HEADERS,
      data: { operation: body },
    });
    expect(answer.status()).toBe(200);
  };
  const tree = await request.get(`/api/models/${modelId}/tree`);
  const views = (
    (await tree.json()) as { items: { id: string; folderType?: string }[] }
  ).items.find((item) => item.folderType === 'diagrams');
  await operation({
    type: 'createView',
    folder: views?.id,
    viewType: 'ArchimateDiagramModel',
    id: VIEW,
    name: 'Touch view',
  });
  const object = (element: string, x: number, y: number, width: number, height: number) => ({
    container: { kind: 'view', id: VIEW },
    object: {
      eClass: 'DiagramModelArchimateObject',
      id: objectId(element),
      archimateElement: element,
      bounds: { x, y, width, height },
    },
  });
  await operation({
    type: 'addComponents',
    components: [
      object(HANDLE_CLAIM, 20, 20, 340, 200),
      object(CUSTOMER_FILE, 20, 260, 100, 50),
      object(INSURANCE_POLICY, 140, 260, 100, 50),
      object(DAMAGE_CLAIM, 260, 260, 100, 50),
    ],
  });
}

/** The elements that Handle Claim's object holds, as stored. */
async function nested(request: APIRequestContext): Promise<(string | undefined)[]> {
  const answer = await request.get(`/api/models/${modelId}/views/${VIEW}`);
  interface Stored {
    readonly id: string;
    readonly archimateElement?: string;
    readonly children?: readonly Stored[];
  }
  const { view } = (await answer.json()) as { view: Stored };
  const claim = view.children?.find(({ id }) => id === objectId(HANDLE_CLAIM));
  return (claim?.children ?? []).map((child) => child.archimateElement);
}

/** Holds the requests to an address, those that match, until they are let go, as on a slow line. */
async function hold(page: Page, url: string, matches: (request: Request) => boolean = () => true) {
  const { promise: answer, resolve } = Promise.withResolvers<undefined>();
  await page.route(url, async (route) => {
    if (matches(route.request())) {
      await answer;
    }
    await route.fallback();
  });
  return {
    letGo() {
      resolve(undefined);
    },
  };
}

/** Selects an element of the view, after a tap under them all that selects nothing. */
async function select(page: Page, element: string, name: string): Promise<ScreenPoint> {
  const claim = await boxOf(shown(page, HANDLE_CLAIM));
  await tap(page, { x: claim.x + claim.width / 2, y: claim.y + claim.height * 1.8 });
  await expect(page.getByRole('toolbar', { name: /^Actions of / })).toBeHidden();
  const at = await middleOf(shown(page, element));
  await tap(page, at);
  await expect(page.getByRole('toolbar', { name: `Actions of ${name}` })).toBeVisible();
  return at;
}

/**
 * Nests an element in Handle Claim with a finger, does something else while ARM still reads the
 * relationships, and lets its question come.
 */
async function nestAnd(
  page: Page,
  element: string,
  name: string,
  meanwhile: () => Promise<void>,
): Promise<void> {
  const read = await hold(page, `**/concepts/${element}/relations`);
  const from = await select(page, element, name);
  const claim = await boxOf(shown(page, HANDLE_CLAIM));
  await drag(page, from, { x: from.x, y: claim.y + claim.height / 2 });
  await meanwhile();
  await expect(arm(page)).toBeHidden();
  read.letGo();
  await expect(arm(page)).toBeVisible();
}

/** Opens the search over the model, and types in it. */
async function openSearch(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Search the Model' }).tap();
  await searchText(page).fill(TYPED);
}

/** The search is as it was before the question, with its text and the focus in it. */
async function searchIsAsItWas(page: Page): Promise<void> {
  await expect(search(page)).toBeVisible();
  await expect(searchText(page)).toHaveValue(TYPED);
  await expect(searchText(page)).toBeFocused();
  await search(page).getByRole('button', { name: 'Close' }).tap();
  await expect(search(page)).toBeHidden();
}

test.beforeEach(async ({ page, request }) => {
  modelId = await importArchisurance(request);
  await createView(request);
  // The browser remembers the touch shell, as after a switch.
  await page.addInitScript(() => {
    window.localStorage.setItem('webarchi.shell', 'touch');
  });
  await page.goto(`/#/models/${encodeURIComponent(modelId)}/views/${VIEW}`);
  await expect(shown(page, DAMAGE_CLAIM)).toBeVisible();
  await rulesReadByTouch(page, await middleOf(shown(page, HANDLE_CLAIM)));
});

test.afterEach(async ({ request }) => {
  if (modelId === '') {
    return;
  }
  await exportPassesTheChecker(request, modelId);
  await deleteModel(request, modelId);
  modelId = '';
});

test('answers a question over a sheet at one press, by a finger, a mouse, and a pen', async ({
  page,
  request,
}) => {
  const answer = (name: string) => arm(page).getByRole('button', { name, exact: true });

  await nestAnd(page, CUSTOMER_FILE, 'Customer File', () => openSearch(page));
  await answer('OK').tap();
  await expect(arm(page)).toBeHidden();
  await searchIsAsItWas(page);
  await expect
    .poll(() => fromHandleClaim(request, modelId, CUSTOMER_FILE))
    .toEqual(['AccessRelationship']);

  await nestAnd(page, INSURANCE_POLICY, 'Insurance Policy', () => openSearch(page));
  await answer('OK').click();
  await expect(arm(page)).toBeHidden();
  await searchIsAsItWas(page);
  await expect
    .poll(() => fromHandleClaim(request, modelId, INSURANCE_POLICY))
    .toEqual(['AccessRelationship']);

  await nestAnd(page, DAMAGE_CLAIM, 'Damage Claim', () => openSearch(page));
  await penPress(page, await middleOf(answer('None')));
  await expect(arm(page)).toBeHidden();
  await searchIsAsItWas(page);
  await expect.poll(() => nested(request)).toContain(DAMAGE_CLAIM);
  expect(await fromHandleClaim(request, modelId, DAMAGE_CLAIM)).toEqual([]);
});

test('answers a question over a sheet by Escape and by back, that of a delete, and one over a menu', async ({
  page,
  request,
}) => {
  // Escape and back answer the question with None, and leave the sheet under it.
  await nestAnd(page, CUSTOMER_FILE, 'Customer File', () => openSearch(page));
  await page.keyboard.press('Escape');
  await expect(arm(page)).toBeHidden();
  await searchIsAsItWas(page);
  await expect.poll(() => nested(request)).toContain(CUSTOMER_FILE);

  await nestAnd(page, INSURANCE_POLICY, 'Insurance Policy', () => openSearch(page));
  await page.goBack();
  await expect(arm(page)).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/views/${VIEW}$`));
  await searchIsAsItWas(page);
  await expect.poll(() => nested(request)).toContain(INSURANCE_POLICY);
  expect(await fromHandleClaim(request, modelId, INSURANCE_POLICY)).toEqual([]);

  // ARM's question over the menu of the bar, which stays too.
  const more = page.getByRole('menu', { name: 'More' });
  await nestAnd(page, DAMAGE_CLAIM, 'Damage Claim', async () => {
    await page.getByRole('button', { name: 'More', exact: true }).tap();
    await expect(more).toBeVisible();
  });
  // The keys are for the question, not for the menu under it.
  await expect(arm(page).getByRole('button', { name: 'OK' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(arm(page).getByRole('button', { name: 'None' })).toBeFocused();
  await arm(page).getByRole('button', { name: 'OK' }).tap();
  await expect(arm(page)).toBeHidden();
  await expect(more).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(more).toBeHidden();
  await expect
    .poll(() => fromHandleClaim(request, modelId, DAMAGE_CLAIM))
    .toEqual(['AccessRelationship']);

  // The question before a deletion follows a dry run.
  const checked = await hold(page, '**/operations', (asked) => {
    const body: unknown = asked.postDataJSON();
    return typeof body === 'object' && body !== null && 'dryRun' in body && body.dryRun === true;
  });
  await select(page, DAMAGE_CLAIM, 'Damage Claim');
  await page
    .getByRole('toolbar', { name: 'Actions of Damage Claim' })
    .getByRole('button', { name: 'More actions' })
    .tap();
  await page.getByRole('menuitem', { name: 'Delete from Model', exact: true }).tap();
  await openSearch(page);
  const question = page.getByRole('dialog', { name: 'Delete', exact: true });
  await expect(question).toBeHidden();
  checked.letGo();
  await expect(question).toContainText('Damage Claim');
  await question.getByRole('button', { name: 'Yes' }).tap();
  await expect(question).toBeHidden();
  await searchIsAsItWas(page);
  await expect(shown(page, DAMAGE_CLAIM)).toHaveCount(0);
});
