// @vitest-environment happy-dom

// The time limit of the reads that an edit in a view's order waits for (#574), in the classic shell: a read
// that the app-api does not answer. The edit that waits for it is not made, a notice names it, what it showed
// is taken off the canvas, and what waits behind it is stored. The limit is held by the test
// (`readLimits.ts`). Order ▸, whose read of the view had it before (#510), is in `views.test.tsx`; the touch
// shell's `⊕` is in `touchConnectDropped.test.tsx`.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { CopySnapshot } from '@webarchi/app-api-client';
import { http } from 'msw';
import { describe, expect, it, onTestFinished } from 'vitest';

import { READ_LIMIT_MS } from '../src/api/queries.ts';
import { clearCopy, holdCopy } from '../src/views/clipboard.ts';
import { MODEL_ID } from './fixtures/archisurance.ts';
import { gate } from './gate.ts';
import {
  BEFORE,
  bringToFront,
  canvas,
  click,
  drag,
  drawnAt,
  drop,
  editElsewhere,
  figure,
  FIRST,
  host,
  nextTask,
  openView,
  OUTSIDE,
  point,
  pointIn,
  SECOND,
  storedAndRead,
  tellChange,
  THIRD,
  types,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { notices } from './notices.ts';
import { holdReadLimits } from './readLimits.ts';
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

/** The services that the second, the third, and the first object show. */
const [SECOND_SERVICE, THIRD_SERVICE, FIRST_SERVICE] = ['1202', '1214', '1226'];
const COMPOSITION = 'CompositionRelationship';
const TOO_LATE = 'was not done: the App API did not answer in time';

useLayeredView();

/** Lets the reads of an address of the model hang from now on: they are never answered. */
const hangs = (path: string) => {
  const never = () => new Promise<never>(() => undefined);
  server.use(
    http.get(`*/api/models/:modelId/${path}`, never),
    http.post(`*/api/models/:modelId/${path}`, never),
  );
};
const RELATIONS = 'concepts/:conceptId/relations';
const VIEW = `views/${LAYERED}`;
const press = (key: string) => {
  fireEvent.keyDown(host(), { key, ctrlKey: true });
};
/** Waits until the tool that was used is put away, so that a drag moves an object again. */
const toolPutAway = () =>
  waitFor(() => {
    const palette = within(screen.getByRole('complementary', { name: 'Palette' }));
    expect(palette.getByRole('button', { name: 'Select' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });
/** Another tab brings an object, so that a gesture reads the view itself, which hangs. */
const viewChangedAndHangs = () => {
  hangs(VIEW);
  tellChange('addComponents');
};
/** Turns the connection of a relationship round that the view shows from now on. */
const turn = async (stored: StoredView) => {
  stored.relate('r1', SECOND_SERVICE, THIRD_SERVICE, 'AssociationRelationship');
  stored.byAnother.connect('c1', SECOND, THIRD, 'r1');
  tellChange('addComponents');
  await waitFor(() => {
    expect(figure('c1')).not.toBeNull();
  });
  await readsSettled();
  hangs('concepts/:conceptId');
  const line = canvas()?.querySelector('[data-id="c1"] polyline')?.getAttribute('points') ?? '';
  const [x = 0, y = 0, toX = 0, toY = 0] = line.split(/[ ,]/).map(Number);
  const at = { clientX: (x + toX) / 2, clientY: (y + toY) / 2 };
  point('pointerdown', at);
  point('pointerup', at);
  fireEvent.contextMenu(canvas() ?? host(), at);
  fireEvent.click(
    within(await screen.findByRole('menu', { name: 'View menu' })).getByRole('menuitem', {
      name: 'Invert Connection Direction',
    }),
  );
};
/** A note, as an older copy holds it. */
const olderCopy: CopySnapshot = {
  model: MODEL_ID,
  viewClass: 'ArchimateDiagramModel',
  objects: [
    {
      eClass: 'DiagramModelNote',
      id: 'copied-before',
      content: 'A note',
      bounds: { eClass: 'Bounds', x: 0, y: 0, width: 80, height: 60 },
    },
  ],
  connections: [],
  concepts: [],
  profiles: [],
};

/** A gesture with a read of its own that hangs, and what tells that its edit was not made. */
interface Case {
  readonly read: string;
  readonly make: (stored: StoredView) => void | Promise<void>;
  /** How many reads with a limit have begun when one hangs: each of its tries. */
  readonly tries: readonly number[];
  readonly label: string;
}
const cases: readonly Case[] = [
  {
    read: 'the relationships for a nesting',
    make: () => {
      hangs(RELATIONS);
      nest();
    },
    tries: [2],
    label: 'Move/Resize',
  },
  {
    read: 'the view for the connection of a nesting',
    make: (stored) => {
      stored.relate('r1', SECOND_SERVICE, THIRD_SERVICE, COMPOSITION);
      viewChangedAndHangs();
      nest();
    },
    // After the relationships of the two.
    tries: [3, 4],
    label: 'Move/Resize',
  },
  {
    read: 'the relationships for a move out of an element',
    make: () => {
      hangs(RELATIONS);
      // A process of Handle Claim.
      drag('4092', 0, 2000);
    },
    tries: [1],
    label: 'Move/Resize',
  },
  {
    read: 'the relationships for a new element in an element',
    make: () => {
      hangs(RELATIONS);
      useTool('Business Service');
      click(SECOND);
      return toolPutAway();
    },
    tries: [1],
    label: 'Create Element',
  },
  {
    read: 'the relationships of a dropped element',
    make: () => {
      hangs(RELATIONS);
      drop(SECOND_SERVICE, OUTSIDE);
    },
    tries: [1],
    label: 'Add Elements',
  },
  {
    read: 'the ends of a dropped relationship',
    make: () => {
      hangs('concepts/:conceptId');
      drop('r1', OUTSIDE);
    },
    tries: [1],
    label: 'Add Elements',
  },
  {
    read: 'the view for a drop',
    make: () => {
      viewChangedAndHangs();
      drop(SECOND_SERVICE, OUTSIDE);
    },
    tries: [1, 2],
    label: 'Add Elements',
  },
  {
    read: 'an element dropped into another one',
    make: (stored) => {
      stored.relate('r1', FIRST_SERVICE, THIRD_SERVICE, COMPOSITION);
      hangs('concepts/:conceptId');
      drop(FIRST_SERVICE, pointIn(SECOND));
    },
    // After the relationships of the element.
    tries: [2],
    label: 'Add Elements',
  },
  {
    read: 'the relationships of the element that another one is dropped into',
    make: (stored) => {
      stored.relate('r1', FIRST_SERVICE, THIRD_SERVICE, COMPOSITION);
      hangs(`concepts/${SECOND_SERVICE}/relations`);
      drop(FIRST_SERVICE, pointIn(SECOND));
    },
    // After the relationships of the element and the element, beside its relationships.
    tries: [4],
    label: 'Add Elements',
  },
  {
    read: 'the relationships for a connection drawn',
    make: () => {
      hangs(RELATIONS);
      NEW_CONNECTION.ask();
      return toolPutAway();
    },
    tries: [1],
    label: 'Create Connection',
  },
  {
    read: 'the relationships for the Magic Connector',
    make: () => {
      hangs(RELATIONS);
      MAGIC.ask();
      return toolPutAway();
    },
    tries: [2],
    label: 'Create Element',
  },
  {
    read: 'the dry run of a reconnect',
    make: () => {
      reconnects(gate());
      RECONNECT.ask();
    },
    tries: [1],
    label: 'Change Target Connection',
  },
  {
    read: 'the ends of a relationship to turn',
    make: turn,
    tries: [1],
    label: 'Invert Connection Direction',
  },
  {
    read: 'the copy of a Cut',
    make: () => {
      hangs(`${VIEW}/snapshot`);
      click(SECOND);
      press('x');
    },
    tries: [1],
    label: 'Cut',
  },
  {
    read: 'the copy that a Paste waits for, with an older one held',
    make: () => {
      holdCopy(olderCopy);
      onTestFinished(clearCopy);
      hangs(`${VIEW}/snapshot`);
      click(SECOND);
      press('c');
      press('v');
    },
    tries: [1],
    label: 'Paste',
  },
];

describe('a read that is not answered in time (#574)', () => {
  it.each(cases)(
    '$read: the edit is not made, and a drag behind it is',
    async ({ make, tries, label }) => {
      const stored = await openView();
      const limits = holdReadLimits();
      await make(stored);
      const before = stored.placeOf(BEFORE);
      drag(BEFORE, 8, 6);
      await act(nextTask);
      expect(types(stored)).toEqual([]);
      for (const count of tries) {
        await limits.pass(count);
      }
      await waitFor(() => {
        expect(stored.statuses).toEqual([200]);
      });
      expect(types(stored)).toEqual(['setBounds']);
      expect(stored.placeOf(BEFORE)).toEqual({ x: before.x + 8, y: before.y + 6 });
      expect(notices()).toContainEqual(expect.stringContaining(`${label} ${TOO_LATE}`));
      expect(notices()).toHaveLength(1);
      // Each try has the limit of a read.
      expect(limits.set.every((limit) => limit === READ_LIMIT_MS)).toBe(true);
    },
  );

  it('a direct edit and an Undo behind a drop go on', async () => {
    const stored = await openView();
    await storedAndRead(stored, () => {
      drag(BEFORE, 8, 6);
    });
    const limits = holdReadLimits();
    hangs(RELATIONS);
    drop(SECOND_SERVICE, OUTSIDE);
    // It began to read.
    await act(nextTask);
    const { bounds, ...asStored } = stored.boundsAsStored(FIRST);
    editElsewhere({
      type: 'setBounds',
      changes: [{ ...asStored, bounds: { ...bounds, x: bounds.x + 4 } }],
    });
    undo();
    await act(nextTask);
    expect(types(stored)).toEqual(['setBounds']);
    await limits.pass(1);
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 200, 200]);
    });
    expect(types(stored)).toEqual(['setBounds', 'setBounds', 'setBounds']);
    // The Undo is of the direct edit, the last one made.
    expect(stored.boundsAsStored(FIRST).bounds).toEqual(bounds);
  });

  it('leaves the time that a question takes out of the limit', async () => {
    const stored = await openView();
    stored.relate('r1', FIRST_SERVICE, '1337', 'AssociationRelationship');
    const limits = holdReadLimits();
    nest();
    await screen.findByRole('dialog', { name: ARM.title });
    // A connection between the same two waits for the answer before it reads.
    useTool('Composition relation');
    const inSecond = pointIn(SECOND);
    // The corner of the second object, beside the third one in it.
    const corner = { clientX: inSecond.clientX - 10, clientY: inSecond.clientY - 10 };
    point('pointerdown', corner);
    point('pointerup', corner);
    click(THIRD);
    await limits.pass(2);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(limits.set).toHaveLength(2);
    expect(notices()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'None' }));
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 200]);
    });
    expect(types(stored)).toEqual(['reparentComponents', 'compound']);
  });
});

describe('a nesting whose relationships are not read in time (#574)', () => {
  /** Nests the third object in the second, with the relationships of both unanswered. */
  const nested = async () => {
    const stored = await openView();
    const limits = holdReadLimits();
    const at = drawnAt(THIRD);
    hangs(RELATIONS);
    nest();
    expect(drawnAt(THIRD)).not.toBe(at);
    return { stored, at, tooLate: () => limits.pass(2) };
  };

  it('goes back on the canvas, and a drag behind it stays there', async () => {
    const { stored, at, tooLate } = await nested();
    const before = drawnAt(BEFORE);
    drag(BEFORE, 8, 6);
    const dragged = drawnAt(BEFORE);
    expect(dragged).not.toBe(before);
    const store = stored.holdStore('setBounds');
    await tooLate();
    await waitFor(() => {
      expect(drawnAt(THIRD)).toBe(at);
    });
    expect(drawnAt(BEFORE)).toBe(dragged);
    // Refused, the drag goes back to the scene without the nesting.
    stored.refuse('setBounds');
    store.open();
    await waitFor(() => {
      expect(drawnAt(BEFORE)).toBe(before);
    });
    expect(drawnAt(THIRD)).toBe(at);
  });

  it('takes along the edits behind it when one moved the same object', async () => {
    const { stored, at, tooLate } = await nested();
    const before = drawnAt(BEFORE);
    drag(THIRD, 6, 4);
    drag(BEFORE, 8, 6);
    await tooLate();
    await waitFor(() => {
      expect(notices()).toHaveLength(2);
    });
    expect(notices()).toEqual([
      expect.stringContaining(`Move/Resize ${TOO_LATE}`),
      expect.stringContaining('The 2 edits of this view after it were not done either.'),
    ]);
    expect([drawnAt(THIRD), drawnAt(BEFORE)]).toEqual([at, before]);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(types(stored)).toEqual([]);
    // The view takes the next edit, from where the object is again.
    const place = stored.placeOf(THIRD);
    drag(THIRD, 8, 6);
    await waitFor(() => {
      expect(stored.statuses).toEqual([200]);
    });
    expect(stored.containerOf(THIRD)).toBe(SERVICES);
    expect(stored.placeOf(THIRD)).toEqual({ x: place.x + 8, y: place.y + 6 });
  });

  it.each([
    ['takes along an Order ▸ in the container that the object left', FIRST, [], 2],
    ['keeps an Order ▸ in another container', BEFORE, ['reorderComponents'], 1],
  ])('%s', async (_what, ordered, sent, told) => {
    const { stored, tooLate } = await nested();
    await bringToFront(ordered);
    await tooLate();
    await waitFor(() => {
      expect(notices()).toHaveLength(told);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(types(stored)).toEqual(sent);
  });

  it('takes along moves of the same object by the keys that have not come to rest', async () => {
    const { stored, at, tooLate } = await nested();
    fireEvent.keyDown(host(), { key: 'ArrowRight' });
    await tooLate();
    await waitFor(() => {
      expect(notices()).toHaveLength(2);
    });
    expect(notices().at(-1)).toContain('The edit of this view after it was not done either.');
    expect(drawnAt(THIRD)).toBe(at);
    // Longer than the keys take to come to rest.
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(types(stored)).toEqual([]);
    expect(drawnAt(THIRD)).toBe(at);
  });

  it('ends a drag under way without its result', async () => {
    const { stored, at, tooLate } = await nested();
    const before = drawnAt(BEFORE);
    const from = pointIn(BEFORE);
    const to = { clientX: from.clientX + 8, clientY: from.clientY + 6 };
    point('pointerdown', from);
    point('pointermove', to);
    await tooLate();
    await waitFor(() => {
      expect(drawnAt(THIRD)).toBe(at);
    });
    point('pointerup', to);
    expect(drawnAt(BEFORE)).toBe(before);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(types(stored)).toEqual([]);
  });
});
