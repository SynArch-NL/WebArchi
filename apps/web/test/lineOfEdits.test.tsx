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
  row,
  SECOND,
  startOpening,
  storedAndRead,
  tellChange,
  THIRD,
  turnRound,
  types,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { notices } from './notices.ts';
import {
  documentBoth,
  dropImage,
  hold,
  moveClient,
  ownImage,
  READ_FIRST,
  replaceIn,
  type GoOn,
} from './readFirst.ts';
import { holdReadLimits } from './readLimits.ts';
import { readsSettled, server } from './render.tsx';
import { LAYERED, SERVICES, type StoredView } from './storedView.ts';
import {
  ARM,
  CLIENT,
  MAGIC,
  NEW_CONNECTION,
  RECONNECT,
  nest,
  reconnects,
  useTool,
} from './viewQuestions.ts';

useLayeredView();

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
  readonly start: (stored: StoredView) => GoOn | Promise<GoOn>;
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

describe.each(READ_FIRST)(
  'behind $name, which reads first (#567)',
  ({ given, start, stores, inView = false, leave, limits }) => {
    const openGiven = async () => {
      const stored = await openView();
      await given?.(stored);
      return stored;
    };
    const started = async () => {
      await openGiven();
      const goOn = await start();
      return { goOn, sent: sending() };
    };
    /** Why it was not made, in a notice or in the dialog of the replace. */
    const told = () =>
      [
        ...notices(),
        ...[...document.querySelectorAll('[role="dialog"] [role="status"]')].map(
          (each) => each.textContent,
        ),
      ].filter((text) => /It starts|did not answer in time/.test(text ?? ''));

    it('an edit made elsewhere is stored after it, with the Undos and the Redos of both', async () => {
      const { goOn, sent } = await started();
      editBehind();
      undo();
      undo();
      redo();
      redo();
      await pause();
      expect(sent).toEqual([]);
      goOn('answered');
      await sends(sent, stores, ...BEHIND, 'delete', stores, stores, 'restore');
      expect(told()).toEqual([]);
    });

    it('they go out when what it reads is refused, which is told once, and its Undo does nothing', async () => {
      const { goOn, sent } = await started();
      undo();
      redo();
      drag(THIRD, 10, 5);
      editBehind();
      goOn('refused');
      await sends(sent, ...(limits === undefined ? ['setBounds'] : []), ...BEHIND);
      expect(told()).toHaveLength(1);
    });

    it('they go out when it never gets its answer, within the limit', async () => {
      const seconds = limits ?? [10];
      const set = holdReadLimits();
      const { goOn, sent } = await started();
      editBehind();
      await pause();
      expect(sent).toEqual([]);
      await set.pass(seconds.length);
      await waitFor(() => {
        expect(sent).toEqual(BEHIND);
      });
      goOn('answered');
      await sends(sent, ...BEHIND);
      expect(set.set).toEqual(seconds.map((each) => each * 1000));
      expect(told()).toHaveLength(1);
      // It was certainly not made, as nothing was sent.
      expect(told()[0]).not.toContain('is not known');
    });

    it('it is stored all the same, and they after it, when the user leaves', async () => {
      const { goOn, sent } = await started();
      editBehind();
      await leave();
      goOn('answered');
      await sends(sent, stores, ...BEHIND);
    });

    it(`a refusal of an edit of the view before it ${inView ? 'drops it' : 'is not of it'}`, async () => {
      const stored = await openGiven();
      stored.refuse('setBounds');
      const store = stored.holdStore('setBounds');
      drag(FIRST, 8, 6);
      await waitFor(() => {
        expect(types(stored)).toEqual(['setBounds']);
      });
      const goOn = await start();
      const sent = sending();
      editBehind();
      store.open();
      await pause();
      expect(sent).toEqual(inView ? BEHIND : []);
      goOn('answered');
      await sends(sent, ...(inView ? [] : [stores]), ...BEHIND);
      expect(told()).toEqual([]);
    });
  },
);

describe('a connection drawn that still reads (#567)', () => {
  it('has a drag of its view after it, with the Undo and the Redo of that, and an edit made elsewhere', async () => {
    const stored = await openView();
    const place = stored.placeOf(FIRST);
    const goOn = relations();
    NEW_CONNECTION.ask();
    // Once the tool is put away.
    await act(nextTask);
    drag(FIRST, 8, 6);
    undo();
    redo();
    const sent = sending();
    editBehind();
    await pause();
    expect(sent).toEqual([]);
    goOn('answered');
    await sends(sent, 'compound', 'setBounds', 'setBounds', 'setBounds', ...BEHIND);
    expect(stored.placeOf(FIRST)).toEqual({ x: place.x + 8, y: place.y + 6 });
  });
});

describe('while an image from a file is uploaded, which may take a minute (#567)', () => {
  const uploading = async () => {
    const stored = await openView();
    await ownImage(stored);
    const image = READ_FIRST.find(({ given }) => given === ownImage);
    const goOn = await image?.start();
    await pause();
    return { stored, goOn };
  };

  it('a change by someone else shows', async () => {
    const { stored, goOn } = await uploading();
    const before = drawnAt(THIRD);
    stored.byAnother.place(THIRD, { x: 10, y: 10, width: 60, height: 30 });
    tellChange('setBounds');
    await waitFor(() => {
      expect(drawnAt(THIRD)).not.toBe(before);
    });
    expect(types(stored)).toEqual([]);
    goOn?.('answered');
    await waitFor(() => {
      expect(types(stored)).toEqual(['setFormat']);
    });
  });

  it('a view that is closed and opened again shows, and takes an edit, which is stored after it', async () => {
    const { stored, goOn } = await uploading();
    await closeView();
    await startOpening();
    await waitFor(() => {
      expect(figure(FIRST)).not.toBeNull();
    });
    drag(FIRST, 8, 6);
    await pause();
    expect(types(stored)).toEqual([]);
    goOn?.('answered');
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 200]);
    });
    expect(types(stored)).toEqual(['setFormat', 'setBounds']);
  });

  it('the question of a delete comes', async () => {
    const { stored, goOn } = await uploading();
    click(THIRD);
    fireEvent.keyDown(host(), { key: 'Delete', shiftKey: true });
    expect(await screen.findByRole('dialog', { name: /^Delete/ })).toBeTruthy();
    expect(types(stored)).toEqual([]);
    goOn?.('answered');
    await waitFor(() => {
      expect(types(stored)).toEqual(['setFormat']);
    });
  });
});

describe('what reads first, and what it was asked for by (#567)', () => {
  it('gives an image to the object as an own edit left it that was under way when the file was chosen', async () => {
    const stored = await openView();
    await ownImage(stored);
    const answer = stored.holdAnswer('setBounds');
    drag(CLIENT, 8, 6);
    await waitFor(() => {
      expect(types(stored)).toEqual(['setBounds']);
    });
    const known = {
      dryRun: true,
      changed: false,
      valid: true,
      versions: [],
      image: 'images/a.png',
    };
    hold('post', 'operations', () => HttpResponse.json(known), 'addImage')('answered');
    await dropImage();
    answer.open();
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 200]);
    });
    expect(types(stored)).toEqual(['setBounds', 'setFormat']);
    expect(notices()).toEqual([]);
  });

  it.each([
    { what: 'a move in the model tree', start: moveClient },
    { what: 'a documentation of two objects', start: documentBoth },
  ])('$what expects the versions that are stored at its turn', async ({ start }) => {
    const stored = await openView();
    let version = 'as it is asked for';
    server.use(
      http.get('*/api/models/:modelId/versions', ({ request }) => {
        const items = new URL(request.url).searchParams
          .getAll('ids')
          .map((id) => ({ target: { kind: 'concept', id }, version, name: '' }));
        return HttpResponse.json({ items, missing: [] });
      }),
    );
    // The answer to an edit before it is held, and someone else then changes the object too.
    const answer = stored.holdAnswer('setBounds');
    drag(FIRST, 8, 6);
    (await start())('answered');
    await pause();
    version = 'at its turn';
    answer.open();
    await waitFor(() => {
      expect(types(stored)).toHaveLength(2);
    });
    expect(JSON.stringify(stored.sent[1])).toContain('"expected":"at its turn"');
  });

  it('leaves nothing in the history when it finds nothing to do, and no step behind it does anything', async () => {
    const stored = await openView();
    await storedAndRead(stored, () => {
      drag(FIRST, 8, 6);
    });
    await storedAndRead(stored, () => {
      drag(SECOND, 8, 6);
    });
    await storedAndRead(stored, undo);
    const goOn = hold('get', 'find', () => HttpResponse.json({ matches: [], total: 0 }));
    const sent = sending();
    await replaceIn(row('Layered View'), 'Replace All');
    undo();
    redo();
    await pause();
    goOn('answered');
    expect(await screen.findByText(/not found/i)).toBeTruthy();
    await pause();
    expect(sent).toEqual([]);
    expect(notices()).toEqual([]);
    // What was there before it is undone and made again as before.
    redo();
    undo();
    undo();
    await sends(sent, 'setBounds', 'setBounds', 'setBounds');
    expect(stored.statuses).toEqual([200, 200, 200, 200, 200, 200]);
  });

  it('a field of several objects shows what was typed while it reads', async () => {
    await openView();
    const goOn = await documentBoth();
    const shown = () => screen.getByLabelText<HTMLTextAreaElement>('Documentation:').value;
    await pause();
    expect(shown()).toBe('What both do.');
    const sent = sending();
    goOn('answered');
    await sends(sent, 'compound');
  });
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
