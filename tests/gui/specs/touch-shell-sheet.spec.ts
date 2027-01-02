// The details sheet, its swipe (#226) and what is typed in it, in the projects of a phone, a tablet,
// and a PC with touch, on a copy of Archisurance in its Layered View with Client selected:
// - below 1024 pixels, a swipe up on the sheet's head expands it and a swipe down folds it, a short
//   swipe returns to the height it began at, folded or expanded, and a flick goes its way; the view
//   under the head neither pans nor loses Client's selection; the head's button still toggles,
//   and back folds a sheet that a swipe expanded; a swipe up from expanded fills the screen under
//   the bar, which the action bar gives way to, a swipe down returns to expanded, and back folds
//   it from full (#229);
// - from 1024 pixels, the panel beside the view does not follow a swipe;
// - a text that is typed in it stays, at its place on the screen, while the relations of its concept, which
//   are in sight, cannot be read again, and applies as the user goes to the other tab after that; while the concept
//   cannot be read after an edit, nothing can be changed in the sheet, and the note about that covers no
//   control with the focus; and a text whose field is left meanwhile applies with the next answer (#596).
// The export passes Archi's checker after every flow.

import { expect, test, type Locator, type Page } from '../test.ts';

import {
  boxOf,
  deleteModel,
  detailsRead,
  exportPassesTheChecker,
  figure,
  importArchisurance,
  middleOf,
  notReadAgain,
  partsRead,
  returnAfterAMinute,
  stopAnswering,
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
    await detailsRead(details);
    await drag(page, await onTitle(details), by(await onTitle(details), 240));
    await expect(hide).toBeVisible();
    expect(await viewport(page)).toBe(before);
    return;
  }

  // The head's button toggles, as before, once the sheet holds what it reads (#283).
  await expect(show).toBeVisible();
  await show.tap();
  await expect(hide).toBeVisible();
  await detailsRead(details);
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

  // From expanded, a swipe up fills the screen under the bar (#229), and the action bar gives way.
  await drag(page, await onTitle(details), by(await onTitle(details), -300));
  await expect(details).toHaveAttribute('data-height', 'expanded');
  await drag(page, await onTitle(details), by(await onTitle(details), -340));
  await expect(details).toHaveAttribute('data-height', 'full');
  await expect(hide).toBeVisible();
  const bar = await boxOf(page.getByRole('banner'));
  // Its top is the bar's bottom: the screen under the bar, which it does not cover.
  await expect
    .poll(async () => Math.abs((await boxOf(details)).y - (bar.y + bar.height)))
    .toBeLessThanOrEqual(1);
  await expect(page.getByRole('toolbar', { name: 'Actions of Client' })).toBeHidden();
  // A swipe down returns to expanded, and another folds.
  await drag(page, await onTitle(details), by(await onTitle(details), 400));
  await expect(details).toHaveAttribute('data-height', 'expanded');
  await drag(page, await onTitle(details), by(await onTitle(details), 300));
  await expect(details).toHaveAttribute('data-height', 'folded');
  await expect(page.getByRole('toolbar', { name: 'Actions of Client' })).toBeVisible();
  // Back folds the sheet from full, as from expanded, and the button expands it to expanded.
  await drag(page, await onTitle(details), by(await onTitle(details), -300));
  await drag(page, await onTitle(details), by(await onTitle(details), -340));
  await expect(details).toHaveAttribute('data-height', 'full');
  await page.goBack();
  await expect(details).toHaveAttribute('data-height', 'folded');
  await expect(page).toHaveURL(new RegExp(`/views/${LAYERED}$`));
  await show.tap();
  await expect(details).toHaveAttribute('data-height', 'expanded');
  await detailsRead(details);
  await hide.tap();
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

test('keeps a text that is typed while the relations cannot be read again, and applies it after (#596)', async ({
  page,
}) => {
  const details = page.getByRole('complementary', { name: 'Details' });
  await details.getByRole('button', { name: 'Show the details' }).tap();
  await detailsRead(details);
  const field = details.getByRole('textbox', { name: 'Documentation' });
  await field.fill('Half a text');
  // Only what is in sight is read, and read again (#307).
  await details.getByRole('heading', { name: 'Model Relations' }).scrollIntoViewIfNeeded();
  await detailsRead(details);
  const place = await boxOf(field);
  const goesOn = async () => {
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Half a text');
    expect(await boxOf(field)).toEqual(place);
  };

  const answerAgain = await stopAnswering(page, '**/api/models/*/concepts/*/relations');
  await returnAfterAMinute(page);
  await expect(notReadAgain(details)).toBeVisible();
  await goesOn();
  await expect(field).not.toBeEditable();

  await answerAgain();
  // The button of the note (#634) leaves the focus in the field, and the sheet where it is. The tap goes
  // to its place, as Playwright's own first scrolls what lies in the room that is kept for the note.
  await tap(page, await middleOf(details.getByRole('button', { name: 'Read Again' })));
  await expect(notReadAgain(details)).toHaveCount(0);
  await goesOn();
  await expect(field).toBeEditable();

  const sent = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/operations'),
  );
  await details.getByRole('button', { name: 'Style', exact: true }).tap();
  expect((await sent).postDataJSON()).toMatchObject({
    operation: { type: 'setDocumentation', documentation: 'Half a text' },
  });
  // Stored, before the copy is exported.
  await expect(page.getByRole('button', { name: 'Undo Change Documentation' })).toBeEnabled();
});

test('changes nothing while the concept cannot be read after an edit, hides no focus, and applies what was left with the answer (#596)', async ({
  page,
}) => {
  const details = page.getByRole('complementary', { name: 'Details' });
  await details.getByRole('button', { name: 'Show the details' }).tap();
  await detailsRead(details);
  // The relations and the views are there to go through below.
  await partsRead(details);
  const field = details.getByRole('textbox', { name: 'Documentation' });
  const stored = await field.inputValue();

  const answerAgain = await stopAnswering(page, '**/api/models/*/concepts/**');
  const answered = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().endsWith('/operations'),
  );
  await field.press('ControlOrMeta+End');
  await field.pressSequentially(' One.');
  await field.press('ControlOrMeta+Enter');
  expect((await answered).status()).toBe(200);
  const note = notReadAgain(details);
  await expect(note).toBeVisible();
  // What was read before the edit, as the note says; the edit is stored, and can be undone.
  await expect(field).toHaveValue(stored);
  await expect(field).not.toBeEditable();
  await expect(details.getByRole('combobox', { name: 'Specialization' })).toBeDisabled();
  await expect(details.getByRole('button', { name: 'New', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Undo Change Documentation' })).toBeEnabled();

  // Through the whole sheet by the keyboard: the note lies over the lower edge of what scrolls.
  await details.getByRole('textbox', { name: 'Name' }).focus();
  const focused = details.locator(':focus');
  let controls = 0;
  // The button of the note comes last (#634).
  const again = details.getByRole('button', { name: 'Read Again' });
  while (controls < 100 && !(await again.evaluate((each) => each === document.activeElement))) {
    controls += 1;
    const control = await boxOf(focused);
    // A field that is taller than its room shows its upper part.
    expect(control.y + Math.min(control.height, 24)).toBeLessThanOrEqual((await boxOf(note)).y);
    await page.keyboard.press('Tab');
  }
  expect(controls).toBeGreaterThan(5);

  await answerAgain();
  await page.keyboard.press('Enter');
  await expect(note).toHaveCount(0);
  // The focus is at the place of the note, and on no control that another Enter would press.
  await expect(details.getByRole('group', { name: 'This has been read again.' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+Tab');
  await expect(focused).toHaveCount(1);
  await expect(field).toHaveValue(`${stored} One.`);
  await expect(field).toBeEditable();

  // A text whose field is left while the sheet waits applies with the answer, by itself.
  await field.press('ControlOrMeta+End');
  await field.pressSequentially(' Two.');
  const answerOnceMore = await stopAnswering(page, '**/api/models/*/concepts/**');
  await returnAfterAMinute(page);
  await expect(note).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(field).not.toBeFocused();
  await expect(field).toHaveValue(`${stored} One. Two.`);
  const applied = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().endsWith('/operations'),
  );
  await answerOnceMore();
  await returnAfterAMinute(page);
  const { status, request } = await applied.then((response) => ({
    status: response.status(),
    request: response.request().postDataJSON() as unknown,
  }));
  expect(status).toBe(200);
  expect(request).toMatchObject({
    operation: { type: 'setDocumentation', documentation: `${stored} One. Two.` },
  });
  await expect(note).toHaveCount(0);
  await expect(field).toHaveValue(`${stored} One. Two.`);
});
