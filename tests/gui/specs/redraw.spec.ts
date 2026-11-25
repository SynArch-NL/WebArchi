// The redraw after a read (performance plan D1, #210), on a copy of Archisurance in its Layered View
// of the classic shell: after a drag of Client, the read that follows its edit draws again only
// what changed. Every object keeps the node it had before the drag, Client's too, and so do most
// connections. A second drag, from the scene that the first read kept, does the same. The copy is
// deleted again.

import { expect, test, type Locator, type Page } from '@playwright/test';

import {
  boxOf,
  deleteModel,
  dragTo,
  figure,
  importArchisurance,
  openModel,
  treeRow,
} from '../support.ts';

const LAYERED = '4056';

/** The nodes of the view's objects and connections, by their IDs, kept in the page. */
async function keepNodes(page: Page): Promise<void> {
  await page.evaluate((viewId) => {
    const layers = document.querySelectorAll(`[data-view="${viewId}"] > svg > g > g`);
    const byId = (layer: Element | undefined) =>
      new Map(
        [...(layer?.querySelectorAll(':scope > [data-id]') ?? [])].map((node) => [
          node.getAttribute('data-id') ?? '',
          node,
        ]),
      );
    (window as unknown as { kept: unknown }).kept = {
      objects: byId(layers[0]),
      connections: byId(layers[1]),
    };
  }, LAYERED);
}

/** Of the kept nodes, the IDs whose node is no longer the same node in the page. */
async function replaced(page: Page): Promise<{ objects: string[]; connections: string[] }> {
  return page.evaluate(() => {
    const { objects, connections } = (
      window as unknown as {
        kept: { objects: Map<string, Element>; connections: Map<string, Element> };
      }
    ).kept;
    const gone = (nodes: Map<string, Element>) =>
      [...nodes].filter(([, node]) => !node.isConnected).map(([id]) => id);
    return { objects: gone(objects), connections: gone(connections) };
  });
}

/**
 * Drags a figure by `dx` and waits until the read of the view after its edit is answered and its
 * scene is built and drawn: the scene's timing (`webarchi:scene`) starts after the answer's.
 */
async function dragAndRead(page: Page, figureOf: Locator, dx: number): Promise<void> {
  const reading = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname.endsWith(`/views/${LAYERED}`) &&
      response.ok(),
  );
  const box = await boxOf(figureOf);
  await dragTo(page, figureOf, { x: box.x + box.width / 2 + dx, y: box.y + box.height / 2 });
  await reading;
  // A scene built after the view's answer arrived in the page, as its resource timing says.
  await expect
    .poll(() =>
      page.evaluate((viewId) => {
        const answer = performance
          .getEntriesByType('resource')
          .filter((entry) => new URL(entry.name).pathname.endsWith(`/views/${viewId}`))
          .at(-1) as PerformanceResourceTiming | undefined;
        const scene = performance.getEntriesByName('webarchi:scene').at(-1);
        return answer !== undefined && scene !== undefined && scene.startTime >= answer.responseEnd;
      }, LAYERED),
    )
    .toBe(true);
  // The engine draws the scene as it is handed over, in the frames after its build.
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
}

test('keeps the nodes of what a move did not change, after the read that follows it', async ({
  page,
  request,
}) => {
  const modelId = await importArchisurance(request);
  try {
    await openModel(page, modelId);
    await treeRow(page, 'Layered View', 3).dblclick();
    const client = figure(page, LAYERED, 'Client');
    await expect(client).toBeVisible();
    await keepNodes(page);

    // A drag of Client, the read of the view after its edit, and its scene shown; then a second
    // drag, from the scene that the first read kept, and its read.
    for (const dx of [48, -48]) {
      await dragAndRead(page, client, dx);
      const { objects, connections } = await replaced(page);
      // Every object keeps its node, Client's too, which is only moved.
      expect(objects).toEqual([]);
      // The connections that are not Client's keep theirs; Client's may be drawn again, and so may
      // a line whose jumps the move changed.
      const total = await page.evaluate(
        (viewId) =>
          document.querySelectorAll(
            `[data-view="${viewId}"] > svg > g > g:nth-child(2) > [data-id]`,
          ).length,
        LAYERED,
      );
      expect(connections.length).toBeLessThan(total / 2);
    }
  } finally {
    await deleteModel(request, modelId);
  }
});
