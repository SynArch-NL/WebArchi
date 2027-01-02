// @vitest-environment happy-dom

// Moves by the arrow keys that have not come to rest when an edit of the view before them is refused, or
// its answer is lost (#568): they were made on what the view showed of that edit, so they are dropped and
// counted in the notice, as a drag after it is. Reported once the keys rest, they would be stored with
// places of a scene that the model never got. One test for each kind of edit that the view shows at once,
// and one for an edit that it does not show. Those of the touch shell are in
// `touchMenus.test.tsx`.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type {
  CopySnapshot,
  Operation,
  OperationRequest,
  OperationResult,
} from '@webarchi/app-api-client';
import { NUDGE_REST_MS } from '@webarchi/diagram';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, onTestFinished } from 'vitest';

import { clearCopy } from '../src/views/clipboard.ts';
import { painterSourceOf, setPainterSource } from '../src/views/formatPainter.ts';
import { MODEL_ID } from './fixtures/archisurance.ts';
import { conflictError } from './fixtures/operations.ts';
import { gate } from './gate.ts';
import {
  bringToFront,
  canvas,
  choose,
  click,
  deleteKeeping,
  drag,
  drawnAt,
  figure,
  FIRST,
  host,
  openView,
  OUTSIDE,
  point,
  pointIn,
  SECOND,
  select,
  tellChange,
  THIRD,
  turnRound,
  useLayeredView,
} from './layeredView.tsx';
import { readsSettled, server } from './render.tsx';
import { SERVICES, type StoredView } from './storedView.ts';
import { RECONNECT, useTool } from './viewQuestions.ts';

useLayeredView();

/**
 * Holds the first edit until the gate is opened, and then refuses it, or loses its answer; the others are
 * answered as made. Gives the types of those sent.
 */
const firstFails = (how: 'refused' | 'lost') => {
  const held = gate();
  const sent: Operation['type'][] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const { operation, dryRun } = (await request.clone().json()) as OperationRequest;
      if (dryRun !== true) {
        sent.push(operation.type);
        if (sent.length === 1) {
          await held.passed;
          return how === 'lost'
            ? HttpResponse.error()
            : HttpResponse.json(conflictError, { status: 409 });
        }
      }
      return HttpResponse.json({
        dryRun: dryRun === true,
        changed: true,
        valid: true,
        violations: [],
        versions: [],
        inverse: operation,
        affectedViews: [],
      } satisfies OperationResult);
    }),
  );
  return { held, sent };
};
/** Longer than the keys take to come to rest, when their moves would be reported. */
const keysRest = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, NUDGE_REST_MS + 50);
      }),
  );
const notices = () => screen.queryAllByRole('alert').map((each) => each.textContent);
const COUNTED = expect.stringContaining(
  'The edit of this view after it was not done either.',
) as string;
/** The middle of the first part of a connection's line. */
const middleOf = (connection: string) => {
  const points = figure(connection)?.querySelector('polyline')?.getAttribute('points') ?? '';
  const [x = 0, y = 0, toX = 0, toY = 0] = points.split(/[ ,]/).map(Number);
  return { clientX: (x + toX) / 2, clientY: (y + toY) / 2 };
};
/** Chooses entries of the view's menu of two objects. */
const chooseOfTwo = async (...path: readonly [string, RegExp][]) => {
  click(FIRST);
  const at = { ...pointIn(THIRD), shiftKey: true };
  point('pointerdown', at);
  point('pointerup', at);
  fireEvent.contextMenu(canvas() ?? host(), pointIn(THIRD));
  for (const [menu, entry] of path) {
    fireEvent.click(
      within(await screen.findByRole('menu', { name: menu })).getByRole('menuitem', {
        name: entry,
      }),
    );
  }
};
/** Shows a connection of a relationship between the first two objects, which someone else added. */
const connected = async (stored: StoredView) => {
  stored.relate('r1', '1202', '1226', 'AssociationRelationship');
  stored.byAnother.connect('c1', SECOND, FIRST, 'r1');
  tellChange('addComponents');
  await waitFor(() => {
    expect(figure('c1')).not.toBeNull();
  });
  await readsSettled();
};

interface Kind {
  readonly name: string;
  readonly type: Operation['type'];
  readonly given?: (stored: StoredView) => Promise<void>;
  readonly make: () => void | Promise<void>;
}
const kinds: readonly Kind[] = [
  {
    name: 'a drag',
    type: 'setBounds',
    make: () => {
      drag(THIRD, 20, 10);
    },
  },
  {
    name: 'a drag out of its group',
    type: 'reparentComponents',
    make: () => {
      const at = pointIn(THIRD);
      drag(THIRD, OUTSIDE.clientX - at.clientX, OUTSIDE.clientY - at.clientY);
    },
  },
  { name: 'Order ▸', type: 'reorderComponents', make: () => bringToFront(FIRST) },
  {
    name: 'Align',
    type: 'setBounds',
    make: () => chooseOfTwo(['View menu', /^Position/], ['Position', /^Align Left/]),
  },
  {
    name: 'Delete from View',
    type: 'delete',
    make: () => choose(FIRST, ['View menu', /^Delete from View(?! \(keep)/]),
  },
  {
    name: 'a Cut',
    type: 'delete',
    make: () => {
      onTestFinished(clearCopy);
      server.use(
        http.post('*/api/models/:modelId/views/:viewId/snapshot', () =>
          HttpResponse.json({
            model: MODEL_ID,
            viewClass: 'ArchimateDiagramModel',
            objects: [],
            connections: [],
            concepts: [],
            profiles: [],
          } satisfies CopySnapshot),
        ),
      );
      click(FIRST);
      fireEvent.keyDown(host(), { key: 'x', ctrlKey: true });
    },
  },
  {
    name: 'Delete from Model',
    type: 'delete',
    make: async () => {
      await choose(FIRST, ['View menu', /^Delete from Model/]);
      fireEvent.click(await screen.findByRole('button', { name: 'Yes' }));
    },
  },
  {
    name: 'Delete from View (keep children)',
    type: 'compound',
    make: () => deleteKeeping(SERVICES),
  },
  { name: 'a reconnect', type: 'reconnect', make: RECONNECT.ask },
  {
    name: 'a turn of a relationship',
    type: 'invertRelationships',
    given: connected,
    make: () => turnRound('c1'),
  },
  {
    name: 'a bendpoint',
    type: 'setBendpoints',
    given: connected,
    make: () => {
      const middle = middleOf('c1');
      for (const [type, at] of [
        ['pointerdown', middle],
        ['pointerup', middle],
        ['pointerdown', middle],
        ['pointermove', { ...middle, clientY: middle.clientY + 60 }],
        ['pointerup', { ...middle, clientY: middle.clientY + 60 }],
      ] as const) {
        point(type, at);
      }
    },
  },
  {
    name: 'the Connection Router',
    type: 'setConnectionRouter',
    make: async () => {
      await choose(FIRST, ['View menu', /^Connection Router/]);
      const routers = await screen.findByRole('menu', { name: 'Connection Router' });
      fireEvent.click(within(routers).getByRole('menuitemradio', { name: 'Manhattan' }));
    },
  },
  // The view does not show this one at once, and a refusal drops what waits behind it all the same.
  {
    name: 'a painted format, which the view does not show at once',
    type: 'setFormat',
    make: () => {
      onTestFinished(() => {
        setPainterSource(undefined);
      });
      setPainterSource(
        painterSourceOf(MODEL_ID, { fillColor: '#123456' }, { eClass: 'DiagramModelGroup' }),
      );
      useTool(/^Format Painter/);
      click(FIRST);
      useTool(/^Select/);
    },
  },
];
/** Makes an edit that fails once the gate is opened, and then moves the third object by the keys. */
const moveBehind = async ({ type, given, make }: Kind, how: 'refused' | 'lost') => {
  const stored = await openView();
  await given?.(stored);
  const { held, sent } = firstFails(how);
  const before = drawnAt(THIRD);
  await make();
  await waitFor(() => {
    expect(sent).toEqual([type]);
  });
  await select(THIRD);
  const shown = drawnAt(THIRD);
  fireEvent.keyDown(host(), { key: 'ArrowRight' });
  expect(drawnAt(THIRD)).not.toBe(shown);
  held.open();
  return { sent, before };
};

describe('moves by the keys behind an edit of the view that is refused (#568)', () => {
  it.each(kinds)('are dropped and counted: $name', async (kind) => {
    const { sent, before } = await moveBehind(kind, 'refused');
    await waitFor(() => {
      expect(notices()).toContainEqual(COUNTED);
    });
    expect(drawnAt(THIRD)).toBe(before);
    await keysRest();
    await readsSettled();
    expect(sent).toEqual([kind.type]);
    expect(drawnAt(THIRD)).toBe(before);
  });

  it('are counted with the edits that wait', async () => {
    const stored = await openView();
    const { held, sent } = firstFails('refused');
    const before = [FIRST, THIRD].map(drawnAt);
    await deleteKeeping(SERVICES);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    drag(FIRST, 8, 6);
    await select(THIRD);
    fireEvent.keyDown(host(), { key: 'ArrowRight' });
    held.open();
    await waitFor(() => {
      expect(notices()).toContainEqual(
        expect.stringContaining('The 2 edits of this view after it were not done either.'),
      );
    });
    await keysRest();
    await readsSettled();
    expect(sent).toEqual(['compound']);
    expect([FIRST, THIRD].map(drawnAt)).toEqual(before);
    expect(stored.sent).toEqual([]);
  });

  it('are dropped and counted when the answer of the edit is lost', async () => {
    const [drags] = kinds;
    if (drags === undefined) {
      throw new Error('No kind');
    }
    const { sent, before } = await moveBehind(drags, 'lost');
    await waitFor(() => {
      expect(notices()).toContainEqual(COUNTED);
    });
    await keysRest();
    await readsSettled();
    expect(sent).toEqual([drags.type]);
    // As stored, which the view read again.
    expect(drawnAt(THIRD)).toBe(before);
  });
});
