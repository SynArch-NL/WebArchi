// The rest of the plan's entries in the touch shell's menus (#200, touch-shell-plan §2.5), in the
// projects of a phone, a tablet, and a PC with touch, on a copy of Archisurance with a new view of a
// group that holds Client: Show in Model opens the folder view at Client's folder with its row
// marked, Generate View For… generates a view for Client, which opens, Delete from View (keep
// children) takes the group and leaves Client in the view, Zoom in the canvas's menu zooms to 100%
// and in, and the bar's `⋯` scrolls to its last entry (#204). The export passes Archi's checker
// afterwards.

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import {
  boxOf,
  deleteModel,
  exportPassesTheChecker,
  figure,
  importArchisurance,
  MUTATION_HEADERS,
  viewCanvas,
  viewRoot,
} from '../support.ts';
import { doubleTap, drag, longPress, tap, type ScreenPoint } from '../touch.ts';

const VIEW = 'id-touch-menus-view';

let modelId = '';

/** A new, empty view in the model. */
async function createView(request: APIRequestContext) {
  const tree = await request.get(`/api/models/${modelId}/tree`);
  const views = (
    (await tree.json()) as { items: { id: string; folderType?: string }[] }
  ).items.find((item) => item.folderType === 'diagrams');
  const created = await request.post(`/api/models/${modelId}/operations`, {
    headers: MUTATION_HEADERS,
    data: {
      operation: {
        type: 'createView',
        folder: views?.id,
        viewType: 'ArchimateDiagramModel',
        id: VIEW,
        name: 'Touch menus',
      },
    },
  });
  expect(created.status()).toBe(200);
}

/** The children of the view as stored, with the names of their concepts or their own. */
async function childrenOf(request: APIRequestContext) {
  const answer = await request.get(`/api/models/${modelId}/views/${VIEW}`);
  const { view, concepts } = (await answer.json()) as {
    view: { children?: { eClass: string; name?: string; archimateElement?: string }[] };
    concepts: { id: string; name: string }[];
  };
  return (view.children ?? []).map(
    (child) =>
      concepts.find((concept) => concept.id === child.archimateElement)?.name ??
      child.name ??
      child.eClass,
  );
}

/** A point of the view's canvas, from its top left. */
async function onCanvas(page: Page, x: number, y: number): Promise<ScreenPoint> {
  const box = await boxOf(viewCanvas(page, VIEW));
  return { x: box.x + x, y: box.y + y };
}

/** A point near the right edge of a figure, away from what lies in its middle. */
async function rightOf(page: Page, text: string): Promise<ScreenPoint> {
  const box = await boxOf(figure(page, VIEW, text));
  return { x: box.x + box.width - 12, y: box.y + box.height / 2 };
}

/** The action of a menu, which a phone shows as a sheet. */
const menuItem = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true });

/** The scale of the view's viewport. */
async function scaleOf(page: Page): Promise<number> {
  const transform = (await viewRoot(page, VIEW).getAttribute('transform')) ?? '';
  return Number(/scale\(([-\d.e]+)\)/.exec(transform)?.[1] ?? '1');
}

test.afterEach(async ({ request }) => {
  if (modelId === '') {
    return;
  }
  await exportPassesTheChecker(request, modelId);
  await deleteModel(request, modelId);
  modelId = '';
});

test('shows an element in the model, generates a view for it, keeps a group’s children, and zooms', async ({
  page,
  request,
}, testInfo) => {
  modelId = await importArchisurance(request);
  await createView(request);
  // The browser remembers the touch shell, as after a switch.
  await page.addInitScript(() => {
    window.localStorage.setItem('webarchi.shell', 'touch');
  });
  await page.goto(`/#/models/${encodeURIComponent(modelId)}/views/${VIEW}`);
  await expect(viewCanvas(page, VIEW)).toBeVisible();

  // A group named in place, and Client added into it by `Add…` at a long press in it (a double tap
  // on the group would rename it).
  await doubleTap(page, await onCanvas(page, 40, 40));
  const picker = page.getByRole('dialog', { name: 'Add to View' });
  await picker.getByRole('button', { name: 'Group', exact: true }).tap();
  const label = page.getByRole('textbox', { name: 'Label' });
  await label.fill('Team');
  await label.press('Enter');
  await expect(figure(page, VIEW, 'Team')).toBeVisible();
  const group = await boxOf(figure(page, VIEW, 'Team'));
  await tap(page, await onCanvas(page, 340, 460));
  await longPress(page, { x: group.x + 30, y: group.y + group.height - 30 });
  await menuItem(page, 'Add…').tap();
  await picker.getByRole('searchbox').fill('Client');
  await picker.getByRole('button', { name: 'Client, Business Actor', exact: true }).tap();
  await expect(figure(page, VIEW, 'Client')).toBeVisible();

  // Show in Model: the folder view at Client's folder, with its row marked.
  await longPress(page, await rightOf(page, 'Client'));
  await menuItem(page, 'Show in Model').tap();
  const folders = page.getByRole('dialog', { name: 'Folders' });
  await expect(folders.getByRole('button', { name: 'Client', exact: true })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await folders.getByRole('button', { name: 'Close' }).tap();
  await expect(folders).toBeHidden();

  // Generate View For… Client, which opens the new view; then back to this one.
  await longPress(page, await rightOf(page, 'Client'));
  await menuItem(page, 'Generate View For…').tap();
  await page
    .getByRole('dialog', { name: 'Generate View' })
    .getByRole('button', { name: 'OK' })
    .tap();
  await expect(page).not.toHaveURL(new RegExp(`/views/${VIEW}$`));
  await page.goto(`/#/models/${encodeURIComponent(modelId)}/views/${VIEW}`);
  await expect(viewCanvas(page, VIEW)).toBeVisible();

  // Delete from View (keep children): the group goes, and Client stays in the view.
  const team = await boxOf(figure(page, VIEW, 'Team'));
  await longPress(page, { x: team.x + team.width - 12, y: team.y + 10 });
  await menuItem(page, 'Delete from View (keep children)').tap();
  await expect.poll(() => childrenOf(request)).toEqual(['Client']);

  // Zoom in the canvas's menu: 100%, then in.
  await longPress(page, await onCanvas(page, 340, 460));
  await menuItem(page, 'Zoom…').tap();
  await menuItem(page, 'Normal (100%)').tap();
  await expect.poll(() => scaleOf(page)).toBe(1);
  await longPress(page, await onCanvas(page, 340, 460));
  await menuItem(page, 'Zoom…').tap();
  await menuItem(page, 'Zoom In').tap();
  await expect.poll(() => scaleOf(page)).toBe(1.5);

  // The bar's `⋯`, taller than a phone's screen for an admin who owns the model, scrolls by a
  // finger to its last entry, within the menu and not the page (#204).
  await page.getByRole('button', { name: 'More', exact: true }).tap();
  const popover = page.getByRole('menu', { name: 'More' }).locator('xpath=..');
  const last = menuItem(page, 'Classic Interface');
  if (testInfo.project.name === 'touch-phone') {
    expect(await popover.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
      true,
    );
    await expect(last).not.toBeInViewport();
  }
  const shown = await boxOf(popover);
  const bottom = Math.min(shown.y + shown.height, page.viewportSize()?.height ?? shown.height);
  await drag(
    page,
    { x: shown.x + shown.width / 2, y: bottom - 30 },
    { x: shown.x + shown.width / 2, y: shown.y + 30 },
  );
  await expect(last).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  if (testInfo.project.name === 'touch-phone') {
    expect(await popover.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  }
  await page.keyboard.press('Escape');
  await expect(last).toHaveCount(0);
});
