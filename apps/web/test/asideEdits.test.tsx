// @vitest-environment happy-dom

// The edits of a view that asks a question behind another tab step aside (#567): the edit that asks and
// the later ones of its view. To everything else they are then as if they were not asked for yet, and with
// the answer they are asked for again, at the end of the line. What happens elsewhere meanwhile is held to
// that here: an Undo or a Redo, also one that is refused, an earlier edit of the same view, and what goes by
// what waits. That the line never stops, whatever two views ask for, is in `lineOfTwoViews.test.tsx`.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type {
  CopySnapshot,
  Operation,
  OperationRequest,
  OperationResult,
} from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, onTestFinished } from 'vitest';

import {
  useEditingActions,
  useEditingRest,
  type AskedEdit,
  type EditingActions,
} from '../src/editing/EditingContext.tsx';
import { OpenModel } from '../src/model/OpenModel.tsx';
import { clearCopy } from '../src/views/clipboard.ts';
import { useBrowserDialogs } from './browserDialogs.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { conflictError } from './fixtures/operations.ts';
import { gate, type Gate } from './gate.ts';
import {
  AFTER,
  bringToFront,
  canvas,
  choose,
  click,
  drag,
  drawnAt,
  drop,
  figure,
  FIRST,
  host,
  nextTask,
  OUTSIDE,
  pointIn,
  redo,
  SECOND,
  storedAndRead,
  storedAt,
  tellChange,
  THIRD,
  turnRound,
  types,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { editLabel, typeName } from './readFirst.ts';
import { renderWithProviders, server } from './render.tsx';
import {
  answerOther,
  asking,
  clickOther,
  dragOther,
  found,
  LAYERED_NAME,
  messages,
  nestOther,
  openBoth,
  OTHER_NAME,
  secondView,
  settle,
  showLayered,
  showOther,
} from './secondView.ts';
import { LAYERED, SERVICES, type StoredView } from './storedView.ts';
import {
  ARM,
  association,
  CLIENT,
  holdClient,
  MAGIC_OF_SERVICES,
  nest,
  NEW_CONNECTION,
  RECONNECT,
  reconnects,
  SERVING,
  useTool,
} from './viewQuestions.ts';

useLayeredView();
useBrowserDialogs();

/** Answers a question in the view in front. */
const answer = async (title: string, name: string) => {
  fireEvent.click(
    within(await screen.findByRole('dialog', { name: title })).getByRole('button', { name }),
  );
};
/** Answers the relationships of a concept once the gate is opened: none. */
const holdRelationsOf = (concept: string) => {
  const read = gate();
  server.use(
    http.get(`*/api/models/:modelId/concepts/${concept}/relations`, async () => {
      await read.passed;
      return HttpResponse.json({ items: [] });
    }),
  );
  return read;
};
/** Answers what is copied once the gate is opened: a note. The test leaves no copy. */
const answerCopies = (copied: Gate) => {
  onTestFinished(clearCopy);
  server.use(
    http.post('*/api/models/:modelId/views/:viewId/snapshot', async () => {
      await copied.passed;
      return HttpResponse.json({
        model: fixtures.MODEL_ID,
        viewClass: 'ArchimateDiagramModel',
        objects: [
          {
            eClass: 'DiagramModelNote',
            id: 'copied-note',
            content: 'A note',
            bounds: { eClass: 'Bounds', x: 0, y: 0, width: 80, height: 60 },
          },
        ],
        connections: [],
        concepts: [],
        profiles: [],
      } satisfies CopySnapshot);
    }),
  );
};
/**
 * Asks ARM's question for a nesting of the Layered View behind the other tab, after `before` was stored and
 * read; `after` is made right after the nesting.
 */
const askBehind = async (
  before: (() => void) | readonly (() => void)[] = [],
  after: () => void | Promise<void> = () => undefined,
) => {
  const reads = gate();
  const stored = await openBoth(reads);
  for (const edit of [before].flat()) {
    await storedAndRead(stored, edit);
  }
  const was = drawnAt(THIRD);
  nest();
  const nested = drawnAt(THIRD);
  await after();
  await showOther();
  reads.open();
  await found(LAYERED_NAME);
  return { stored, was, nested };
};
const statuses = (stored: StoredView, ...expected: readonly number[]) =>
  waitFor(() => {
    expect(stored.statuses).toEqual(expected);
  });

describe('an Undo waits for what is before it in the line, and for nothing else (#567)', () => {
  it('not for an edit made in another view behind it, which waits for the Undo itself', async () => {
    const reads = gate();
    reads.open();
    const stored = await openBoth(reads);
    const ofOther = answerOther();
    await showOther();
    useTool('Format Painter (empty)');
    clickOther(80);
    await screen.findByRole('button', { name: 'Format Painter (primed)' });
    await showLayered();
    const ofDropped = holdRelationsOf('1202');
    drop('1202', OUTSIDE);
    undo();
    await showOther();
    clickOther(340);
    await act(nextTask);
    expect([stored.sent, ofOther]).toEqual([[], []]);
    ofDropped.open();
    await statuses(stored, 200, 200);
    expect(types(stored)).toEqual(['addComponents', 'delete']);
    await waitFor(() => {
      expect(ofOther).toHaveLength(1);
    });
    // The line goes on after that.
    dragOther();
    await waitFor(() => {
      expect(ofOther).toHaveLength(2);
    });
    await settle();
  });

  it('nor for an earlier edit of the view that asks, which is stored in its place meanwhile', async () => {
    const [reads, ofClient] = [gate(), gate()];
    const stored = await openBoth(reads);
    const ofOther = answerOther();
    holdClient(ofClient);
    const ofDropped = holdRelationsOf('1202');
    drop('1202', OUTSIDE);
    NEW_CONNECTION.ask();
    await showOther();
    ofClient.open();
    await found(LAYERED_NAME);
    dragOther();
    await act(nextTask);
    expect([stored.sent, ofOther]).toEqual([[], []]);
    ofDropped.open();
    await statuses(stored, 200);
    undo();
    dragOther();
    await waitFor(() => {
      expect(ofOther).toHaveLength(3);
    });
    expect(asking(LAYERED_NAME)).toBeDefined();
    await showLayered();
    await answer(NEW_CONNECTION.title, 'New');
    await statuses(stored, 200, 200);
    expect(types(stored)).toEqual(['addComponents', 'compound']);
    await settle();
  });

  it('nor for a rename in place behind the question, which is stored after the answer', async () => {
    const { stored } = await askBehind([], async () => {
      (await editLabel())('answered');
      typeName(screen.getByRole('textbox', { name: 'Label' }));
    });
    const other = answerOther();
    dragOther();
    undo();
    await waitFor(() => {
      expect(other).toHaveLength(2);
    });
    expect(stored.sent).toEqual([]);
    await showLayered();
    await answer(ARM.title, 'None');
    await statuses(stored, 200, 200);
    expect(types(stored)).toEqual(['reparentComponents', 'rename']);
    await settle();
  });

  it('nor does a paste before the edit that asks wait for the answer', async () => {
    const reads = gate();
    const stored = await openBoth(reads);
    const copied = gate();
    answerCopies(copied);
    click(FIRST);
    fireEvent.keyDown(host(), { key: 'c', ctrlKey: true });
    fireEvent.keyDown(host(), { key: 'v', ctrlKey: true });
    MAGIC_OF_SERVICES.ask();
    await showOther();
    reads.open();
    await found(LAYERED_NAME);
    copied.open();
    await statuses(stored, 200);
    expect(asking(LAYERED_NAME)).toBeDefined();
    await showLayered();
    fireEvent.keyDown(await screen.findByRole('menu', { name: 'Magic Connector' }), {
      key: 'Escape',
    });
    await settle();
    expect(stored.statuses).toEqual([200]);
  });
});

/** Moves an object a little, or out of its container. */
const move = (id: string) => () => {
  drag(id, 8, 6);
};
const takeOut = (id: string) => () => {
  const at = pointIn(id);
  drag(id, OUTSIDE.clientX - at.clientX, OUTSIDE.clientY - at.clientY);
};
/** The points of the line that the Layered View draws for a connection. */
const lineOf = (id: string) =>
  canvas()?.querySelector(`[data-id="${id}"] polyline`)?.getAttribute('points');
/** That the Layered View draws the services where they are stored. */
const expectDrawnAsStored = (stored: StoredView) => {
  const services = [FIRST, SECOND, THIRD];
  expect(services.map(drawnAt)).toEqual(services.map((id) => storedAt(stored, id)));
};
const chooseRouter = async (name: string) => {
  await choose(FIRST, ['View menu', /^Connection Router/]);
  const routers = await screen.findByRole('menu', { name: 'Connection Router' });
  fireEvent.click(within(routers).getByRole('menuitemradio', { name }));
};

describe('an Undo made elsewhere of what the edits that wait behind another tab have nothing to do with (#567)', () => {
  it('is done before them, and the view shows them on what it leaves', async () => {
    const { stored, was, nested } = await askBehind(move(FIRST));
    // From here on no read corrects what the view draws.
    const reads = stored.holdReads();
    undo();
    await statuses(stored, 200, 200);
    await showLayered();
    await screen.findByRole('dialog', { name: ARM.title });
    expect([FIRST, THIRD].map(drawnAt)).toEqual([storedAt(stored, FIRST), nested]);
    await answer(ARM.title, 'None');
    await act(nextTask);
    drag(THIRD, 8, 6);
    await statuses(stored, 200, 200, 200, 200);
    expectDrawnAsStored(stored);
    undo();
    await statuses(stored, 200, 200, 200, 200, 200);
    expect(drawnAt(THIRD)).toBe(nested);
    // The Undo of the nesting goes back to what the Undo of the move left, not to the move.
    undo();
    await statuses(stored, 200, 200, 200, 200, 200, 200);
    expect(drawnAt(THIRD)).toBe(was);
    expectDrawnAsStored(stored);
    reads.open();
    await settle();
    expectDrawnAsStored(stored);
  });

  it('keeps what they store known: the router that one of them set is chosen back before a read', async () => {
    const { stored } = await askBehind(move(FIRST), () => chooseRouter('Manhattan'));
    const reads = stored.holdReads();
    undo();
    await statuses(stored, 200, 200);
    await showLayered();
    await answer(ARM.title, 'None');
    await statuses(stored, 200, 200, 200, 200);
    await chooseRouter('Manual');
    await statuses(stored, 200, 200, 200, 200, 200);
    expect(stored.sent.slice(-2)).toMatchObject([
      { type: 'setConnectionRouter', connectionRouterType: 2 },
      { type: 'setConnectionRouter', connectionRouterType: 0 },
    ]);
    reads.open();
    await settle();
  });

  it('is what a refusal of one of them goes back to', async () => {
    const { stored, was } = await askBehind(move(FIRST));
    const reads = stored.holdReads();
    undo();
    await statuses(stored, 200, 200);
    await showLayered();
    stored.refuse('reparentComponents');
    await answer(ARM.title, 'None');
    await statuses(stored, 200, 200, 409);
    await act(nextTask);
    expect(drawnAt(THIRD)).toBe(was);
    expectDrawnAsStored(stored);
    reads.open();
    await settle();
  });

  it.each([
    ['refused', 409],
    ['lost', 0],
  ] as const)(
    'and that is %s takes nothing away of them: the question stays, and its edit is stored with the answer',
    async (outcome, status) => {
      const { stored, nested } = await askBehind(move(FIRST));
      if (outcome === 'refused') {
        stored.refuse('setBounds');
      } else {
        stored.loseAnswer('setBounds');
      }
      undo();
      await waitFor(() => {
        expect(messages()).toHaveLength(2);
      });
      await settle();
      expect(messages().join(' ')).not.toMatch(/not done/);
      expect(asking(LAYERED_NAME)).toBeDefined();
      await showLayered();
      await screen.findByRole('dialog', { name: ARM.title });
      expect(drawnAt(THIRD)).toBe(nested);
      await answer(ARM.title, 'None');
      await statuses(stored, 200, status, 200);
      expect([types(stored).at(-1), stored.containerOf(THIRD)]).toEqual([
        'reparentComponents',
        SECOND,
      ]);
      await settle();
      expectDrawnAsStored(stored);
    },
  );
});

/** A step made elsewhere that has to do with what waits: what was made before it, and what waits. */
interface Meeting {
  readonly name: string;
  readonly before: (stored: StoredView) => void | Promise<void>;
  readonly waits: (stored: StoredView, reads: Gate) => void | Promise<void>;
  /** How many edits wait. */
  readonly count: number;
  readonly title?: string;
  readonly redone?: boolean;
}
const nestAnd =
  (next: (stored: StoredView) => void | Promise<void>) => async (view: StoredView) => {
    nest();
    await next(view);
  };
const press = (id: string, key: string, ctrlKey = false) => {
  click(id);
  fireEvent.keyDown(host(), { key, ctrlKey });
};
/** Connects two services by another user's hand, which the view shows. */
const connectServices = async (stored: StoredView) => {
  stored.relate('r1', '1202', '1226', 'AssociationRelationship');
  stored.byAnother.connect('c1', SECOND, FIRST, 'r1');
  tellChange('addComponents');
  await waitFor(() => {
    expect(figure('c1')).not.toBeNull();
  });
};
const meetings: readonly Meeting[] = [
  {
    name: 'puts an object back in the container that it was dragged out of, and a drag of it waits',
    before: takeOut(FIRST),
    waits: nestAnd(move(FIRST)),
    count: 2,
  },
  { name: 'moves the object whose nesting waits', before: move(THIRD), waits: nest, count: 1 },
  {
    name: 'takes an object away, and a drag of it waits',
    before: () => {
      drop('1202', OUTSIDE);
    },
    waits: nestAnd((stored) => {
      move(stored.childrenOf(LAYERED).at(-1) ?? '')();
    }),
    count: 2,
  },
  {
    name: 'puts an object back in a container, and a Delete from View of that waits',
    before: takeOut(FIRST),
    waits: nestAnd(() => {
      press(SERVICES, 'Delete');
    }),
    count: 2,
  },
  {
    name: 'puts an object back in a container, and a Cut of that waits, which does not show yet',
    before: takeOut(FIRST),
    waits: (_stored, reads) => {
      answerCopies(reads);
      nest();
      press(SERVICES, 'x', true);
    },
    count: 2,
  },
  {
    name: 'moves the object that a reconnect goes to, which asks its question and does not show yet',
    before: move(CLIENT),
    waits: (_stored, dryRun) => {
      reconnects(dryRun);
      RECONNECT.ask();
    },
    count: 1,
    title: RECONNECT.title,
  },
  {
    name: 'moves an object at the end of a connection, and a turn of that waits, which does not show yet',
    before: async (stored) => {
      await connectServices(stored);
      move(FIRST)();
    },
    waits: nestAnd(() => turnRound('c1')),
    count: 2,
  },
  {
    name: 'sets the Connection Router, and another choice of it waits',
    before: () => chooseRouter('Manhattan'),
    waits: nestAnd(() => chooseRouter('Manual')),
    count: 2,
  },
  {
    name: 'is a Redo, which takes an object out of its container again, and a drag of it waits',
    before: async (stored) => {
      takeOut(FIRST)();
      await statuses(stored, 200);
      undo();
    },
    waits: nestAnd(move(FIRST)),
    count: 2,
    redone: true,
  },
];

describe('an Undo or a Redo made elsewhere that has to do with an edit that waits behind another tab (#567)', () => {
  /** Makes what waits, behind the other tab, and then the step elsewhere, with the reads of the view held. */
  const meet = async ({ before, waits, redone = false }: Meeting) => {
    const [opened, reads] = [gate(), gate()];
    opened.open();
    const stored = await openBoth(opened);
    await storedAndRead(stored, () => before(stored));
    secondView(reads);
    await waits(stored, reads);
    await showOther();
    reads.open();
    await found(LAYERED_NAME);
    const held = stored.holdReads();
    return { stored, held, sent: stored.sent.length, step: redone ? redo : undo };
  };
  const notice = (count: number) =>
    count === 1
      ? `The edit that waited in the view '${LAYERED_NAME}' was not done: an Undo or a Redo changed what it was made on.`
      : `The ${String(count)} edits that waited in the view '${LAYERED_NAME}' were not done: an Undo or a Redo changed what they were made on.`;

  it.each(meetings)('$name: all that waits is dropped, with a notice', async (meeting) => {
    const { stored, held, sent, step } = await meet(meeting);
    step();
    await waitFor(() => {
      expect(stored.statuses).toHaveLength(sent + 1);
    });
    expect(messages()).toEqual([expect.stringContaining(notice(meeting.count))]);
    await showLayered();
    await act(nextTask);
    expect(screen.queryByRole('dialog', { name: meeting.title ?? ARM.title })).toBeNull();
    // Without a read, the view draws what is stored, and its next edit is made on that.
    expectDrawnAsStored(stored);
    move(SECOND)();
    await waitFor(() => {
      expect(stored.statuses).toHaveLength(sent + 2);
    });
    expect(stored.statuses.at(-1)).toBe(200);
    expectDrawnAsStored(stored);
    held.open();
    await settle();
    expectDrawnAsStored(stored);
    expect(messages()).toHaveLength(1);
  });

  it.each([
    ['refused', 409],
    ['lost', 0],
  ] as const)(
    'drops them also when it is %s in its turn: they do not come back',
    async (outcome, status) => {
      const { stored, held, sent, step } = await meet({
        name: '',
        before: takeOut(FIRST),
        waits: nestAnd(move(FIRST)),
        count: 2,
      });
      if (outcome === 'refused') {
        stored.refuse('reparentComponents');
      } else {
        stored.loseAnswer('reparentComponents');
      }
      step();
      await waitFor(() => {
        expect(stored.statuses.at(-1)).toBe(status);
      });
      await waitFor(() => {
        expect(messages().length).toBeGreaterThan(1);
      });
      expect(messages().join(' ')).toContain(notice(2));
      if (outcome === 'lost') {
        // What is stored is known with the next read, and until then the view takes no change.
        held.open();
        await settle();
      }
      await showLayered();
      await act(nextTask);
      expect(screen.queryByRole('dialog')).toBeNull();
      expectDrawnAsStored(stored);
      move(FIRST)();
      await waitFor(() => {
        expect(stored.statuses).toHaveLength(sent + 2);
      });
      expect(stored.statuses.at(-1)).toBe(200);
      held.open();
      await settle();
      expectDrawnAsStored(stored);
    },
  );

  it.each<readonly [string, Meeting['before']]>([
    [
      'was handed over',
      async (stored) => {
        await connectServices(stored);
        await storedAndRead(stored, () => turnRound('c1'));
      },
    ],
    [
      'came to nothing',
      async () => {
        server.use(
          http.post(
            '*/api/models/:modelId/views/:viewId/snapshot',
            () => new HttpResponse(null, { status: 503 }),
          ),
        );
        press(FIRST, 'x', true);
        await waitFor(() => {
          expect(messages()).toEqual([expect.stringContaining('Cut was not done')]);
        });
      },
    ],
  ])(
    'leaves what waits when it has to do only with an edit before that, which %s',
    async (_, first) => {
      const { stored, held, sent, step } = await meet({
        name: '',
        before: async (view) => {
          await first(view);
          await storedAndRead(view, move(FIRST));
        },
        waits: nest,
        count: 1,
      });
      step();
      await waitFor(() => {
        expect(stored.statuses).toHaveLength(sent + 1);
      });
      expect(messages().join(' ')).not.toContain('waited in the view');
      await showLayered();
      await answer(ARM.title, 'None');
      await waitFor(() => {
        expect(stored.statuses).toHaveLength(sent + 2);
      });
      expectDrawnAsStored(stored);
      held.open();
      await settle();
    },
  );

  it('drops them once, also when the next one, which has to do with them too, comes at once', async () => {
    const { stored } = await meet({
      name: '',
      before: async (view) => {
        await storedAndRead(view, move(CLIENT));
        await storedAndRead(view, move(CLIENT));
      },
      waits: (_, dryRun) => {
        reconnects(dryRun);
        RECONNECT.ask();
      },
      count: 1,
    });
    // Both wait for an edit of the view in front that still reads.
    const ofOther = answerOther();
    const ofDropped = holdRelationsOf('1202');
    drop('1202', OUTSIDE, document.querySelector<HTMLElement>('[data-view="4165"]') ?? undefined);
    undo();
    undo();
    undo();
    ofDropped.open();
    await statuses(stored, 200, 200, 200, 200);
    expect(ofOther).toHaveLength(2);
    expect(messages()).toEqual([expect.stringContaining(notice(1))]);
  });

  it('drops one that was answered while it waited itself, and nothing is drawn of that', async () => {
    const { stored, held } = await meet({
      name: '',
      before: move(CLIENT),
      waits: (_, dryRun) => {
        reconnects(dryRun);
        RECONNECT.ask();
      },
      count: 1,
    });
    // It waits for an edit of the view in front that still reads.
    answerOther();
    const ofDropped = holdRelationsOf('1202');
    drop('1202', OUTSIDE, document.querySelector<HTMLElement>('[data-view="4165"]') ?? undefined);
    undo();
    undo();
    await showLayered();
    await answer(RECONNECT.title, 'Yes');
    ofDropped.open();
    await statuses(stored, 200, 200);
    expect(messages()).toEqual([expect.stringContaining(notice(1))]);
    const drawn = lineOf(SERVING);
    held.open();
    await settle();
    expect(lineOf(SERVING)).toBe(drawn);
    expect(types(stored)).toEqual(['setBounds', 'setBounds']);
  });

  it('drops them also when it has nothing to do in its turn, as its edit changed nothing', async () => {
    const reads = gate();
    const stored = await openBoth(reads);
    const store = stored.holdStore('setBounds');
    stored.leaveUnchanged('setBounds');
    move(THIRD)();
    await waitFor(() => {
      expect(types(stored)).toEqual(['setBounds']);
    });
    nest();
    await showOther();
    reads.open();
    await found(LAYERED_NAME);
    undo();
    await waitFor(() => {
      expect(messages()).toEqual([expect.stringContaining(notice(1))]);
    });
    store.open();
    await statuses(stored, 200);
    await showLayered();
    await settle();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(stored.statuses).toEqual([200]);
    expectDrawnAsStored(stored);
  });
});

describe('a step made elsewhere that comes to nothing while a view asks behind another tab (#567)', () => {
  it('as it is refused: the one behind it shows on the scene without it, under what waits there', async () => {
    const reads = gate();
    const stored = await openBoth(reads);
    const first = drawnAt(FIRST);
    for (const id of [FIRST, AFTER]) {
      await storedAndRead(stored, () => {
        drag(id, 8, 6);
      });
    }
    nest();
    const [last, nested] = [AFTER, THIRD].map(drawnAt);
    await showOther();
    reads.open();
    await found(LAYERED_NAME);
    const held = stored.holdReads();
    stored.refuse('setBounds');
    undo();
    undo();
    await statuses(stored, 200, 200, 409, 200);
    expect(asking(LAYERED_NAME)).toBeDefined();
    await showLayered();
    await screen.findByRole('dialog', { name: ARM.title });
    expect([FIRST, AFTER, THIRD].map(drawnAt)).toEqual([first, last, nested]);
    held.open();
    await answer(ARM.title, 'None');
    await statuses(stored, 200, 200, 409, 200, 200);
    await settle();
    expect([FIRST, AFTER, THIRD].map(drawnAt)).toEqual([first, last, nested]);
  });

  it('as its edit changed nothing: what waits there stays, on the scene without the step', async () => {
    const reads = gate();
    const stored = await openBoth(reads);
    const store = stored.holdStore('setBounds');
    stored.leaveUnchanged('setBounds');
    drag(FIRST, 8, 6);
    await waitFor(() => {
      expect(types(stored)).toEqual(['setBounds']);
    });
    nest();
    const nested = drawnAt(THIRD);
    await showOther();
    reads.open();
    await found(LAYERED_NAME);
    undo();
    store.open();
    await statuses(stored, 200);
    await settle();
    expect(messages()).toHaveLength(1);
    expect(asking(LAYERED_NAME)).toBeDefined();
    await showLayered();
    await screen.findByRole('dialog', { name: ARM.title });
    expect(drawnAt(THIRD)).toBe(nested);
    await answer(ARM.title, 'None');
    await statuses(stored, 200, 200);
    expect(types(stored)).toEqual(['setBounds', 'reparentComponents']);
    await settle();
  });
});

describe('a view that came back behind an Undo made elsewhere (#567)', () => {
  it.each([
    ['an Undo', undo, [takeOut(FIRST)]],
    ['a Redo', redo, [takeOut(FIRST), undo]],
  ])(
    'stores its answer once %s is refused, where it draws it, also while it asks the next one out of sight',
    async (_step, make, before) => {
      const ofClient = gate();
      const { stored } = await askBehind(before, () => {
        holdClient(ofClient);
        NEW_CONNECTION.ask();
      });
      ofClient.open();
      const made = before.map(() => 200);
      const refusal = stored.holdStore('reparentComponents');
      stored.refuse('reparentComponents');
      make();
      await waitFor(() => {
        expect(types(stored)).toEqual([...made, 409].map(() => 'reparentComponents'));
      });
      await showLayered();
      await answer(ARM.title, 'None');
      await screen.findByRole('dialog', { name: NEW_CONNECTION.title });
      await showOther();
      await found(LAYERED_NAME);
      const reads = stored.holdReads();
      refusal.open();
      await statuses(stored, ...made, 409, 200);
      expect(messages().join(' ')).not.toMatch(/not done/);
      await showLayered();
      expectDrawnAsStored(stored);
      await answer(NEW_CONNECTION.title, 'New');
      await statuses(stored, ...made, 409, 200, 200);
      expectDrawnAsStored(stored);
      reads.open();
      await settle();
      expectDrawnAsStored(stored);
    },
  );

  it('loses what it made on that once it is refused, also when it is behind the other tab again', async () => {
    const { stored } = await askBehind(takeOut(FIRST));
    const refusal = stored.holdStore('reparentComponents');
    stored.refuse('reparentComponents');
    undo();
    await waitFor(() => {
      expect(types(stored)).toEqual(['reparentComponents', 'reparentComponents']);
    });
    await showLayered();
    await screen.findByRole('dialog', { name: ARM.title });
    move(FIRST)();
    await showOther();
    await found(LAYERED_NAME);
    const reads = stored.holdReads();
    refusal.open();
    await statuses(stored, 200, 409);
    await waitFor(() => {
      expect(messages().join(' ')).toContain('The 2 edits that waited');
    });
    await showLayered();
    await act(nextTask);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(stored.statuses).toEqual([200, 409]);
    expectDrawnAsStored(stored);
    reads.open();
    await settle();
  });

  it('shows it below what it stored of its answer, also when that waits for an edit elsewhere', async () => {
    const { stored } = await askBehind(takeOut(FIRST), move(FIRST));
    const ofOther = answerOther();
    const ofDropped = holdRelationsOf('1202');
    drop('1202', OUTSIDE, document.querySelector<HTMLElement>('[data-view="4165"]') ?? undefined);
    undo();
    undo();
    await showLayered();
    await answer(ARM.title, 'None');
    await act(nextTask);
    const reads = stored.holdReads();
    ofDropped.open();
    await waitFor(() => {
      expect(ofOther).toHaveLength(2);
    });
    await statuses(stored, 200, 200);
    expect(messages()).toEqual([expect.stringContaining('The 2 edits that waited')]);
    expectDrawnAsStored(stored);
    reads.open();
    await settle();
    expect(stored.statuses).toEqual([200, 200]);
    expectDrawnAsStored(stored);
  });
});

describe('what goes by the line while a view asks behind another tab (#567)', () => {
  it.each([
    ['its question closes', undefined],
    ['nothing is drawn of it, although it was answered,', 'Yes'],
  ])(
    '%s when its edit is dropped as an Undo that it came back behind is refused',
    async (_what, button) => {
      const dryRun = gate();
      const reads = gate();
      reads.open();
      const stored = await openBoth(reads);
      await storedAndRead(stored, () => {
        drag(FIRST, 8, 6);
      });
      const before = lineOf(SERVING);
      const sent = reconnects(dryRun);
      RECONNECT.ask();
      await showOther();
      dryRun.open();
      await found(LAYERED_NAME);
      stored.refuse('setBounds');
      const refusal = stored.holdStore('setBounds');
      undo();
      await waitFor(() => {
        expect(types(stored)).toEqual(['setBounds', 'setBounds']);
      });
      // Back in the line, the reconnect comes after the Undo, whose result its view shows.
      await showLayered();
      await screen.findByRole('dialog', { name: RECONNECT.title });
      await settle();
      // From here on no read corrects what the view draws.
      const ofView = stored.holdReads();
      if (button !== undefined) {
        await answer(RECONNECT.title, button);
      }
      refusal.open();
      await waitFor(() => {
        expect(messages().join(' ')).toContain(
          'The edit of this view after it was not done either.',
        );
      });
      expect(screen.queryByRole('dialog', { name: RECONNECT.title })).toBeNull();
      await act(nextTask);
      expect(lineOf(SERVING)).toBe(before);
      ofView.open();
      await settle();
      expect(sent).toEqual(['setBounds']);
      expect(lineOf(SERVING)).toBe(before);
      // The view goes on, and says no more that it asks something.
      await showOther();
      await settle();
      expect(asking(LAYERED_NAME)).toBeUndefined();
    },
  );

  it('a refusal in the view in front leaves that view editable, also with an Undo aside with the other one', async () => {
    const { stored } = await askBehind(undefined, undo);
    const refused = answerOther(true);
    dragOther();
    await waitFor(() => {
      expect(refused).toHaveLength(1);
    });
    await settle();
    const ofOther = answerOther();
    dragOther();
    await waitFor(() => {
      expect(ofOther).toHaveLength(1);
    });
    expect(messages().join(' ')).not.toContain('still waits for its turn');
    await showLayered();
    await answer(ARM.title, 'None');
    await statuses(stored, 200, 200);
    await settle();
  });

  it('Order in the view in front is made at once, on what it shows, also with an Undo and a drop aside', async () => {
    const reads = gate();
    const stored = await openBoth(reads);
    const ofOther = answerOther();
    await showOther();
    nestOther();
    drop('1202', OUTSIDE, document.querySelector<HTMLElement>('[data-view="4165"]') ?? undefined);
    undo();
    await showLayered();
    reads.open();
    await found(OTHER_NAME);
    await settle();
    const ofView = stored.holdReads();
    await bringToFront(FIRST);
    await waitFor(() => {
      expect(types(stored)).toEqual(['reorderComponents']);
    });
    ofView.open();
    await settle();
    await showOther();
    await answer(ARM.title, 'None');
    await waitFor(() => {
      expect(ofOther.map(({ type }) => type)).toEqual([
        'reparentComponents',
        'addComponents',
        'addComponents',
      ]);
    });
    await settle();
  });

  it('an Undo that comes back is one of which the reads show nothing yet, also after a rest meanwhile', async () => {
    const { stored } = await askBehind(undefined, undo);
    const ofOther = answerOther();
    dragOther();
    await waitFor(() => {
      expect(ofOther).toHaveLength(1);
    });
    await settle();
    expect(stored.sent).toEqual([]);
    await showLayered();
    await screen.findByRole('dialog', { name: ARM.title });
    const undone = stored.holdStore('reparentComponents');
    undone.open();
    const second = stored.holdStore('reparentComponents');
    await answer(ARM.title, 'None');
    await waitFor(() => {
      expect(stored.sent).toHaveLength(2);
    });
    // A connection goes by the relationships as that Undo leaves them: it reads them after its answer.
    let read = 0;
    server.use(
      http.get('*/api/models/:modelId/concepts/1337/relations', () => {
        read += stored.statuses.length;
        return HttpResponse.json({ items: [association] });
      }),
    );
    NEW_CONNECTION.ask();
    await settle();
    expect(screen.queryByRole('dialog', { name: NEW_CONNECTION.title })).toBeNull();
    second.open();
    await answer(NEW_CONNECTION.title, 'New');
    await statuses(stored, 200, 200, 200);
    expect(read).toBeGreaterThan(0);
    await settle();
  });
});

describe('the editing of a model while the edits of a view are aside (#567)', () => {
  const VIEW = 'view:a-view#1';
  const QUESTION = { viewId: 'a-view', view: 'A view' };
  const renamed = (name: string): Operation => ({
    type: 'rename',
    target: { kind: 'concept', id: '1337' },
    expected: 'v-1',
    name,
  });
  const text = { target: { kind: 'concept', id: '1337' }, field: 'name', text: 'Client' } as const;
  /** The editing of the open model, without a view, with how often it came to rest and what it sent. */
  const openEditing = async (refused: readonly string[] = []) => {
    const found: { editing?: EditingActions; rested: number } = { rested: 0 };
    const Probe = () => {
      found.editing = useEditingActions();
      found.rested = useEditingRest();
      return null;
    };
    const sent: string[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const { operation } = (await request.json()) as OperationRequest;
        const name = operation.type === 'rename' ? operation.name : operation.type;
        sent.push(name);
        return refused.includes(name)
          ? HttpResponse.json(conflictError, { status: 409 })
          : HttpResponse.json({
              dryRun: false,
              changed: true,
              valid: true,
              violations: [],
              versions: [],
              inverse: operation,
            } satisfies OperationResult);
      }),
    );
    renderWithProviders(
      <OpenModel modelId={fixtures.MODEL_ID}>
        <Probe />
      </OpenModel>,
    );
    await waitFor(() => {
      expect(found.editing).toBeDefined();
    });
    await settle();
    const { editing } = found;
    if (editing === undefined) {
      throw new Error('No editing');
    }
    return { editing, sent, rested: () => found.rested };
  };

  it('has the own texts in the order in which they are stored: those of what is aside come last', async () => {
    const { editing, sent } = await openEditing();
    const texts = () => editing.ownTexts.of(text, undefined);
    const asks = editing.ask(VIEW, { operation: renamed('X') });
    const undone = editing.undo();
    expect(texts()).toEqual(['X', 'Client']);
    const back = editing.asksUnseen(VIEW, QUESTION, [asks.edit]);
    // Not asked for yet: an editor begins with the text that is there.
    expect(texts()).toEqual([]);
    const elsewhere = editing.run('Rename', renamed('Y'));
    expect(texts()).toEqual(['Y']);
    back();
    // The Undo of the first one leaves the text that is there by then.
    expect(texts()).toEqual(['Y', 'X', 'Y']);
    const answered = editing.run('Rename', renamed('X'), {}, undefined, VIEW, undefined, asks);
    await act(() => Promise.all([elsewhere, answered, undone]));
    expect(sent).toEqual(['Y', 'X', 'X']);
    await settle();
  });

  it('comes to rest as what still works steps aside, so that a control shows the stored value again', async () => {
    const { editing, rested } = await openEditing(['refused']);
    await act(() => editing.run('Rename', renamed('refused')));
    await settle();
    const asks = editing.ask(VIEW);
    void editing.undo();
    expect(editing.atRest()).toBe(false);
    const before = rested();
    let back: () => void = () => undefined;
    act(() => {
      back = editing.asksUnseen(VIEW, QUESTION, [asks.edit]);
    });
    expect(editing.atRest()).toBe(true);
    expect(rested()).toBe(before + 1);
    act(() => {
      back();
      asks.end();
    });
    await settle();
  });

  it('has an Undo that comes back as one that the reads do not show, and counts what is aside for nobody', async () => {
    const { editing } = await openEditing();
    const differ = (asked?: AskedEdit) =>
      editing.childrenMayDiffer(Number.POSITIVE_INFINITY, asked);
    const earlier = editing.ask('view:another#2');
    const asks = editing.ask(VIEW, { adds: true });
    const undone = editing.undo();
    expect([editing.stepUnread(), differ(), differ(asks), differ(earlier)]).toEqual([
      true,
      true,
      false,
      false,
    ]);
    const back = editing.asksUnseen(VIEW, QUESTION, [asks.edit]);
    expect(differ()).toBe(false);
    // One of the view that is asked for and handed over meanwhile neither.
    const file = {
      type: 'importModel',
      file: btoa('ABC'),
      update: true,
      updateAll: false,
    } as const;
    const later = editing.run('Import', file, {}, undefined, VIEW);
    expect(differ()).toBe(false);
    earlier.end();
    await act(() => editing.run('Rename', renamed('elsewhere')));
    await settle();
    expect(editing.stepUnread()).toBe(false);
    back();
    expect([editing.stepUnread(), differ()]).toEqual([true, true]);
    act(() => {
      asks.end();
    });
    await act(() => Promise.all([undone, later]));
    await settle();
    expect([editing.stepUnread(), differ()]).toEqual([false, false]);
  });
});
