// What the GUI tests share: opening the demo model's workbench and finding the rows of its tree.

import { expect, type Locator, type Page } from '@playwright/test';

export const DEMO_MODEL = 'demo-archisurance';

/** A row of the model tree, by its text and, where names repeat, its level. */
export function treeRow(page: Page, text: string, level?: number): Locator {
  const levelPart = level === undefined ? '' : `[aria-level="${String(level)}"]`;
  return page.locator(`[role="treeitem"]${levelPart}[aria-label="${text}"]`).first();
}

/** A tab of the properties panel (the dock has tabs with the same names). */
export function propertiesTab(page: Page, name: string): Locator {
  return page
    .locator('[role="tablist"][aria-orientation="vertical"]')
    .getByRole('tab', { name, exact: true });
}

/** The group that an open view draws in, which pans and zooms. */
export function viewRoot(page: Page, viewId: string): Locator {
  return viewCanvas(page, viewId).locator('xpath=./*[local-name()="g"]');
}

export async function openWorkbench(page: Page): Promise<void> {
  await page.goto(`/#/models/${DEMO_MODEL}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Archisurance' })).toBeVisible();
  // The model opens with its Views folder open, as in Archi.
  await expect(treeRow(page, 'Views', 2)).toHaveAttribute('aria-expanded', 'true');
}

/** Opens the folders of a path in the tree with a double click each. */
export async function openFolders(page: Page, ...path: readonly (readonly [string, number])[]) {
  for (const [text, level] of path) {
    const row = treeRow(page, text, level);
    if ((await row.getAttribute('aria-expanded')) !== 'true') {
      await row.dblclick();
    }
    await expect(row).toHaveAttribute('aria-expanded', 'true');
  }
}

/** Selects Client, a business actor of the demo model, in the tree. */
export async function selectClient(page: Page): Promise<void> {
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  await treeRow(page, 'Client', 4).click();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();
}

/** The SVG of an open view. */
export function viewCanvas(page: Page, viewId: string): Locator {
  return page.locator(`[data-view="${viewId}"] > svg`);
}

/** A figure of an open view, by its text. */
export function figure(page: Page, viewId: string, text: string): Locator {
  return viewCanvas(page, viewId)
    .locator(':scope > g > g:first-child > g')
    .filter({ hasText: new RegExp(`^${text}$`) })
    .first();
}
