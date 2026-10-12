// The visual check of docs/testing.md: the screens in light and dark theme, and the library on a
// phone, as screenshots attached to the report. They are evidence to look at, not golden images:
// nothing is compared with an earlier screenshot.

import { expect, test, type Page } from '@playwright/test';

import {
  deleteModel,
  figure,
  importArchisurance,
  openFolders,
  openModel,
  openWorkbench,
  propertiesTab,
  selectClient,
  treeRow,
} from '../support.ts';

async function workbenchWithView(page: Page) {
  await openWorkbench(page);
  await treeRow(page, 'Layered View', 3).dblclick();
  await expect(figure(page, '4056', 'Client')).toBeVisible();
  await selectClient(page);
}

async function attach(page: Page, name: string) {
  await test.info().attach(name, { body: await page.screenshot(), contentType: 'image/png' });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`in the ${colorScheme} theme`, () => {
    test.use({ colorScheme });

    test('the library and the workbench', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByRole('link', { name: 'Open Archisurance' }).first()).toBeVisible();
      await attach(page, `library-${colorScheme}`);
      await workbenchWithView(page);
      await attach(page, `workbench-${colorScheme}`);
    });

    test('the editing states', async ({ page, request }) => {
      // On a copy of Archisurance: the property added for the table is never in the demo model.
      const modelId = await importArchisurance(request);
      try {
        await openModel(page, modelId);
        await openFolders(page, ['Business', 2], ['Actors', 3]);

        // The context menu of a folder with its New submenu open.
        await treeRow(page, 'Actors', 3).click({ button: 'right' });
        await page.getByRole('menuitem', { name: /^New/ }).click();
        await expect(page.getByRole('menu', { name: 'New' })).toBeVisible();
        await attach(page, `tree-menu-${colorScheme}`);
        await page.getByRole('heading', { level: 1, name: 'Archisurance' }).click();
        await expect(page.getByRole('menu')).toHaveCount(0);

        // The question of a delete, with its impact; answered No.
        await treeRow(page, 'Client', 4).click();
        await page.keyboard.press('Delete');
        const dialog = page.getByRole('dialog', { name: 'Delete' });
        await expect(dialog).toContainText('Elements and relationships');
        await attach(page, `delete-question-${colorScheme}`);
        await dialog.getByRole('button', { name: 'No' }).click();
        await expect(dialog).toHaveCount(0);

        // The Properties tab with a property that holds a link, and the Undo it leaves.
        await propertiesTab(page, 'Properties').click();
        await page.getByRole('button', { name: 'New', exact: true }).click();
        const name = page.getByRole('combobox', { name: 'Property name' });
        await name.fill('owner');
        await name.press('Tab');
        const value = page.getByRole('combobox', { name: 'Property value' });
        await value.fill('https://example.org/owner');
        await value.press('Enter');
        await expect(page.getByRole('button', { name: 'Undo Set Property Value' })).toBeEnabled();
        await attach(page, `properties-table-${colorScheme}`);
      } finally {
        await deleteModel(request, modelId);
      }
    });
  });
}

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the library has no horizontal scrolling', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Open Archisurance' }).first()).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await attach(page, 'library-phone');
  });
});
