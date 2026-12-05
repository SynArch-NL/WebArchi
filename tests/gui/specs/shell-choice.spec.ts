// The first shell of a browser (touch-shell-plan §2.8, decisions 15 and 16; issue #179), on the
// desktop with a mouse and no touch: a browser that remembers no shell starts in Modern UI,
// whatever its pointer, and a switch to the classic interface is remembered after a reload.

import { expect, test } from '@playwright/test';

test('starts in Modern UI with a mouse, and remembers a switch to the classic interface', async ({
  page,
}) => {
  // A browser that remembers nothing, unlike the suite's storage state, which remembers the classic
  // shell for the classic flows; once, so that the switch below is remembered across the reload.
  await page.addInitScript(() => {
    if (window.sessionStorage.getItem('cleared') === null) {
      window.sessionStorage.setItem('cleared', 'yes');
      window.localStorage.removeItem('webarchi.shell');
    }
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Models' })).toBeVisible();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Classic Interface' }).click();
  await expect(page.getByRole('button', { name: 'Signed in as Administrator' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Signed in as Administrator' })).toBeVisible();
  // The classic user menu offers Modern UI by its name.
  await page.getByRole('button', { name: 'Signed in as Administrator' }).click();
  await expect(page.getByRole('menuitem', { name: 'Modern UI' })).toBeVisible();
});
