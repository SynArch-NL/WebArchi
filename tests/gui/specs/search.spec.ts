// The search of the model tree: text, filter options, regular expressions, and closing it.

import { expect, test } from '@playwright/test';

import { openWorkbench, treeRow } from '../support.ts';

test.beforeEach(async ({ page }) => {
  await openWorkbench(page);
  await page.getByRole('button', { name: 'Search' }).click();
});

test('filters on the name, with the matches in bold under their open folders', async ({ page }) => {
  await page.getByRole('searchbox', { name: 'Filter the model tree' }).fill('customer');
  const matches = page.locator('[role="treeitem"]:visible span[class*="match"]');
  await expect(matches.first()).toBeVisible();
  await expect(matches).toContainText(['Customer', 'Customer Relations']);
  await expect(treeRow(page, 'Actors', 3)).toHaveAttribute('aria-expanded', 'true');
  // The tree shows only matches and the folders above them.
  await expect(page.locator('[role="treeitem"]:visible[aria-label="Strategy"]')).toHaveCount(0);
});

test('filters on concept types from the menus of the layers', async ({ page }) => {
  await page.getByRole('button', { name: 'Filter options' }).click();
  const options = page.getByRole('group', { name: 'Filter options' });
  await options.locator('summary', { hasText: /^Business$/ }).click();
  await options.getByRole('checkbox', { name: 'Business Actor' }).check();
  await page.keyboard.press('Escape');
  await expect(page.locator('[role="treeitem"]:visible[aria-label="Client"]')).toBeVisible();
  await expect(page.locator('[role="treeitem"]:visible[aria-label="Customer"]')).toHaveCount(0);
});

test('matches a regular expression, and says why an invalid one is refused', async ({ page }) => {
  await page.getByRole('button', { name: 'Filter options' }).click();
  await page
    .getByRole('group', { name: 'Filter options' })
    .getByRole('checkbox', { name: 'Match Regular Expression' })
    .check();
  await page.keyboard.press('Escape');
  const field = page.getByRole('searchbox', { name: 'Filter the model tree' });
  await field.fill('^cust.*er$');
  await field.press('Enter');
  await expect(page.locator('[role="treeitem"]:visible span[class*="match"]')).toHaveText([
    'Customer',
    'Customer',
  ]);
  await field.fill('(cust');
  await field.press('Enter');
  await expect(page.getByText(/^The search failed: Invalid regular expression/)).toBeVisible();
});

test('shows the item chosen while filtering in the whole tree when the search closes', async ({
  page,
}) => {
  await page.getByRole('searchbox', { name: 'Filter the model tree' }).fill('Customer File');
  await page.locator('[role="treeitem"]:visible[aria-label="Customer File"]').click();
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await expect(treeRow(page, 'Customer File', 4)).toHaveAttribute('aria-selected', 'true');
  await expect(treeRow(page, 'Information', 3)).toHaveAttribute('aria-expanded', 'true');
});
