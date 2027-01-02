// @vitest-environment happy-dom

// The rest of the plan's entries in the touch shell's menus, and the classic shell's keys of a view
// (#200), on the Layered View of Archisurance: Zoom, Show in Model of an element and of the view,
// a failed Show in Model, Generate View For… and Ctrl+G, Delete from View (keep children),
// Find/Replace from the canvas's menu, Shift+Delete, Alt+Enter, Shift+F10 and the menu key, and a
// reader's edit keys, and a reader's folder view without handles to drag by (#357); what the menu of an
// object offers right after a new one (#507); Order ▸ right after a paste or `⊕`'s new element, and what
// is asked for after it (#476, #510), and right after an Undo that brings an object back (#506) or takes
// one away (#585); a drag right after an Undo and a Redo (#566); moves by the keys behind an edit that is
// refused (#568); and a menu under the question that deletes what it is of (#618).

import type { QueryClient } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest, OperationResult } from '@webarchi/app-api-client';
import { NUDGE_REST_MS } from '@webarchi/diagram';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { clearCopy, holdCopy } from '../src/views/clipboard.ts';
import { FolderView } from '../src/touch/FolderView.tsx';
import touchStyles from '../src/touch/Touch.module.css';
import { setPainterSource } from '../src/views/formatPainter.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate } from './gate.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';
import { holdStaleReads, SERVICES, storedAndRead, storedUnread, storedView } from './storedView.ts';

const LAYERED = '4056';
const MODEL = fixtures.MODEL_ID;
/** The objects of Client and of the group External Roles and Actors in the Layered View. */
const CLIENT = '4071';
const GROUP = '4065';
/** The object of Insurant, the first child of that group. */
const INSURANT = '4072';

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

/** Answers the versions of concepts, which a delete expects. */
const versionsRead = http.get('*/api/models/:modelId/versions', ({ request }) => {
  const ids = new URL(request.url).searchParams.getAll('ids');
  return HttpResponse.json({
    items: ids.map((id) => ({ target: { kind: 'concept', id }, version: `v-${id}` })),
    missing: [],
  });
});

/** The query client of the app that `showLayered` rendered last. */
let client: QueryClient;
/** Shows the Layered View in the touch shell, and answers with its engine's SVG. */
async function showLayered() {
  window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
  switchShell('touch');
  ({ client } = renderWithProviders(<App />));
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

/**
 * The view with Client pasted, after `before` in it; the answer waits until `answer` has the view hold the
 * pasted object.
 */
async function pasteHeld(before: (svg: SVGSVGElement) => Promise<void> = () => Promise.resolve()) {
  const sent: OperationRequest[] = [];
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const body = (await request.json()) as OperationRequest;
      sent.push(body);
      if (body.operation.type === 'paste') {
        await held;
      }
      const answer: OperationResult = {
        dryRun: false,
        changed: true,
        valid: true,
        violations: [],
        versions: [],
        inverse: body.operation,
        ...(body.operation.type === 'paste' ? { pasted: ['pasted-client'] } : {}),
      };
      return HttpResponse.json(answer);
    }),
  );
  const svg = await showLayered();
  holdCopy({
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
  });
  const canvas = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
  if (canvas === null) {
    throw new Error('The canvas is not there.');
  }
  await before(svg);
  fireEvent.keyDown(canvas, { key: 'v', ctrlKey: true });
  await waitFor(() => {
    expect(sent).toHaveLength(1);
  });
  const answer = () => {
    const content = JSON.parse(JSON.stringify(fixtures.views[LAYERED])) as {
      view: { children: unknown[] };
      versions: Record<string, string>;
    };
    content.view.children.push({
      eClass: 'DiagramModelArchimateObject',
      id: 'pasted-client',
      archimateElement: '1337',
      bounds: { eClass: 'Bounds', x: 380, y: 1300, width: 90, height: 40 },
    });
    content.versions['pasted-client'] = 'new-1';
    server.use(
      http.get(`*/api/models/:modelId/views/${LAYERED}`, () => HttpResponse.json(content)),
    );
    release();
  };
  return { sent, svg, canvas, answer };
}

/** The items of a menu, plain or checkable. */
const itemsIn = (menu: HTMLElement) => [
  ...menu.querySelectorAll<HTMLElement>(
    '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]',
  ),
];

const choose = async (menuName: string, item: string) => {
  const menu = await screen.findByRole('menu', { name: menuName });
  const found = itemsIn(menu).find((each) => each.textContent === item);
  if (found === undefined) {
    throw new Error(`${item} is not in the menu ${menuName}`);
  }
  fireEvent.click(found);
};

describe("the rest of the touch shell's menus", () => {
  it('zooms in, out, and to 100% from the menu of the empty canvas', async () => {
    withRole('reader');
    const svg = await showLayered();
    const scale = () =>
      Number(
        /scale\(([-\d.e]+)\)/.exec(
          svg.querySelector(':scope > g')?.getAttribute('transform') ?? '',
        )?.[1] ?? '1',
      );
    rightClick(svg, { clientX: 1, clientY: 1 });
    await choose('The view', 'Zoom…');
    await choose('Zoom…', 'Normal (100%)');
    await waitFor(() => {
      expect(scale()).toBe(1);
    });
    rightClick(svg, { clientX: 1, clientY: 1 });
    await choose('The view', 'Zoom…');
    await choose('Zoom…', 'Zoom In');
    await waitFor(() => {
      expect(scale()).toBe(1.5);
    });
    rightClick(svg, { clientX: 1, clientY: 1 });
    await choose('The view', 'Zoom…');
    await choose('Zoom…', 'Zoom Out');
    await waitFor(() => {
      expect(scale()).toBe(1);
    });
  });

  it('shows an element in the model: the folder view at its folder, with its row marked', async () => {
    withRole('reader');
    const svg = await showLayered();
    rightClick(svg, pointOf(svg, CLIENT));
    await choose('Client', 'Show in Model');
    const folders = await screen.findByRole('dialog', { name: 'Folders' });
    const row = await within(folders).findByRole('button', { name: 'Client', current: true });
    expect(row).toBeTruthy();
    // A reader's rows have no handle to drag them by, to a folder or to the view (#357).
    expect(within(folders).queryAllByRole('button', { name: /^Drag / })).toEqual([]);
  });

  it('shows the view itself in the model from the menu of the empty canvas', async () => {
    withRole('reader');
    server.use(
      http.get(`*/api/models/${MODEL}/tree-path/${LAYERED}`, () =>
        HttpResponse.json({ id: LAYERED, kind: 'view', path: ['e64e9b49'] }),
      ),
    );
    const svg = await showLayered();
    rightClick(svg, { clientX: 1, clientY: 1 });
    await choose('The view', 'Show in Model');
    const folders = await screen.findByRole('dialog', { name: 'Folders' });
    expect(
      await within(folders).findByRole('button', { name: 'Layered View', current: true }),
    ).toBeTruthy();
  });

  it('brings the first object asked for into sight, also behind another marked row', async () => {
    // Customer (521) comes after Client (1337) in their folder, and is asked for first.
    const scrolled: string[] = [];
    const scrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      value(this: Element) {
        scrolled.push(this.textContent);
      },
    });
    try {
      renderWithProviders(
        <EditingProvider modelId={MODEL} canEdit={false}>
          <FolderView
            modelId={MODEL}
            open
            canEdit={false}
            reveal={['521', '1337']}
            onClose={() => undefined}
            onChoose={() => undefined}
            onNew={() => undefined}
          />
        </EditingProvider>,
      );
      const folders = await screen.findByRole('dialog', { name: 'Folders' });
      await within(folders).findByRole('button', { name: 'Customer', current: true });
      expect(within(folders).getByRole('button', { name: 'Client', current: true })).toBeTruthy();
      expect(scrolled).toEqual(['Customer']);
    } finally {
      if (scrollIntoView === undefined) {
        Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
      } else {
        Object.defineProperty(Element.prototype, 'scrollIntoView', scrollIntoView);
      }
    }
  });

  it("greys a concept that the open view's viewpoint does not allow, as the classic tree does", async () => {
    renderWithProviders(
      <EditingProvider modelId={MODEL} canEdit={false}>
        <FolderView
          modelId={MODEL}
          open
          canEdit={false}
          reveal={['521']}
          viewpoint="technology"
          onClose={() => undefined}
          onChoose={() => undefined}
          onNew={() => undefined}
        />
      </EditingProvider>,
    );
    const folders = await screen.findByRole('dialog', { name: 'Folders' });
    const customer = await within(folders).findByRole('button', {
      name: 'Customer',
      current: true,
    });
    // A business role is outside the Technology viewpoint.
    expect(customer.className).toContain(touchStyles.outside);
    cleanup();

    // A relationship whose ends are outside it, as Archi's filter judges a relationship.
    renderWithProviders(
      <EditingProvider modelId={MODEL} canEdit={false}>
        <FolderView
          modelId={MODEL}
          open
          canEdit={false}
          reveal={['756']}
          viewpoint="technology"
          onClose={() => undefined}
          onChoose={() => undefined}
          onNew={() => undefined}
        />
      </EditingProvider>,
    );
    const relations = await screen.findByRole('dialog', { name: 'Folders' });
    const aggregation = await within(relations).findByRole('button', {
      name: 'Aggregation relation (Negotiation - Customer)',
      current: true,
    });
    expect(aggregation.className).toContain(touchStyles.outside);
    cleanup();

    // Without a view, nothing is grey.
    renderWithProviders(
      <EditingProvider modelId={MODEL} canEdit={false}>
        <FolderView
          modelId={MODEL}
          open
          canEdit={false}
          reveal={['521']}
          onClose={() => undefined}
          onChoose={() => undefined}
          onNew={() => undefined}
        />
      </EditingProvider>,
    );
    const again = await screen.findByRole('dialog', { name: 'Folders' });
    const plain = await within(again).findByRole('button', { name: 'Customer', current: true });
    expect(plain.className).not.toContain(touchStyles.outside);
  });

  it('says so when the folder of Show in Model cannot be read', async () => {
    withRole('reader');
    server.use(
      http.get(`*/api/models/${MODEL}/tree-path/:objectId`, () =>
        HttpResponse.json({ title: 'Broken', status: 500 }, { status: 500 }),
      ),
    );
    const svg = await showLayered();
    rightClick(svg, pointOf(svg, CLIENT));
    await choose('Client', 'Show in Model');
    const folders = await screen.findByRole('dialog', { name: 'Folders' });
    expect(
      (
        await within(folders).findByText(
          'The folder of what Show in Model shows could not be read.',
        )
      ).textContent,
    ).toBeTruthy();
  });

  it('opens Find/Replace for the view from the menu of the empty canvas', async () => {
    withRole('editor');
    const svg = await showLayered();
    rightClick(svg, { clientX: 1, clientY: 1 });
    await choose('The view', 'Find/Replace…');
    expect(await screen.findByRole('dialog', { name: 'Find/Replace' })).toBeTruthy();
  });

  it('generates a view for an element from its menu, and by Ctrl+G', async () => {
    withRole('editor');
    const svg = await showLayered();
    rightClick(svg, pointOf(svg, CLIENT));
    await choose('Client', 'Generate View For…');
    const question = await screen.findByRole('dialog', { name: 'Generate View' });
    expect(question.textContent).toContain('Client');
    fireEvent.click(within(question).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Generate View' })).toBeNull();
    });
    const canvas = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (canvas === null) {
      throw new Error('The canvas is not there.');
    }
    fireEvent.keyDown(canvas, { key: 'g', ctrlKey: true });
    expect(await screen.findByRole('dialog', { name: 'Generate View' })).toBeTruthy();
  });

  it('deletes a group from the view and keeps its children, as one edit', async () => {
    withRole('editor');
    const sent = recordOperations();
    const svg = await showLayered();
    rightClick(svg, pointOf(svg, GROUP));
    await choose('External Roles and Actors', 'Delete from View (keep children)');
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'compound',
      operations: [{ type: 'reparentComponents' }, { type: 'delete' }],
    });
  });

  it('makes Order ▸ right after a paste on the view as stored with the pasted object, as Archi counts it, and a move of the keys asked for after it, and an Undo after both, in that order (#476, #510)', async () => {
    withRole('editor');
    const { sent, svg, canvas, answer } = await pasteHeld();
    // The first group of the view, at the back, to the front.
    rightClick(svg, pointOf(svg, '4096'));
    await choose('External Application Services', 'Order…');
    await choose('Order…', 'Bring to Front');
    // Asked for while the Order waits: a move by the keys, once they rest, and then an Undo.
    fireEvent.keyDown(canvas, { key: 'ArrowRight' });
    await new Promise((resolve) => setTimeout(resolve, 600));
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sent).toHaveLength(1);
    answer();
    await waitFor(() => {
      expect(sent).toHaveLength(4);
    });
    // The Undo undoes the move, the edit asked for last.
    expect(sent.map((body) => body.operation.type)).toEqual([
      'paste',
      'reorderComponents',
      'setBounds',
      'setBounds',
    ]);
    const order = (
      sent[1]?.operation as { changes: { target: { id: string }; position: number }[] }
    ).changes.map(({ target }) => target.id);
    // Archi: the group goes in front of the pasted object too.
    expect(order.slice(-2)).toEqual(['pasted-client', '4096']);
  });

  it('offers Order ▸ for the object in front of the view right after a paste, as Archi does, and not for the one in front in a group (#507)', async () => {
    withRole('editor');
    const shown = fixtures.views[LAYERED]?.view as Record<string, unknown> | undefined;
    const front = (shown?.children as { id: string }[] | undefined)?.at(-1)?.id ?? '';
    const shownAs = async (svg: SVGSVGElement, id: string) => {
      rightClick(svg, pointOf(svg, id));
      const menu = await screen.findByRole('menu');
      fireEvent.click(itemsIn(menu).find((each) => each.textContent === 'Order…') ?? menu);
      const order = await screen.findByRole('menu', { name: 'Order…' });
      const offered = itemsIn(order)
        .filter((each) => each.getAttribute('aria-disabled') !== 'true')
        .map((each) => each.textContent);
      fireEvent.keyDown(order, { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByRole('menu')).toBeNull();
      });
      return offered;
    };
    const back = ['Send to Back', 'Send Backward'];
    const both = ['Bring to Front', 'Bring Forward', ...back];
    const { svg, answer } = await pasteHeld(async (view) => {
      expect(await shownAs(view, front)).toEqual(back);
    });
    expect(await shownAs(svg, front)).toEqual(both);
    expect(await shownAs(svg, CLIENT)).toEqual(back);
    answer();
    await waitFor(() => {
      expect(svg.querySelector('[data-id="pasted-client"]')).not.toBeNull();
    });
    // Once the view has read the object, which is in front of it, the entries go by what it shows.
    expect(await shownAs(svg, front)).toEqual(both);
    expect(await shownAs(svg, CLIENT)).toEqual(back);
  });

  it('offers Delete from View (keep children) for an element that held nothing right after a note goes into it, as Archi does (#507)', async () => {
    withRole('editor');
    const stored = storedView();
    const svg = await showLayered();
    const [first = '', second = '', third = ''] = stored.childrenOf(SERVICES);
    const NAME = 'Customer Information Service';
    rightClick(svg, pointOf(svg, third));
    const menu = await screen.findByRole('menu', { name: NAME });
    expect(itemsIn(menu).map((each) => each.textContent)).not.toContain(
      'Delete from View (keep children)',
    );
    const onScreen = await storedUnread(client, stored, async () => {
      await choose(NAME, 'Add…');
      const picker = within(await screen.findByRole('dialog', { name: 'Add to View' }));
      fireEvent.click(await picker.findByRole('button', { name: 'Note' }));
    });
    const [note = ''] = stored.childrenOf(third);
    expect(note).not.toBe('');
    expect(svg.querySelector(`[data-id="${note}"]`)).toBeNull();
    rightClick(svg, pointOf(svg, third));
    await choose(NAME, 'Delete from View (keep children)');
    onScreen.open();
    await waitFor(() => {
      expect(stored.childrenOf(SERVICES)).toEqual([first, second, note]);
    });
  });

  it('offers Order ▸ for the object in front of the view after an add to an element that someone else deleted meanwhile, as the object goes into the view (#507)', async () => {
    withRole('editor');
    server.use(
      http.get('*/api/models/:modelId/search', () =>
        HttpResponse.json(fixtures.searches['types=BusinessActor']),
      ),
    );
    const stored = storedView();
    stored.relate('r0', '1368', '1337', 'AssociationRelationship');
    const svg = await showLayered();
    const third = stored.childrenOf(SERVICES).at(-1) ?? '';
    const front = stored.childrenOf(LAYERED).at(-1) ?? '';
    rightClick(svg, pointOf(svg, third));
    await choose('Customer Information Service', 'Add…');
    const picker = within(await screen.findByRole('dialog', { name: 'Add to View' }));
    fireEvent.change(picker.getByRole('searchbox'), { target: { value: 'Client' } });
    const found = await picker.findAllByRole('button', { name: /^Client/ });
    stored.byAnother.remove(third);
    act(() => {
      FakeEventSource.opened.at(-1)?.emit('change', {
        lastChange: { by: 'someone', at: '2027-01-02T10:00:00.000Z', operation: 'delete' },
        operations: ['delete'],
      });
    });
    await waitFor(() => {
      expect(svg.querySelector(`[data-id="${third}"]`)).toBeNull();
    });
    const isOffered = async () => {
      rightClick(svg, pointOf(svg, front));
      fireEvent.click(
        itemsIn(await screen.findByRole('menu')).find((each) => each.textContent === 'Order…') ??
          document.body,
      );
      const order = await screen.findByRole('menu', { name: 'Order…' });
      const entry = within(order).getByRole('menuitem', { name: 'Bring to Front' });
      const isEnabled = entry.getAttribute('aria-disabled') !== 'true';
      fireEvent.keyDown(order, { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByRole('menu')).toBeNull();
      });
      return isEnabled;
    };
    expect(await isOffered()).toBe(false);
    // While the add reads the relationships, and once it is stored.
    const relations = stored.holdRelations();
    fireEvent.click(found[0] ?? document.body);
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Add to View' })).toBeNull();
    });
    expect(await isOffered()).toBe(true);
    expect(stored.childrenOf(LAYERED).at(-1)).toBe(front);
    const onScreen = await storedUnread(client, stored, () => {
      relations.open();
    });
    expect(stored.childrenOf(LAYERED).at(-1)).not.toBe(front);
    expect(await isOffered()).toBe(true);
    onScreen.open();
  });

  it("makes Order ▸ right after `⊕`'s new element on the view as stored with it, as Archi counts it (#476)", async () => {
    withRole('editor');
    // The new element's answer waits until the view as read holds it.
    const sent: OperationRequest[] = [];
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
        if (body.operation.type === 'compound') {
          await held;
        }
        const answer: OperationResult = {
          dryRun: false,
          changed: true,
          valid: true,
          violations: [],
          versions: [],
          inverse: body.operation,
        };
        return HttpResponse.json(answer);
      }),
      http.get('*/api/models/:modelId/search', () =>
        HttpResponse.json(fixtures.searches['types=BusinessActor']),
      ),
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', () =>
        HttpResponse.json({ items: [] }),
      ),
    );
    const svg = await showLayered();
    rightClick(svg, pointOf(svg, CLIENT));
    await choose('Client', 'Connect…');
    const picker = await screen.findByRole('dialog', { name: 'Connect from Client' });
    fireEvent.change(within(picker).getByRole('searchbox'), { target: { value: 'Broker' } });
    const location = (await within(picker).findAllByRole('button', { name: /as Location$/ }))[0];
    if (location === undefined) {
      throw new Error('No row of a new location');
    }
    fireEvent.click(location);
    const question = await screen.findByRole('dialog', { name: 'Connect Client to Broker' });
    const forward = within(question).getByRole('list', { name: 'From Client to Broker' });
    const [relationship] = within(forward).getAllByRole('button');
    if (relationship === undefined) {
      throw new Error('No relationship to choose');
    }
    fireEvent.click(relationship);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const element = (
      sent[0]?.operation as {
        operations: {
          components?: { container: unknown; object: Record<string, unknown> }[];
        }[];
      }
    ).operations
      .flatMap((each) => each.components ?? [])
      .find(({ object }) => object.eClass === 'DiagramModelArchimateObject');
    expect(element?.container).toEqual({ kind: 'component', id: GROUP });
    // Client, in front of the group as shown, can go in front of the new element (#507).
    rightClick(svg, pointOf(svg, CLIENT));
    await choose('Client', 'Order…');
    const offered = await screen.findByRole('menu', { name: 'Order…' });
    expect(
      within(offered)
        .getByRole('menuitem', { name: 'Bring to Front' })
        .getAttribute('aria-disabled'),
    ).not.toBe('true');
    fireEvent.keyDown(offered, { key: 'Escape' });
    // Insurant, the first child of the same group, to the front.
    rightClick(svg, pointOf(svg, INSURANT));
    await choose('Insurant', 'Order…');
    await choose('Order…', 'Bring to Front');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sent).toHaveLength(1);
    const content = JSON.parse(JSON.stringify(fixtures.views[LAYERED])) as {
      view: { children: { id: string; children?: unknown[] }[] };
      versions: Record<string, string>;
    };
    const id = String(element?.object.id);
    content.view.children.find((each) => each.id === GROUP)?.children?.push(element?.object);
    content.versions[id] = 'new-1';
    server.use(
      http.get(`*/api/models/:modelId/views/${LAYERED}`, () => HttpResponse.json(content)),
    );
    release();
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    const order = (
      sent[1]?.operation as { changes: { target: { id: string }; position: number }[] }
    ).changes.map(({ target }) => target.id);
    // Archi: Insurant goes in front of the new element too.
    expect(order).toEqual([CLIENT, id, INSURANT]);
  });

  it.each([
    ['Order ▸ Bring to Front', true],
    ['Delete from View (keep children)', false],
  ])(
    '%s right after an Undo counts the object that it brings back, which the view has not read yet, as Archi does (#506)',
    async (_gesture, order) => {
      withRole('editor');
      const stored = storedView();
      const svg = await showLayered();
      const [first = '', second = '', third = ''] = stored.childrenOf(SERVICES);
      rightClick(svg, pointOf(svg, third));
      await storedAndRead(client, stored, () =>
        choose('Customer Information Service', 'Delete from View'),
      );
      expect(stored.childrenOf(SERVICES)).toEqual([first, second]);
      const onScreen = await storedUnread(client, stored, () => {
        fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
      });
      expect(stored.childrenOf(SERVICES)).toEqual([first, second, third]);
      // The view shows it at once (#566), and has not read it.
      expect(svg.querySelector(`[data-id="${third}"]`)).not.toBeNull();
      if (order) {
        rightClick(svg, pointOf(svg, first));
        await choose('Claims Payment Service', 'Order…');
        await choose('Order…', 'Bring to Front');
        onScreen.open();
        await waitFor(() => {
          expect(stored.childrenOf(SERVICES)).toEqual([second, third, first]);
        });
      } else {
        rightClick(svg, pointOf(svg, SERVICES));
        await choose('External Business Services', 'Delete from View (keep children)');
        onScreen.open();
        await waitFor(() => {
          expect(stored.childrenOf(LAYERED)).not.toContain(SERVICES);
        });
        expect(stored.childrenOf(LAYERED).slice(-3)).toEqual([first, second, third]);
      }
      expect(stored.statuses).not.toContain(409);
    },
  );

  it('stores a drag right after an Undo, and after a Redo, where it was dropped, before the view has read it (#566)', async () => {
    withRole('editor');
    const stored = storedView();
    const svg = await showLayered();
    const [first = ''] = stored.childrenOf(SERVICES);
    const drawn = () => {
      const found = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
        svg.querySelector(`[data-id="${first}"]`)?.getAttribute('transform') ?? '',
      );
      return { x: Number(found?.[1]), y: Number(found?.[2]) };
    };
    /** Drags the first object by the mouse, once it is selected, as a drag moves the view else. */
    const drag = async () => {
      const at = pointOf(svg, first);
      rightClick(svg, at);
      fireEvent.keyDown(await screen.findByRole('menu', { name: 'Claims Payment Service' }), {
        key: 'Escape',
      });
      const before = drawn();
      const to = { clientX: at.clientX + 24, clientY: at.clientY + 12 };
      for (const [type, point] of [
        ['pointerdown', at],
        ['pointermove', to],
        ['pointerup', to],
      ] as const) {
        act(() => {
          svg.dispatchEvent(
            new PointerEvent(type, { bubbles: true, button: 0, pointerType: 'mouse', ...point }),
          );
        });
      }
      expect(drawn()).not.toEqual(before);
      return drawn();
    };
    const place = drawn();
    rightClick(svg, pointOf(svg, SERVICES));
    await storedAndRead(client, stored, () =>
      choose('External Business Services', 'Delete from View (keep children)'),
    );
    expect(stored.containerOf(first)).toBe(LAYERED);
    for (const [step, key, container] of [
      ['Undo', 'z', SERVICES],
      ['Redo', 'y', LAYERED],
    ] as const) {
      if (step === 'Redo') {
        // The drag left nothing to redo: it is undone, and the delete made again and undone.
        fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
        rightClick(svg, pointOf(svg, SERVICES));
        await storedAndRead(client, stored, () =>
          choose('External Business Services', 'Delete from View (keep children)'),
        );
        await storedAndRead(client, stored, () => {
          fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
        });
      }
      const onScreen = holdStaleReads(client, stored);
      fireEvent.keyDown(window, { key, ctrlKey: true });
      expect(svg.querySelector(`[data-id="${SERVICES}"]`) === null).toBe(step === 'Redo');
      expect(drawn()).toEqual(place);
      const dropped = await drag();
      await waitFor(() => {
        expect(stored.sent.at(-1)?.type).toBe('setBounds');
        expect(stored.statuses).toHaveLength(stored.sent.length);
      });
      expect(stored.containerOf(first)).toBe(container);
      expect(stored.placeOf(first)).toEqual(dropped);
      onScreen.open();
      await readsSettled();
    }
    expect(stored.statuses).not.toContain(409);
  });

  it('Delete from View (keep children) is not made, with a notice, while an Undo waits for its turn (#566)', async () => {
    withRole('editor');
    const stored = storedView();
    const svg = await showLayered();
    const [first = '', , third = ''] = stored.childrenOf(SERVICES);
    const answer = stored.holdAnswer('delete');
    rightClick(svg, pointOf(svg, third));
    await choose('Customer Information Service', 'Delete from View');
    await waitFor(() => {
      expect(stored.sent).toHaveLength(1);
    });
    // Moved by the keys, which waits for the deletion, and an Undo behind it.
    rightClick(svg, pointOf(svg, first));
    fireEvent.keyDown(await screen.findByRole('menu'), { key: 'Escape' });
    fireEvent.keyDown(svg.parentElement?.parentElement ?? svg, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    rightClick(svg, pointOf(svg, SERVICES));
    await choose('External Business Services', 'Delete from View (keep children)');
    await screen.findByText(/an Undo or a Redo before it still waits for its turn/);
    expect(svg.querySelector(`[data-id="${SERVICES}"]`)).not.toBeNull();
    answer.open();
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 200, 200]);
    });
    await readsSettled();
    expect(stored.sent.map(({ type }) => type)).toEqual(['delete', 'setBounds', 'setBounds']);
    expect(stored.containerOf(first)).toBe(SERVICES);
  });

  it.each([
    ['Delete from View (keep children)', 'compound'],
    ['Order ▸', 'reorderComponents'],
  ] as const)(
    'moves by the keys behind a refused %s are dropped and counted, although they have not come to rest (#568)',
    async (name, type) => {
      withRole('editor');
      const stored = storedView();
      const svg = await showLayered();
      const [first = '', , third = ''] = stored.childrenOf(SERVICES);
      const drawn = () =>
        svg.querySelector(`[data-id="${third}"]`)?.getAttribute('transform') ?? '';
      const before = drawn();
      stored.refuse(type);
      const store = stored.holdStore(type);
      if (type === 'compound') {
        rightClick(svg, pointOf(svg, SERVICES));
        await choose('External Business Services', name);
      } else {
        rightClick(svg, pointOf(svg, first));
        await choose('Claims Payment Service', 'Order…');
        await choose('Order…', 'Bring to Front');
      }
      await waitFor(() => {
        expect(stored.sent).toHaveLength(1);
      });
      rightClick(svg, pointOf(svg, third));
      fireEvent.keyDown(await screen.findByRole('menu'), { key: 'Escape' });
      fireEvent.keyDown(svg.parentElement?.parentElement ?? svg, { key: 'ArrowRight' });
      expect(drawn()).not.toBe(before);
      store.open();
      await screen.findByText(/The edit of this view after it was not done either\./);
      // They would be stored once the keys rest.
      await act(
        () =>
          new Promise<void>((resolve) => {
            setTimeout(resolve, NUDGE_REST_MS + 50);
          }),
      );
      await readsSettled();
      expect(stored.sent.map((operation) => operation.type)).toEqual([type]);
      expect(drawn()).toBe(before);
    },
  );

  it('Order ▸ right after the Undo of a drag of a sibling is stored, and not refused (#585)', async () => {
    withRole('editor');
    const stored = storedView();
    const svg = await showLayered();
    const [first = '', second = '', third = ''] = stored.childrenOf(SERVICES);
    // Moved by the keys, once they come to rest.
    rightClick(svg, pointOf(svg, second));
    const menu = await screen.findByRole('menu');
    fireEvent.keyDown(menu, { key: 'Escape' });
    const canvas = svg.parentElement?.parentElement ?? svg;
    await storedAndRead(client, stored, () => {
      fireEvent.keyDown(canvas, { key: 'ArrowRight' });
    });
    const onScreen = await storedUnread(client, stored, () => {
      fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    });
    rightClick(svg, pointOf(svg, first));
    await choose('Claims Payment Service', 'Order…');
    await choose('Order…', 'Bring to Front');
    onScreen.open();
    await waitFor(() => {
      expect(stored.childrenOf(SERVICES)).toEqual([second, third, first]);
    });
    expect(stored.statuses).not.toContain(409);
  });

  it('asks before Delete from Model at Shift+Delete, with the dry run of the selected concept', async () => {
    withRole('editor');
    const sent: OperationRequest[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
        return HttpResponse.json(recorded.deleteDryRun);
      }),
      versionsRead,
    );
    const svg = await showLayered();
    rightClick(svg, pointOf(svg, CLIENT));
    fireEvent.keyDown(await screen.findByRole('menu', { name: 'Client' }), { key: 'Escape' });
    const canvas = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (canvas === null) {
      throw new Error('The canvas is not there.');
    }
    fireEvent.keyDown(canvas, { key: 'Delete', shiftKey: true });
    expect(await screen.findByRole('dialog', { name: 'Delete' })).toBeTruthy();
    expect(sent).toEqual([
      {
        operation: {
          type: 'delete',
          targets: [{ target: { kind: 'concept', id: '1337' }, expected: 'v-1337' }],
        },
        dryRun: true,
      },
    ]);
  });

  it('leaves the menu of an object open as a new one shows, which is not selected in its place (#602)', async () => {
    withRole('editor');
    const openMenu = async (svg: SVGSVGElement) => {
      rightClick(svg, pointOf(svg, CLIENT));
      return await screen.findByRole('menu', { name: 'Client' });
    };
    // Client is selected as the paste is asked for, and its menu opens before the answer.
    const { svg, answer } = await pasteHeld(async (view) => {
      fireEvent.keyDown(await openMenu(view), { key: 'Escape' });
    });
    const menu = await openMenu(svg);
    answer();
    await readsSettled();
    expect(screen.getByRole('menu', { name: 'Client' })).toBe(menu);
  });

  it('closes a menu as the answer to the question over it deletes what it is of (#618)', async () => {
    withRole('editor');
    const checked = gate();
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const { dryRun = false } = (await request.json()) as OperationRequest;
        if (dryRun) {
          await checked.passed;
        } else {
          // The view without its objects, Client among them.
          server.use(
            http.get(`*/api/models/:modelId/views/${LAYERED}`, () =>
              HttpResponse.json({
                ...fixtures.views[LAYERED],
                view: { ...fixtures.views[LAYERED]?.view, children: [] },
              }),
            ),
          );
        }
        return HttpResponse.json({ ...recorded.deleteDryRun, dryRun });
      }),
      versionsRead,
    );
    const svg = await showLayered();
    const openMenu = async () => {
      rightClick(svg, pointOf(svg, CLIENT));
      return await screen.findByRole('menu', { name: 'Client' });
    };
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Delete from Model' }));
    // The user asks for the menu again before the question comes.
    const menu = await openMenu();
    checked.open();
    const question = await screen.findByRole('dialog', { name: 'Delete' });
    expect(menu.isConnected).toBe(true);
    fireEvent.click(within(question).getByRole('button', { name: 'Yes' }));
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
    });
  });

  it("says that a reader's edit keys change nothing", async () => {
    withRole('reader');
    const sent = recordOperations();
    const svg = await showLayered();
    rightClick(svg, pointOf(svg, CLIENT));
    fireEvent.keyDown(await screen.findByRole('menu', { name: 'Client' }), { key: 'Escape' });
    const canvas = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (canvas === null) {
      throw new Error('The canvas is not there.');
    }
    for (const key of [{ key: 'Delete' }, { key: 'g', ctrlKey: true }, { key: 'ArrowLeft' }]) {
      fireEvent.keyDown(canvas, key);
    }
    expect(
      (await screen.findAllByText('You may read this model, not change it.')).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByRole('dialog', { name: 'Generate View' })).toBeNull();
    expect(sent).toEqual([]);
  });

  it("moves nothing by a reader's drag, and answers a double click on an empty spot with the reader's message", async () => {
    withRole('reader');
    const sent = recordOperations();
    const svg = await showLayered();
    const client = pointOf(svg, CLIENT);
    const place = () => svg.querySelector(`[data-id="${CLIENT}"]`)?.getAttribute('transform');
    const before = place();
    expect(before).toBeTruthy();
    const mouse = (type: string, at: { clientX: number; clientY: number }) => {
      svg.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          button: 0,
          pointerId: 1,
          pointerType: 'mouse',
          ...at,
        }),
      );
    };
    const doubleClick = (at: { clientX: number; clientY: number }) => {
      mouse('pointerdown', at);
      mouse('pointerup', at);
      svg.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0, ...at }));
    };
    act(() => {
      mouse('pointerdown', client);
      mouse('pointermove', { clientX: client.clientX + 40, clientY: client.clientY + 20 });
      mouse('pointerup', { clientX: client.clientX + 40, clientY: client.clientY + 20 });
    });
    expect(place()).toBe(before);
    // A double click on an object renames nothing in place (#300).
    act(() => {
      doubleClick(client);
    });
    expect(screen.queryByRole('textbox', { name: 'Label' })).toBeNull();
    expect(screen.queryByText('You may read this model, not change it.')).toBeNull();
    // On an empty spot, far outside the drawing, it is the shell's: the picker for an editor, and
    // the reader's message for a reader, as a finger's double tap gives it.
    act(() => {
      doubleClick({ clientX: -5000, clientY: -5000 });
    });
    expect(
      (await screen.findAllByText('You may read this model, not change it.')).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sent).toEqual([]);
  });

  it('opens the menu at the menu key, which the browser menu after it does not move', async () => {
    withRole('editor');
    const svg = await showLayered();
    rightClick(svg, pointOf(svg, CLIENT));
    fireEvent.keyDown(await screen.findByRole('menu', { name: 'Client' }), { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
    });
    const canvas = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (canvas === null) {
      throw new Error('The canvas is not there.');
    }
    fireEvent.keyDown(canvas, { key: 'ContextMenu' });
    expect(await screen.findByRole('menu', { name: 'Client' })).toBeTruthy();
    // The browser's own `contextmenu` of the key, at the empty canvas, without a press.
    act(() => {
      svg.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 1, clientY: 1 }),
      );
    });
    expect(screen.queryByRole('menu', { name: 'The view' })).toBeNull();
    expect(screen.getByRole('menu', { name: 'Client' })).toBeTruthy();
  });

  it("takes the classic shell's keys: Alt+Enter for the details, Shift+F10 for the menu", async () => {
    withRole('editor');
    const svg = await showLayered();
    rightClick(svg, pointOf(svg, CLIENT));
    fireEvent.keyDown(await screen.findByRole('menu', { name: 'Client' }), { key: 'Escape' });
    const canvas = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
    if (canvas === null) {
      throw new Error('The canvas is not there.');
    }
    fireEvent.keyDown(canvas, { key: 'F10', shiftKey: true });
    const menu = await screen.findByRole('menu', { name: 'Client' });
    fireEvent.keyDown(menu, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
    });
    fireEvent.keyDown(canvas, { key: 'Enter', altKey: true });
    expect(await screen.findByRole('button', { name: 'Hide the details' })).toBeTruthy();
  });
});
