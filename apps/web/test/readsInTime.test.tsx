// @vitest-environment happy-dom

// The time limit of the reads that an edit in a view's order waits for (#574), in the classic shell: a read
// that the app-api does not answer. The edit that waits for it is not made, a notice names it, and what waits
// behind it is stored. Behind a nesting or a move, which the view shows at once, it is dropped, as behind a
// refused edit. The limit is held by the test (`readLimits.ts`). Order ▸ and Delete from View (keep
// children), whose read of the view had it before (#510), are in `views.test.tsx`; the touch shell's `⊕` is in
// `touchConnectDropped.test.tsx`.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { CopySnapshot } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, onTestFinished } from 'vitest';

import { READ_LIMIT_MS } from '../src/api/queries.ts';
import { clearCopy, heldCopy, holdCopy } from '../src/views/clipboard.ts';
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
  HOLDING,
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
/** A process of Handle Claim (`HOLDING`), another one, and the connection between the two. */
const [PROCESS, NEXT_PROCESS, FLOW] = ['4092', '4093', '4143'];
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
/** What the canvas draws, in its order, and where. */
const drawn = () =>
  [...(canvas()?.querySelectorAll('[data-id]') ?? [])].map((node) => [
    node.getAttribute('data-id'),
    node.getAttribute('transform'),
    node.querySelector('polyline')?.getAttribute('points'),
  ]);
/** Time for whatever would still be sent. */
const pause = (ms = 50) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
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
  /** What the notice says after the label, when it is not that the read was too late. */
  readonly told?: string;
}
/** Why a Paste is not made after a copy that failed: not the copy's own reason, which that one told. */
const COPY_FAILED = 'was not done: the copy or cut before it failed, so copy again first';
/** The gestures that the view shows at once, so that what is behind them is made on what they left. */
const shownCases: readonly Omit<Case, 'label'>[] = [
  {
    read: 'the relationships for a nesting',
    make: () => {
      hangs(RELATIONS);
      nest();
    },
    tries: [2],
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
  },
  {
    read: 'the relationships for a move out of an element',
    make: () => {
      hangs(RELATIONS);
      drag(PROCESS, 0, 2000);
    },
    tries: [1],
  },
];
/** The gestures of which the view shows nothing before their edit is made. */
const cases: readonly Case[] = [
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
    told: COPY_FAILED,
  },
];

describe('a read that is not answered in time (#574)', () => {
  it.each(cases)(
    '$read: the edit is not made, and a drag behind it is',
    async ({ make, tries, label, told = TOO_LATE }) => {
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
      expect(notices()).toContainEqual(expect.stringContaining(`${label} ${told}`));
      expect(notices()).toHaveLength(1);
      // Each try has the limit of a read.
      expect(limits.set.every((limit) => limit === READ_LIMIT_MS)).toBe(true);
    },
  );

  it('a Paste Special does not ask about an older copy, and a Paste after it is not made either', async () => {
    const stored = await openView();
    const limits = holdReadLimits();
    holdCopy(olderCopy);
    onTestFinished(clearCopy);
    hangs(`${VIEW}/snapshot`);
    click(SECOND);
    press('c');
    fireEvent.keyDown(host(), { key: 'V', ctrlKey: true, shiftKey: true });
    await act(nextTask);
    await limits.pass(1);
    const notMade = `Paste ${COPY_FAILED}`;
    await waitFor(() => {
      expect(notices()).toEqual([notMade]);
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    press('v');
    await waitFor(() => {
      expect(notices()).toEqual([notMade, notMade]);
    });
    await pause();
    expect(types(stored)).toEqual([]);
  });

  it('a Paste takes the copy that it waited for, also when a later copy replaced that one', async () => {
    const stored = await openView();
    holdCopy(olderCopy);
    onTestFinished(clearCopy);
    const copyOf = (id: string): CopySnapshot => ({
      ...olderCopy,
      objects: olderCopy.objects.map((object) => ({ ...object, id })),
    });
    const answered = gate();
    server.use(
      http.post(`*/api/models/:modelId/${VIEW}/snapshot`, async ({ request }) => {
        const { components } = (await request.json()) as { components: string[] };
        if (components.includes(SECOND)) {
          await answered.passed;
          return HttpResponse.json(copyOf('waited-for'));
        }
        return HttpResponse.json(copyOf('later'));
      }),
    );
    click(SECOND);
    press('c');
    press('v');
    await act(nextTask);
    click(THIRD);
    press('c');
    await act(nextTask);
    answered.open();
    await waitFor(() => {
      expect(types(stored)).toEqual(['paste']);
    });
    expect(stored.sent[0]).toMatchObject({
      type: 'paste',
      snapshot: { objects: [{ id: 'waited-for' }] },
    });
    await waitFor(() => {
      expect(heldCopy()).toMatchObject({
        snapshot: { objects: [{ id: 'later' }] },
        offset: { x: 0, y: 0 },
      });
    });
    expect(notices()).toEqual([]);
  });

  it('Paste Special asks about the copy made last, and pastes that one', async () => {
    const stored = await openView();
    onTestFinished(clearCopy);
    const [first, second] = [gate(), gate()];
    server.use(
      http.post(`*/api/models/:modelId/${VIEW}/snapshot`, async ({ request }) => {
        const { components } = (await request.json()) as { components: string[] };
        const isFirst = components.includes(SECOND);
        await (isFirst ? first : second).passed;
        return HttpResponse.json(isFirst ? { ...olderCopy, viewClass: 'SketchModel' } : olderCopy);
      }),
    );
    click(SECOND);
    press('c');
    fireEvent.keyDown(host(), { key: 'V', ctrlKey: true, shiftKey: true });
    click(THIRD);
    press('c');
    first.open();
    await pause();
    // The first copy cannot be pasted here, but it is not the one that the answer would paste.
    expect(screen.queryByRole('dialog')).toBeNull();
    second.open();
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Paste Special' })).getByRole('button', {
        name: 'Paste',
      }),
    );
    await waitFor(() => {
      expect(types(stored)).toEqual(['paste']);
    });
    expect(stored.sent[0]).toMatchObject({ snapshot: olderCopy });
    expect(notices()).toEqual([]);
  });

  it('Paste Special asks nothing when the copy cannot be pasted here', async () => {
    const stored = await openView();
    const special = () => {
      fireEvent.keyDown(host(), { key: 'V', ctrlKey: true, shiftKey: true });
    };
    // Nothing is held.
    special();
    await pause();
    expect(screen.queryByRole('dialog')).toBeNull();
    // A copy of a sketch does not go into a view of ArchiMate.
    holdCopy({ ...olderCopy, viewClass: 'SketchModel' });
    onTestFinished(clearCopy);
    special();
    await pause();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(notices()).toEqual([]);
    holdCopy(olderCopy);
    special();
    await screen.findByRole('dialog', { name: 'Paste Special' });
    expect(types(stored)).toEqual([]);
  });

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
    await pause();
    expect(limits.set).toHaveLength(2);
    expect(notices()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'None' }));
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 200]);
    });
    expect(types(stored)).toEqual(['reparentComponents', 'compound']);
  });
});

describe('a nesting or a move that is not read in time (#574)', () => {
  const NOT_MADE = expect.stringContaining(`Move/Resize ${TOO_LATE}`) as string;

  it.each(shownCases)(
    '$read: the edit goes off the canvas, and a drag behind it with it',
    async ({ make, tries }) => {
      const stored = await openView();
      const limits = holdReadLimits();
      const before = [THIRD, PROCESS, BEFORE].map(drawnAt);
      await make(stored);
      drag(BEFORE, 8, 6);
      expect(drawnAt(BEFORE)).not.toBe(before[2]);
      for (const count of tries) {
        await limits.pass(count);
      }
      await waitFor(() => {
        expect(notices()).toEqual([
          NOT_MADE,
          expect.stringContaining('The edit of this view after it was not done either.'),
        ]);
      });
      expect([THIRD, PROCESS, BEFORE].map(drawnAt)).toEqual(before);
      await pause();
      expect(types(stored)).toEqual([]);
    },
  );

  /** What was made on the scene that a process left which was dragged out of Handle Claim. */
  const behind: readonly (readonly [string, () => void | Promise<void>])[] = [
    [
      'a delete of the element that it was taken out of',
      () => {
        click(HOLDING);
        fireEvent.keyDown(host(), { key: 'Delete' });
      },
    ],
    [
      'a Cut of that element, which shows nothing before its turn',
      () => {
        hangs(`${VIEW}/snapshot`);
        click(HOLDING);
        press('x');
      },
    ],
    [
      'that element nested in it',
      () => {
        const [from, to] = [pointIn(HOLDING), pointIn(PROCESS)];
        drag(HOLDING, to.clientX - from.clientX, to.clientY - from.clientY);
      },
    ],
    [
      'another object aligned with it',
      async () => {
        click(BEFORE);
        const at = { ...pointIn(PROCESS), shiftKey: true };
        point('pointerdown', at);
        point('pointerup', at);
        fireEvent.contextMenu(canvas() ?? host(), pointIn(PROCESS));
        for (const [menu, entry] of [
          ['View menu', /^Position/],
          ['Position', /^Align Left/],
        ] as const) {
          fireEvent.click(
            within(await screen.findByRole('menu', { name: menu })).getByRole('menuitem', {
              name: entry,
            }),
          );
        }
      },
    ],
    [
      'a bendpoint of its connection',
      () => {
        const line = figure(FLOW)?.querySelector('polyline')?.getAttribute('points') ?? '';
        const [x = 0, y = 0, toX = 0, toY = 0] = line.split(/[ ,]/).map(Number);
        const middle = { clientX: (x + toX) / 2, clientY: (y + toY) / 2 };
        point('pointerdown', middle);
        point('pointerup', middle);
        point('pointerdown', middle);
        point('pointermove', { ...middle, clientX: middle.clientX + 60 });
        point('pointerup', { ...middle, clientX: middle.clientX + 60 });
      },
    ],
    ['an Order ▸ in the element that it was taken out of', () => bringToFront(NEXT_PROCESS)],
    [
      'moves by the keys that have not come to rest',
      () => {
        click(BEFORE);
        fireEvent.keyDown(host(), { key: 'ArrowRight' });
      },
    ],
  ];
  it.each(behind)('takes along %s', async (_what, make) => {
    const stored = await openView();
    const limits = holdReadLimits();
    hangs(RELATIONS);
    const before = drawn();
    drag(PROCESS, 0, 2000);
    await make();
    await limits.pass(1);
    await waitFor(() => {
      expect(notices()).toEqual([
        NOT_MADE,
        expect.stringContaining('The edit of this view after it was not done either.'),
      ]);
    });
    expect(drawn()).toEqual(before);
    // Longer than the keys take to come to rest.
    await pause(700);
    expect(types(stored)).toEqual([]);
    expect(drawn()).toEqual(before);
  });

  it('counts what it takes along in one message, and the view takes the next edit', async () => {
    const stored = await openView();
    const limits = holdReadLimits();
    hangs(RELATIONS);
    nest();
    drag(THIRD, 6, 4);
    drag(BEFORE, 8, 6);
    await limits.pass(2);
    await waitFor(() => {
      expect(notices()).toEqual([
        NOT_MADE,
        expect.stringContaining('The 2 edits of this view after it were not done either.'),
      ]);
    });
    const place = stored.placeOf(THIRD);
    drag(THIRD, 8, 6);
    await waitFor(() => {
      expect(stored.statuses).toEqual([200]);
    });
    expect(types(stored)).toEqual(['setBounds']);
    expect(stored.containerOf(THIRD)).toBe(SERVICES);
    expect(stored.placeOf(THIRD)).toEqual({ x: place.x + 8, y: place.y + 6 });
  });

  it('ends a drag under way without its result', async () => {
    const stored = await openView();
    const limits = holdReadLimits();
    hangs(RELATIONS);
    const before = drawn();
    nest();
    const from = pointIn(BEFORE);
    const to = { clientX: from.clientX + 8, clientY: from.clientY + 6 };
    point('pointerdown', from);
    point('pointermove', to);
    await limits.pass(2);
    await waitFor(() => {
      expect(notices()).toEqual([NOT_MADE]);
    });
    point('pointerup', to);
    expect(drawn()).toEqual(before);
    await pause();
    expect(types(stored)).toEqual([]);
  });
});

describe('an edit that a refusal dropped while it reads (#574)', () => {
  it.each([
    [
      'a drop',
      () => {
        drop(SECOND_SERVICE, OUTSIDE);
      },
      1,
    ],
    ['a connection drawn', NEW_CONNECTION.ask, 1],
    ['a nesting', nest, 2],
  ] as const)(
    '%s is in the message of the refusal alone, and what is made after that is stored',
    async (_what, make, reads) => {
      const stored = await openView();
      const limits = holdReadLimits();
      hangs(RELATIONS);
      stored.refuse('setBounds');
      const store = stored.holdStore('setBounds');
      drag(BEFORE, 8, 6);
      make();
      await waitFor(() => {
        expect(limits.set).toHaveLength(reads);
      });
      store.open();
      const told = [
        expect.stringContaining('The edit of this view after it was not done either.'),
        expect.stringContaining('Move/Resize was not done'),
      ];
      await waitFor(() => {
        expect(notices()).toEqual(told);
      });
      await toolPutAway();
      const place = stored.placeOf(FIRST);
      drag(FIRST, 8, 6);
      await limits.pass(reads);
      await waitFor(() => {
        expect(stored.statuses).toHaveLength(2);
      });
      expect(stored.statuses.at(-1)).toBe(200);
      expect(stored.placeOf(FIRST)).toEqual({ x: place.x + 8, y: place.y + 6 });
      expect(notices()).toEqual(told);
    },
  );
});

describe('a read for one edit that is too late (#574)', () => {
  it.each([
    ['the dry run of a reconnect', 'operations', RECONNECT.ask],
    [
      'the copy of a Cut',
      `${VIEW}/snapshot`,
      () => {
        click(SECOND);
        press('x');
      },
    ],
  ] as const)('%s ends with the wait for it', async (_read, path, make) => {
    await openView();
    const limits = holdReadLimits();
    const asked: AbortSignal[] = [];
    server.use(
      http.post(`*/api/models/:modelId/${path}`, ({ request }) => {
        asked.push(request.signal);
        return new Promise<never>(() => undefined);
      }),
    );
    make();
    await waitFor(() => {
      expect(asked.map(({ aborted }) => aborted)).toEqual([false]);
    });
    await limits.pass(1);
    await waitFor(() => {
      expect(asked.map(({ aborted }) => aborted)).toEqual([true]);
    });
  });
});
