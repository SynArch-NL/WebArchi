// The visual check of docs/testing.md: the screens in light and dark theme, and the library on a
// phone, as screenshots attached to the report. They are evidence to look at, not golden images:
// nothing is compared with an earlier screenshot.

import { expect, test, type Page } from '@playwright/test';

import { figure, openWorkbench, selectClient, treeRow } from '../support.ts';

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
