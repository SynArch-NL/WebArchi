// The details sheet's swipe (#226), in the projects of a phone, a tablet, and a PC with touch, on a
// copy of Archisurance in its Layered View with Client selected:
// - below 1024 pixels, a swipe up on the sheet's head expands it and a swipe down folds it, a short
//   swipe returns to the height it began at, folded or expanded, and a flick goes its way; the view
//   under the head neither pans nor loses Client's selection; the head's button still toggles,
//   and back folds a sheet that a swipe expanded;
// - from 1024 pixels, the panel beside the view does not follow a swipe.
// The export passes Archi's checker after every flow.

import { expect, test, type Locator, type Page } from '@playwright/test';

import {
  boxOf,
  deleteModel,
  exportPassesTheChecker,
  figure,
  importArchisurance,
} from '../support.ts';
import { drag, flick, tap, type ScreenPoint } from '../touch.ts';

const LAYERED = '4056';

let modelId = '';

/** The middle of the sheet's title, where a swipe starts, away from its button. */
async function onTitle(details: Locator): Promise<ScreenPoint> {
  const box = await boxOf(details.getByRole('heading', { level: 2 }));
  return { x: box.x + Math.min(box.width / 2, 60), y: box.y + box.height / 2 };
}

const by = (from: ScreenPoint, dy: number): ScreenPoint => ({ x: from.x, y: from.y + dy });

/** The transform of the view's drawing, which a pan or zoom changes. */
const viewport = (page: Page) =>
  page.locator(`[data-view="${LAYERED}"] > div > svg > g`).first().getAttribute('transform');

test.beforeEach(async ({ page, request }) => {
  modelId = await importArchisurance(request);
  // The browser remembers the touch shell, as after a switch.
  await page.addInitScript(() => {
    window.localStorage.setItem('webarchi.shell', 'touch');
  });
  await page.goto(`/#/models/${encodeURIComponent(modelId)}/views/${LAYERED}`);
  const client = figure(page, LAYERED, 'Client');
  await expect(client).toBeVisible();
  const box = await boxOf(client);
  // Beside the line through Client's middle, so that the tap selects Client itself.
  await tap(page, { x: box.x + box.width - 16, y: box.y + box.height / 2 });
  await expect(
    page.getByRole('complementary', { name: 'Details' }).getByRole('heading', { name: /Client/ }),
  ).toBeVisible();
});

test.afterEach(async ({ request }) => {
  if (modelId === '') {
    return;
  }
  await exportPassesTheChecker(request, modelId);
  await deleteModel(request, modelId);
  modelId = '';
});

test('follows a swipe on its head below 1024 pixels, and not beside the view', async ({ page }) => {
  const details = page.getByRole('complementary', { name: 'Details' });
  const show = details.getByRole('button', { name: 'Show the details' });
  const hide = details.getByRole('button', { name: 'Hide the details' });
  const before = await viewport(page);

  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    // The panel beside the view: a swipe on its head leaves it as it is.
    await show.tap();
    await expect(hide).toBeVisible();
    await drag(page, await onTitle(details), by(await onTitle(details), 240));
    await expect(hide).toBeVisible();
    expect(await viewport(page)).toBe(before);
    return;
  }

  // The head's button toggles, as before.
  await expect(show).toBeVisible();
  await show.tap();
  await expect(hide).toBeVisible();
  await hide.tap();
  await expect(show).toBeVisible();

  // A swipe up expands, and one down folds.
  await drag(page, await onTitle(details), by(await onTitle(details), -300));
  await expect(hide).toBeVisible();
  await expect(hide).toHaveAttribute('aria-expanded', 'true');
  // A short swipe of the expanded sheet, up or down, keeps it expanded.
  await drag(page, await onTitle(details), by(await onTitle(details), -80));
  await expect(hide).toBeVisible();
  await drag(page, await onTitle(details), by(await onTitle(details), 80));
  await expect(hide).toBeVisible();
  await drag(page, await onTitle(details), by(await onTitle(details), 300));
  await expect(show).toBeVisible();

  // A short swipe, rested before the release, returns to the height it began at.
  await drag(page, await onTitle(details), by(await onTitle(details), -80));
  await expect(show).toBeVisible();

  // Back folds a sheet that a swipe expanded, and keeps the view.
  await drag(page, await onTitle(details), by(await onTitle(details), -300));
  await expect(hide).toBeVisible();
  await page.goBack();
  await expect(show).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/views/${LAYERED}$`));

  // A flick goes its way although it ends nearer the height it began at: 80 pixels in four moves,
  // one a frame, about a pixel a millisecond. A flick lifts while it moves, which starts the
  // browser's fling, during which a tap gets no click (`touch.ts`): the flicks come last.
  await flick(page, await onTitle(details), by(await onTitle(details), -80));
  await expect(hide).toBeVisible();
  await flick(page, await onTitle(details), by(await onTitle(details), 80));
  await expect(show).toBeVisible();

  // The view under the head neither panned nor lost the selection.
  expect(await viewport(page)).toBe(before);
  await expect(details.getByRole('heading', { name: /Client/ })).toBeVisible();
});
