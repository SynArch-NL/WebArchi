// @vitest-environment happy-dom

// A question of a view that is behind another tab (#573): ARM's, Archi's New Connection question, the
// Magic Connector's menu, and the warning before a reconnect. The user learns of it by a message with a
// way to the view and by the title of its tab, the question opens once the view shows, and what waits
// behind it goes on after the answer. Each is held to what the app-api stores (`storedView.ts`).

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Operation, OperationRequest, OperationResult } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Workbench } from '../src/workbench/Workbench.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { gate, type Gate } from './gate.ts';
import {
  bringToFront,
  canvas,
  click,
  drag,
  drawNote,
  FIRST,
  host,
  nextTask,
  open,
  openView,
  point,
  pointIn,
  SECOND,
  THIRD,
  types,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { readsSettled, renderWithProviders, server } from './render.tsx';
import type { StoredView } from './storedView.ts';

/** The objects of Client and of ArchiSurance, and the connection that ends at the role beside Client. */
const [CLIENT, ARCHISURANCE, SERVING] = ['4071', '4095', '4150'];
/** The second view, which has the same two elements and a group. */
const OTHER = '4165';
const [LAYERED_NAME, OTHER_NAME] = ['Layered View', 'Actor Cooperation view'];
const LAYOUT_KEY = 'webarchi.workbench.layout.v1';

useLayeredView();
/** How many modal dialogs the test has opened. */
let opened = 0;
beforeEach(() => {
  opened = 0;
  // As the browsers do: a dialog that is not on the page cannot open.
  const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(function (
    this: HTMLDialogElement,
  ) {
    if (!this.isConnected) {
      throw new DOMException('The element is not in a Document.', 'InvalidStateError');
    }
    opened += 1;
    this.setAttribute('open', '');
  });
  return () => {
    showModal.mockRestore();
  };
});

const element = (id: string, concept: string, x: number) => ({
  eClass: 'DiagramModelArchimateObject',
  id,
  archimateElement: concept,
  bounds: { eClass: 'Bounds', x, y: 240, width: 120, height: 55 },
});
/** Answers the second view, and the relationships of every concept once the gate is opened. */
const secondView = (relations: Gate, ofClient: readonly unknown[] = []) => {
  const layered = fixtures.views['4056'];
  server.use(
    http.get(`*/api/models/:modelId/views/${OTHER}`, () =>
      HttpResponse.json({
        ...layered,
        view: {
          eClass: 'ArchimateDiagramModel',
          id: OTHER,
          name: OTHER_NAME,
          children: [
            {
              eClass: 'DiagramModelGroup',
              id: 'other-group',
              name: 'Other group',
              bounds: { eClass: 'Bounds', x: 40, y: 40, width: 400, height: 140 },
            },
            element('other-client', '1337', 40),
            element('other-archisurance', '275', 300),
          ],
        },
        views: [],
        labels: {},
        versions: { 'other-group': 'g-1', 'other-client': 'c-1', 'other-archisurance': 'a-1' },
      }),
    ),
    http.get('*/api/models/:modelId/concepts/:conceptId/relations', async ({ params }) => {
      await relations.passed;
      return HttpResponse.json({ items: params.conceptId === '1337' ? ofClient : [] });
    }),
  );
};
const otherCanvas = () => document.querySelector(`[data-view="${OTHER}"] svg`);
const tabs = () =>
  [...document.querySelectorAll('.dv-default-tab-content')].map((each) => each.textContent);
/** Shows the tab of a view by a press on it, as the user does. */
const showTab = async (title: string, shown: () => Element | null) => {
  const tab = [...document.querySelectorAll<HTMLElement>('.dv-default-tab')].find((each) =>
    each.textContent.startsWith(title),
  );
  if (tab === undefined) {
    throw new Error(`No tab ${title}`);
  }
  fireEvent.pointerDown(tab);
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
  await waitFor(() => {
    expect(shown()).not.toBeNull();
  });
};
const showOther = () => showTab(OTHER_NAME, otherCanvas);
const showLayered = () => showTab(LAYERED_NAME, canvas);
const closeTab = (title: string) => {
  const tab = [...document.querySelectorAll('.dv-default-tab')].find((each) =>
    each.textContent.startsWith(title),
  );
  fireEvent.click(tab?.querySelector('.dv-default-tab-action') ?? document.body);
};
/** Opens both views, and shows the Layered View; `relations` lets the relationships be read. */
const openBoth = async (relations: Gate, ofClient?: readonly unknown[]): Promise<StoredView> => {
  const stored = await openView();
  secondView(relations, ofClient);
  await open(OTHER_NAME);
  await waitFor(() => {
    expect(otherCanvas()).not.toBeNull();
  });
  await showLayered();
  return stored;
};

/** The messages of the workbench; the Properties show their own elsewhere. */
const messageElements = () => {
  const section = screen.queryByRole('region', { name: 'Messages' });
  return section === null ? [] : within(section).queryAllByRole('alert');
};
/** The message of a question that a view asks out of sight. */
const asking = (view: string) =>
  messageElements().find((each) =>
    each.textContent.includes(`The view '${view}' asks a question.`),
  );
const found = (view: string) =>
  waitFor(() => {
    const message = asking(view);
    if (message === undefined) {
      throw new Error(`No message of a question of ${view}`);
    }
    return message;
  });
const messages = () => messageElements().map((each) => each.textContent);
/** Waits as long as a question would need to open. */
const settle = async () => {
  await readsSettled();
  await act(nextTask);
};

const useTool = (name: string) => {
  fireEvent.click(
    within(screen.getByRole('complementary', { name: 'Palette' })).getByRole('button', { name }),
  );
};
const association = {
  relationship: {
    id: 'existing-association',
    kind: 'relationship',
    type: 'AssociationRelationship',
    name: '',
    label: 'Association relation',
    text: 'Association relation (Client - ArchiSurance)',
    usedInViews: false,
  },
  source: { id: '1337', kind: 'element', type: 'BusinessActor', name: 'Client', label: 'Client' },
  target: {
    id: '275',
    kind: 'element',
    type: 'BusinessActor',
    name: 'ArchiSurance',
    label: 'ArchiSurance',
  },
  direction: 'outgoing',
};
/** Nests a service's object in another service's, for which ARM asks. */
const nest = () => {
  const [from, to] = [pointIn(THIRD), pointIn(SECOND)];
  drag(THIRD, to.clientX - from.clientX + 10, to.clientY - from.clientY + 4);
};
/**
 * Answers ARM's question in its view with no relationship, and waits until the nesting is stored, with
 * the edits that waited behind it: `moves` in all. A test that ended before would leave them to the next.
 */
const answerNone = async (stored: StoredView, moves: number) => {
  await showLayered();
  fireEvent.click(
    within(await screen.findByRole('dialog', { name: 'New Relationship' })).getByRole('button', {
      name: 'None',
    }),
  );
  await waitFor(() => {
    expect(stored.statuses).toHaveLength(moves);
  });
  expect(stored.statuses).not.toContain(409);
  expect(new Set(types(stored))).toEqual(new Set(['reparentComponents']));
};
/** Answers what the stored view does not know: a reconnect, whose dry run says that it moves others. */
const reconnects = (dryRun: Gate, sent: Operation[]) => {
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const body = (await request.clone().json()) as OperationRequest;
      if (body.operation.type !== 'reconnect') {
        return undefined;
      }
      if (body.dryRun === true) {
        await dryRun.passed;
      } else {
        sent.push(body.operation);
      }
      return HttpResponse.json({
        dryRun: body.dryRun === true,
        changed: true,
        valid: true,
        violations: [],
        versions: [],
        inverse: body.operation,
        affectedViews: ['another-view'],
      } satisfies OperationResult);
    }),
  );
};
/** Drags the end of a connection to the object of Client. */
const reconnect = () => {
  const line = () => canvas()?.querySelector(`[data-id="${SERVING}"] polyline`);
  const points = (line()?.getAttribute('points') ?? '')
    .split(' ')
    .map((pair) => pair.split(',').map(Number));
  const [first = [], second = []] = points;
  const middle = {
    clientX: ((first[0] ?? 0) + (second[0] ?? 0)) / 2,
    clientY: ((first[1] ?? 0) + (second[1] ?? 0)) / 2,
  };
  point('pointerdown', middle);
  point('pointerup', middle);
  const last = points.at(-1) ?? [];
  const to = pointIn(CLIENT);
  point('pointerdown', { clientX: last[0] ?? 0, clientY: last[1] ?? 0 });
  point('pointermove', { clientX: to.clientX + 20, clientY: to.clientY + 8 });
  point('pointerup', { clientX: to.clientX + 20, clientY: to.clientY + 8 });
};

/** A kind of question: how a gesture brings it, what it opens, and an answer with what it stores. */
interface Kind {
  readonly name: string;
  readonly ask: () => void;
  readonly role: 'dialog' | 'menu';
  readonly title: string;
  readonly answer: readonly ['button' | 'menuitem', string];
  readonly stores: Operation['type'];
}
const ARM: Kind = {
  name: "ARM's question",
  ask: nest,
  role: 'dialog',
  title: 'New Relationship',
  answer: ['button', 'OK'],
  stores: 'compound',
};
const kinds: readonly Kind[] = [
  ARM,
  {
    name: "Archi's New Connection question",
    ask: () => {
      useTool('Association relation');
      click(CLIENT);
      click(ARCHISURANCE);
    },
    role: 'dialog',
    title: 'New Connection',
    answer: ['button', 'New'],
    stores: 'compound',
  },
  {
    name: "the Magic Connector's menu",
    ask: () => {
      useTool('Magic Connector');
      click(CLIENT);
      click(ARCHISURANCE);
    },
    role: 'menu',
    title: 'Magic Connector',
    answer: ['menuitem', 'Serves'],
    stores: 'compound',
  },
  {
    name: 'the warning before a reconnect',
    ask: reconnect,
    role: 'dialog',
    title: 'Reconnect',
    answer: ['button', 'Yes'],
    stores: 'reconnect',
  },
];

describe('a question of a view behind another tab (#573)', () => {
  /** Asks a question of the Layered View that comes once the other view is in front. */
  const askBehindTab = async (kind: Kind) => {
    const reads = gate();
    const reconnected: Operation[] = [];
    const stored = await openBoth(reads, [association]);
    reconnects(reads, reconnected);
    kind.ask();
    await showOther();
    expect(asking(LAYERED_NAME)).toBeUndefined();
    expect(tabs()).toContain(LAYERED_NAME);
    reads.open();
    await found(LAYERED_NAME);
    return { stored, sent: () => [...types(stored), ...reconnected.map(({ type }) => type)] };
  };

  it.each(kinds.map((kind) => [kind.name, kind] as const))(
    '%s is told of, opens as the view shows, and is answered there',
    async (_name, kind) => {
      const { sent } = await askBehindTab(kind);
      // The question itself waits for its view, and nothing opens over the other one.
      expect(screen.queryByRole(kind.role, { name: kind.title })).toBeNull();
      // The tab says so in words, which its accessible name has too.
      expect(tabs()).toContain('Layered View (asks a question)');
      expect(screen.getByRole('tab', { name: 'Layered View (asks a question)' })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: "Show the View 'Layered View'" }));
      const question = await screen.findByRole(kind.role, { name: kind.title });
      expect(canvas()).not.toBeNull();
      // In sight, it needs no message and no mark.
      await waitFor(() => {
        expect(asking(LAYERED_NAME)).toBeUndefined();
        expect(tabs()).toContain(LAYERED_NAME);
      });
      const [role, name] = kind.answer;
      fireEvent.click(within(question).getByRole(role, { name }));
      await waitFor(() => {
        expect(sent()).toEqual([kind.stores]);
      });
      // The focus is in the view that the message showed, as when the question opens in sight.
      expect(document.activeElement).toBe(host());
    },
  );

  it('opens too when the user goes back to its view by the tab', async () => {
    const { stored } = await askBehindTab(ARM);
    await answerNone(stored, 1);
    expect(asking(LAYERED_NAME)).toBeUndefined();
    expect(tabs()).toContain(LAYERED_NAME);
  });

  it('is told of once, by one message that stays while others come and go, and cannot be dismissed', async () => {
    const { stored } = await askBehindTab(ARM);
    const message = await found(LAYERED_NAME);
    expect(within(message).getAllByRole('button')).toHaveLength(1);
    undo();
    dragOther();
    await waitFor(() => {
      expect(messages()).toHaveLength(2);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    // The same element: a screen reader reads a message again when it comes again.
    expect(asking(LAYERED_NAME)).toBe(message);
    expect(messages()).toHaveLength(1);
    // The nesting, and the Undo of it that waited.
    await answerNone(stored, 2);
  });

  /** Drags the group of the other view. */
  const dragOther = () => {
    for (const [type, x, y] of [
      ['pointerdown', 300, 120],
      ['pointermove', 312, 132],
      ['pointerup', 312, 132],
    ] as const) {
      otherCanvas()?.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          button: 0,
          pointerId: 1,
          clientX: x,
          clientY: y,
        }),
      );
    }
  };

  it('holds an Undo, and a gesture that is not made for it says which view waits for an answer', async () => {
    const { stored } = await askBehindTab(ARM);
    undo();
    dragOther();
    await waitFor(() => {
      expect(messages()).toContain(
        "The change was not made: an Undo or a Redo before it waits for your answer to a question in the view 'Layered View'. Answer it there, and make the change again.×",
      );
    });
    expect(stored.sent).toEqual([]);
    // The nesting, and the Undo of it that waited.
    await answerNone(stored, 2);
  });

  it('is not named as what an Undo waits for that waits for something else', async () => {
    const reads = gate();
    const stored = await openBoth(reads);
    // In the other view, a question.
    await showOther();
    useTool('Magic Connector');
    clickOther(80);
    clickOther(340);
    await showLayered();
    reads.open();
    await found(OTHER_NAME);
    // Then, in the Layered View, an Order that waits for a new object, and an Undo of it.
    const note = stored.holdAnswer('addComponents');
    drawNote();
    await waitFor(() => {
      expect(types(stored)).toEqual(['addComponents']);
    });
    await bringToFront(FIRST);
    undo();
    drag(THIRD, 8, 6);
    await waitFor(() => {
      expect(messages()).toContainEqual(
        expect.stringContaining('an Undo or a Redo before it still waits for its turn'),
      );
    });
    note.open();
    await waitFor(() => {
      expect(stored.statuses).toHaveLength(3);
    });
  });

  /** Presses an element of the other view. */
  const clickOther = (x: number) => {
    for (const type of ['pointerdown', 'pointerup']) {
      otherCanvas()?.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          button: 0,
          pointerId: 1,
          clientX: x,
          clientY: 265,
        }),
      );
    }
  };

  it('of two views is told of for each, with a way to each', async () => {
    const reads = gate();
    const stored = await openBoth(reads);
    nest();
    await showOther();
    useTool('Magic Connector');
    clickOther(80);
    clickOther(340);
    // A third tab in front of both.
    await showTab('Models', () => document.querySelector('.dv-default-tab'));
    await open('Business Function View');
    await waitFor(() => {
      expect(otherCanvas()).toBeNull();
    });
    reads.open();
    await found(LAYERED_NAME);
    await found(OTHER_NAME);
    fireEvent.click(screen.getByRole('button', { name: `Show the View '${OTHER_NAME}'` }));
    const menu = await screen.findByRole('menu', { name: 'Magic Connector' });
    await waitFor(() => {
      expect(asking(OTHER_NAME)).toBeUndefined();
    });
    expect(asking(LAYERED_NAME)).toBeDefined();
    expect(tabs()).toEqual(expect.arrayContaining(['Layered View (asks a question)', OTHER_NAME]));
    fireEvent.keyDown(menu, { key: 'Escape' });
    await answerNone(stored, 1);
  });

  it('ends with its message when its tab is closed, and what waits behind it goes on', async () => {
    const { stored } = await askBehindTab(ARM);
    undo();
    closeTab(LAYERED_NAME);
    await waitFor(() => {
      expect(asking(LAYERED_NAME)).toBeUndefined();
    });
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 200]);
    });
    expect(types(stored)).toEqual(['reparentComponents', 'reparentComponents']);
  });

  it('ends with its message when a refusal of an edit before it drops it', async () => {
    const reads = gate();
    const stored = await openBoth(reads);
    const refusal = stored.holdStore('setBounds');
    stored.refuse('setBounds');
    drag(FIRST, 8, 6);
    await waitFor(() => {
      expect(types(stored)).toEqual(['setBounds']);
    });
    nest();
    await showOther();
    reads.open();
    await found(LAYERED_NAME);
    refusal.open();
    await waitFor(() => {
      expect(asking(LAYERED_NAME)).toBeUndefined();
    });
    expect(tabs()).toContain(LAYERED_NAME);
    expect(messages()).toContainEqual(
      expect.stringContaining('The edit of this view after it was not done either.'),
    );
    await showLayered();
    await settle();
    expect(screen.queryByRole('dialog', { name: 'New Relationship' })).toBeNull();
    expect(types(stored)).toEqual(['setBounds']);
  });

  it('is told of too when its view goes behind another tab while it is open, and opens again with it', async () => {
    const reads = gate();
    reads.open();
    const stored = await openBoth(reads);
    nest();
    await screen.findByRole('dialog', { name: 'New Relationship' });
    expect(asking(LAYERED_NAME)).toBeUndefined();
    // As the browser's Back does, which the open question does not stop.
    await showOther();
    await found(LAYERED_NAME);
    await showLayered();
    const again = await screen.findByRole<HTMLDialogElement>('dialog', {
      name: 'New Relationship',
    });
    expect(again.open).toBe(true);
    // Opened as a modal dialog once more: off the page it was one no more.
    expect(opened).toBe(2);
    await answerNone(stored, 1);
  });
});

/** A node of the grid in the kept layout, as dockview writes it. */
interface KeptNode {
  readonly type: 'branch' | 'leaf';
  readonly data: unknown;
  readonly size?: number;
}
interface KeptLeaf {
  readonly views: readonly string[];
  readonly activeView?: string;
  readonly id: string;
}
/** Puts the second view in an area of its own beside the first one, in the kept layout. */
const splitKeptLayout = () => {
  const layout = JSON.parse(window.localStorage.getItem(LAYOUT_KEY) ?? 'null') as {
    readonly grid: { readonly root: KeptNode };
  };
  const other = `view:${OTHER}`;
  const split = (node: KeptNode): KeptNode[] => {
    if (node.type === 'branch') {
      return [{ ...node, data: (node.data as readonly KeptNode[]).flatMap(split) }];
    }
    const leaf = node.data as KeptLeaf;
    return leaf.views.includes(other)
      ? [
          {
            ...node,
            data: {
              ...leaf,
              views: leaf.views.filter((id) => id !== other),
              activeView: 'view:4056',
            },
          },
          { ...node, data: { views: [other], activeView: other, id: 'beside' } },
        ]
      : [node];
  };
  const [root] = split(layout.grid.root);
  window.localStorage.setItem(
    LAYOUT_KEY,
    JSON.stringify({ ...layout, grid: { ...layout.grid, root } }),
  );
};

it('a question of a view beside the one that the user works in opens at once, with no message (#573)', async () => {
  const reads = gate();
  const stored = await openBoth(reads);
  await waitFor(() => {
    expect(window.localStorage.getItem(LAYOUT_KEY)).toContain(`view:${OTHER}`);
  });
  cleanup();
  splitKeptLayout();
  renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
  await waitFor(() => {
    expect(canvas()).not.toBeNull();
    expect(otherCanvas()).not.toBeNull();
  });
  await readsSettled();
  nest();
  // The other view is the active one when the question comes.
  await showTab(OTHER_NAME, otherCanvas);
  expect(canvas()).not.toBeNull();
  reads.open();
  await screen.findByRole('dialog', { name: 'New Relationship' });
  await settle();
  expect(asking(LAYERED_NAME)).toBeUndefined();
  expect(tabs()).toContain(LAYERED_NAME);
  await answerNone(stored, 1);
});
