// The touch shell (ADR-0020, issue #170), in the projects of a phone, a tablet, and a PC with
// touch: a model and a view opened from the picker, the view moved by a finger and pinched by two,
// an element selected by a tap and read in the details sheet; a browser that remembers no shell
// starting in it, named Modern UI (#179); a pinch on a view of 110 objects or more, shown by a
// transform of the drawing until the fingers rest and lift, with the drawing beyond the screen
// (#267, #271, #276); and, on the PC, the view moved by the space bar and a scroll of the mouse
// (#686), and the switch between the shells that keeps the view, its selection, and the command stack
// of the open model.

import { expect, test, type Page } from '../test.ts';

import { MUTATION_HEADERS } from '../auth.ts';
import { generatedModel, VIEW_OF_500 } from '../measure/view-of-500.ts';
import { movesTheViewByTheMouse } from '../move-view.ts';
import {
  boxOf,
  DEMO_MODEL,
  deleteModel,
  detailsRead,
  figure,
  importArchisurance,
  openWorkbench,
  partsRead,
  treeRow,
  viewCanvas,
  viewRoot,
} from '../support.ts';
import { touch } from '../touch.ts';

const LAYERED = '4056';

/** The viewport of the open view, from the transform of its root (d3-zoom's form). */
async function viewportOf(page: Page) {
  const value = (await viewRoot(page, LAYERED).getAttribute('transform')) ?? '';
  const match = /translate\(([^,]+),([^)]+)\) scale\(([^)]+)\)/.exec(value);
  return match === null
    ? { x: 0, y: 0, k: 1 }
    : { x: Number(match[1]), y: Number(match[2]), k: Number(match[3]) };
}

test.describe('in the touch shell', () => {
  test.beforeEach(async ({ page }) => {
    // The browser remembers the touch shell, as after a switch.
    await page.addInitScript(() => {
      window.localStorage.setItem('webarchi.shell', 'touch');
    });
  });

  test('opens a view from the picker, moves and pinches it, and reads a tapped element', async ({
    page,
  }, testInfo) => {
    await page.goto(`/#/models/${DEMO_MODEL}`);
    const picker = page.getByRole('dialog', { name: 'Views' });
    await expect(picker).toBeVisible();
    await picker.getByRole('button', { name: 'Layered View', exact: true }).tap();
    const client = figure(page, LAYERED, 'Client');
    await expect(client).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Archisurance, Layered View: Choose a View' }),
    ).toBeVisible();

    // A finger on the background moves the view; it selects nothing.
    const box = await boxOf(viewCanvas(page, LAYERED));
    const before = await viewportOf(page);
    const start = { x: box.x + box.width * 0.5, y: box.y + 16 };
    await touch(page, [{ from: start, to: { x: start.x - 60, y: start.y + 40 } }]);
    await expect.poll(async () => (await viewportOf(page)).x).toBeCloseTo(before.x - 60, 0);
    const moved = await viewportOf(page);
    expect(moved.y).toBeCloseTo(before.y + 40, 0);
    expect(moved.k).toBeCloseTo(before.k, 5);

    // Two fingers spread to twice their distance: twice the scale.
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await touch(page, [
      { from: { x: centre.x - 40, y: centre.y }, to: { x: centre.x - 80, y: centre.y } },
      { from: { x: centre.x + 40, y: centre.y }, to: { x: centre.x + 80, y: centre.y } },
    ]);
    await expect.poll(async () => (await viewportOf(page)).k).toBeCloseTo(moved.k * 2, 2);

    // `⤢` fits the view again, so that the element is on the screen to tap.
    await page.getByRole('button', { name: 'Fit' }).tap();
    await expect.poll(async () => (await viewportOf(page)).k).toBeCloseTo(before.k, 2);
    const partsAsked: string[] = [];
    page.on('request', (each) => {
      partsAsked.push(...(/\/concepts\/[^/]+\/(?:relations|views)$/.exec(each.url()) ?? []));
    });
    await client.tap();
    const sheet = page.getByRole('complementary', { name: 'Details' });
    await expect(sheet.getByRole('heading', { level: 2 })).toHaveText('Client (Business Actor)');
    const actions = page.getByRole('toolbar', { name: 'Actions of Client' });
    await expect(actions).toBeVisible();
    // The relations and the views of Client are read once the open sheet shows them (#307).
    expect(partsAsked).toEqual([]);
    await sheet.getByRole('button', { name: 'Show the details' }).tap();
    await expect(sheet.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Client');
    await partsRead(sheet);
    expect(new Set(partsAsked).size).toBe(2);
    await expect(sheet.getByRole('button', { name: 'Layered View' })).toBeVisible();
    // Below 1024 px the expanded sheet covers the bottom, and the action bar and `⤢` give way to
    // it until it folds (#186); from 1024 px the sheet is a panel, left of which the bar keeps.
    if (testInfo.project.name === 'touch-pc') {
      await expect(actions).toBeVisible();
      const panel = await boxOf(sheet);
      const bar = await boxOf(actions);
      expect(bar.x + bar.width).toBeLessThanOrEqual(panel.x);
    } else {
      await expect(actions).toBeHidden();
      await expect(page.getByRole('button', { name: 'Fit' })).toBeHidden();
      await detailsRead(sheet);
      await sheet.getByRole('button', { name: 'Hide the details' }).tap();
      await expect(actions).toBeVisible();
    }
  });

  test('moves the view by the space bar after a click, and by a scroll, and zooms it with Ctrl (#686)', async ({
    page,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'touch-pc', 'The PC has a mouse.');
    const modelId = await importArchisurance(request);
    try {
      await page.goto(`/#/models/${encodeURIComponent(modelId)}/views/${LAYERED}`);
      const bar = page.getByRole('toolbar', { name: 'Actions of Client' });
      await movesTheViewByTheMouse(page, request, {
        modelId,
        viewId: LAYERED,
        selected: bar,
        bar,
      });
    } finally {
      await deleteModel(request, modelId);
    }
  });
});

test.describe('a pinch on a view of 110 objects or more (#267, #271)', () => {
  let modelId = '';

  test.afterEach(async ({ request }) => {
    if (modelId !== '') {
      await deleteModel(request, modelId);
      modelId = '';
    }
  });

  test('shows the view by a transform of the drawing until the fingers rest and lift', async ({
    page,
    request,
  }) => {
    // A generated view of 125 objects, five groups of 24 business processes, above the engine's
    // PINCH_TRANSFORM_FROM of 110 (`measure/view-of-500.ts`).
    const response = await request.post('/api/models/import?fileName=pinch-125-objects.archimate', {
      headers: { ...MUTATION_HEADERS, 'content-type': 'application/octet-stream' },
      data: Buffer.from(generatedModel(5), 'utf8'),
      timeout: 60_000,
    });
    expect(response.ok(), await response.text()).toBe(true);
    modelId = ((await response.json()) as { id: string }).id;
    await page.addInitScript(() => {
      window.localStorage.setItem('webarchi.shell', 'touch');
    });
    await page.goto(`/#/models/${encodeURIComponent(modelId)}/views/${VIEW_OF_500}`);
    const objects = viewCanvas(page, VIEW_OF_500).locator(':scope > g > g:first-child > g');
    await expect.poll(() => objects.count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(125);
    const host = page.locator(`[data-view="${VIEW_OF_500}"]`);
    const stage = host.locator(':scope > div');
    const root = viewRoot(page, VIEW_OF_500);
    const before = (await root.getAttribute('transform')) ?? '';
    // Every transform that the engine's element takes, as the browser applies it.
    await stage.evaluate((element) => {
      const shown: string[] = [];
      (window as unknown as { webarchiShown: string[] }).webarchiShown = shown;
      new MutationObserver(() => {
        shown.push((element as HTMLElement).style.transform);
      }).observe(element, { attributes: true, attributeFilter: ['style'] });
    });
    const style = (locator: typeof stage, name: 'transform' | 'willChange' | 'overflow') =>
      locator.evaluate((element, key) => (element as HTMLElement).style[key], name);
    const canvas = viewCanvas(page, VIEW_OF_500);
    const box = await boxOf(viewCanvas(page, VIEW_OF_500));
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const fingers = (half: number) => [
      { id: 1, x: centre.x - half, y: centre.y },
      { id: 2, x: centre.x + half, y: centre.y },
    ];
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(40) });
    for (const half of [50, 60, 70, 80]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(half) });
    }
    // Twice the fingers' distance: the element showed the view scaled twice, as a layer within the
    // host, while the drawing kept its own view.
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as { webarchiShown: string[] }).webarchiShown),
      )
      .toContainEqual(expect.stringMatching(/scale\(2\)$/));
    // The fingers rest: the view is set, and the layer stays while they are down.
    await expect.poll(() => root.getAttribute('transform')).not.toBe(before);
    await expect.poll(() => style(stage, 'transform')).toBe('');
    expect(await style(stage, 'willChange')).toBe('transform');
    expect(await style(host, 'overflow')).toBe('hidden');
    // The SVG element reaches half the host beyond it on each side, with a viewBox that keeps the
    // drawing in place, for a pinch that zooms out (#276).
    const drawn = await canvas.evaluate((element) => {
      const svg = element as SVGSVGElement;
      return {
        viewBox: svg.getAttribute('viewBox'),
        own: [svg.style.left, svg.style.top, svg.style.width, svg.style.height].map((value) =>
          Number.parseFloat(value),
        ),
        host: [
          svg.parentElement?.parentElement?.clientWidth ?? 0,
          svg.parentElement?.parentElement?.clientHeight ?? 0,
        ],
      };
    });
    const [left, top, width, height] = drawn.own;
    // The viewBox starts where the element begins, and spans it.
    expect(drawn.viewBox).toBe([left, top, width, height].join(' '));
    // Half the host on each side, within a pixel of the host's size.
    expect(Math.abs((width ?? 0) - 2 * (drawn.host[0] ?? 0))).toBeLessThanOrEqual(2);
    expect(Math.abs((height ?? 0) - 2 * (drawn.host[1] ?? 0))).toBeLessThanOrEqual(2);
    // The fingers lift: the element and the host are as they were, at twice the scale.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await expect.poll(() => style(stage, 'willChange')).toBe('');
    expect(await style(host, 'overflow')).toBe('');
    expect(await canvas.getAttribute('viewBox')).toBeNull();
    const scaleOf = (transform: string) => Number(/scale\(([^)]+)\)/.exec(transform)?.[1] ?? '1');
    expect(scaleOf((await root.getAttribute('transform')) ?? '')).toBeCloseTo(
      scaleOf(before) * 2,
      2,
    );
  });
});

test('starts in Modern UI when the browser remembers no shell', async ({ page }) => {
  // A browser that remembers nothing, unlike the suite's storage state, which remembers the classic
  // shell for the classic flows.
  await page.addInitScript(() => {
    window.localStorage.removeItem('webarchi.shell');
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Models' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'More', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Signed in as Administrator' })).toHaveCount(0);
});

test('switches from the classic shell and back with the view, its selection, and Undo', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'touch-pc', 'The classic shell runs on the PC.');
  // The suite's storage state remembers the classic shell; a switch changes it.
  await openWorkbench(page);
  await treeRow(page, 'Layered View', 3).dblclick();
  const client = figure(page, LAYERED, 'Client');
  await expect(client).toBeVisible();
  const before = await client.getAttribute('transform');
  // An edit in the classic shell: Client moved by the mouse, and selected.
  const box = await boxOf(client);
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + 36, { steps: 6 });
  await page.mouse.up();
  const undo = page.getByRole('button', { name: 'Undo Move/Resize' });
  await expect(undo).toBeVisible();
  const moved = await client.getAttribute('transform');
  expect(moved).not.toBe(before);
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();

  // To the touch shell: the same view, with Client selected and where it was moved.
  await page.getByRole('button', { name: 'Signed in as Administrator' }).click();
  await page.getByRole('menuitem', { name: 'Modern UI' }).click();
  const sheet = page.getByRole('complementary', { name: 'Details' });
  await expect(sheet.getByRole('heading', { level: 2 })).toHaveText('Client (Business Actor)');
  await expect(client).toHaveAttribute('transform', moved ?? '');
  expect(new URL(page.url()).hash).toBe(`#/models/${DEMO_MODEL}/views/${LAYERED}`);

  // And back: the same view and selection, and Undo of the classic shell's move.
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Classic Interface' }).click();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();
  await expect(page.locator('.dv-default-tab', { hasText: 'Layered View' })).toBeVisible();
  await expect(undo).toBeVisible();
  await undo.click();
  await expect(client).toHaveAttribute('transform', before ?? '');
});
