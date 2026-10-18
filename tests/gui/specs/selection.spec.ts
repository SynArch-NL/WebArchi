// Several items selected in the model tree, and its context menu (iteration 10, workset 4): Ctrl
// and Shift as in Archi's tree, the properties of several objects, and Open View and Properties
// from the menu and their keys. Only reads the demo model.

import { expect, test } from '@playwright/test';

import { openFolders, openWorkbench, treeRow } from '../support.ts';

test.beforeEach(async ({ page }) => {
  await openWorkbench(page);
});

test('selects several concepts with Ctrl and Shift, and shows them as a multiple selection', async ({
  page,
}) => {
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  await treeRow(page, 'Client', 4).click();
  await treeRow(page, 'Customer', 4).click({ modifiers: ['Control'] });
  await expect(treeRow(page, 'Client', 4)).toHaveAttribute('aria-selected', 'true');
  await expect(treeRow(page, 'Customer', 4)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { level: 2, name: '(Multiple Selection)' })).toBeVisible();
  // The values of the first.
  await expect(page.getByRole('textbox', { name: 'Name:' })).toHaveValue('Client');

  await treeRow(page, 'Board', 4).click();
  await treeRow(page, 'Client', 4).click({ modifiers: ['Shift'] });
  await expect(page.locator('[role="treeitem"][aria-selected="true"]')).toHaveCount(3);
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('[role="treeitem"][aria-selected="true"]')).toHaveCount(1);
  await expect(
    page.getByRole('heading', { level: 2, name: 'collaboration (Business Collaboration)' }),
  ).toBeVisible();
});

test('opens several views from the context menu, and the menu with Shift+F10', async ({ page }) => {
  await treeRow(page, 'Actor Cooperation view', 3).click();
  await treeRow(page, 'Application Behaviour View', 3).click({ modifiers: ['Shift'] });
  await treeRow(page, 'Application Behaviour View', 3).click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Model tree menu' });
  await expect(menu.getByRole('menuitem')).toHaveText([
    'New▸',
    'Open ViewCtrl+Shift+O',
    'CutCtrl+X',
    'PasteCtrl+V',
    'DeleteDelete',
    'DuplicateCtrl+D',
    'Rename...F2',
    'Generate View For...Ctrl+G',
    'Properties Manager',
    'Specializations Manager',
    'Validate Model',
    'Import▸',
    'Export▸',
    'Save As Template...',
    'Find/Replace...Ctrl+F',
    'PropertiesAlt+Enter',
  ]);
  await menu.getByRole('menuitem', { name: /^Open View/ }).click();
  await expect(menu).toHaveCount(0);
  const tabs = page.locator('.dv-default-tab-content');
  await expect(tabs.filter({ hasText: 'Actor Cooperation view' })).toHaveCount(1);
  await expect(tabs.filter({ hasText: 'Application Behaviour View' })).toHaveCount(1);

  await treeRow(page, 'Business', 2).click();
  await page.keyboard.press('Shift+F10');
  await expect(menu.getByRole('menuitem')).toHaveText([
    'New▸',
    'CutCtrl+X',
    'PasteCtrl+V',
    'DeleteDelete',
    'Expand',
    'Rename...F2',
    'Generate View For...Ctrl+G',
    'Properties Manager',
    'Specializations Manager',
    'Validate Model',
    'Import▸',
    'Export▸',
    'Save As Template...',
    'Find/Replace...Ctrl+F',
    'PropertiesAlt+Enter',
  ]);
  // New ▸ has the focus first; Cut and Paste are disabled for a top-level folder, so the arrow
  // goes on to Expand.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(treeRow(page, 'Actors', 3)).toHaveAttribute('aria-expanded', 'true');
  await expect(treeRow(page, 'Client', 4)).toBeVisible();
});
