// The properties panel: Archi's title and tabs, the analysis, and showing an item in the tree.

import { expect, test } from '@playwright/test';

import { openWorkbench, propertiesTab, selectClient, treeRow } from '../support.ts';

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
