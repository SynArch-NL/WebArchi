// @vitest-environment happy-dom

// A refusal of an edit of the view in the touch shell while `⊕`'s gesture has its picker or a
// question open (#457): the gesture is dropped as the edits that wait are, its picker or question
// closes, nothing is sent after the refusal, and the view is read again. And `⊕`'s gesture holds
// its place in the view's order from the moment it is made: a drag while it reads the
// relationships is sent after its connection (#498). And its picker or question ends with the view
// (#510): once nobody can answer it any more, the edits behind it go on without its connection; and
// the questions of two gestures come one after the other, as do one of `⊕` and one of an edit before it,
// such as ARM's (#619). And `⊕` goes by the relationships as an edit
// just before it leaves them (#609), as the gestures of the classic shell do
// (`relationshipsBefore.test.tsx`), reads them as it is dragged and not for a selection (#307), and gives up a read of them that is not answered in time (#574), as
// those do (`readsInTime.test.tsx`). And what it makes, or a note of `Add…`, is selected as it shows only
// when the user selected nothing since (#602), as in the classic shell (`newObjects.test.tsx`).

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest, OperationResult } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { useConnectQuestions, type ConnectQuestions } from '../src/touch/connectQuestions.tsx';
import { clearCopy, holdCopy } from '../src/views/clipboard.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate, type Gate } from './gate.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { holdReadLimits } from './readLimits.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';
import type * as ConnectTargetsModule from '../src/touch/connectTargets.ts';
import { storedView, type StoredView } from './storedView.ts';
import { reconnects } from './viewQuestions.ts';

/**
 * The working out of the targets of `⊕`: whether it throws for the picker, for a gesture that fails after
 * its read; what runs once it is done, before the picker shows; and whether one relationship is valid.
 */
const targets = vi.hoisted((): { throws: boolean; done?: () => void; one: boolean } => ({
  throws: false,
  one: false,
}));
vi.mock('../src/touch/connectTargets.ts', async (load) => {
  const actual = await load<typeof ConnectTargetsModule>();
  return {
    ...actual,
    connectTargets: (...args: Parameters<typeof actual.connectTargets>) => {
      if (targets.throws) {
        throw new Error('The targets cannot be worked out');
      }
      if (targets.done !== undefined) {
        queueMicrotask(targets.done);
      }
      return actual.connectTargets(...args);
    },
    optionsBetween: (...args: Parameters<typeof actual.optionsBetween>) =>
      actual.optionsBetween(...args).slice(0, targets.one ? 1 : undefined),
  };
});

const LAYERED = '4056';
const MODEL = fixtures.MODEL_ID;

useLayoutHeight(2000);
useFixtureServer();

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  vi.stubGlobal('EventSource', FakeEventSource);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetShell();
  targets.throws = false;
  targets.one = false;
  delete targets.done;
});

/** Shows the Layered View in the touch shell to an editor, and answers with its engine's SVG. */
async function showLayered() {
  server.use(
    http.get(`*/api/models/${MODEL}`, () =>
      HttpResponse.json({ ...fixtures.model, access: { role: 'editor', manage: false } }),
    ),
  );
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

/** The point of the window beside where a node of the drawing is, through the viewport of the view. */
function windowPoint(svg: SVGSVGElement, node: Element | null | undefined, dx: number, dy: number) {
  const place = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(node?.getAttribute('transform') ?? '');
  const viewport = /translate\(([-\d.e]+),([-\d.e]+)\) scale\(([-\d.e]+)\)/.exec(
    svg.querySelector(':scope > g')?.getAttribute('transform') ?? '',
  );
  const [left, top, k] = [1, 2, 3].map((index) =>
    Number(viewport?.[index] ?? (index === 3 ? 1 : 0)),
  );
  const model = { x: Number(place?.[1] ?? 0) + dx, y: Number(place?.[2] ?? 0) + dy };
  return { clientX: model.x * (k ?? 1) + (left ?? 0), clientY: model.y * (k ?? 1) + (top ?? 0) };
}

/** The point of the window on a figure's label. */
const onFigure = (svg: SVGSVGElement, text: string) =>
  windowPoint(
    svg,
    [...svg.querySelectorAll(':scope > g > g:first-child > g')].find(
      (node) => node.textContent === text,
    ),
    20,
    8,
  );

/** The point of the window on the connect handle (`⊕`) of the selection. */
const onHandle = (svg: SVGSVGElement) =>
  windowPoint(svg, svg.querySelector('[data-connect-handle]'), 0, 0);

/** The menu of a figure, opened by a right click of the mouse on it. */
async function menuOf(svg: SVGSVGElement, text: string) {
  const at = onFigure(svg, text);
  act(() => {
    svg.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, button: 2, pointerType: 'mouse', ...at }),
    );
    svg.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, ...at }),
    );
  });
  return screen.findByRole('menu', { name: text });
}

/** An association from Client to a business actor, as the relations of a concept answer it. */
function associationOf(
  id: string,
  target: { readonly id: string; readonly name: string },
  conceptId: string,
) {
  return {
    relationship: {
      id,
      kind: 'relationship',
      type: 'AssociationRelationship',
      name: '',
      label: 'Association relation',
      text: `Association relation (Client - ${target.name})`,
      usedInViews: false,
    },
    source: {
      id: '1337',
      kind: 'element',
      type: 'BusinessActor',
      name: 'Client',
      label: 'Client',
    },
    target: {
      id: target.id,
      kind: 'element',
      type: 'BusinessActor',
      name: target.name,
      label: target.name,
    },
    direction: conceptId === '1337' ? 'outgoing' : 'incoming',
  };
}

/**
 * The app-api that holds the first edit until `refuse`, and then refuses it as a conflict; the
 * operations sent, and the reads of the view. An association exists already between Client and
 * Archisurance, and with `board` also between Client and Board, which the Layered View does not
 * show; the picker's search finds the business actors. With `holdRelations`, the relations of a
 * concept are answered only after `releaseRelations`.
 */
function heldEdit(options: { readonly board?: boolean; readonly holdRelations?: boolean } = {}) {
  let refuse: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    refuse = resolve;
  });
  const sent: OperationRequest[] = [];
  let releaseRelations: () => void = () => undefined;
  const relationsHeld = new Promise<void>((resolve) => {
    releaseRelations = resolve;
  });
  const relationsAsked = { count: 0 };
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const body = (await request.json()) as OperationRequest;
      sent.push(body);
      if (sent.length === 1) {
        await held;
        return HttpResponse.json(
          { ...recorded.conflictError, message: 'the view has changed since it was read' },
          { status: 409 },
        );
      }
      const result: OperationResult = {
        dryRun: body.dryRun === true,
        changed: true,
        valid: true,
        violations: [],
        versions: [],
        inverse: body.operation,
      };
      return HttpResponse.json(result);
    }),
    http.get('*/api/models/:modelId/search', () =>
      HttpResponse.json(fixtures.searches['types=BusinessActor']),
    ),
    http.get('*/api/models/:modelId/concepts/:conceptId/relations', async ({ params }) => {
      relationsAsked.count += 1;
      if (options.holdRelations === true) {
        await relationsHeld;
      }
      const conceptId = String(params.conceptId);
      const items = [
        ...(conceptId === '1337' || conceptId === '275'
          ? [associationOf('existing-association', { id: '275', name: 'Archisurance' }, conceptId)]
          : []),
        ...(options.board === true && (conceptId === '1337' || conceptId === '402')
          ? [associationOf('existing-board-association', { id: '402', name: 'Board' }, conceptId)]
          : []),
      ];
      return HttpResponse.json({ items });
    }),
  );
  const reads = { count: 0 };
  const count = ({ request }: { request: Request }) => {
    if (request.method === 'GET' && new URL(request.url).pathname.endsWith(`/views/${LAYERED}`)) {
      reads.count += 1;
    }
  };
  server.events.on('request:start', count);
  return {
    sent,
    reads,
    relationsAsked,
    releaseRelations: () => {
      releaseRelations();
    },
    refuse: () => {
      refuse();
    },
    done: () => {
      server.events.removeListener('request:start', count);
    },
  };
}

const notices = () => screen.queryAllByRole('alert').map((each) => each.textContent);

/** The view with Delete from View of Insurant held, the user's own edit. */
async function deleteHeld(options: Parameters<typeof heldEdit>[0]) {
  const held = heldEdit(options);
  const svg = await showLayered();
  fireEvent.click(
    within(await menuOf(svg, 'Insurant')).getByRole('menuitem', { name: 'Delete from View' }),
  );
  await waitFor(() => {
    expect(held.sent.map((each) => each.operation.type)).toEqual(['delete']);
  });
  return { held, svg };
}

/**
 * The view with Delete from View of Insurant held, the user's own edit, and `⊕`'s picker from
 * Client open.
 */
async function pickerWhileHeld(options: { readonly board?: boolean } = {}) {
  const { held, svg } = await deleteHeld(options);
  fireEvent.click(within(await menuOf(svg, 'Client')).getByRole('menuitem', { name: 'Connect…' }));
  const picker = await screen.findByRole('dialog', { name: 'Connect from Client' });
  return { held, picker };
}

/** Refuses the held edit, and says that the gesture was dropped after `closed`. */
async function refuseAndDrop(held: ReturnType<typeof heldEdit>, closed: () => void) {
  const readsBefore = held.reads.count;
  held.refuse();
  await waitFor(closed);
  await waitFor(() => {
    expect(notices()).toContainEqual(
      expect.stringContaining('The edit of this view after it was not done either.'),
    );
  });
  // The view is read again: nothing of the gesture holds the reads.
  await waitFor(() => {
    expect(held.reads.count).toBeGreaterThan(readsBefore);
  });
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(held.sent.map((each) => each.operation.type)).toEqual(['delete']);
}

describe("a refusal while `⊕`'s gesture is open in the touch shell (#457)", () => {
  it('closes the picker', async () => {
    const { held } = await pickerWhileHeld();
    try {
      await refuseAndDrop(held, () => {
        expect(screen.queryByRole('dialog', { name: 'Connect from Client' })).toBeNull();
      });
    } finally {
      held.done();
    }
  });

  it('counts no picker that the user closed before the refusal', async () => {
    const { held, picker } = await pickerWhileHeld();
    try {
      fireEvent.click(within(picker).getByRole('button', { name: 'Close' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Connect from Client' })).toBeNull();
      });
      held.refuse();
      await waitFor(() => {
        expect(notices()).toContainEqual(expect.stringContaining('Delete from View'));
      });
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(notices()).not.toContainEqual(
        expect.stringContaining('The edit of this view after it was not done either.'),
      );
    } finally {
      held.done();
    }
  });

  it('closes the question of the relationship, and makes nothing', async () => {
    const { held, picker } = await pickerWhileHeld();
    try {
      fireEvent.change(within(picker).getByRole('searchbox'), {
        target: { value: 'Archisurance' },
      });
      fireEvent.click(
        await within(picker).findByRole('button', {
          name: 'Archisurance, Business Actor, in this view',
        }),
      );
      expect(
        await screen.findByRole('dialog', { name: 'Connect Client to Archisurance' }),
      ).toBeTruthy();
      await refuseAndDrop(held, () => {
        expect(screen.queryByRole('dialog', { name: 'Connect Client to Archisurance' })).toBeNull();
      });
    } finally {
      held.done();
    }
  });

  it("closes Archi's New Connection question, and writes nothing", async () => {
    const { held, picker } = await pickerWhileHeld();
    try {
      fireEvent.change(within(picker).getByRole('searchbox'), {
        target: { value: 'Archisurance' },
      });
      fireEvent.click(
        await within(picker).findByRole('button', {
          name: 'Archisurance, Business Actor, in this view',
        }),
      );
      const choice = await screen.findByRole('dialog', { name: 'Connect Client to Archisurance' });
      fireEvent.click(within(choice).getByRole('button', { name: 'Associated to' }));
      expect(await screen.findByRole('dialog', { name: 'New Connection' })).toBeTruthy();
      await refuseAndDrop(held, () => {
        expect(screen.queryByRole('dialog', { name: 'New Connection' })).toBeNull();
      });
    } finally {
      held.done();
    }
  });

  it('closes the warning before a reconnect, which then does not go on', async () => {
    const found: { ask?: ConnectQuestions['askReconnect'] } = {};
    const Questions = () => {
      const { askReconnect, dialogs } = useConnectQuestions();
      found.ask = askReconnect;
      return dialogs;
    };
    renderWithProviders(<Questions />);
    const gesture = new AbortController();
    const goesOn = found.ask?.(gesture.signal);
    expect(await screen.findByRole('dialog', { name: 'Reconnect' })).toBeTruthy();
    gesture.abort();
    expect(await goesOn).toBe(false);
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Reconnect' })).toBeNull();
    });
  });

  it('opens no picker when the refusal comes while it reads the relationships of the source', async () => {
    const { held, svg } = await deleteHeld({ holdRelations: true });
    try {
      fireEvent.click(
        within(await menuOf(svg, 'Client')).getByRole('menuitem', { name: 'Connect…' }),
      );
      await waitFor(() => {
        expect(held.relationsAsked.count).toBeGreaterThan(0);
      });
      held.refuse();
      await waitFor(() => {
        expect(notices()).toContainEqual(
          expect.stringContaining('The edit of this view after it was not done either.'),
        );
      });
      held.releaseRelations();
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(screen.queryByRole('dialog', { name: 'Connect from Client' })).toBeNull();
      expect(held.sent.map((each) => each.operation.type)).toEqual(['delete']);
    } finally {
      held.releaseRelations();
      held.done();
    }
  });

  it("closes Archi's New Connection question for an element the view does not show, and writes nothing", async () => {
    const { held, picker } = await pickerWhileHeld({ board: true });
    try {
      fireEvent.change(within(picker).getByRole('searchbox'), {
        target: { value: 'Board' },
      });
      fireEvent.click(await within(picker).findByRole('button', { name: 'Board, Business Actor' }));
      const choice = await screen.findByRole('dialog', { name: 'Connect Client to Board' });
      fireEvent.click(within(choice).getByRole('button', { name: 'Associated to' }));
      expect(await screen.findByRole('dialog', { name: 'New Connection' })).toBeTruthy();
      await refuseAndDrop(held, () => {
        expect(screen.queryByRole('dialog', { name: 'New Connection' })).toBeNull();
      });
    } finally {
      held.done();
    }
  });
});

interface WindowPoint {
  readonly clientX: number;
  readonly clientY: number;
}

/** Drags with the mouse from a point of the window to another, and lets go there unless it `holds`. */
function dragMouse(svg: SVGSVGElement, from: WindowPoint, to: WindowPoint, holds = false) {
  const mouse = (type: string, at: WindowPoint) => {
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
  act(() => {
    mouse('pointerdown', from);
    mouse('pointermove', to);
    if (!holds) {
      mouse('pointerup', to);
    }
  });
}

/** Drags Insurant with the mouse, the user's own edit of the view. */
function dragInsurant(svg: SVGSVGElement) {
  const from = onFigure(svg, 'Insurant');
  dragMouse(svg, from, { clientX: from.clientX + 40, clientY: from.clientY + 20 });
}

/** The engine's SVG of the Layered View that is shown. */
function shownSvg() {
  const svg = document.querySelector<SVGSVGElement>(`[data-view="${LAYERED}"] > div > svg`);
  if (svg === null) {
    throw new Error('No view shown');
  }
  return svg;
}

/** Says that an edit of the view made after the gesture is sent: its place does not block it. */
async function laterEditSent(sent: readonly OperationRequest[]) {
  const before = sent.length;
  dragInsurant(shownSvg());
  await waitFor(() => {
    expect(sent.slice(before).map((each) => each.operation.type)).toEqual(['setBounds']);
  });
}

describe("a refusal while `⊕`'s gesture is open, and an edit after it, in the touch shell (#457, #498)", () => {
  it('sends a drag made after a refusal closed the picker', async () => {
    const { held } = await pickerWhileHeld();
    try {
      await refuseAndDrop(held, () => {
        expect(screen.queryByRole('dialog', { name: 'Connect from Client' })).toBeNull();
      });
      // The picker's place was dropped with the refusal: it holds back no later edit.
      await laterEditSent(held.sent);
    } finally {
      held.done();
    }
  });
});

/**
 * The app-api whose relations are answered only after `releaseRelations`: none, or with `existing` an
 * association between Client and Archisurance and one between Client and Board; what is sent.
 */
function heldRelations(options: { readonly existing?: boolean } = {}) {
  let releaseRelations: () => void = () => undefined;
  const relationsHeld = new Promise<void>((resolve) => {
    releaseRelations = resolve;
  });
  const relationsAsked = { count: 0 };
  const sent: OperationRequest[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const body = (await request.json()) as OperationRequest;
      sent.push(body);
      const result: OperationResult = {
        dryRun: body.dryRun === true,
        changed: true,
        valid: true,
        violations: [],
        versions: [],
        inverse: body.operation,
      };
      return HttpResponse.json(result);
    }),
    http.get('*/api/models/:modelId/search', () =>
      HttpResponse.json(fixtures.searches['types=BusinessActor']),
    ),
    http.get('*/api/models/:modelId/concepts/:conceptId/relations', async ({ params }) => {
      relationsAsked.count += 1;
      await relationsHeld;
      const conceptId = String(params.conceptId);
      return HttpResponse.json({
        items:
          options.existing === true
            ? [
                associationOf(
                  'existing-association',
                  { id: '275', name: 'Archisurance' },
                  conceptId,
                ),
                associationOf(
                  'existing-board-association',
                  { id: '402', name: 'Board' },
                  conceptId,
                ),
              ]
            : [],
      });
    }),
  );
  return {
    sent,
    relationsAsked,
    releaseRelations: () => {
      releaseRelations();
    },
  };
}
/** Opens `⊕`'s gesture from Client, and drags Insurant while it reads; nothing is sent yet. */
async function draggedBeforeRead(held: ReturnType<typeof heldRelations>) {
  const svg = await showLayered();
  fireEvent.click(within(await menuOf(svg, 'Client')).getByRole('menuitem', { name: 'Connect…' }));
  await waitFor(() => {
    expect(held.relationsAsked.count).toBeGreaterThan(0);
  });
  // While the relationships of Client are read: a drag of Insurant with the mouse.
  dragInsurant(svg);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(held.sent).toEqual([]);
}
/** The same, and then the relationships are read. */
async function draggedWhileReading(held: ReturnType<typeof heldRelations>) {
  await draggedBeforeRead(held);
  held.releaseRelations();
}

describe("a drag while `⊕`'s gesture reads the relationships in the touch shell (#498)", () => {
  it('sends the connection before the drag', async () => {
    const held = heldRelations();
    try {
      await draggedWhileReading(held);
      const picker = await screen.findByRole('dialog', { name: 'Connect from Client' });
      fireEvent.change(within(picker).getByRole('searchbox'), {
        target: { value: 'Archisurance' },
      });
      fireEvent.click(
        await within(picker).findByRole('button', {
          name: 'Archisurance, Business Actor, in this view',
        }),
      );
      const choice = await screen.findByRole('dialog', { name: 'Connect Client to Archisurance' });
      expect(held.sent).toEqual([]);
      fireEvent.click(within(choice).getByRole('button', { name: 'Associated to' }));
      await waitFor(() => {
        expect(held.sent).toHaveLength(2);
      });
      expect(held.sent.map((each) => each.operation.type)).toEqual(['compound', 'setBounds']);
    } finally {
      held.releaseRelations();
    }
  });

  it('sends the drag when the picker is closed without a choice', async () => {
    const held = heldRelations();
    try {
      await draggedWhileReading(held);
      const picker = await screen.findByRole('dialog', { name: 'Connect from Client' });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(held.sent).toEqual([]);
      fireEvent.click(within(picker).getByRole('button', { name: 'Close' }));
      // The gesture gave its place up: the drag behind it goes on.
      await waitFor(() => {
        expect(held.sent.map((each) => each.operation.type)).toEqual(['setBounds']);
      });
    } finally {
      held.releaseRelations();
    }
  });

  it('sends the drag when the question of the relationship is closed without a choice', async () => {
    const held = heldRelations();
    try {
      const svg = await showLayered();
      dragMouse(svg, onFigure(svg, 'Client'), onFigure(svg, 'Client'));
      await waitFor(() => {
        expect(svg.querySelector('[data-connect-handle]')).not.toBeNull();
      });
      dragMouse(svg, onHandle(svg), onFigure(svg, 'Archisurance'));
      dragInsurant(svg);
      held.releaseRelations();
      const choice = await screen.findByRole('dialog', { name: 'Connect Client to Archisurance' });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(held.sent).toEqual([]);
      fireEvent.keyDown(choice, { key: 'Escape' });
      await waitFor(() => {
        expect(held.sent.map((each) => each.operation.type)).toEqual(['setBounds']);
      });
    } finally {
      held.releaseRelations();
    }
  });

  it('sends the drag when the model has no folder for the new element chosen, and says so', async () => {
    const held = heldRelations();
    server.use(
      http.get('*/api/models/:modelId/tree', () =>
        HttpResponse.json({
          ...fixtures.tree,
          items: fixtures.tree.items.filter(
            (item) => item.kind !== 'folder' || item.folderType !== 'business',
          ),
        }),
      ),
    );
    try {
      await draggedWhileReading(held);
      const picker = await screen.findByRole('dialog', { name: 'Connect from Client' });
      fireEvent.click(within(picker).getByRole('button', { name: 'Business Role' }));
      await waitFor(() => {
        expect(held.sent.map((each) => each.operation.type)).toEqual(['setBounds']);
      });
      expect(notices()).toContainEqual(expect.stringContaining('has no folder for its type'));
    } finally {
      held.releaseRelations();
    }
  });

  it('sends the drag when the picker fails after the read, and says so', async () => {
    const held = heldRelations();
    targets.throws = true;
    try {
      await draggedWhileReading(held);
      await waitFor(() => {
        expect(held.sent.map((each) => each.operation.type)).toEqual(['setBounds']);
      });
      expect(screen.queryByRole('dialog', { name: 'Connect from Client' })).toBeNull();
      await waitFor(() => {
        expect(notices()).toContainEqual(
          expect.stringContaining('The targets cannot be worked out'),
        );
      });
    } finally {
      held.releaseRelations();
    }
  });
});

describe("a read of `⊕`'s gesture that is not answered in time in the touch shell (#574)", () => {
  /** Says that no connection was made, and that the drag behind it was sent. */
  const connectsNothing = async (held: ReturnType<typeof heldRelations>) => {
    await waitFor(() => {
      expect(held.sent.map((each) => each.operation.type)).toEqual(['setBounds']);
    });
    expect(notices()).toEqual([
      expect.stringContaining('Create Connection was not done: the App API did not answer in time'),
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
  };

  it('opens no picker without the relationships of its element, and sends the drag behind it', async () => {
    const limits = holdReadLimits();
    const held = heldRelations();
    try {
      await draggedBeforeRead(held);
      await limits.pass(1);
      await connectsNothing(held);
    } finally {
      held.releaseRelations();
    }
  });

  it('connects no element chosen without the relationships of the two, and sends the drag behind it', async () => {
    const limits = holdReadLimits();
    const held = heldRelations();
    await draggedWhileReading(held);
    const picker = await screen.findByRole('dialog', { name: 'Connect from Client' });
    server.use(
      http.get(
        '*/api/models/:modelId/concepts/:conceptId/relations',
        () => new Promise<never>(() => undefined),
      ),
    );
    fireEvent.change(within(picker).getByRole('searchbox'), {
      target: { value: 'Archisurance' },
    });
    fireEvent.click(
      await within(picker).findByRole('button', {
        name: 'Archisurance, Business Actor, in this view',
      }),
    );
    // After the relationships of Client for the picker, those of the two.
    await limits.pass(3);
    await connectsNothing(held);
  });
});

describe("a question of `⊕`'s gesture when the view closes in the touch shell (#510)", () => {
  /** The picker of `⊕`, and in it the element or the new element of a name chosen. */
  const picker = () => screen.findByRole('dialog', { name: 'Connect from Client' });
  const chosen = async (name: string, row: string | RegExp) => {
    const open = await picker();
    fireEvent.change(within(open).getByRole('searchbox'), { target: { value: name } });
    const [first] = await within(open).findAllByRole('button', { name: row });
    if (first === undefined) {
      throw new Error(`No row ${String(row)}`);
    }
    fireEvent.click(first);
    return screen.findByRole('dialog', { name: `Connect Client to ${name}` });
  };
  const newConnection = async (question: HTMLElement) => {
    fireEvent.click(within(question).getByRole('button', { name: 'Associated to' }));
    return screen.findByRole('dialog', { name: 'New Connection' });
  };
  const ARCHISURANCE = 'Archisurance, Business Actor, in this view';
  const BOARD = 'Board, Business Actor';
  /** Closes the touch shell's view: the user leaves it, or takes it to the classic shell. */
  const leave = {
    'the user leaves it': () => {
      window.location.hash = `#/models/${MODEL}`;
    },
    'the classic shell takes it over': () => {
      switchShell('classic');
    },
  } as const;
  const closed = async (how: keyof typeof leave) => {
    // The classic shell draws the view with an engine of its own.
    const before = shownSvg();
    act(leave[how]);
    await waitFor(() => {
      expect(before.isConnected).toBe(false);
    });
  };

  it.each<readonly [string, keyof typeof leave, () => Promise<unknown>]>([
    ['the picker', 'the user leaves it', picker],
    ['the picker', 'the classic shell takes it over', picker],
    [
      'the question of the relationship',
      'the user leaves it',
      () => chosen('Archisurance', ARCHISURANCE),
    ],
    [
      'the question of the relationship to a new element',
      'the user leaves it',
      () => chosen('Broker', /as Location$/),
    ],
    [
      "Archi's New Connection question",
      'the user leaves it',
      async () => newConnection(await chosen('Archisurance', ARCHISURANCE)),
    ],
    [
      "Archi's New Connection question for an element that the view does not show",
      'the classic shell takes it over',
      async () => newConnection(await chosen('Board', BOARD)),
    ],
  ])(
    'sends the drag behind %s, open when %s, and makes no connection',
    async (_name, how, open) => {
      const held = heldRelations({ existing: true });
      await draggedWhileReading(held);
      await open();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(held.sent).toEqual([]);
      // The one view of this shell is in sight for as long as it can ask, so no message tells of the
      // question, as the classic shell's does of one behind another tab (#573).
      expect(screen.queryByRole('region', { name: 'Messages' })).toBeNull();
      await closed(how);
      await waitFor(() => {
        expect(held.sent.map((each) => each.operation.type)).toEqual(['setBounds']);
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(held.sent).toHaveLength(1);
    },
  );

  it('opens no picker for a view that closed while it read, and sends the drag behind it', async () => {
    const held = heldRelations();
    await draggedBeforeRead(held);
    await closed('the user leaves it');
    held.releaseRelations();
    await waitFor(() => {
      expect(held.sent.map((each) => each.operation.type)).toEqual(['setBounds']);
    });
    expect(screen.queryByRole('dialog', { name: 'Connect from Client' })).toBeNull();
  });
});

describe("the questions of two of `⊕`'s gestures in the touch shell (#510)", () => {
  it('come one after the other, and both connections are made before the drag behind them', async () => {
    const held = heldRelations({ existing: true });
    try {
      const svg = await showLayered();
      const client = onFigure(svg, 'Client');
      dragMouse(svg, client, client);
      // `⊕` of the selected Client onto Archisurance, twice, before the relationships are read.
      dragMouse(svg, onHandle(svg), onFigure(svg, 'Archisurance'));
      dragMouse(svg, onHandle(svg), onFigure(svg, 'Archisurance'));
      await waitFor(() => {
        expect(held.relationsAsked.count).toBeGreaterThan(0);
      });
      dragInsurant(svg);
      held.releaseRelations();
      const answer = async (question: string, choice: string) => {
        fireEvent.click(
          within(await screen.findByRole('dialog', { name: question })).getByRole('button', {
            name: choice,
          }),
        );
        await new Promise((resolve) => setTimeout(resolve, 20));
      };
      // Which relationship, of each gesture; then whether to reference the one that exists.
      await answer('Connect Client to Archisurance', 'Associated to');
      await answer('Connect Client to Archisurance', 'Associated to');
      await answer('New Connection', 'Reference Association relation');
      expect(held.sent.map((each) => each.operation.type)).toEqual(['addComponents']);
      await answer('New Connection', 'New relationship');
      await waitFor(() => {
        expect(held.sent.map((each) => each.operation.type)).toEqual([
          'addComponents',
          'compound',
          'setBounds',
        ]);
      });
    } finally {
      held.releaseRelations();
    }
  });
});

describe('two questions of one view in the touch shell (#619)', () => {
  /** A question by the name of its dialog, with the button that answers it. */
  type Question = readonly [dialog: string, answer: string];
  const ARM: Question = ['New Relationship', 'OK'];
  const RECONNECT: Question = ['Reconnect', 'Yes'];
  const EXISTING: Question = ['New Connection', 'New relationship'];
  const PICKER: Question = ['Connect from Insurant', 'Archisurance, Business Actor, in this view'];
  const ofPicker: Question = ['Connect Insurant to Archisurance', 'Associated to'];
  const CONNECT: Question = ['Connect Client to Archisurance', 'Associated to'];

  /** The point of the window in an object of the view. */
  const inObject = (svg: SVGSVGElement, id: string, dx: number, dy: number) =>
    windowPoint(svg, svg.querySelector(`[data-id="${id}"]`), dx, dy);
  const connectOf = async (svg: SVGSVGElement, name: string) => {
    fireEvent.click(within(await menuOf(svg, name)).getByRole('menuitem', { name: 'Connect…' }));
  };
  /** The gestures that bring a question. */
  const gestures = {
    /** One service into another. */
    nesting: (svg: SVGSVGElement) => {
      dragMouse(svg, inObject(svg, '4080', 12, 12), inObject(svg, '4079', 22, 16));
    },
    /** The end of a connection that ends at the role beside Client onto Client. */
    reconnect: (svg: SVGSVGElement) => {
      const points = (svg.querySelector('[data-id="4150"] polyline')?.getAttribute('points') ?? '')
        .split(' ')
        .map((pair) => pair.split(',').map(Number));
      const [[x = 0, y = 0] = [], [toX = 0, toY = 0] = []] = points;
      const middle = windowPoint(svg, undefined, (x + toX) / 2, (y + toY) / 2);
      dragMouse(svg, middle, middle);
      const [endX = 0, endY = 0] = points.at(-1) ?? [];
      dragMouse(svg, windowPoint(svg, undefined, endX, endY), inObject(svg, '4071', 32, 20));
    },
    /** `⊕` of Client onto Archisurance. */
    connect: async (svg: SVGSVGElement) => {
      const client = onFigure(svg, 'Client');
      dragMouse(svg, client, client);
      await waitFor(() => {
        expect(svg.querySelector('[data-connect-handle]')).not.toBeNull();
      });
      dragMouse(svg, onHandle(svg), onFigure(svg, 'Archisurance'));
    },
    /** `Connect…` of Insurant, and of Client. */
    picker: async (svg: SVGSVGElement) => {
      await connectOf(svg, 'Insurant');
    },
    'picker of Client': async (svg: SVGSVGElement) => {
      await connectOf(svg, 'Client');
    },
    /** The picker of the view's own menu, which holds no place in its order. */
    'Add…': async (svg: SVGSVGElement) => {
      act(() => {
        svg.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: 1,
            clientY: 1,
          }),
        );
      });
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Add…' }));
      await screen.findByRole('dialog', { name: 'Add to View' });
    },
  } as const;
  type Gesture = keyof typeof gestures;
  /** The concepts whose relationships a gesture reads, which come once its question may. */
  const readBy: Readonly<Record<Gesture, readonly string[]>> = {
    nesting: ['1202', '1214'],
    reconnect: [],
    connect: ['1337', '275'],
    picker: ['1368'],
    'picker of Client': ['1337'],
    'Add…': [],
  };

  const dialog = (name: string) => screen.queryByRole('dialog', { name });
  const pause = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
  const answer = async ([name, choice]: Question) => {
    const open = within(await screen.findByRole('dialog', { name }));
    if (name === PICKER[0]) {
      fireEvent.change(open.getByRole('searchbox'), { target: { value: 'Archisurance' } });
    }
    fireEvent.click(await open.findByRole('button', { name: choice }));
  };

  /**
   * Makes gestures and a drag behind them; the question of `first` comes before those of the others may,
   * which are let by `letOthers`.
   */
  const askAll = async (made: readonly Gesture[], first: Gesture, opens: Question) => {
    const stored = storedView();
    const gates: Partial<Record<Gesture, Gate>> = Object.fromEntries(
      made.map((each) => [each, gate()]),
    );
    server.use(
      http.get('*/api/models/:modelId/search', () =>
        HttpResponse.json(fixtures.searches['types=BusinessActor']),
      ),
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', async ({ params }) => {
        const conceptId = String(params.conceptId);
        const by = made.find((each) => readBy[each].includes(conceptId));
        await (by === undefined ? undefined : gates[by]?.passed);
        // One exists between Client and Archisurance, for Archi's New Connection question.
        const items =
          conceptId === '1337' || conceptId === '275'
            ? [associationOf('existing', { id: '275', name: 'Archisurance' }, conceptId)]
            : [];
        return HttpResponse.json({ items });
      }),
    );
    const sent = reconnects(gates.reconnect ?? gate());
    const svg = await showLayered();
    for (const each of made) {
      await gestures[each](svg);
    }
    await pause();
    dragMouse(svg, inObject(svg, '4081', 12, 12), inObject(svg, '4081', 20, 18));
    gates[first]?.open();
    // The picker of `Add…` hides what lies outside it from the accessibility tree.
    await screen.findByRole('dialog', { name: opens[0], hidden: true });
    const letOthers = async (...others: readonly Gesture[]) => {
      for (const each of others) {
        gates[each]?.open();
        await pause();
      }
    };
    return { stored, sent, letOthers };
  };

  it.each<readonly [Gesture, Gesture, Gesture, readonly Question[], readonly string[]]>([
    ['nesting', 'picker', 'nesting', [ARM, PICKER, ofPicker], ['compound', 'compound']],
    ['nesting', 'picker', 'picker', [PICKER, ARM, ofPicker], ['compound', 'compound']],
    ['nesting', 'connect', 'nesting', [ARM, CONNECT, EXISTING], ['compound', 'compound']],
    ['nesting', 'connect', 'connect', [CONNECT, ARM, EXISTING], ['compound', 'compound']],
    ['reconnect', 'picker', 'reconnect', [RECONNECT, PICKER, ofPicker], ['reconnect', 'compound']],
    ['reconnect', 'picker', 'picker', [PICKER, RECONNECT, ofPicker], ['reconnect', 'compound']],
    // One that is chosen looks for those that exist once the reconnect before it is made (#609).
    [
      'reconnect',
      'connect',
      'reconnect',
      [RECONNECT, CONNECT, EXISTING],
      ['reconnect', 'compound'],
    ],
    ['reconnect', 'connect', 'connect', [CONNECT, RECONNECT, EXISTING], ['reconnect', 'compound']],
    [
      'connect',
      'picker',
      'connect',
      [CONNECT, PICKER, EXISTING, ofPicker],
      ['compound', 'compound'],
    ],
    [
      'connect',
      'picker',
      'picker',
      [PICKER, CONNECT, ofPicker, EXISTING],
      ['compound', 'compound'],
    ],
  ])(
    'a %s and a %s, of which the %s asks first, are each answered and made',
    async (earlier, later, first, questions, makes) => {
      const [opens = ARM] = questions;
      const { stored, sent, letOthers } = await askAll([earlier, later], first, opens);
      await letOthers(first === earlier ? later : earlier);
      for (const question of questions) {
        await screen.findByRole('dialog', { name: question[0] });
        await pause();
        // One at a time.
        for (const [other] of questions) {
          expect(dialog(other) === null).toBe(other !== question[0]);
        }
        expect(sent).toEqual(sent.length === 0 ? [] : [makes[0]]);
        await answer(question);
      }
      await waitFor(() => {
        expect(sent).toEqual([...makes, 'setBounds']);
      });
      await waitFor(() => {
        expect(stored.statuses).toEqual(stored.sent.map(() => 200));
      });
    },
  );

  it('a picker that waits comes also when that of `Add…` is closed meanwhile', async () => {
    const { sent, letOthers } = await askAll(['nesting', 'picker', 'Add…'], 'nesting', ARM);
    await letOthers('picker');
    const add = await screen.findByRole('dialog', { name: 'Add to View' });
    fireEvent.click(within(add).getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(dialog('Add to View')).toBeNull();
    });
    await pause();
    for (const question of [ARM, PICKER, ofPicker]) {
      await answer(question);
    }
    // The canvas under the picker of `Add…` took no drag.
    await waitFor(() => {
      expect(sent).toEqual(['compound', 'compound']);
    });
  });

  it('a picker whose turn comes as that of `Add…` closes shows', async () => {
    const { sent, letOthers } = await askAll(['picker', 'Add…'], 'Add…', ['Add to View', 'Close']);
    targets.done = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    };
    await letOthers('picker');
    expect(dialog('Add to View')).toBeNull();
    await answer(PICKER);
    await answer(ofPicker);
    await waitFor(() => {
      expect(sent).toEqual(['compound']);
    });
  });

  it('a `⊕` for which one relationship is valid waits for no question', async () => {
    targets.one = true;
    const { sent, letOthers } = await askAll(['connect', 'picker'], 'picker', PICKER);
    await letOthers('connect');
    await waitFor(() => {
      expect(sent).toEqual(['compound']);
    });
    const open = await screen.findByRole('dialog', { name: PICKER[0] });
    fireEvent.click(within(open).getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(sent).toEqual(['compound', 'setBounds']);
    });
  });

  it.each([
    ['is open is closed', 'picker', 'nesting', PICKER],
    ['waits is not opened', 'nesting', 'picker', ARM],
  ] as const)(
    'a picker that %s when another one replaces it, and its turn is over',
    async (_name, first, second, opens) => {
      const { stored, sent, letOthers } = await askAll(
        ['nesting', 'picker', 'picker of Client'],
        first,
        opens,
      );
      await letOthers(second, 'picker of Client');
      // The question of the nesting comes before the second picker, and not over the first one.
      expect(dialog(PICKER[0])).toBeNull();
      expect(dialog('Connect from Client')).toBeNull();
      // From here on, the first one does not come back, not for a moment either.
      let cameBack = false;
      const seen = new MutationObserver(() => {
        cameBack ||= document.body.textContent.includes(PICKER[0]);
      });
      seen.observe(document.body, { childList: true, subtree: true });
      await answer(ARM);
      const other = await screen.findByRole('dialog', { name: 'Connect from Client' });
      seen.disconnect();
      expect(cameBack).toBe(false);
      fireEvent.click(within(other).getByRole('button', { name: 'Close' }));
      await waitFor(() => {
        expect(sent).toEqual(['compound', 'setBounds']);
      });
      await pause();
      expect(screen.queryAllByRole('dialog')).toEqual([]);
      expect(stored.statuses).toEqual([200, 200]);
    },
  );
});

describe('`⊕` and the relationships of its two ends (#609)', () => {
  const [CLIENT, ARCHISURANCE] = ['1337', '275'];
  const QUESTION = 'Connect Client to Archisurance';
  /** The Layered View, with an association from Client to Archisurance and its connection, or without. */
  const shown = async (related: boolean) => {
    const stored = storedView();
    stored.relate('r0', '1368', CLIENT, 'AssociationRelationship');
    if (related) {
      stored.relate('r1', CLIENT, ARCHISURANCE, 'AssociationRelationship');
      stored.byAnother.connect('c1', '4071', '4095', 'r1');
    }
    return { stored, svg: await showLayered() };
  };
  /** Chooses an entry of the menu of the connection, by the middle of its line. */
  const chooseOf = async (svg: SVGSVGElement, entry: string) => {
    const line = svg.querySelector('[data-id="c1"] polyline')?.getAttribute('points') ?? '';
    const [x = 0, y = 0, toX = 0, toY = 0] = line.split(/[ ,]/).map(Number);
    const at = windowPoint(svg, undefined, (x + toX) / 2, (y + toY) / 2);
    act(() => {
      const press = { bubbles: true, button: 2, pointerType: 'mouse', ...at };
      svg.dispatchEvent(new PointerEvent('pointerdown', press));
      svg.dispatchEvent(new MouseEvent('contextmenu', { cancelable: true, ...press }));
    });
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: entry }));
  };
  const connect = async (svg: SVGSVGElement) => {
    const client = onFigure(svg, 'Client');
    dragMouse(svg, client, client);
    await waitFor(() => {
      expect(svg.querySelector('[data-connect-handle]')).not.toBeNull();
    });
    dragMouse(svg, onHandle(svg), onFigure(svg, 'Archisurance'));
    await new Promise((resolve) => setTimeout(resolve, 50));
  };
  const press = async (dialog: string, name: string | RegExp) => {
    const found = await screen.findByRole('dialog', { name: dialog });
    fireEvent.click(within(found).getByRole('button', { name }));
  };
  const stores = async (stored: StoredView, ...types: readonly string[]) => {
    await waitFor(() => {
      expect(stored.statuses).toEqual(types.map(() => 200));
    });
    expect(stored.sent.map(({ type }) => type)).toEqual(types);
  };

  it.each([
    ['deleted', 'delete', 'Delete from Model'],
    ['turned round', 'invertRelationships', 'Invert Connection Direction'],
  ] as const)('makes a new one once it is %s', async (_name, type, entry) => {
    const { stored, svg } = await shown(true);
    const held = stored.holdStore(type);
    await chooseOf(svg, entry);
    if (type === 'delete') {
      await press('Delete', 'Yes');
    }
    await connect(svg);
    if (type === 'delete') {
      expect(screen.queryByRole('dialog', { name: QUESTION })).toBeNull();
    }
    held.open();
    await press(QUESTION, 'Associated to');
    await stores(stored, type, 'compound');
  });

  it('reads those of both as it is dragged over the other, and none for a selection (#307)', async () => {
    const read: string[] = [];
    const { svg } = await shown(false);
    server.use(
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', ({ params }) => {
        read.push(String(params.conceptId));
      }),
    );
    const client = onFigure(svg, 'Client');
    dragMouse(svg, client, client);
    await waitFor(() => {
      expect(svg.querySelector('[data-connect-handle]')).not.toBeNull();
    });
    await readsSettled();
    expect(read).toEqual([]);
    dragMouse(svg, onHandle(svg), onFigure(svg, 'Archisurance'), true);
    await waitFor(() => {
      expect(new Set(read)).toEqual(new Set([CLIENT, ARCHISURANCE]));
    });
  });

  it('offers the one that a `⊕` just before it made', async () => {
    const { stored, svg } = await shown(false);
    const held = stored.holdStore('compound');
    await connect(svg);
    await press(QUESTION, 'Associated to');
    await connect(svg);
    expect(screen.queryByRole('dialog', { name: QUESTION })).toBeNull();
    held.open();
    await press(QUESTION, 'Associated to');
    await press('New Connection', /^Reference/);
    await stores(stored, 'compound', 'addComponents');
  });

  it('offers one in reverse, from an element that the view does not show', async () => {
    server.use(
      http.get('*/api/models/:modelId/search', () =>
        HttpResponse.json(fixtures.searches['types=BusinessActor']),
      ),
    );
    const { stored, svg } = await shown(false);
    stored.relate('r2', '402', CLIENT, 'AssociationRelationship');
    fireEvent.click(
      within(await menuOf(svg, 'Client')).getByRole('menuitem', { name: 'Connect…' }),
    );
    const picker = within(await screen.findByRole('dialog', { name: 'Connect from Client' }));
    fireEvent.change(picker.getByRole('searchbox'), { target: { value: 'Board' } });
    fireEvent.click(await picker.findByRole('button', { name: 'Board, Business Actor' }));
    await press('Connect Client to Board', 'Associated from');
    await press('New Connection', /^Reference/);
    // The connection runs as the relationship does, or the view as stored refuses it.
    await stores(stored, 'compound');
    expect(stored.related()).toHaveLength(2);
  });
});

describe('a new object in a view of the touch shell (#602)', () => {
  const HALF = 'Half a na';
  /** A spot far outside the drawing. */
  const EMPTY = { clientX: -5000, clientY: -5000 };
  /** What the details name Insurant, whose own name the stored view does not know. */
  const INSURANT = '1368 (Business Service)';
  const fromClient = async (svg: SVGSVGElement) => {
    fireEvent.click(
      within(await menuOf(svg, 'Client')).getByRole('menuitem', { name: 'Connect…' }),
    );
    return within(await screen.findByRole('dialog', { name: 'Connect from Client' }));
  };
  const associated = async (dialog: string) => {
    const question = within(await screen.findByRole('dialog', { name: dialog }));
    fireEvent.click(question.getByRole('button', { name: 'Associated to' }));
  };
  const WAYS = [
    {
      way: 'a note of `Add…`',
      shows: 'Note',
      make: async (svg: SVGSVGElement) => {
        fireEvent.contextMenu(svg, { clientX: 1, clientY: 1 });
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Add…' }));
        const picker = within(await screen.findByRole('dialog', { name: 'Add to View' }));
        fireEvent.click(await picker.findByRole('button', { name: 'Note' }));
      },
    },
    {
      way: 'an element that `⊕` brings into the view',
      shows: '402 (Business Actor)',
      make: async (svg: SVGSVGElement) => {
        const picker = await fromClient(svg);
        // What is typed to find it is no going on.
        const search = picker.getByRole('searchbox');
        search.focus();
        fireEvent.input(search, { target: { value: 'Board' } });
        fireEvent.click(await picker.findByRole('button', { name: 'Board, Business Actor' }));
        await associated('Connect Client to Board');
      },
    },
  ];
  /** Answers the search of the picker with the business actors, and any concept without more. */
  const answerSearch = () => {
    server.use(
      http.get('*/api/models/:modelId/search', () =>
        HttpResponse.json(fixtures.searches['types=BusinessActor']),
      ),
      http.get('*/api/models/:modelId/concepts/:conceptId/:list', () =>
        HttpResponse.json({ items: [] }),
      ),
    );
  };
  const edited = (stored: StoredView, edits: number) =>
    waitFor(() => {
      expect(stored.statuses).toEqual(Array.from({ length: edits }, () => 200));
    });
  const key = (name: string) => {
    fireEvent.keyDown(window, { key: name, ctrlKey: true });
  };
  const heading = () =>
    screen.getByRole('complementary', { name: 'Details' }).querySelector('h2')?.textContent;
  /** Until what closed gave the focus back, which it does in the frame after. */
  const focusGivenBack = () =>
    act(async () => {
      for (let frame = 0; frame < 2; frame += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
    });
  /** Selects Insurant. */
  const goOn = async (svg: SVGSVGElement, named = INSURANT) => {
    dragMouse(svg, onFigure(svg, 'Insurant'), onFigure(svg, 'Insurant'));
    await waitFor(() => {
      expect(heading()).toBe(named);
    });
  };

  it.each(WAYS)(
    'of $way is selected only when they went on to nothing',
    async ({ make, shows }) => {
      answerSearch();
      const stored = storedView();
      stored.relate('r0', '1368', '1337', 'AssociationRelationship');
      const svg = await showLayered();
      await goOn(svg);

      await make(svg);
      stored.addConcept('402', 'element', 'BusinessActor');
      await edited(stored, 1);
      await waitFor(() => {
        expect(heading()).toBe(shows);
      });
      key('z');
      await edited(stored, 2);
      await readsSettled();

      // After its Redo they went on to another object, and type there.
      const reads = stored.holdReads();
      key('y');
      await goOn(svg);
      // The sheet is open already after a new note, whose text is edited there at once.
      const details = screen.queryByRole('toolbar', { name: /^Actions of/ });
      if (details !== null) {
        fireEvent.click(within(details).getByRole('button', { name: 'Details' }));
      }
      const sheet = within(screen.getByRole('complementary', { name: 'Details' }));
      const field = await sheet.findByLabelText<HTMLInputElement>('Name');
      field.focus();
      fireEvent.input(field, { target: { value: HALF } });
      await edited(stored, 3);
      reads.open();
      await readsSettled();
      expect(field.isConnected).toBe(true);
      expect(document.activeElement).toBe(field);
      expect(field.value).toBe(HALF);
      expect(notices()).toEqual([]);
    },
  );

  it.each(WAYS)('of $way is left alone when they went on before it shows', async ({ make }) => {
    answerSearch();
    const stored = storedView();
    const svg = await showLayered();
    const reads = stored.holdReads();
    await make(svg);
    stored.addConcept('402', 'element', 'BusinessActor');
    await edited(stored, 1);
    await goOn(svg, 'Insurant (Business Role)');
    reads.open();
    await readsSettled();
    expect(heading()).toBe('Insurant (Business Role)');
    expect(screen.queryByRole('textbox', { name: 'Label' })).toBeNull();
  });

  // Each gesture begins with a press that leaves the selection as it is.
  it.each([
    {
      way: 'a paste from the menu',
      shows: 'A note',
      make: async (svg: SVGSVGElement) => {
        fireEvent.pointerDown(svg, { clientX: 1, clientY: 1, button: 2, pointerType: 'mouse' });
        fireEvent.contextMenu(svg, { clientX: 1, clientY: 1 });
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Paste' }));
      },
    },
    {
      way: 'a note after a double click beside every figure',
      ofView: true,
      shows: 'Note',
      make: async (svg: SVGSVGElement) => {
        dragMouse(svg, EMPTY, EMPTY);
        fireEvent.doubleClick(svg, EMPTY);
        const picker = within(await screen.findByRole('dialog', { name: 'Add to View' }));
        fireEvent.click(await picker.findByRole('button', { name: 'Note' }));
      },
    },
    {
      way: 'a connection of `⊕`',
      shows: /Association relation/,
      make: async (svg: SVGSVGElement) => {
        dragMouse(svg, onHandle(svg), onFigure(svg, 'Archisurance'));
        await associated('Connect Insurant to Archisurance');
      },
    },
  ])(
    'of $way is selected when a field of the details had the focus before',
    async ({ make, shows, ofView }) => {
      answerSearch();
      const stored = storedView();
      stored.relate('r0', '1368', '1337', 'AssociationRelationship');
      onTestFinished(clearCopy);
      const bounds = { eClass: 'Bounds', x: 0, y: 0, width: 80, height: 60 };
      holdCopy({
        model: MODEL,
        viewClass: 'ArchimateDiagramModel',
        objects: [{ eClass: 'DiagramModelNote', id: 'copied', content: 'A note', bounds }],
        connections: [],
        concepts: [],
        profiles: [],
      });
      const svg = await showLayered();
      await goOn(svg);
      fireEvent.click(
        within(screen.getByRole('toolbar', { name: /^Actions of/ })).getByRole('button', {
          name: 'Details',
        }),
      );
      if (ofView === true) {
        dragMouse(svg, EMPTY, EMPTY);
        await waitFor(() => {
          expect(heading()).toBe('Layered View');
        });
      }
      const sheet = within(screen.getByRole('complementary', { name: 'Details' }));
      const field = await sheet.findByLabelText('Name');
      field.focus();
      // The object shows only after the menu or the picker closed and gave the focus back.
      const reads = stored.holdReads();
      await make(svg);
      await edited(stored, 1);
      await focusGivenBack();
      expect(document.querySelector('[role="menu"], [role="dialog"]')).toBeNull();
      reads.open();
      await waitFor(() => {
        expect(heading()).toMatch(shows);
      });
    },
  );

  it('is not selected in place of a name in place that the user began to edit meanwhile', async () => {
    const stored = storedView();
    const svg = await showLayered();
    await goOn(svg, 'Insurant (Business Role)');
    const reads = stored.holdReads();
    await WAYS[0]?.make(svg);
    await edited(stored, 1);
    fireEvent.keyDown(svg.closest('[data-view]') ?? svg, { key: 'F2' });
    const editor = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Label' });
    const { value } = editor;
    expect(value).not.toBe('');
    reads.open();
    await readsSettled();
    expect(screen.getByRole('textbox', { name: 'Label' })).toBe(editor);
    expect(editor.value).toBe(value);
    expect(document.activeElement).toBe(editor);
  });

  it('is not selected in place of the view that a tap beside every figure shows', async () => {
    const stored = storedView();
    const svg = await showLayered();
    await goOn(svg, 'Insurant (Business Role)');
    const reads = stored.holdReads();
    await WAYS[0]?.make(svg);
    await edited(stored, 1);
    dragMouse(svg, { clientX: 1, clientY: 1 }, { clientX: 1, clientY: 1 });
    await waitFor(() => {
      expect(heading()).toBe('Layered View');
    });
    reads.open();
    await readsSettled();
    expect(heading()).toBe('Layered View');
    expect(screen.queryByRole('textbox', { name: 'Label' })).toBeNull();
  });
});
