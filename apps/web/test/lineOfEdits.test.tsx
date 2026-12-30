// @vitest-environment happy-dom

// The one line of the edits of a model (#567, ADR-0014): what the user asks for after a gesture that reads
// or asks before its edit is known is stored after it, wherever it is made, with the Undos and Redos of
// it. And it goes out whatever becomes of the gesture: what it reads is refused, it is dropped, or its view
// closes. The line itself is in `packages/editing/test/line.test.ts`, and a view whose question is out of
// sight in `unseenQuestions.test.tsx`. Each is held to what the app-api stores (`storedView.ts`).

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { CopySnapshot, OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, onTestFinished } from 'vitest';

import { clearCopy } from '../src/views/clipboard.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { gate } from './gate.ts';
import {
  bringToFront,
  click,
  closeView,
  deleteKeeping,
  drag,
  drawnAt,
  drawNote,
  drop,
  editElsewhere,
  figure,
  FIRST,
  host,
  nextTask,
  openView,
  OUTSIDE,
  pointIn,
  redo,
  SECOND,
  storedAndRead,
  tellChange,
  THIRD,
  turnRound,
  types,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { readsSettled, server } from './render.tsx';
import { LAYERED, SERVICES, type StoredView } from './storedView.ts';
import {
  ARM,
  MAGIC,
  nest,
  NEW_CONNECTION,
  RECONNECT,
  reconnects,
  useTool,
} from './viewQuestions.ts';

useLayeredView();

/** Holds what a gesture reads, and has the app-api answer it, or refuse it, once it is let go. */
const hold = (
  method: 'get' | 'post',
  path: string,
  answer: () => Response | undefined,
  /** Of the operations, only those of this type. */
  type?: string,
) => {
  const held = gate();
  let refused = false;
  server.use(
    http[method](`*/api/models/:modelId/${path}`, async ({ request }) => {
      if (type !== undefined && !(await request.clone().text()).includes(`"type":"${type}"`)) {
        return undefined;
      }
      await held.passed;
      return refused ? new HttpResponse(null, { status: 503 }) : answer();
    }),
  );
  return (how: 'answered' | 'refused') => {
    refused = how === 'refused';
    held.open();
  };
};
const relations = () =>
  hold('get', 'concepts/:conceptId/relations', () => HttpResponse.json({ items: [] }));
/** Adds a note, and holds the reads of the view after it. */
const noteUnread = async (stored: StoredView) => {
  const goOn = hold('get', `views/${LAYERED}`, () => undefined);
  drawNote();
  await waitFor(() => {
    expect(stored.statuses).toEqual([200]);
  });
  return goOn;
};
const copy = () => {
  onTestFinished(clearCopy);
  return hold('post', `views/${LAYERED}/snapshot`, () =>
    HttpResponse.json({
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
    } satisfies CopySnapshot),
  );
};
const press = (key: string) => {
  fireEvent.keyDown(host(), { key, ctrlKey: true });
};

interface Preparation {
  readonly name: string;
  /** What the view has before it. */
  readonly given?: (stored: StoredView) => Promise<void>;
  /** Makes the gesture, whose reads are held, until the answer is called. */
  readonly start: (
    stored: StoredView,
  ) => ((how: 'answered' | 'refused') => void) | Promise<(how: 'answered' | 'refused') => void>;
  /** What it stores when all goes well. */
  readonly stores: string;
  /** It reads the view itself, as a note before it does not show yet. */
  readonly afterNote?: boolean;
}
const preparations: readonly Preparation[] = [
  {
    name: 'a nesting for which ARM asks',
    start: () => {
      const goOn = relations();
      nest();
      return goOn;
    },
    stores: 'reparentComponents',
  },
  {
    name: 'a drag out of an element',
    given: async (stored) => {
      const before = drawnAt(THIRD);
      stored.byAnother.place(THIRD, { x: 10, y: 10, width: 60, height: 30 }, SECOND);
      tellChange('reparentComponents');
      await waitFor(() => {
        expect(drawnAt(THIRD)).not.toBe(before);
      });
      await readsSettled();
    },
    start: () => {
      const goOn = relations();
      drag(THIRD, 700, 0);
      return goOn;
    },
    stores: 'reparentComponents',
  },
  {
    name: 'a drop from the model tree',
    start: () => {
      const goOn = relations();
      drop('1202', OUTSIDE);
      return goOn;
    },
    stores: 'addComponents',
  },
  {
    name: 'a connection drawn',
    start: () => {
      const goOn = relations();
      NEW_CONNECTION.ask();
      return goOn;
    },
    stores: 'compound',
  },
  {
    name: 'the Magic Connector',
    start: () => {
      const goOn = relations();
      MAGIC.ask();
      return goOn;
    },
    stores: 'compound',
  },
  {
    name: 'a reconnect',
    start: () => {
      const dryRun = gate();
      reconnects(dryRun);
      const goOn = hold('post', 'operations', () => undefined, 'reconnect');
      RECONNECT.ask();
      return (how) => {
        dryRun.open();
        goOn(how);
      };
    },
    stores: 'reconnect',
  },
  {
    name: 'an Invert Connection Direction',
    given: async (stored) => {
      // The services that the two objects show.
      stored.relate('r1', '1202', '1214', 'AssociationRelationship');
      stored.byAnother.connect('c1', SECOND, THIRD, 'r1');
      tellChange('addComponents');
      await waitFor(() => {
        expect(figure('c1')).not.toBeNull();
      });
      await readsSettled();
    },
    start: async () => {
      const goOn = hold('get', 'concepts/:conceptId', () => undefined);
      await turnRound('c1');
      return goOn;
    },
    stores: 'invertRelationships',
  },
  {
    name: 'a new element in an element',
    start: () => {
      const goOn = relations();
      useTool('Business Actor');
      click(THIRD);
      return goOn;
    },
    stores: 'compound',
  },
  {
    name: 'an Order ▸ that reads the view',
    start: async (stored) => {
      const goOn = await noteUnread(stored);
      await bringToFront(FIRST);
      return goOn;
    },
    stores: 'reorderComponents',
    afterNote: true,
  },
  {
    name: 'a Delete from View (keep children) that reads the view',
    start: async (stored) => {
      const goOn = await noteUnread(stored);
      await deleteKeeping(SERVICES);
      return goOn;
    },
    stores: 'compound',
    afterNote: true,
  },
  {
    name: 'a paste that waits for its copy',
    start: () => {
      const goOn = copy();
      click(FIRST);
      press('c');
      press('v');
      return goOn;
    },
    stores: 'paste',
  },
  {
    name: 'a Cut that waits for its copy',
    start: () => {
      const goOn = copy();
      click(FIRST);
      press('x');
      return goOn;
    },
    stores: 'delete',
  },
];

/** The types of the edits that are sent from now on, those that the stored view does not know among them. */
const sending = () => {
  const sent: string[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const { operation, dryRun } = (await request.clone().json()) as OperationRequest;
      if (dryRun !== true) {
        sent.push(operation.type);
      }
    }),
  );
  return sent;
};
/** An edit made in the model tree, its Undo, and its Redo. */
const BEHIND = ['createElement', 'delete', 'restore'];
const editBehind = () => {
  editElsewhere({
    type: 'createElement',
    folder: 'a-folder',
    elementType: 'BusinessActor',
    id: 'elsewhere',
  });
  undo();
  redo();
};
/** The questions that a gesture may ask, each with an answer. */
const answerQuestions = () => {
  for (const { role, title, answer } of [
    { ...ARM, answer: ['button', 'None'] as const },
    NEW_CONNECTION,
    MAGIC,
    RECONNECT,
  ]) {
    const question = screen.queryByRole(role, { name: title });
    if (question !== null) {
      fireEvent.click(within(question).getByRole(answer[0], { name: answer[1] }));
    }
  }
};
/** Answers what is asked until these edits were sent, in their order, and waits until all is done. */
const sends = async (sent: readonly string[], ...edits: readonly string[]) => {
  await waitFor(() => {
    answerQuestions();
    expect(sent).toEqual(edits);
  });
  await readsSettled();
  await act(nextTask);
  expect(sent).toEqual(edits);
};
/** Well before a read ends by itself, after 10 s (`inTime`). */
const BEFORE_LIMIT = { timeout: 5_000 };
const pause = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)));

describe.each(preparations)('behind $name (#567)', ({ given, start, stores, afterNote }) => {
  const openGiven = async () => {
    const stored = await openView();
    await given?.(stored);
    return stored;
  };

  it('an edit made elsewhere is stored after it, with its Undo and its Redo', async () => {
    const stored = await openGiven();
    const goOn = await start(stored);
    const sent = sending();
    editBehind();
    await pause();
    expect(sent).toEqual([]);
    goOn('answered');
    await sends(sent, stores, ...BEHIND);
  });

  it('they go out when what it reads is refused', async () => {
    const stored = await openGiven();
    const goOn = await start(stored);
    const sent = sending();
    editBehind();
    goOn('refused');
    await waitFor(() => {
      answerQuestions();
      expect(sent.slice(-3)).toEqual(BEHIND);
    });
    await readsSettled();
    expect(sent.length).toBeLessThanOrEqual(4);
  });

  it('they go out when its view closes', async () => {
    const stored = await openGiven();
    const goOn = await start(stored);
    const sent = sending();
    editBehind();
    await closeView();
    goOn('answered');
    await waitFor(() => {
      expect(sent.slice(-3)).toEqual(BEHIND);
    });
    await readsSettled();
    expect(sent.length).toBeLessThanOrEqual(4);
  });

  it.skipIf(afterNote === true)(
    'they go out when a refusal of an edit before it drops it',
    async () => {
      const stored = await openGiven();
      stored.refuse('setBounds');
      const store = stored.holdStore('setBounds');
      drag(FIRST, 8, 6);
      await waitFor(() => {
        expect(types(stored)).toEqual(['setBounds']);
      });
      const goOn = await start(stored);
      const sent = sending();
      editBehind();
      store.open();
      // While it still reads, and what it reads makes no edit any more.
      await waitFor(() => {
        expect(sent).toEqual(BEHIND);
      }, BEFORE_LIMIT);
      expect(stored.statuses).toContain(409);
      goOn('answered');
      await sends(sent, ...BEHIND);
    },
  );
});

describe('when a refusal drops a gesture that still reads (#567)', () => {
  /** A drag under way that is refused once the answer is called, and the view is not read meanwhile. */
  const refusedDrag = async (stored: StoredView) => {
    const before = types(stored).length;
    stored.refuse('setBounds');
    const store = stored.holdStore('setBounds');
    drag(SECOND, 8, 6);
    await waitFor(() => {
      expect(types(stored)).toHaveLength(before + 1);
    });
    const reads = stored.holdReads();
    return () => {
      store.open();
      return reads;
    };
  };

  it.each([
    {
      name: 'a new element in an element',
      start: () => {
        const goOn = relations();
        useTool('Business Actor');
        click(THIRD);
        return () => {
          goOn('answered');
        };
      },
    },
    {
      // A copy, as with Ctrl held, does not read the view first. ARM then reads the element.
      name: 'a copy dropped into an element',
      start: async () => {
        relations()('answered');
        const read = gate();
        let isReading = false;
        server.use(
          http.get('*/api/models/:modelId/concepts/:conceptId', async () => {
            isReading = true;
            await read.passed;
          }),
        );
        drop('1202', { ...pointIn(THIRD), ctrlKey: true });
        await waitFor(() => {
          expect(isReading).toBe(true);
        });
        return read.open;
      },
    },
  ])(
    '$name: an edit made after it is stored, and what that adds is selected',
    async ({ start }) => {
      const stored = await openView();
      const refuse = await refusedDrag(stored);
      const goOn = await start();
      const reads = refuse();
      await waitFor(() => {
        expect(stored.statuses).toEqual([409]);
      });
      await act(nextTask);
      drawNote();
      await waitFor(() => {
        expect(types(stored)).toEqual(['setBounds', 'addComponents']);
      }, BEFORE_LIMIT);
      goOn();
      await pause();
      reads.open();
      expect(await screen.findByRole('textbox', { name: 'Label' })).toBeTruthy();
      expect(types(stored)).toEqual(['setBounds', 'addComponents']);
    },
  );

  it('the third of the Undos behind it shows what it leaves of the edit before both', async () => {
    const stored = await openView();
    const [first, second] = [FIRST, SECOND].map(drawnAt);
    await storedAndRead(stored, () => {
      drag(FIRST, 8, 6);
    });
    const refuse = await refusedDrag(stored);
    relations();
    NEW_CONNECTION.ask();
    undo();
    undo();
    undo();
    const reads = refuse();
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 409, 200]);
    });
    expect([FIRST, SECOND].map(drawnAt)).toEqual([first, second]);
    reads.open();
  });
});

it('moves by the keys while an Undo waits are not made once it shows, although they have not come to rest (#567)', async () => {
  const stored = await openView();
  const [first, second] = [FIRST, SECOND].map(drawnAt);
  await storedAndRead(stored, () => {
    drag(FIRST, 8, 6);
  });
  const goOn = relations();
  NEW_CONNECTION.ask();
  await act(nextTask);
  // The first is of the connection, which is not made, and the second of the drag.
  undo();
  undo();
  click(SECOND);
  fireEvent.keyDown(host(), { key: 'ArrowRight' });
  expect(drawnAt(SECOND)).not.toBe(second);
  goOn('refused');
  await waitFor(() => {
    expect(types(stored)).toEqual(['setBounds', 'setBounds']);
  });
  expect(screen.getByText(/^The change was not made: an Undo/)).toBeTruthy();
  await pause();
  await readsSettled();
  expect(types(stored)).toEqual(['setBounds', 'setBounds']);
  expect([FIRST, SECOND].map(drawnAt)).toEqual([first, second]);
});
