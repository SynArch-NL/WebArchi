// @vitest-environment happy-dom

// A question of a view that is behind another tab (#573): ARM's, Archi's New Connection question, the
// Magic Connector's menu, and the warning before a reconnect. The user learns of it by a message with a
// way to the view and by the title of its tab, the question opens once the view shows, and what waits
// behind it goes on after the answer. Each is held to what the app-api stores (`storedView.ts`).

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Operation, OperationRequest, OperationResult } from '@webarchi/app-api-client';
import { TREE_DRAG_FORMAT, treeDragModelFormat } from '@webarchi/editing';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { Workbench } from '../src/workbench/Workbench.tsx';
import { useBrowserDialogs } from './browserDialogs.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { conflictError } from './fixtures/operations.ts';
import { validation } from './fixtures/validation.ts';
import { gate, type Gate } from './gate.ts';
import {
  bringToFront,
  canvas,
  click,
  drag,
  drawNote,
  drawnAt,
  figure,
  FIRST,
  host,
  nextTask,
  open,
  openView,
  point,
  pointIn,
  row,
  SECOND,
  tellChange,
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
const { opened } = useBrowserDialogs();

const element = (id: string, concept: string, x: number) => ({
  eClass: 'DiagramModelArchimateObject',
  id,
  archimateElement: concept,
  bounds: { eClass: 'Bounds', x, y: 240, width: 120, height: 55 },
});
/** Answers the second view, and the relationships of every concept once the gate is opened. */
const secondView = (
  relations: Gate,
  ofClient: readonly unknown[] = [],
  groupName = 'Other group',
) => {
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
              name: groupName,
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
/** Presses, moves, and releases the pointer in the second view. */
const pointOther = (...steps: readonly (readonly ['down' | 'move' | 'up', number, number])[]) => {
  for (const [type, clientX, clientY] of steps) {
    otherCanvas()?.dispatchEvent(
      new PointerEvent(`pointer${type}`, {
        bubbles: true,
        button: 0,
        pointerId: 1,
        clientX,
        clientY,
      }),
    );
  }
};
/** Drags the group of the second view. */
const dragOther = () => {
  pointOther(['down', 300, 120], ['move', 312, 132], ['up', 312, 132]);
};
/** Presses an element of the second view. */
const clickOther = (x: number) => {
  pointOther(['down', x, 265], ['up', x, 265]);
};
/** Nests Client in ArchiSurance in the second view, for which ARM asks. */
const nestOther = () => {
  pointOther(['down', 60, 250], ['move', 330, 256], ['up', 330, 256]);
};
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
  /** Whether the edit that asks is under way, so that its view shows no read until the answer. */
  readonly keepsScene: boolean;
}
const ARM: Kind = {
  name: "ARM's question",
  ask: nest,
  role: 'dialog',
  title: 'New Relationship',
  answer: ['button', 'OK'],
  stores: 'compound',
  keepsScene: true,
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
    keepsScene: false,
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
    keepsScene: false,
  },
  {
    name: 'the warning before a reconnect',
    ask: reconnect,
    role: 'dialog',
    title: 'Reconnect',
    answer: ['button', 'Yes'],
    stores: 'reconnect',
    keepsScene: true,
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

  it('holds an Undo that a view opened meanwhile follows, which shows itself at once (#599)', async () => {
    const { stored } = await askBehindTab(ARM);
    closeTab(OTHER_NAME);
    await waitFor(() => {
      expect(tabs()).not.toContain(OTHER_NAME);
    });
    undo();
    // The Undo waits for the answer in the Layered View, and nothing of it is stored yet.
    await open(OTHER_NAME);
    await waitFor(() => {
      expect(otherCanvas()).not.toBeNull();
    });
    dragOther();
    await waitFor(() => {
      expect(messages()).toContainEqual(
        expect.stringContaining('an Undo or a Redo before it waits for your answer to a question'),
      );
    });
    expect(stored.sent).toEqual([]);
    // It reads what someone else changes meanwhile.
    const relations = gate();
    relations.open();
    secondView(relations, [], 'Renamed');
    tellChange('setAttributes');
    await waitFor(() => {
      expect(otherCanvas()?.textContent).toContain('Renamed');
    });
    // The nesting, and the Undo of it that waited.
    await answerNone(stored, 2);
    // It follows the Undo to its end, and takes changes again.
    await showOther();
    dragOther();
    await waitFor(() => {
      expect(types(stored)).toEqual(['reparentComponents', 'reparentComponents', 'setBounds']);
    });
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

  it.each(kinds.map((kind) => [kind.name, kind] as const))(
    '%s goes with its view behind another tab, is told of then, and opens again with it',
    async (_name, kind) => {
      const reads = gate();
      reads.open();
      const reconnected: Operation[] = [];
      const stored = await openBoth(reads, [association]);
      reconnects(reads, reconnected);
      kind.ask();
      await screen.findByRole(kind.role, { name: kind.title });
      expect(asking(LAYERED_NAME)).toBeUndefined();
      // As the browser's Back does, which an open question does not stop: the view opens without a press
      // on the page, which would close the menu.
      await open(OTHER_NAME);
      const message = await found(LAYERED_NAME);
      expect(screen.queryByRole(kind.role, { name: kind.title })).toBeNull();
      fireEvent.click(within(message).getByRole('button'));
      const again = await screen.findByRole(kind.role, { name: kind.title });
      // Opened as a modal dialog once more: off the page it was one no more.
      expect(opened()).toBe(kind.role === 'dialog' ? 2 : 0);
      const [role, name] = kind.answer;
      fireEvent.click(within(again).getByRole(role, { name }));
      await waitFor(() => {
        expect([...types(stored), ...reconnected.map(({ type }) => type)]).toEqual([kind.stores]);
      });
    },
  );

  it('is told of still when another one of its view is answered', async () => {
    const reads = gate();
    const stored = await openBoth(reads, [association]);
    // ARM's question and Archi's New Connection question: neither waits for the other.
    const [, connection] = kinds;
    nest();
    connection?.ask();
    await showOther();
    reads.open();
    await found(LAYERED_NAME);
    await showLayered();
    const newConnection = await screen.findByRole('dialog', { name: 'New Connection' });
    expect(await screen.findByRole('dialog', { name: 'New Relationship' })).toBeTruthy();
    fireEvent.click(within(newConnection).getByRole('button', { name: 'New' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'New Connection' })).toBeNull();
    });
    expect(asking(LAYERED_NAME)).toBeUndefined();
    await showOther();
    await found(LAYERED_NAME);
    expect(tabs()).toContain('Layered View (asks a question)');
    await showLayered();
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'New Relationship' })).getByRole('button', {
        name: 'None',
      }),
    );
    await waitFor(() => {
      expect(types(stored)).toEqual(['reparentComponents', 'compound']);
    });
    expect(asking(LAYERED_NAME)).toBeUndefined();
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 200]);
    });
  });
});

describe('what is made while a view asks behind another tab (#573)', () => {
  it('shows in the view in front, and the question is answered on what its own view shows', async () => {
    const reads = gate();
    const stored = await openBoth(reads);
    // The stored view knows the Layered View alone; the edits of the other one are answered here.
    const ofOther: Operation[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const { operation } = (await request.clone().json()) as OperationRequest;
        if (!JSON.stringify(operation).includes('"other-')) {
          return undefined;
        }
        ofOther.push(operation);
        return HttpResponse.json({
          dryRun: false,
          changed: true,
          valid: true,
          violations: [],
          versions: [],
          inverse: operation,
        } satisfies OperationResult);
      }),
    );
    await showOther();
    nestOther();
    // An edit of the view behind it, which waits for the answer and holds the reads as well.
    dragOther();
    await showLayered();
    const noteOf = (operation: Operation | undefined) =>
      String(
        operation?.type === 'addComponents' ? operation.components[0]?.object.id : 'no new object',
      );
    // A note made before the question comes, and one while it waits: each shows.
    drawNote();
    await waitFor(() => {
      expect(stored.statuses).toEqual([200]);
    });
    reads.open();
    await found(OTHER_NAME);
    await waitFor(() => {
      expect(figure(noteOf(stored.sent[0]))).not.toBeNull();
    });
    drawNote();
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 200]);
    });
    await waitFor(() => {
      expect(figure(noteOf(stored.sent[1]))).not.toBeNull();
    });
    expect(asking(OTHER_NAME)).toBeDefined();
    expect(ofOther).toEqual([]);
    await showOther();
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'New Relationship' })).getByRole('button', {
        name: 'None',
      }),
    );
    await waitFor(() => {
      expect(ofOther.map(({ type }) => type)).toEqual(['reparentComponents', 'setBounds']);
    });
    await settle();
  });

  /** Asks ARM's question of the Layered View behind the other tab, lets someone else change the view, and waits for its read. */
  const changedByAnother = async (change: (stored: StoredView) => void) => {
    const reads = gate();
    const stored = await openBoth(reads);
    nest();
    const nested = drawnAt(THIRD);
    await showOther();
    reads.open();
    await found(LAYERED_NAME);
    let read = false;
    const end = stored.onRead(() => {
      read = true;
    });
    change(stored);
    tellChange('addComponents');
    await waitFor(() => {
      expect(read).toBe(true);
    });
    end();
    await settle();
    await showLayered();
    const question = await screen.findByRole('dialog', { name: 'New Relationship' });
    // The view has the scene of its gesture, and nothing of what was read since.
    expect(drawnAt(THIRD)).toBe(nested);
    expect(figure('their-note')).toBeNull();
    fireEvent.click(within(question).getByRole('button', { name: 'None' }));
    await waitFor(() => {
      expect(stored.statuses).toHaveLength(1);
    });
    return stored;
  };

  it('leaves the view that asks as it was, also when someone else changes it, until the answer', async () => {
    const stored = await changedByAnother(({ byAnother }) => {
      byAnother.addNote('their-note', SECOND);
    });
    expect(stored.statuses).toEqual([200]);
    expect(stored.containerOf(THIRD)).toBe(SECOND);
    await waitFor(() => {
      expect(figure('their-note')).not.toBeNull();
    });
  });

  it.each(
    kinds.map((kind) => [kind.name, kind.keepsScene ? 'does not show' : 'shows', kind] as const),
  )(
    'in the view that asks (%s): it %s what someone else made meanwhile, before the answer',
    async (_name, _shows, kind) => {
      const reads = gate();
      const reconnected: Operation[] = [];
      const stored = await openBoth(reads, [association]);
      reconnects(reads, reconnected);
      kind.ask();
      await showOther();
      reads.open();
      await found(LAYERED_NAME);
      let read = false;
      const end = stored.onRead(() => {
        read = true;
      });
      // An end of the connection of Archi's question and of the menu is moved too, which is no conflict.
      stored.byAnother.addNote('their-note', SECOND);
      if (!kind.keepsScene) {
        stored.byAnother.place(CLIENT, { x: 30, y: 30, width: 120, height: 55 });
      }
      tellChange('addComponents');
      await waitFor(() => {
        expect(read).toBe(true);
      });
      end();
      await settle();
      await showLayered();
      const question = await screen.findByRole(kind.role, { name: kind.title });
      expect(figure('their-note') !== null).toBe(!kind.keepsScene);
      const [role, name] = kind.answer;
      fireEvent.click(within(question).getByRole(role, { name }));
      await waitFor(() => {
        expect([...types(stored), ...reconnected.map(({ type }) => type)]).toEqual([kind.stores]);
      });
      await waitFor(() => {
        expect(figure('their-note')).not.toBeNull();
      });
      expect(stored.statuses).not.toContain(409);
      await settle();
    },
  );

  it('is a conflict when someone else changed what the question is about', async () => {
    const stored = await changedByAnother(({ byAnother }) => {
      byAnother.place(THIRD, { x: 10, y: 10, width: 120, height: 55 });
    });
    expect(stored.statuses).toEqual([409]);
    await settle();
  });
});

describe('a new object in a view that is behind another tab by the time it shows (#602)', () => {
  /** The heading of the Properties, and not that of the hints. */
  const heading = () =>
    [...document.querySelectorAll('h2')].find((each) => each.closest('article') === null)
      ?.textContent;

  it('is there when the user goes back, and is not selected', async () => {
    const stored = await openBoth(gate());
    const reads = stored.holdReads();
    drawNote();
    await waitFor(() => {
      expect(stored.statuses).toEqual([200]);
    });
    await showOther();
    const before = heading();
    reads.open();
    await settle();
    expect(heading()).toBe(before);
    expect(screen.queryByRole('textbox', { name: 'Label' })).toBeNull();
    await showLayered();
    const [note] = stored.sent.flatMap((each) =>
      each.type === 'addComponents' ? each.components.map(({ object }) => String(object.id)) : [],
    );
    expect(figure(note ?? '')).not.toBeNull();
    expect(heading()).not.toBe('Note');
    expect(screen.queryByRole('textbox', { name: 'Label' })).toBeNull();
  });
});

describe('a text typed in the Properties while a view asks behind another tab (#573)', () => {
  const TYPED = 'Someone who buys.';
  /**
   * The documentation of Client as stored, whose next edit someone else may have overtaken, and the moves
   * of the second view, each of them with how often that view was read since.
   */
  const documentedClient = () => {
    const client = { documentation: '', sent: [] as string[], overtaken: false, moves: 0, read: 0 };
    const answer = (operation: Operation) =>
      HttpResponse.json({
        dryRun: false,
        changed: true,
        valid: true,
        violations: [],
        versions: [],
        inverse: operation,
      } satisfies OperationResult);
    server.use(
      http.get('*/api/models/:modelId/concepts/1337', () =>
        HttpResponse.json({
          ...fixtures.concepts['1337'],
          documentation: client.documentation,
        }),
      ),
      http.get(`*/api/models/:modelId/views/${OTHER}`, () => {
        client.read += 1;
        return undefined;
      }),
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const { operation } = (await request.clone().json()) as OperationRequest;
        if (operation.type === 'setDocumentation') {
          client.sent.push(operation.documentation);
          if (client.overtaken) {
            return HttpResponse.json(conflictError, { status: 409 });
          }
          client.documentation = operation.documentation;
          return answer(operation);
        }
        if (operation.type === 'setBounds' && JSON.stringify(operation).includes('"other-')) {
          client.moves += 1;
          client.read = 0;
          return answer(operation);
        }
        return undefined;
      }),
    );
    return client;
  };
  /** Drops a role from the model tree into Client, for which ARM asks. */
  const dropInto = () => {
    const event = new MouseEvent('drop', { bubbles: true, cancelable: true, ...pointIn(CLIENT) });
    Object.defineProperty(event, 'dataTransfer', {
      value: {
        types: [TREE_DRAG_FORMAT, treeDragModelFormat(fixtures.MODEL_ID)],
        dropEffect: 'move',
        getData: () =>
          JSON.stringify({
            modelId: fixtures.MODEL_ID,
            items: [{ id: '521', kind: 'element', type: 'BusinessRole' }],
          }),
      },
    });
    host().dispatchEvent(event);
  };
  /**
   * Selects Client in the view in front of the one that asks, as `ask` makes it, and types its
   * documentation.
   */
  const typeBehindQuestion = async (ask: () => void, between: () => void = () => undefined) => {
    const reads = gate();
    const stored = await openBoth(reads);
    const client = documentedClient();
    ask();
    await showOther();
    clickOther(80);
    reads.open();
    await found(LAYERED_NAME);
    between();
    const field = await screen.findByRole<HTMLTextAreaElement>('textbox', {
      name: 'Documentation:',
    });
    expect(field.value).toBe('');
    fireEvent.change(field, { target: { value: TYPED } });
    fireEvent.blur(field);
    return { stored, client, field };
  };
  /** Answers the question of the drop with no relationship, and waits until the object is stored. */
  const answerDrop = async (stored: StoredView) => {
    await showLayered();
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'New Relationship' })).getByRole('button', {
        name: 'None',
      }),
    );
    await waitFor(() => {
      expect(types(stored)).toEqual(['addComponents']);
    });
  };
  /** Moves Client, which stays selected, in the view in front, and waits for the reads after it. */
  const moveClient = async (client: { readonly moves: number; readonly read: number }) => {
    pointOther(['down', 60, 250], ['move', 72, 262], ['up', 72, 262]);
    await waitFor(() => {
      expect(client.moves).toBe(1);
      expect(client.read).toBeGreaterThan(0);
    });
    await settle();
  };

  it('stays in its field while its edit waits behind the question, and is stored after the answer', async () => {
    const { stored, client, field } = await typeBehindQuestion(dropInto);
    await moveClient(client);
    expect(asking(LAYERED_NAME)).toBeDefined();
    expect(client.sent).toEqual([]);
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe(TYPED);
    // Leaving the field again, and typing the same, asks for no second edit.
    fireEvent.focus(field);
    fireEvent.blur(field);
    await answerDrop(stored);
    await waitFor(() => {
      expect(client.sent).toEqual([TYPED]);
    });
    await settle();
  });

  it('stays in its field while its edit waits behind an Undo that waits for the answer', async () => {
    const { stored, client, field } = await typeBehindQuestion(nest, undo);
    client.read = 0;
    tellChange('addComponents');
    await waitFor(() => {
      expect(client.read).toBeGreaterThan(0);
    });
    await settle();
    expect(client.sent).toEqual([]);
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe(TYPED);
    // The nesting, and the Undo of it that waited.
    await answerNone(stored, 2);
    await waitFor(() => {
      expect(client.sent).toEqual([TYPED]);
    });
    await settle();
  });

  it('gives way to the stored text when its edit is refused in the end', async () => {
    const { stored, client, field } = await typeBehindQuestion(dropInto);
    await moveClient(client);
    client.documentation = 'Theirs.';
    client.overtaken = true;
    expect(field.value).toBe(TYPED);
    // The question ends with its view, so that the one in front, and the field, stay.
    closeTab(LAYERED_NAME);
    await waitFor(() => {
      expect(field.value).toBe('Theirs.');
    });
    expect(field.isConnected).toBe(true);
    expect(types(stored)).toEqual(['addComponents']);
    expect(client.sent).toEqual([TYPED]);
    expect(messages()).toContainEqual(expect.stringContaining('Change Documentation'));
    await settle();
  });

  /** Types in the documentation of Client and goes on with it: the field keeps the focus. */
  const typing = async () => {
    const field = await screen.findByRole<HTMLTextAreaElement>('textbox', {
      name: 'Documentation:',
    });
    field.focus();
    fireEvent.change(field, { target: { value: TYPED } });
    expect(document.activeElement).toBe(field);
    return field;
  };

  it('applies once as the user goes to the view that asks, and stays in its field (#571)', async () => {
    const reads = gate();
    const stored = await openBoth(reads);
    const client = documentedClient();
    dropInto();
    await showOther();
    clickOther(80);
    reads.open();
    await found(LAYERED_NAME);
    const field = await typing();
    fireEvent.click(screen.getByRole('button', { name: "Show the View 'Layered View'" }));
    const question = await screen.findByRole('dialog', { name: 'New Relationship' });
    await settle();
    // It waits behind the question, with its object still in the Properties.
    expect(client.sent).toEqual([]);
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe(TYPED);
    fireEvent.click(within(question).getByRole('button', { name: 'None' }));
    await waitFor(() => {
      expect(client.sent).toEqual([TYPED]);
    });
    expect(types(stored)).toEqual(['addComponents']);
    await settle();
  });

  it('applies once when the view that asks comes to the front by itself, as its question takes the focus (#571)', async () => {
    const reads = gate();
    const stored = await openBoth(reads);
    const client = documentedClient();
    dropInto();
    await showOther();
    await open('Business');
    await open('Actors');
    await waitFor(() => {
      expect(row('Client')).toBeTruthy();
    });
    fireEvent.click(row('Client'));
    reads.open();
    await found(LAYERED_NAME);
    const field = await typing();
    // The tab in front closes without a press on the page, as when the user's own delete of its view is
    // answered.
    closeTab(OTHER_NAME);
    const question = await screen.findByRole('dialog', { name: 'New Relationship' });
    await settle();
    expect(client.sent).toEqual([]);
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe(TYPED);
    fireEvent.click(within(question).getByRole('button', { name: 'None' }));
    await waitFor(() => {
      expect(client.sent).toEqual([TYPED]);
    });
    expect(types(stored)).toEqual(['addComponents']);
    await settle();
  });
});

describe('the mark on the tab of a view that asks behind another tab (#573)', () => {
  const MARKED = 'Layered View (asks a question)';
  const askAndGo = async () => {
    const reads = gate();
    const stored = await openBoth(reads);
    nest();
    await showOther();
    reads.open();
    await found(LAYERED_NAME);
    expect(tabs()).toContain(MARKED);
    return stored;
  };
  const kept = () => window.localStorage.getItem(LAYOUT_KEY) ?? '';

  it('is not in the kept layout, so a tab has none when the view opens again and cannot be read', async () => {
    const stored = await askAndGo();
    await waitFor(() => {
      expect(kept()).toContain(`view:${OTHER}`);
    });
    await settle();
    expect(kept()).toContain(`"title":"${LAYERED_NAME}"`);
    expect(kept()).not.toContain('asks a question');
    // The question ends with the workbench, and the nesting is stored without a relationship.
    cleanup();
    await waitFor(() => {
      expect(stored.statuses).toEqual([200]);
    });
    server.use(
      http.get('*/api/models/:modelId/views/:viewId', () =>
        HttpResponse.json({ code: 'StorageUnavailable', message: 'down' }, { status: 503 }),
      ),
    );
    renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
    await waitFor(() => {
      expect(tabs()).toContain(LAYERED_NAME);
    });
    await settle();
    expect(tabs()).toContain(LAYERED_NAME);
    expect(tabs()).not.toContain(MARKED);
  });

  it('does not go to the tab that takes its place when the view gets a new ID', async () => {
    const stored = await askAndGo();
    const read = gate();
    let newId = '';
    server.use(
      http.get('*/api/models/:modelId/validation', () =>
        HttpResponse.json({
          ...validation,
          invalidIds: [
            {
              kind: 'view',
              id: '4056',
              type: 'ArchimateDiagramModel',
              name: LAYERED_NAME,
              problem: 'WhiteSpace',
              version: 'v-view',
            },
          ],
        }),
      ),
      http.get('*/api/models/:modelId/views/:viewId', async ({ params }) => {
        if (params.viewId !== newId) {
          return undefined;
        }
        await read.passed;
        return HttpResponse.json({ code: 'ViewNotFound', message: 'gone' }, { status: 404 });
      }),
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const { operation } = (await request.clone().json()) as OperationRequest;
        if (operation.type !== 'changeId') {
          return undefined;
        }
        newId = operation.id;
        return HttpResponse.json({
          dryRun: false,
          changed: true,
          valid: true,
          violations: [],
          versions: [{ target: { kind: 'view', id: newId }, version: 'v-new' }],
          inverse: { ...operation, id: '4056', restore: true },
        } satisfies OperationResult);
      }),
    );
    fireEvent.keyDown(window, { code: 'Digit8', ctrlKey: true, shiftKey: true });
    const list = await screen.findByRole('region', { name: 'IDs to repair' });
    fireEvent.click(within(list).getByRole('button', { name: 'New ID for Layered View' }));
    // The question ends with the old tab, and the new one has not read the view yet.
    await waitFor(() => {
      expect(asking(LAYERED_NAME)).toBeUndefined();
    });
    expect(newId).not.toBe('');
    expect(tabs()).toContain(LAYERED_NAME);
    expect(tabs()).not.toContain(MARKED);
    read.open();
    await waitFor(() => {
      expect(stored.statuses).toHaveLength(1);
    });
    await settle();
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
