// What the GUI tests share: opening the demo model's workbench, finding the rows of its tree, and
// a copy of Archisurance for the tests that edit, which never edit the demo model.

import { readFileSync } from 'node:fs';

import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { loadArchimateFile } from '@webarchi/archimate-io';

import { MUTATION_HEADERS } from './auth.ts';

export { MUTATION_HEADERS } from './auth.ts';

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

/** The box of an element on the page, as `Locator.boundingBox` answers it when the element is shown. */
export type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;

/**
 * The box of an element, measured again until there is one. After an edit the view is read again
 * and its nodes are replaced, so a node that Playwright found a moment ago can be detached when it
 * is measured, and `boundingBox()` then answers `null`: the flows of connections and resizing failed
 * so in CI on 2026-11-05, with the node found as visible just before.
 */
export async function boxOf(locator: Locator): Promise<Box> {
  // First as long as Playwright waits for an element to be shown (the test's timeout), as a plain
  // boundingBox() waited for it to be attached; then the redraw, within the expect timeout.
  await locator.waitFor({ state: 'visible' });
  const found: { box?: Box } = {};
  await expect
    .poll(
      async () => {
        const box = await locator.boundingBox();
        if (box !== null) {
          found.box = box;
        }
        return box !== null;
      },
      { message: `${locator.toString()} has no box` },
    )
    .toBe(true);
  if (found.box === undefined) {
    throw new Error(`${locator.toString()} has no box`);
  }
  return found.box;
}

/** The middle of an element on the page, measured with `boxOf`. */
export async function middleOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await boxOf(locator);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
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

/**
 * Closes open folders. The tree is virtualised: a long open folder pushes the rows below it out of
 * the rendered rows, so a test closes it before it looks for a row further down.
 */
export async function closeFolders(page: Page, ...path: readonly (readonly [string, number])[]) {
  for (const [text, level] of path) {
    const row = treeRow(page, text, level);
    if ((await row.getAttribute('aria-expanded')) === 'true') {
      await row.dblclick();
    }
    await expect(row).toHaveAttribute('aria-expanded', 'false');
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

export const ARCHISURANCE = new URL(
  '../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);

/** Imports a copy of Archisurance for a test that edits; the test deletes it afterwards. */
export async function importArchisurance(request: APIRequestContext): Promise<string> {
  const response = await request.post('/api/models/import?fileName=Archisurance.archimate', {
    headers: {
      'content-type': 'application/octet-stream',
      accept: 'application/json',
      ...MUTATION_HEADERS,
    },
    data: readFileSync(ARCHISURANCE),
    timeout: 60_000,
  });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/**
 * What Archi finds wrong in a .archimate file, as the app-api's import checks it before it stores
 * (`loadArchimateFile`): a file it cannot read, or the problems of Archi's model checker. Nothing for
 * a file that Archi opens and would save.
 */
export function archiProblemsOf(bytes: Uint8Array): readonly string[] {
  try {
    return loadArchimateFile(bytes).modelCheck.map((issue) => `${issue.code}: ${issue.message}`);
  } catch (error: unknown) {
    return [error instanceof Error ? error.message : String(error)];
  }
}

/**
 * The projects whose flows also take their export back into HealthyData, by an import that is
 * deleted again: the classic shell's, and the touch shell's on a phone. The touch flows on a tablet
 * and a PC make the same edits again, and their exports are checked in the test alone (#232).
 */
const ROUND_TRIP = /^(desktop|touch-phone)(-alone)?$/;

/**
 * Exports an edited model and checks the export as the app-api's import would before it stores,
 * with Archi's model checker, in the test (#232). In the projects of `ROUND_TRIP` the export is also
 * imported once more and deleted again, so that every flow's export goes back into HealthyData,
 * shapes and all, once in a run.
 */
export async function exportPassesTheChecker(
  request: APIRequestContext,
  modelId: string,
): Promise<void> {
  const exported = await request.get(`/api/models/${modelId}/export`);
  expect(exported.status()).toBe(200);
  const bytes = await exported.body();
  expect(archiProblemsOf(new Uint8Array(bytes))).toEqual([]);
  if (!ROUND_TRIP.test(test.info().project.name)) {
    return;
  }
  const imported = await request.post('/api/models/import?fileName=Edited.archimate', {
    headers: {
      'content-type': 'application/octet-stream',
      accept: 'application/json',
      ...MUTATION_HEADERS,
    },
    data: bytes,
    timeout: 60_000,
  });
  expect(imported.status()).toBe(201);
  await deleteModel(request, ((await imported.json()) as { id: string }).id);
}

/**
 * The IDs of the models named so: what a test compares before and after an import that must store
 * nothing, as the other workers' imports change the whole list meanwhile (#232).
 */
export async function modelIdsNamed(request: APIRequestContext, name: string): Promise<string[]> {
  const answer = await request.get('/api/models');
  expect(answer.status()).toBe(200);
  const { items } = (await answer.json()) as { items: { id: string; name: string }[] };
  return items
    .filter((item) => item.name === name)
    .map((item) => item.id)
    .sort();
}

/** Deletes a model that a test stored. */
export async function deleteModel(request: APIRequestContext, modelId: string): Promise<void> {
  const response = await request.delete(`/api/models/${encodeURIComponent(modelId)}`, {
    headers: MUTATION_HEADERS,
    timeout: 60_000,
  });
  expect([204, 404]).toContain(response.status());
}

/** Opens the workbench of a copy of Archisurance, with its Views folder open. */
export async function openModel(page: Page, modelId: string): Promise<void> {
  await page.goto(`/#/models/${encodeURIComponent(modelId)}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Archisurance' })).toBeVisible();
  await expect(treeRow(page, 'Views', 2)).toHaveAttribute('aria-expanded', 'true');
}

/** Handle Claim of Archisurance, the business process that holds Register, Accept, Valuate, and Pay. */
export const HANDLE_CLAIM = '556';

/** A free place in Handle Claim's object of a view, left of its label and above its processes. */
export async function insideHandleClaim(
  page: Page,
  viewId: string,
): Promise<{ x: number; y: number }> {
  const box = await boxOf(figure(page, viewId, 'Handle Claim'));
  return { x: box.x + 30, y: box.y + 10 };
}

/** The types of the stored relationships from Handle Claim to a concept of a copy of Archisurance. */
export async function fromHandleClaim(
  request: APIRequestContext,
  modelId: string,
  conceptId: string,
): Promise<string[]> {
  const response = await request.get(`/api/models/${modelId}/concepts/${conceptId}/relations`);
  expect(response.ok()).toBe(true);
  const { items } = (await response.json()) as {
    items: { relationship: { type: string }; source: { id: string } }[];
  };
  return items
    .filter((item) => item.source.id === HANDLE_CLAIM)
    .map((item) => item.relationship.type);
}

/** Drags a figure by its middle to a point, in steps. */
export async function dragTo(
  page: Page,
  locator: Locator,
  to: { x: number; y: number },
): Promise<void> {
  const from = await middleOf(locator);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}
