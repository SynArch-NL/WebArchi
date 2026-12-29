// @vitest-environment happy-dom

// The style, arrangement, and clipboard of the touch shell (#175): the menus' entries, the Style tab
// of the details sheet, Copy Style and Paste Style, Order and Align, Copy and Paste, and the grid's
// settings, on the Layered View of Archisurance.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { CopySnapshot, OperationRequest, OperationResult } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { clearCopy, heldCopy, holdCopy } from '../src/views/clipboard.ts';
import { setPainterSource } from '../src/views/formatPainter.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { notices } from './notices.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';
import { styledView } from './styledView.ts';

const LAYERED = '4056';
const MODEL = fixtures.MODEL_ID;
/** The objects of Client, Insurant, and CRM System in the Layered View. */
const CLIENT = '4071';
const INSURANT = '4072';
const CRM_SYSTEM = '4112';

useLayoutHeight(2000);
useFixtureServer();

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  clearCopy();
  setPainterSource(undefined);
  vi.stubGlobal('EventSource', FakeEventSource);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetShell();
  clearCopy();
  setPainterSource(undefined);
});

const withRole = (role: 'reader' | 'editor') => {
  server.use(
    http.get(`*/api/models/${MODEL}`, () =>
      HttpResponse.json({ ...fixtures.model, access: { role, manage: false } }),
    ),
  );
};

/** Answers every operation as made, and keeps it. */
function recordOperations(extra: Partial<OperationResult> = {}): OperationRequest[] {
  const sent: OperationRequest[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const body = (await request.json()) as OperationRequest;
      sent.push(body);
      const answer: OperationResult = {
        dryRun: false,
        changed: true,
        valid: true,
        violations: [],
        versions: [],
        inverse: body.operation,
        ...extra,
      };
      return HttpResponse.json(answer);
    }),
  );
  return sent;
}

/** Shows the Layered View in the touch shell, and answers with its engine's SVG. */
async function showLayered() {
  window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
  switchShell('touch');
  renderWithProviders(<App />);
  let svg: SVGSVGElement | null = null;
  await waitFor(() => {
    svg = document.querySelector<SVGSVGElement>(`[data-view="${LAYERED}"] > div > svg`);
    expect(svg).not.toBeNull();
  });
  return svg as unknown as SVGSVGElement;
}

/** A right click of the mouse at a point of the window. */
function rightClick(svg: SVGSVGElement, at: { clientX: number; clientY: number }) {
  act(() => {
    svg.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, button: 2, pointerType: 'mouse', ...at }),
    );
    svg.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, ...at }),
    );
  });
}

/** The point of the window inside the figure of a component, through the viewport of the view. */
function pointOf(svg: SVGSVGElement, id: string) {
  const viewport = /translate\(([-\d.e]+),([-\d.e]+)\) scale\(([-\d.e]+)\)/.exec(
    svg.querySelector(':scope > g')?.getAttribute('transform') ?? '',
  );
  const [dx, dy, k] = [1, 2, 3].map((index) => Number(viewport?.[index] ?? (index === 3 ? 1 : 0)));
  const at = absolute(id);
  return {
    clientX: (at.x + 20) * (k ?? 1) + (dx ?? 0),
    clientY: (at.y + 8) * (k ?? 1) + (dy ?? 0),
  };
}

/** The absolute top left of a component of the Layered View, from the fixture. */
function absolute(id: string): { x: number; y: number } {
  const view = fixtures.views[LAYERED]?.view as Record<string, unknown> | undefined;
  const find = (
    list: unknown,
    origin: { x: number; y: number },
  ): { x: number; y: number } | undefined => {
    for (const child of (Array.isArray(list) ? list : []) as Record<string, unknown>[]) {
      const bounds = (child.bounds ?? {}) as { x?: number; y?: number };
      const at = { x: origin.x + (bounds.x ?? 0), y: origin.y + (bounds.y ?? 0) };
      if (child.id === id) {
        return at;
      }
      const found = find(child.children, at);
      if (found !== undefined) {
        return found;
      }
    }
    return undefined;
  };
  return find(view?.children, { x: 0, y: 0 }) ?? { x: 0, y: 0 };
}

/** The items of a menu, plain or checkable. */
const itemsIn = (menu: HTMLElement) => [
  ...menu.querySelectorAll<HTMLElement>(
    '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]',
  ),
];
const itemsOf = (menu: HTMLElement) => itemsIn(menu).map((item) => item.textContent);

const choose = async (menuName: string, item: string) => {
  const menu = await screen.findByRole('menu', { name: menuName });
  const found = itemsIn(menu).find((each) => each.textContent === item);
  if (found === undefined) {
    throw new Error(`${item} is not in the menu ${menuName}`);
  }
  fireEvent.click(found);
};

describe("the touch shell's style, arrangement, and clipboard", () => {
  it("holds them in an editor's menus, in the order of use", async () => {
    withRole('editor');
    const svg = await showLayered();
    rightClick(svg, { clientX: 1, clientY: 1 });
    const canvas = await screen.findByRole('menu', { name: 'The view' });
    expect(itemsOf(canvas)).toEqual([
      'Add…',
      'Paste',
      'Paste Special…',
      'Select Several',
      'Select All',
      'Fit',
      'Zoom…',
      'View Properties',
      'Show in Model',
      'Find/Replace…',
      'Connection Router…',
      'Grid and Snapping…',
      'Export View As SVG',
      'Export View As PNG (100%)',
      'Export View As PNG (200%)',
      'Copy As Image',
    ]);
    // Nothing is copied yet; the test's page is no secure context for an image.
    for (const name of ['Paste', 'Paste Special…', 'Copy As Image']) {
      expect(within(canvas).getByRole('menuitem', { name }).getAttribute('aria-disabled')).toBe(
        'true',
      );
    }
    fireEvent.keyDown(canvas, { key: 'Escape' });
    rightClick(svg, pointOf(svg, CLIENT));
    const menu = await screen.findByRole('menu', { name: 'Client' });
    expect(itemsOf(menu)).toEqual([
      'Rename',
      'Add…',
      'Style',
      'Details',
      'Connect…',
      'Cut',
      'Copy',
      'Select Several',
      'Select Objects of Same Type',
      'Show in Model',
      'Generate View For…',
      'Order…',
      'Default Size',
      'Copy Style',
      'Paste Style',
      'Delete from View',
      'Delete from Model',
    ]);
    // Nothing to paint with yet.
    expect(
      within(menu).getByRole('menuitem', { name: 'Paste Style' }).getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('gives a reader the reads: Copy, Select Objects of Same Type, and the grid', async () => {
    withRole('reader');
    const svg = await showLayered();
    rightClick(svg, { clientX: 1, clientY: 1 });
    const canvas = await screen.findByRole('menu', { name: 'The view' });
    expect(itemsOf(canvas)).toEqual([
      'Select All',
      'Fit',
      'Zoom…',
      'View Properties',
      'Show in Model',
      'Find/Replace…',
      'Grid and Snapping…',
      'Export View As SVG',
      'Export View As PNG (100%)',
      'Export View As PNG (200%)',
      'Copy As Image',
    ]);
    fireEvent.keyDown(canvas, { key: 'Escape' });
    rightClick(svg, pointOf(svg, CLIENT));
    const own = await screen.findByRole('menu', { name: 'Client' });
    expect(itemsOf(own)).toEqual([
      'Details',
      'Copy',
      'Select Objects of Same Type',
      'Show in Model',
    ]);
  });

  it('styles the selection from the Style tab of the details sheet', async () => {
    withRole('editor');
    // The Label section's preview of Client's label.
    server.use(
      http.get('*/api/models/:modelId/views/:viewId/label-preview', () =>
        HttpResponse.json({ text: 'Client', object: { id: CLIENT, name: 'Client' } }),
      ),
    );
    const sent = recordOperations();
    const svg = await showLayered();
    rightClick(svg, pointOf(svg, CLIENT));
    await choose('Client', 'Style');
    const sheet = screen.getByRole('complementary', { name: 'Details' });
    expect(within(sheet).getByRole('button', { name: 'Style' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    const fill = within(sheet).getByLabelText<HTMLInputElement>('Fill Colour');
    fireEvent.change(fill, { target: { value: '#ff8800' } });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'setFormat',
      target: { kind: 'component', id: CLIENT },
      formats: { fillColor: '#ff8800' },
    });
    // The text's alignment as buttons side by side.
    const alignment = within(sheet).getByRole('group', { name: 'Text Alignment' });
    fireEvent.click(within(alignment).getByRole('button', { name: 'Left' }));
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.operation).toMatchObject({ formats: { textAlignment: 1 } });
    // An opacity steps by 5, as the classic shell's spinner does.
    expect(within(sheet).getByLabelText('Fill Opacity').getAttribute('step')).toBe('5');
    // The Details tab shows the concept again.
    fireEvent.click(within(sheet).getByRole('button', { name: 'Details' }));
    expect(within(sheet).queryByLabelText('Fill Colour')).toBeNull();
  });

  /** Types a text in a number field, as input events tell it. */
  const type = (field: HTMLElement, value: string) => {
    fireEvent.input(field, { target: { value } });
  };
  const enter = (field: HTMLElement, value: string) => {
    type(field, value);
    fireEvent.keyDown(field, { key: 'Enter' });
  };

  /** The Style tab of Client's details sheet, whose label preview answers. */
  async function styleOfClient() {
    server.use(
      http.get('*/api/models/:modelId/views/:viewId/label-preview', () =>
        HttpResponse.json({ text: 'Client', object: { id: CLIENT, name: 'Client' } }),
      ),
    );
    const svg = await showLayered();
    rightClick(svg, pointOf(svg, CLIENT));
    await choose('Client', 'Style');
    const sheet = screen.getByRole('complementary', { name: 'Details' });
    return {
      svg,
      sheet,
      fill: within(sheet).getByLabelText<HTMLInputElement>('Fill Colour'),
      opacity: within(sheet).getByLabelText<HTMLInputElement>('Fill Opacity'),
    };
  }

  it('takes whole numbers only, and shows the stored opacity again for another text (#305)', async () => {
    withRole('editor');
    const sent = recordOperations();
    const { opacity } = await styleOfClient();
    for (const text of ['1.9', '1e2']) {
      enter(opacity, text);
      expect(opacity.value).toBe('255');
    }
    // The next number that is one is the first that is sent.
    enter(opacity, '100');
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({ formats: { alpha: 100 } });
  });

  it('ends a typed opacity on back without applying it, and stays on the view (#305)', async () => {
    withRole('editor');
    const sent = recordOperations();
    const { opacity } = await styleOfClient();
    const { hash } = window.location;
    type(opacity, '100');
    // The typing takes its entry in the history in a later task.
    await act(() => Promise.resolve());
    await act(async () => {
      const moved = new Promise((resolve) => {
        window.addEventListener('popstate', resolve, { once: true });
      });
      window.history.back();
      await moved;
    });
    expect(opacity.isConnected).toBe(true);
    expect(opacity.value).toBe('255');
    expect(window.location.hash).toBe(hash);
    fireEvent.blur(opacity);
    expect(sent).toEqual([]);
  });

  it.each([
    { refusal: 'reads the view again', error: recorded.conflictError },
    { refusal: 'reads nothing again', error: recorded.fixedFolderError },
  ])(
    'shows the stored colour and opacity again after a refusal that $refusal (#305)',
    async ({ error }) => {
      withRole('editor');
      const sent: unknown[] = [];
      server.use(
        http.post('*/api/models/:modelId/operations', async ({ request }) => {
          sent.push(await request.json());
          return HttpResponse.json(error, { status: error.statusCode });
        }),
      );
      const { fill, opacity } = await styleOfClient();
      const stored = fill.value;
      fireEvent.change(fill, { target: { value: '#123456' } });
      await waitFor(() => {
        expect(sent).toHaveLength(1);
        expect(fill.value).toBe(stored);
      });
      for (const count of [2, 3]) {
        enter(opacity, '100');
        await waitFor(() => {
          expect(sent).toHaveLength(count);
          expect(opacity.value).toBe('255');
        });
      }
    },
  );

  it('shows another object its own style before the read after an edit (#305)', async () => {
    withRole('editor');
    const sent = recordOperations();
    const view = styledView();
    const { svg, sheet, opacity } = await styleOfClient();
    const field = (name: string) => within(sheet).getByLabelText<HTMLInputElement>(name);
    const stored = field('Font Colour').value;
    view.after = new Promise(() => undefined);
    fireEvent.change(field('Font Colour'), { target: { value: '#123456' } });
    enter(opacity, '100');
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    // A number that is typed stays with its object too, which gets it as the field goes (#571).
    type(field('Line Opacity'), '12');
    expect(field('Font Colour').value).toBe('#123456');
    rightClick(svg, pointOf(svg, INSURANT));
    await choose('Insurant', 'Style');
    expect(field('Font Colour').value).toBe(stored);
    expect(field('Fill Opacity').value).toBe('255');
    expect(field('Line Opacity').value).toBe('255');
    await waitFor(() => {
      expect(sent).toHaveLength(3);
    });
    expect(sent[2]?.operation).toMatchObject({
      target: { kind: 'component', id: CLIENT },
      formats: { lineAlpha: 12 },
    });
  });

  it("shows another user's style once it is read, but not over what is being typed or chosen (#305)", async () => {
    withRole('editor');
    const sent = recordOperations();
    const view = styledView();
    const { sheet, fill, opacity } = await styleOfClient();
    const stored = async (fillColor: string, alpha: number) => {
      view.formats = { [CLIENT]: { fillColor, alpha } };
      FakeEventSource.opened.at(-1)?.emit('change', {
        lastChange: {
          by: 'https://example.org/user/other',
          at: '2026-12-13T10:00:00.000Z',
          operation: 'setFormat',
        },
        operations: ['setFormat'],
      });
      // The text beside the swatch is the stored colour.
      await within(sheet).findByText(fillColor);
    };
    await stored('#aabbcc', 100);
    expect(fill.value).toBe('#aabbcc');
    expect(opacity.value).toBe('100');
    type(opacity, '12');
    fireEvent.input(fill, { target: { value: '#00ff00' } });
    await stored('#ddeeff', 200);
    expect(opacity.value).toBe('12');
    expect(fill.value).toBe('#00ff00');
    fireEvent.change(fill);
    await waitFor(() => {
      expect(sent[0]?.operation).toMatchObject({ formats: { fillColor: '#00ff00' } });
    });
    // Leaving the field applies a typed number, as Enter does.
    fireEvent.blur(opacity);
    await waitFor(() => {
      expect(sent[1]?.operation).toMatchObject({ formats: { alpha: 12 } });
    });
  });

  it('keeps the chosen colour and opacity while the view is read again after the edit (#305)', async () => {
    withRole('editor');
    const sent = recordOperations();
    const view = styledView();
    const { fill, opacity } = await styleOfClient();
    const { reads } = view;
    view.after = new Promise(() => undefined);
    fireEvent.change(fill, { target: { value: '#123456' } });
    enter(opacity, '100');
    await waitFor(() => {
      expect(sent).toHaveLength(2);
      expect(view.reads).toBeGreaterThan(reads);
    });
    expect(fill.value).toBe('#123456');
    expect(opacity.value).toBe('100');
  });

  it('copies the style of one object and pastes it on another, as one Paste Style', async () => {
    withRole('editor');
    const sent = recordOperations();
    const svg = await showLayered();
    rightClick(svg, pointOf(svg, CLIENT));
    await choose('Client', 'Copy Style');
    expect(await screen.findByText('Style copied.')).toBeTruthy();
    rightClick(svg, pointOf(svg, CRM_SYSTEM));
    await choose('CRM System', 'Paste Style');
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // The business actor's fill, which an application component does not show by default.
    expect(sent[0]?.operation).toMatchObject({
      type: 'setFormat',
      target: { kind: 'component', id: CRM_SYSTEM },
      formats: { fillColor: expect.any(String) as unknown },
    });
    expect(await screen.findByRole('button', { name: 'Undo Paste Style' })).toBeTruthy();
  });

  it('orders an object, and aligns two with the primary selection', async () => {
    withRole('editor');
    const sent = recordOperations();
    const svg = await showLayered();
    // Client is the last of its group: it goes back.
    rightClick(svg, pointOf(svg, CLIENT));
    await choose('Client', 'Order…');
    const order = await screen.findByRole('menu', { name: 'Order…' });
    expect(itemsOf(order)).toEqual([
      'Bring to Front',
      'Bring Forward',
      'Send to Back',
      'Send Backward',
    ]);
    expect(
      within(order).getByRole('menuitem', { name: 'Bring to Front' }).getAttribute('aria-disabled'),
    ).toBe('true');
    fireEvent.click(within(order).getByRole('menuitem', { name: 'Send to Back' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({ type: 'reorderComponents' });

    // Insurant and Client selected, Client the primary by a click with Ctrl: Align Left in
    // `Align…` of the bar.
    rightClick(svg, pointOf(svg, INSURANT));
    fireEvent.keyDown(await screen.findByRole('menu', { name: 'Insurant' }), { key: 'Escape' });
    act(() => {
      const at = { ...pointOf(svg, CLIENT), ctrlKey: true };
      svg.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse', ...at }),
      );
      svg.dispatchEvent(
        new PointerEvent('pointerup', { bubbles: true, button: 0, pointerType: 'mouse', ...at }),
      );
    });
    const bar = await screen.findByRole('toolbar', { name: 'Actions of 2 selected objects' });
    fireEvent.click(within(bar).getByRole('button', { name: 'Align…' }));
    await choose('Align…', 'Align Left');
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.operation).toMatchObject({ type: 'setBounds' });
  });

  it('copies an object and pastes it at the point of the canvas menu', async () => {
    withRole('editor');
    const snapshot: CopySnapshot = {
      model: MODEL,
      viewClass: 'ArchimateDiagramModel',
      objects: [
        {
          eClass: 'DiagramModelArchimateObject',
          id: CLIENT,
          archimateElement: '1337',
          bounds: { eClass: 'Bounds', x: 370, y: 43, width: 90, height: 40 },
        },
      ],
      connections: [],
      concepts: [],
      profiles: [],
    };
    const asked: unknown[] = [];
    server.use(
      http.post(`*/api/models/:modelId/views/${LAYERED}/snapshot`, async ({ request }) => {
        asked.push(await request.json());
        return HttpResponse.json(snapshot);
      }),
    );
    const sent = recordOperations({ pasted: ['pasted-client'] });
    const svg = await showLayered();
    rightClick(svg, pointOf(svg, CLIENT));
    await choose('Client', 'Copy');
    await waitFor(() => {
      expect(heldCopy()?.snapshot).toEqual(snapshot);
    });
    expect(asked).toEqual([{ components: [CLIENT] }]);
    rightClick(svg, { clientX: 1, clientY: 1 });
    await choose('The view', 'Paste');
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({ type: 'paste', view: LAYERED, snapshot });
  });

  it('pastes no older copy after a copy that could not be read, nor asks about one (#574)', async () => {
    withRole('editor');
    holdCopy({
      model: MODEL,
      viewClass: 'ArchimateDiagramModel',
      objects: [
        {
          eClass: 'DiagramModelNote',
          id: 'note',
          bounds: { eClass: 'Bounds', x: 0, y: 0, width: 90, height: 40 },
        },
      ],
      connections: [],
      concepts: [],
      profiles: [],
    });
    server.use(
      http.post(`*/api/models/:modelId/views/${LAYERED}/snapshot`, () =>
        HttpResponse.json(
          { statusCode: 503, error: 'Service Unavailable', message: 'Not now' },
          { status: 503 },
        ),
      ),
    );
    const sent = recordOperations();
    const svg = await showLayered();
    rightClick(svg, pointOf(svg, CLIENT));
    await choose('Client', 'Copy');
    await waitFor(() => {
      expect(notices()).toEqual([expect.stringContaining('Not now')]);
    });
    // The copy told its reason; the paste has its own, and says what to do.
    const notMade = 'Paste was not done: the copy or cut before it failed, so copy again first';
    for (const [index, name] of ['Paste Special…', 'Paste'].entries()) {
      rightClick(svg, { clientX: 1, clientY: 1 });
      await choose('The view', name);
      await waitFor(() => {
        expect(notices().filter((notice) => notice?.startsWith('Paste'))).toHaveLength(index + 1);
      });
      expect(notices().at(-1)).toEqual(notMade);
      expect(screen.queryByRole('dialog', { name: 'Paste Special' })).toBeNull();
    }
    expect(sent).toEqual([]);
  });

  it("takes the classic shell's keys for the clipboard and Default Size, and no others", async () => {
    withRole('editor');
    server.use(
      http.post(`*/api/models/:modelId/views/${LAYERED}/snapshot`, () =>
        HttpResponse.json({
          model: MODEL,
          viewClass: 'ArchimateDiagramModel',
          objects: [],
          connections: [],
          concepts: [],
          profiles: [],
        } satisfies CopySnapshot),
      ),
    );
    const sent = recordOperations();
    const svg = await showLayered();
    rightClick(svg, pointOf(svg, CLIENT));
    fireEvent.keyDown(await screen.findByRole('menu', { name: 'Client' }), { key: 'Escape' });
    const canvas = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (canvas === null) {
      throw new Error('The canvas is not there.');
    }
    // Ctrl+Shift+X and Ctrl+Alt+X (AltGr) cut nothing.
    fireEvent.keyDown(canvas, { key: 'x', ctrlKey: true, shiftKey: true });
    fireEvent.keyDown(canvas, { key: 'x', ctrlKey: true, altKey: true });
    // Ctrl+/ gives Client the default size of its figure.
    fireEvent.keyDown(canvas, { key: '/', ctrlKey: true });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({ type: 'setBounds' });
    // Ctrl+X cuts: a copy, then Client leaves the view.
    fireEvent.keyDown(canvas, { key: 'x', ctrlKey: true });
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.operation).toMatchObject({
      type: 'delete',
      targets: [{ target: { kind: 'component', id: CLIENT } }],
    });
    expect(heldCopy()).toBeDefined();
  });

  it("keeps the grid's settings for the browser, from the canvas's menu", async () => {
    withRole('reader');
    const svg = await showLayered();
    rightClick(svg, { clientX: 1, clientY: 1 });
    await choose('The view', 'Grid and Snapping…');
    const grid = await screen.findByRole('menu', { name: 'Grid and Snapping…' });
    const visible = within(grid).getByRole('menuitemcheckbox', { name: 'Grid Visible' });
    const before = visible.getAttribute('aria-checked');
    fireEvent.click(visible);
    await waitFor(() => {
      const stored = JSON.parse(
        window.localStorage.getItem('webarchi.diagram.grid.v1') ?? '{}',
      ) as { visible?: boolean };
      expect(String(stored.visible)).toBe(before === 'true' ? 'false' : 'true');
    });
  });
});
