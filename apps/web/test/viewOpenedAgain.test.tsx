// @vitest-environment happy-dom

// A view that is closed and opened again, or that the other shell takes over, while its edits are under
// way, wait, or are answered and not read yet (#587, #599): it is read until it has what they left, and
// a gesture is made on that. So it is after an Undo and a Redo, and after an edit made elsewhere. And a view
// shows itself at once when nothing was answered since its last read, also while a gesture that only adds
// objects still waits for what it adds. Each is held to what the app-api stores (`storedView.ts`). A view
// that opens while another view asks a question out of sight is in `unseenQuestions.test.tsx`.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { QueryClient } from '@tanstack/react-query';
import type { CopySnapshot, OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest';

import { App } from '../src/App.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { clearCopy } from '../src/views/clipboard.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { gate, type Gate } from './gate.ts';
import {
  answersStayFresh,
  bringToFront,
  canvas,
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
  forgetRead,
  host,
  loads,
  nextTask,
  openView,
  OUTSIDE,
  point,
  pointIn,
  redo,
  row,
  SECOND,
  startOpening,
  storedAndRead,
  storedUnread,
  tellChange,
  THIRD,
  types,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { readsSettled, renderWithProviders, server } from './render.tsx';
import {
  LAYERED,
  PASTED_NOTE,
  SERVICES,
  storedAndRead as storedAndReadBy,
  storedView,
  type StoredView,
} from './storedView.ts';
import { RECONNECT, reconnects } from './viewQuestions.ts';

useLayeredView();

/** The distance that takes an object of External Business Services out of the group. */
const OUT = [700, 0] as const;
const answers = (stored: StoredView, ...statuses: readonly number[]) =>
  waitFor(() => {
    expect(stored.statuses).toEqual(statuses);
  });
const isShown = () =>
  waitFor(() => {
    expect(figure(FIRST)).not.toBeNull();
  });
/** The view is still read once everything that could draw it had its time. */
const staysLoading = async () => {
  await act(nextTask);
  await act(nextTask);
  expect(loads()).toBe(true);
};
/**
 * Waits until the view shows, for a gesture on the first scene that it shows: what is held is let through
 * only when the view does not show without it.
 */
const showsFirst = async (...held: readonly Gate[]) => {
  await act(nextTask);
  await act(nextTask);
  if (figure(FIRST) === null) {
    held.forEach((each) => {
      each.open();
    });
  }
  await isShown();
};
/** Drags an object a little in the view as it shows, and holds it to what is stored then. */
const dragIsStored = async (stored: StoredView, id: string, container: string) => {
  const place = stored.placeOf(id);
  const { length } = stored.sent;
  drag(id, 8, 6);
  await waitFor(() => {
    expect(stored.statuses).toHaveLength(length + 1);
  });
  expect(stored.statuses.at(-1)).toBe(200);
  expect(stored.containerOf(id)).toBe(container);
  expect(stored.placeOf(id)).toEqual({ x: place.x + 8, y: place.y + 6 });
};

/** The connections of relationships that were sent to the view. */
const connections = (stored: StoredView) =>
  stored.sent
    .flatMap((each) => (each.type === 'compound' ? each.operations : [each]))
    .flatMap((each) => (each.type === 'addComponents' ? each.components : []))
    .filter(({ object }) => object.eClass === 'DiagramModelArchimateConnection');

/** Holds the read of what is copied, which `copied` answers or refuses. */
const holdCopy = () => {
  const snapshot = gate();
  let status = 200;
  server.use(
    http.post(`*/api/models/:modelId/views/${LAYERED}/snapshot`, async () => {
      await snapshot.passed;
      return status === 200
        ? HttpResponse.json({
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
          } satisfies CopySnapshot)
        : new HttpResponse(null, { status });
    }),
  );
  onTestFinished(clearCopy);
  return {
    copied: (answer = 200) => {
      status = answer;
      snapshot.open();
    },
  };
};
/** Lets the answer of the copy through while other reads are held. */
const copyIsHeld = async () => {
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
};
const press = (key: string) => {
  fireEvent.keyDown(host(), { key, ctrlKey: true });
};
/** Copies an object and pastes at once: the paste waits for its copy. */
const pasteBeforeCopy = (between?: () => void) => {
  const held = holdCopy();
  click(FIRST);
  press('c');
  between?.();
  press('v');
  return held;
};

describe('a view opened again between an answer and its read (#599)', () => {
  it.each([
    ['its own drag', 0, LAYERED],
    ['the Undo of its drag', 1, SERVICES],
    ['the Redo of its drag', 2, LAYERED],
  ])('starts from what %s left', async (_what, steps, container) => {
    const stored = await openView();
    const dragOut = () => {
      drag(FIRST, ...OUT);
    };
    const made = [dragOut, undo, redo].slice(0, steps + 1);
    const last = made.pop() ?? dragOut;
    for (const each of made) {
      await storedAndRead(stored, each);
    }
    const reads = await storedUnread(stored, last);
    expect(stored.containerOf(FIRST)).toBe(container);
    await closeView();
    await startOpening();
    await staysLoading();
    reads.open();
    await isShown();
    await dragIsStored(stored, FIRST, container);
  });

  it.each([
    ['an Undo', 'under way', SERVICES],
    ['an Undo', 'answered', SERVICES],
    ['a Redo', 'under way', LAYERED],
    ['a Redo', 'answered', LAYERED],
  ])(
    'starts from what %s left that was asked for once the view was closed, and is %s',
    async (what, state, container) => {
      const stored = await openView();
      await storedAndRead(stored, () => {
        drag(FIRST, ...OUT);
      });
      if (what === 'a Redo') {
        await storedAndRead(stored, undo);
      }
      const { length } = stored.sent;
      await closeView();
      const store = stored.holdStore('reparentComponents');
      // Those of the Properties too, which show the object that was selected.
      const reads = stored.holdReads();
      (what === 'a Redo' ? redo : undo)();
      await waitFor(() => {
        expect(stored.sent).toHaveLength(length + 1);
      });
      if (state === 'answered') {
        store.open();
        await answers(stored, ...stored.sent.map(() => 200));
      }
      await startOpening();
      await staysLoading();
      reads.open();
      if (state === 'under way') {
        await staysLoading();
        store.open();
      }
      await isShown();
      await dragIsStored(stored, FIRST, container);
    },
  );

  it('waits for a read under way that began after the answer, and starts no other', async () => {
    const stored = await openView();
    await storedAndRead(stored, () => {
      drag(FIRST, ...OUT);
    });
    await closeView();
    const reads = await storedUnread(stored, undo);
    // The first click on the row selects the view, which the Properties read then.
    fireEvent.click(row('Layered View'));
    await act(nextTask);
    let begun = 0;
    onTestFinished(
      stored.onRead(() => {
        begun += 1;
      }),
    );
    await startOpening();
    await staysLoading();
    reads.open();
    await isShown();
    expect(begun).toBe(0);
    await dragIsStored(stored, FIRST, SERVICES);
  });

  it.each([
    ['is answered', 200],
    ['is lost', 0],
  ])(
    'says so when it cannot be read after its edit %s, and reads it again',
    async (_what, status) => {
      const stored = await openView();
      if (status === 0) {
        stored.loseAnswer('reparentComponents');
      }
      let fails = true;
      server.use(
        http.get(`*/api/models/:modelId/views/${LAYERED}`, () =>
          fails ? new HttpResponse(null, { status: 503 }) : undefined,
        ),
      );
      drag(FIRST, ...OUT);
      await answers(stored, status);
      await closeView();
      await startOpening();
      await screen.findByText(/^The view could not be read/);
      await readsSettled();
      expect(canvas()).toBeNull();
      fails = false;
      // By itself, after a moment.
      await isShown();
      await dragIsStored(stored, FIRST, LAYERED);
    },
  );

  it.each([
    ['shows', false],
    ['is read for the first time', true],
  ])('asks for no failed read again by itself while it %s', async (_what, first) => {
    await openView();
    if (first) {
      await closeView();
      forgetRead();
    }
    let begun = 0;
    server.use(
      http.get(`*/api/models/:modelId/views/${LAYERED}`, () => {
        begun += 1;
        return new HttpResponse(null, { status: 503 });
      }),
    );
    if (first) {
      await startOpening();
    } else {
      tellChange('setBounds');
    }
    await screen.findByText(/^The view could not be read/);
    await readsSettled();
    const before = begun;
    // The first try would come after a second.
    await act(() => new Promise((resolve) => setTimeout(resolve, 1_200)));
    expect(begun).toBe(before);
  });

  it('keeps an edit of its own when an Undo is refused that only the closed view showed', async () => {
    const stored = await openView();
    await storedAndRead(stored, () => {
      drag(FIRST, ...OUT);
    });
    const store = stored.holdStore('reparentComponents');
    stored.refuse('reparentComponents');
    undo();
    // Made in the closed view on what the Undo left.
    drag(SECOND, 8, 6);
    await closeView();
    await startOpening();
    await staysLoading();
    store.open();
    await isShown();
    await screen.findByText(/The edit of this view after it was not done either/);
    expect(types(stored)).toEqual(['reparentComponents', 'reparentComponents']);
    await dragIsStored(stored, THIRD, SERVICES);
    expect(stored.containerOf(FIRST)).toBe(LAYERED);
  });
});

describe('a view opened again while an edit of it is under way or waits (#587)', () => {
  /** Puts Claims Payment Service, which is outside the group, in the group. */
  const nestFirst = async (stored: StoredView) => {
    const inGroup = pointIn(FIRST);
    await storedAndRead(stored, () => {
      drag(FIRST, ...OUT);
    });
    expect(stored.containerOf(FIRST)).toBe(LAYERED);
    const outside = pointIn(FIRST);
    return () => {
      drag(FIRST, inGroup.clientX - outside.clientX, inGroup.clientY - outside.clientY);
    };
  };

  it.each(['under way', 'answered and not read'])(
    'Delete from View (keep children) keeps an object whose nesting is %s',
    async (state) => {
      const stored = await openView();
      const nest = await nestFirst(stored);
      const underWay = state === 'under way';
      const held = underWay
        ? stored.holdStore('reparentComponents')
        : await storedUnread(stored, nest);
      if (underWay) {
        nest();
      }
      await closeView();
      await startOpening();
      await showsFirst(held);
      await deleteKeeping(SERVICES);
      held.open();
      await answers(stored, 200, 200, 200);
      expect(stored.containerOf(SERVICES)).toBeUndefined();
      expect(stored.childrenOf(LAYERED)).toEqual(expect.arrayContaining([FIRST, SECOND, THIRD]));
    },
  );

  it('Delete from View (keep children) keeps an object whose nesting waited as the view was closed', async () => {
    const stored = await openView();
    const nest = await nestFirst(stored);
    const store = stored.holdStore('addComponents');
    drawNote();
    await waitFor(() => {
      expect(types(stored)).toEqual(['reparentComponents', 'addComponents']);
    });
    // It reads the view once the note is stored, and the nesting waits behind it.
    await bringToFront(SECOND);
    nest();
    expect(types(stored)).toEqual(['reparentComponents', 'addComponents']);
    await closeView();
    await startOpening();
    await showsFirst(store);
    await deleteKeeping(SERVICES);
    store.open();
    await answers(stored, 200, 200, 200, 200, 200);
    expect(stored.childrenOf(LAYERED)).toEqual(expect.arrayContaining([FIRST, SECOND, THIRD]));
  });

  it.each([
    ['is copied', 200, ['paste', 'reparentComponents']],
    ['cannot be copied', 503, ['reparentComponents']],
  ])(
    'waits for a drag that waited behind a paste as the view was closed, once that %s',
    async (_what, status, sent) => {
      const stored = await openView();
      const { copied } = pasteBeforeCopy();
      drag(FIRST, ...OUT);
      await closeView();
      await startOpening();
      await staysLoading();
      expect(types(stored)).toEqual([]);
      copied(status);
      await isShown();
      expect(types(stored)).toEqual(sent);
      expect(figure(PASTED_NOTE) !== null).toBe(status === 200);
      await dragIsStored(stored, FIRST, LAYERED);
    },
  );

  it.each([
    ['is copied', 200],
    ['cannot be copied', 503],
  ])('waits for a Cut that waits for its copy, until that %s', async (_what, status) => {
    const stored = await openView();
    const { copied } = holdCopy();
    click(SECOND);
    press('x');
    await closeView();
    await startOpening();
    // What it takes away does not show, so nothing is nested in it.
    await staysLoading();
    expect(types(stored)).toEqual([]);
    copied(status);
    await isShown();
    expect(types(stored)).toEqual(status === 200 ? ['delete'] : []);
    expect(figure(SECOND) === null).toBe(status === 200);
    await dragIsStored(stored, THIRD, SERVICES);
  });

  /** Draws a composition from the second to the third object. */
  const drawComposition = () => {
    fireEvent.click(
      within(screen.getByRole('complementary', { name: 'Palette' })).getByRole('button', {
        name: 'Composition relation',
      }),
    );
    click(SECOND);
    click(THIRD);
  };

  it('waits for a connection drawn that reads its relationships, and nesting adds no second one', async () => {
    const stored = await openView();
    // One of another element, so that the relationships are answered as the edits leave them.
    stored.relate('r1', '1202', '1337', 'AssociationRelationship');
    const relations = stored.holdRelations();
    drawComposition();
    await closeView();
    await startOpening();
    await staysLoading();
    expect(types(stored)).toEqual([]);
    relations.open();
    await isShown();
    const drawn = stored.sent.length;
    const [from, to] = [pointIn(THIRD), pointIn(SECOND)];
    drag(THIRD, to.clientX - from.clientX, to.clientY - from.clientY);
    await waitFor(() => {
      expect(stored.containerOf(THIRD)).toBe(SECOND);
    });
    expect(connections(stored)).toHaveLength(1);
    expect(stored.sent).toHaveLength(drawn + 1);
  });

  it('shows itself when a connection drawn asked its question as the view was closed', async () => {
    const stored = await openView();
    stored.relate('r1', '1202', '1214', 'CompositionRelationship');
    drawComposition();
    await screen.findByRole('dialog', { name: 'New Connection' });
    await closeView();
    await startOpening();
    await isShown();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(stored.sent).toEqual([]);
    await dragIsStored(stored, FIRST, SERVICES);
  });

  it.each([
    ['a connection drawn that a refusal dropped', 409, drawComposition],
    ['a connection drawn that an answer that was lost dropped', 0, drawComposition],
    ['a Cut in a view that takes no change after an answer that was lost', 0, undefined],
  ])('waits no more for %s', async (_what, status, draw) => {
    const stored = await openView();
    stored.relate('r1', '1202', '1337', 'AssociationRelationship');
    const relations = stored.holdRelations();
    const store = stored.holdStore('setBounds');
    if (status === 0) {
      stored.loseAnswer('setBounds');
    } else {
      stored.refuse('setBounds');
    }
    drag(FIRST, 8, 6);
    draw?.();
    const reads = stored.holdReads();
    store.open();
    await answers(stored, status);
    if (draw === undefined) {
      const { copied } = holdCopy();
      click(SECOND);
      press('x');
      copied();
      await copyIsHeld();
    }
    await closeView();
    await startOpening();
    reads.open();
    await isShown();
    expect(types(stored)).toEqual(['setBounds']);
    relations.open();
    await dragIsStored(stored, FIRST, SERVICES);
  });

  it('adds no second connection when an object is nested again, and taken out and nested again', async () => {
    const stored = await openView();
    // A composition between the elements of two objects of the group, which the view does not show.
    stored.relate('r1', '1202', '1214', 'CompositionRelationship');
    const [parent, child] = [SECOND, THIRD];
    const [from, to] = [pointIn(child), pointIn(parent)];
    const over = [to.clientX - from.clientX, to.clientY - from.clientY] as const;
    const reads = await storedUnread(stored, () => {
      drag(child, ...over);
    });
    expect(connections(stored)).toHaveLength(1);
    await closeView();
    await startOpening();
    await showsFirst(reads);
    /** Drags the child into the parent from where the view shows it, in it already or not. */
    const nestAgain = () => {
      const [shown, into] = [pointIn(child), pointIn(parent)];
      drag(child, into.clientX - shown.clientX + 8, into.clientY - shown.clientY + 6);
    };
    nestAgain();
    reads.open();
    await answers(stored, 200, 200);
    await readsSettled();
    await storedAndRead(stored, () => {
      drag(child, ...OUT);
    });
    await storedAndRead(stored, nestAgain);
    expect(stored.containerOf(child)).toBe(parent);
    expect(connections(stored)).toHaveLength(1);
  });

  it.each([
    ['changes nothing', 200],
    ['is refused', 409],
  ])('starts again when the edit that it waits for %s', async (_what, status) => {
    const stored = await openView();
    const store = stored.holdStore('setBounds');
    if (status === 200) {
      stored.leaveUnchanged('setBounds');
    } else {
      stored.refuse('setBounds');
    }
    drag(FIRST, 8, 6);
    await closeView();
    await startOpening();
    await staysLoading();
    store.open();
    await isShown();
    expect(stored.statuses).toEqual([status]);
    await dragIsStored(stored, FIRST, SERVICES);
  });
});

describe('a view opened again while a gesture that only adds objects waits for what it adds (#587)', () => {
  /**
   * Opens the view again: it shows itself at once, and takes a gesture, which waits for the one that waits
   * already; the answer holds it to what is stored in the end, after `before`.
   */
  const opensAtOnce = async (stored: StoredView) => {
    await closeView();
    await startOpening();
    expect(figure(FIRST)).not.toBeNull();
    expect(loads()).toBe(false);
    const [place, drawn] = [stored.placeOf(FIRST), drawnAt(FIRST)];
    drag(FIRST, 8, 6);
    await act(nextTask);
    expect(drawnAt(FIRST)).not.toBe(drawn);
    expect(stored.sent).toEqual([]);
    return async (...before: readonly string[]) => {
      await answers(stored, ...before.map(() => 200), 200);
      expect(types(stored)).toEqual([...before, 'setBounds']);
      expect(stored.placeOf(FIRST)).toEqual({ x: place.x + 8, y: place.y + 6 });
    };
  };

  it.each([
    ['cannot be copied', 503],
    ['is copied', 200],
  ])('shows itself at once, and what is pasted once it %s', async (_what, status) => {
    const stored = await openView();
    const { copied } = pasteBeforeCopy();
    const isStoredAfter = await opensAtOnce(stored);
    copied(status);
    await isStoredAfter(...(status === 200 ? ['paste'] : []));
    await waitFor(() => {
      expect(figure(PASTED_NOTE) !== null).toBe(status === 200);
    });
    await readsSettled();
    await dragIsStored(stored, FIRST, SERVICES);
  });

  it('shows itself at once, and what was dropped once its relationships are read', async () => {
    const stored = await openView();
    stored.relate('r1', '1202', '1214', 'AssociationRelationship');
    const relations = stored.holdRelations();
    drop('1202', OUTSIDE);
    const isStoredAfter = await opensAtOnce(stored);
    relations.open();
    await isStoredAfter('addComponents');
    const [added] = stored.sent.flatMap((each) =>
      each.type === 'addComponents' ? each.components : [],
    );
    await waitFor(() => {
      expect(figure(String(added?.object.id))).not.toBeNull();
    });
    await dragIsStored(stored, FIRST, SERVICES);
  });

  it('makes an Order ▸ on the view with what is pasted before it', async () => {
    const stored = await openView();
    const { copied } = pasteBeforeCopy();
    await closeView();
    await startOpening();
    await isShown();
    await bringToFront(SERVICES);
    await act(nextTask);
    expect(stored.sent).toEqual([]);
    copied();
    await answers(stored, 200, 200);
    expect(types(stored)).toEqual(['paste', 'reorderComponents']);
    expect(stored.childrenOf(LAYERED).slice(-2)).toEqual([PASTED_NOTE, SERVICES]);
    await readsSettled();
  });

  it('takes what was dropped in an object before it out of it with its other children', async () => {
    const stored = await openView();
    stored.relate('r1', '1202', '1214', 'AssociationRelationship');
    const relations = stored.holdRelations();
    drop('1202', pointIn(SERVICES));
    await closeView();
    await startOpening();
    await isShown();
    await deleteKeeping(SERVICES);
    await act(nextTask);
    expect(stored.sent).toEqual([]);
    relations.open();
    await answers(stored, 200, 200);
    const [added] = stored.sent.flatMap((each) =>
      each.type === 'addComponents' ? each.components : [],
    );
    expect(stored.containerOf(SERVICES)).toBeUndefined();
    expect([FIRST, String(added?.object.id)].map(stored.containerOf)).toEqual([LAYERED, LAYERED]);
    await readsSettled();
  });

  it('connects what is dropped to what was dropped before it', async () => {
    const stored = await openView();
    stored.relate('r1', '1202', '1337', 'AssociationRelationship');
    const relations = stored.holdRelations();
    drop('1202', OUTSIDE);
    await closeView();
    await startOpening();
    await isShown();
    drop('1337', OUTSIDE);
    await act(nextTask);
    expect(stored.sent).toEqual([]);
    relations.open();
    await answers(stored, 200, 200);
    const [first, second] = stored.sent.map((each) =>
      each.type === 'addComponents' ? each.components.map(({ object }) => object) : [],
    );
    expect(second?.map(({ source, target }) => [source, target])).toContainEqual([
      first?.[0]?.id,
      second?.[0]?.id,
    ]);
    await readsSettled();
  });

  it('asks what a reconnect changes once what is pasted before it is stored', async () => {
    const stored = await openView();
    const dryRun = gate();
    const sent = reconnects(dryRun);
    /** What was answered as the dry run came. */
    let answeredBefore: readonly number[] | undefined;
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        if (((await request.clone().json()) as OperationRequest).dryRun === true) {
          answeredBefore = [...stored.statuses];
          dryRun.open();
        }
      }),
    );
    const { copied } = pasteBeforeCopy();
    await closeView();
    await startOpening();
    await isShown();
    RECONNECT.ask();
    await act(nextTask);
    expect(answeredBefore).toBeUndefined();
    copied();
    fireEvent.click(
      within(await screen.findByRole(RECONNECT.role, { name: RECONNECT.title })).getByRole(
        RECONNECT.answer[0],
        { name: RECONNECT.answer[1] },
      ),
    );
    await waitFor(() => {
      expect(sent).toEqual(['paste', 'reconnect']);
    });
    expect(answeredBefore).toEqual([200]);
    await readsSettled();
  });

  it('shows no read without its own drag while the drop of the closed view is answered before it', async () => {
    const stored = await openView();
    stored.relate('r1', '1202', '1214', 'AssociationRelationship');
    const relations = stored.holdRelations();
    drop('1202', OUTSIDE);
    await closeView();
    await startOpening();
    await isShown();
    const dropStore = stored.holdStore('addComponents');
    const store = stored.holdStore('setBounds');
    const before = drawnAt(FIRST);
    relations.open();
    await waitFor(() => {
      expect(types(stored)).toEqual(['addComponents']);
    });
    drag(FIRST, 8, 6);
    dropStore.open();
    await waitFor(() => {
      expect(types(stored)).toEqual(['addComponents', 'setBounds']);
    });
    // The Properties read the view, as the row of the model tree is selected.
    let begun = 0;
    onTestFinished(
      stored.onRead(() => {
        begun += 1;
      }),
    );
    fireEvent.click(row('Layered View'));
    await waitFor(() => {
      expect(begun).toBeGreaterThan(0);
    });
    await readsSettled();
    expect(drawnAt(FIRST)).not.toBe(before);
    store.open();
    await answers(stored, 200, 200);
    await dragIsStored(stored, FIRST, SERVICES);
  });

  it.each([
    ['before it is opened again', true],
    ['after it is opened again', false],
  ])(
    'shows itself while a paste that was copied %s waits behind a drop that reads its relationships',
    async (_what, before) => {
      const stored = await openView();
      stored.relate('r1', '1202', '1214', 'AssociationRelationship');
      const relations = stored.holdRelations();
      // The copy does not wait for the drop, as the paste does.
      const { copied } = pasteBeforeCopy(() => {
        drop('1202', OUTSIDE);
      });
      await closeView();
      if (before) {
        copied();
        await copyIsHeld();
      }
      await startOpening();
      expect(figure(FIRST)).not.toBeNull();
      if (!before) {
        copied();
        await copyIsHeld();
      }
      // It also shows what is read again meanwhile.
      stored.byAnother.addNote('their-note', LAYERED);
      tellChange('addComponents');
      await waitFor(() => {
        expect(figure('their-note')).not.toBeNull();
      });
      expect(stored.sent).toEqual([]);
      relations.open();
      await waitFor(() => {
        expect(types(stored)).toEqual(['addComponents', 'paste']);
      });
    },
  );

  it('keeps its edits, and takes others, when the answer to the paste of the closed view is lost', async () => {
    const stored = await openView();
    // The nesting reads them first, and the drag waits behind it.
    stored.relate('r1', '1202', '1214', 'CompositionRelationship');
    const { copied } = pasteBeforeCopy();
    await closeView();
    await startOpening();
    await isShown();
    const store = stored.holdStore('paste');
    stored.loseAnswer('paste');
    const relations = stored.holdRelations();
    const [from, to] = [pointIn(THIRD), pointIn(SECOND)];
    drag(THIRD, to.clientX - from.clientX, to.clientY - from.clientY);
    const place = stored.placeOf(FIRST);
    drag(FIRST, 8, 6);
    copied();
    await waitFor(() => {
      expect(types(stored)).toEqual(['paste']);
    });
    store.open();
    await answers(stored, 0);
    relations.open();
    await answers(stored, 0, 200, 200);
    expect(stored.containerOf(THIRD)).toBe(SECOND);
    expect(stored.placeOf(FIRST)).toEqual({ x: place.x + 8, y: place.y + 6 });
    expect(screen.queryByText(/was not done either|it takes no change until then/)).toBeNull();
  });

  it('has the drop of the closed view when the answer to an edit of its own after it is lost', async () => {
    const stored = await openView();
    stored.relate('r1', '1202', '1214', 'AssociationRelationship');
    const relations = stored.holdRelations();
    drop('1202', OUTSIDE);
    await closeView();
    await startOpening();
    await isShown();
    stored.loseAnswer('setBounds');
    drag(FIRST, 8, 6);
    relations.open();
    await answers(stored, 200, 0);
    expect(types(stored)).toEqual(['addComponents', 'setBounds']);
    const [added] = stored.sent.flatMap((each) =>
      each.type === 'addComponents' ? each.components : [],
    );
    await waitFor(() => {
      expect(figure(String(added?.object.id))).not.toBeNull();
    });
    await readsSettled();
  });

  it('keeps an edit of its own when the paste of the closed view is refused', async () => {
    const stored = await openView();
    const { copied } = pasteBeforeCopy();
    await closeView();
    await startOpening();
    await isShown();
    const store = stored.holdStore('paste');
    stored.refuse('paste');
    copied();
    await waitFor(() => {
      expect(types(stored)).toEqual(['paste']);
    });
    const place = stored.placeOf(FIRST);
    drag(FIRST, 8, 6);
    store.open();
    await answers(stored, 409, 200);
    expect(stored.placeOf(FIRST)).toEqual({ x: place.x + 8, y: place.y + 6 });
    expect(screen.queryByText(/after it was not done either/)).toBeNull();
  });
});

describe('a view opened again after an edit elsewhere (#587)', () => {
  const IN_ANOTHER_VIEW = 'view:another';
  const makeElement = (group?: string) => {
    editElsewhere(
      { type: 'createElement', folder: 'a-folder', elementType: 'BusinessActor', id: 'elsewhere' },
      group,
    );
  };

  it('shows its last read at once, before it is read again, when nothing was made', async () => {
    const stored = await openView();
    await storedAndRead(stored, () => {
      drag(FIRST, 8, 6);
    });
    await closeView();
    const reads = stored.holdReads();
    await startOpening();
    expect(figure(FIRST)).not.toBeNull();
    expect(loads()).toBe(false);
    reads.open();
    await readsSettled();
    await dragIsStored(stored, FIRST, SERVICES);
  });

  it.each([
    ['in another view, under way', IN_ANOTHER_VIEW, 'under way'],
    ['in another view, answered and not read', IN_ANOTHER_VIEW, 'answered'],
    ['outside the views, under way', undefined, 'under way'],
    ['outside the views, answered and not read', undefined, 'answered'],
  ])('is read until it has what that left: one %s', async (_what, group, state) => {
    const stored = await openView();
    await closeView();
    const store = stored.holdStore('createElement');
    const reads = stored.holdReads();
    makeElement(group);
    if (state === 'answered') {
      store.open();
      await answers(stored, 200);
    }
    await startOpening();
    await staysLoading();
    reads.open();
    if (state === 'under way') {
      await staysLoading();
      store.open();
    }
    await isShown();
    await dragIsStored(stored, FIRST, SERVICES);
  });

  it('waits for one that waits itself, behind a drop that reads its relationships', async () => {
    const stored = await openView();
    stored.relate('r1', '1202', '1214', 'AssociationRelationship');
    const relations = stored.holdRelations();
    drop('1202', OUTSIDE);
    makeElement();
    await closeView();
    await startOpening();
    await staysLoading();
    expect(stored.sent).toEqual([]);
    relations.open();
    await isShown();
    expect(types(stored)).toEqual(['addComponents', 'createElement']);
    await dragIsStored(stored, FIRST, SERVICES);
  });

  it('is read again after one in another view that marks no read of it stale', async () => {
    const stored = await openView();
    answersStayFresh();
    await closeView();
    const before = stored.boundsAsStored(FIRST);
    editElsewhere(
      {
        type: 'setBounds',
        changes: [{ ...before, bounds: { ...before.bounds, x: before.bounds.x + 20 } }],
      },
      IN_ANOTHER_VIEW,
    );
    await answers(stored, 200);
    await readsSettled();
    await startOpening();
    await isShown();
    await dragIsStored(stored, FIRST, SERVICES);
  });

  it('is read for the first time until it has what is under way', async () => {
    const stored = await openView();
    await closeView();
    forgetRead();
    const store = stored.holdStore('createElement');
    makeElement();
    await startOpening();
    await readsSettled();
    await staysLoading();
    store.open();
    await isShown();
    await dragIsStored(stored, FIRST, SERVICES);
  });

  it('has a gesture made on what the edit moved, and not refused as a conflict', async () => {
    const stored = await openView();
    await closeView();
    const store = stored.holdStore('setBounds');
    const place = stored.placeOf(FIRST);
    const before = stored.boundsAsStored(FIRST);
    editElsewhere({
      type: 'setBounds',
      changes: [{ ...before, bounds: { ...before.bounds, x: before.bounds.x + 20 } }],
    });
    await startOpening();
    await showsFirst(store);
    const { x, y } = stored.placeOf(FIRST);
    expect({ x, y }).toEqual({ x: place.x + 20, y: place.y });
    await dragIsStored(stored, FIRST, SERVICES);
    expect(stored.statuses).toEqual([200, 200]);
  });

  it.each([
    ['is refused', 409],
    ['changes nothing', 200],
  ])('shows itself once an edit elsewhere %s', async (_what, status) => {
    const stored = await openView();
    await closeView();
    const store = stored.holdStore('createElement');
    if (status === 200) {
      stored.leaveUnchanged('createElement');
    } else {
      stored.refuse('createElement');
    }
    makeElement();
    await startOpening();
    await staysLoading();
    store.open();
    await isShown();
    expect(stored.statuses).toEqual([status]);
    await dragIsStored(stored, FIRST, SERVICES);
  });
});

describe('in the touch shell, and from one shell to the other', () => {
  beforeEach(() => {
    resetShell();
  });
  afterEach(() => {
    cleanup();
    window.location.hash = '#/';
    resetShell();
  });
  let client: QueryClient;
  const show = async (shell: 'touch' | 'classic') => {
    const stored = storedView();
    window.location.hash = `#/models/${fixtures.MODEL_ID}/views/${LAYERED}`;
    switchShell(shell);
    ({ client } = renderWithProviders(<App />));
    await isShown();
    await readsSettled();
    return stored;
  };
  /** Moves an object by the keys, which both shells send once they come to rest. */
  const moveByKeys = (id: string) => {
    // Where the canvas shows it: a shell that takes a selection over may scroll to it.
    const [, dx = 0, dy = 0, scale = 1] = (
      /translate\(([-\d.e]+),([-\d.e]+)\) scale\(([-\d.e]+)\)/.exec(
        canvas()?.querySelector(':scope > g')?.getAttribute('transform') ?? '',
      ) ?? []
    ).map(Number);
    const { clientX, clientY } = pointIn(id);
    const at = { clientX: clientX * scale + dx, clientY: clientY * scale + dy };
    point('pointerdown', at);
    point('pointerup', at);
    fireEvent.keyDown(canvas()?.parentElement?.parentElement ?? host(), { key: 'ArrowRight' });
  };
  /** The view is still read, although everything that could draw it was read. */
  const isLoading = async () => {
    await waitFor(() => {
      expect(document.querySelector(`[data-view="${LAYERED}"]`)).not.toBeNull();
    });
    await readsSettled();
    await act(nextTask);
    expect(canvas()).toBeNull();
    expect(screen.getByText('Reading the view…', { selector: '[role="status"]' })).toBeTruthy();
  };

  it.each([
    ['closes the view and opens it again in the touch shell', 'touch', 'touch', 'sent'],
    ['goes from the classic to the touch shell', 'classic', 'touch', 'sent'],
    ['goes from the touch to the classic shell', 'touch', 'classic', 'sent'],
    ['goes from the classic to the touch shell at once', 'classic', 'touch', 'not sent'],
    ['goes from the touch to the classic shell at once', 'touch', 'classic', 'not sent'],
  ] as const)('a user who %s sees what the edit left', async (_what, from, to, edit) => {
    // Both shells are loaded, so that the other one takes over at once.
    const stored = await show(to);
    act(() => {
      switchShell(from);
    });
    await isShown();
    await readsSettled();
    const { x, y } = stored.placeOf(FIRST);
    const store = stored.holdStore('setBounds');
    moveByKeys(FIRST);
    // The moves are sent once they come to rest, or as the view closes.
    expect(types(stored)).toEqual([]);
    if (edit === 'sent') {
      await waitFor(() => {
        expect(types(stored)).toEqual(['setBounds']);
      });
    }
    act(() => {
      if (from !== to) {
        switchShell(to);
        return;
      }
      window.location.hash = `#/models/${fixtures.MODEL_ID}`;
    });
    if (from === to) {
      await waitFor(() => {
        expect(document.querySelector(`[data-view="${LAYERED}"]`)).toBeNull();
      });
      act(() => {
        window.location.hash = `#/models/${fixtures.MODEL_ID}/views/${LAYERED}`;
      });
    }
    await isLoading();
    expect(types(stored)).toEqual(['setBounds']);
    store.open();
    await isShown();
    const moved = stored.placeOf(FIRST);
    expect(moved).toEqual({ x: x + (moved.x - x), y });
    expect(moved.x).toBeGreaterThan(x);
    // The next move is built on the first one.
    await storedAndReadBy(client, stored, () => {
      moveByKeys(FIRST);
    });
    expect(stored.statuses).toEqual([200, 200]);
    expect(stored.placeOf(FIRST)).toEqual({ x: x + 2 * (moved.x - x), y });
  });
});
