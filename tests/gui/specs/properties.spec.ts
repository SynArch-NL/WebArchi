// The properties panel: Archi's title and tabs, the analysis, showing an item in the tree, and a text
// that is typed while the panel cannot be read again.

import { expect, test } from '../test.ts';

import {
  notReadAgain,
  openWorkbench,
  propertiesTab,
  returnAfterAMinute,
  selectClient,
  stopAnswering,
  treeRow,
} from '../support.ts';

test.beforeEach(async ({ page }) => {
  await openWorkbench(page);
});

test('shows the model with its purpose, and keeps the chosen tab', async ({ page }) => {
  await expect(page.getByRole('heading', { level: 2, name: 'Archisurance' })).toBeVisible();
  await expect(page.getByLabel('Purpose:')).toHaveValue(
    'An example of a fictional Insurance company.',
  );
  await propertiesTab(page, 'Properties').click();
  await treeRow(page, 'Layered View', 3).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Layered View' })).toBeVisible();
  await expect(propertiesTab(page, 'Properties')).toHaveAttribute('aria-selected', 'true');
  await propertiesTab(page, 'Main').click();
  // The viewpoint is a list since iteration 10: its value is the viewpoint's ID.
  await expect(page.getByLabel('Viewpoint:')).toHaveValue('layered');
});

test('shows the analysis of a concept, and a relation in the tree on a double click', async ({
  page,
}) => {
  await selectClient(page);
  await propertiesTab(page, 'Analysis').click();
  const relations = page.getByRole('list', { name: 'Model Relations:' });
  const relation = relations.getByRole('button', {
    name: 'Assignment relation (Client - Insurant)',
  });
  await expect(relation).toBeVisible();
  await expect(page.getByRole('list', { name: 'Used in Views:' })).toContainText('Layered View');
  await relation.dblclick();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Assignment relation (Client - Insurant)' }),
  ).toBeVisible();
  await expect(
    page.locator('[role="treeitem"][aria-selected="true"]', {
      hasText: 'Assignment relation (Client - Insurant)',
    }),
  ).toBeVisible();
});

test('keeps a text that is typed, with its caret, and changes nothing while the concept cannot be read again (#596)', async ({
  page,
}) => {
  await selectClient(page);
  const field = page.getByRole('textbox', { name: 'Documentation:' });
  const stored = await field.inputValue();
  await field.fill('Half a text');
  await field.evaluate((element: HTMLTextAreaElement) => {
    element.setSelectionRange(4, 4);
  });
  const goesOn = async () => {
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Half a text');
    expect(await field.evaluate((element: HTMLTextAreaElement) => element.selectionStart)).toBe(4);
  };

  const answerAgain = await stopAnswering(page, '**/api/models/*/concepts/**');
  await returnAfterAMinute(page);
  await expect(notReadAgain(page)).toBeVisible();
  await goesOn();
  await expect(field).not.toBeEditable();
  await expect(page.getByRole('combobox', { name: 'Specialization:' })).toBeDisabled();
  await page.keyboard.type('more');
  await goesOn();
  await expect(page.getByRole('button', { name: /^Undo/ })).toBeDisabled();

  await answerAgain();
  // The button of the note (#634) leaves the focus in the field.
  await page.getByRole('button', { name: 'Read Again' }).click();
  await expect(notReadAgain(page)).toHaveCount(0);
  await goesOn();
  await expect(field).toBeEditable();
  // As it was, so that leaving the field changes nothing in the demo model.
  await field.fill(stored);
});
