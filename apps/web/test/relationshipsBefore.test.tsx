// @vitest-environment happy-dom

// A gesture that goes by the relationships of its elements, right after an edit that changes one (#609): a
// nesting and a move out of an element, a new element in an element, a drop from the model tree, a
// connection drawn, and the Magic Connector's; the touch shell's `⊕` is in `touchConnectDropped.test.tsx`.
// The relationship is deleted, made, or turned round just before, while what was read of it is still fresh.
// Each gesture is stored with what the model has then, as in Archi, whose commands change the model at
// once. Its question waits for that edit and for no other, and an answer to a question that was open
// meanwhile is held to the same. The app-api of the tests (`storedView.ts`) refuses a connection of a
// relationship that is gone or that runs otherwise.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type { Gate } from './gate.ts';
import {
  answersStayFresh,
  bringToFront,
  canvas,
  click,
  drag,
  drawnAt,
  drawNote,
  drop,
  figure,
  open,
  openView,
  OUTSIDE,
  point,
  pointIn,
  relationsRead,
  row,
  select,
  storedAndRead,
  storedUnread,
  tellChange,
  types,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { readsSettled, server } from './render.tsx';
import type { StoredView } from './storedView.ts';

/** Three objects of External Business Services, and the services that they show. */
const [PARENT, CHILD, SIBLING] = ['4079', '4080', '4081'];
const [PARENT_SERVICE, CHILD_SERVICE, SIBLING_SERVICE] = ['1202', '1214', '1226'];
const ASSOCIATION = 'AssociationRelationship';

useLayeredView();

const tool = (name: string) =>
  within(screen.getByRole('complementary', { name: 'Palette' })).getByRole('button', { name });
/** Draws from the parent to the child, and waits until the tool is put away. */
const draw = async (name = 'Composition relation') => {
  fireEvent.click(tool(name));
  click(PARENT);
  click(CHILD);
  await waitFor(() => {
    expect(tool('Select').getAttribute('aria-pressed')).toBe('true');
  });
};
const nest = (right = 0) => {
  const [from, to] = [pointIn(CHILD), pointIn(PARENT)];
  drag(CHILD, to.clientX - from.clientX + right, to.clientY - from.clientY);
};
const press = async (role: 'dialog' | 'menu', title: string, name: string) => {
  const found = within(await screen.findByRole(role, { name: title }));
  fireEvent.click(found.getByRole(role === 'menu' ? 'menuitem' : 'button', { name }));
};
/** Turns the relationship of a connection round, by the middle of its line. */
const turn = async (connection: string) => {
  const line = canvas()?.querySelector(`[data-id="${connection}"] polyline`);
  const numbers = (line?.getAttribute('points') ?? '').split(/[ ,]/).map(Number);
  const [x = 0, y = 0, toX = 0, toY = 0] = numbers;
  const at = { clientX: (x + toX) / 2, clientY: (y + toY) / 2 };
  point('pointerdown', at);
  point('pointerup', at);
  fireEvent.contextMenu(canvas() ?? document.body, at);
  await press('menu', 'View menu', 'Invert Connection Direction');
};
const deleteInTree = async (id: string) => {
  await open('Relations');
  await waitFor(() => {
    expect(row(id)).toBeTruthy();
  });
  fireEvent.click(row(id));
  fireEvent.keyDown(row(id), { key: 'Delete', code: 'Delete' });
  await press('dialog', 'Delete', 'Yes');
};
/** Shows a connection that someone else drew. */
const shown = async (
  stored: StoredView,
  ...drawn: Parameters<StoredView['byAnother']['connect']>
) => {
  stored.byAnother.connect(...drawn);
  tellChange('addComponents');
  await waitFor(() => {
    expect(figure(drawn[0])).not.toBeNull();
  });
  await readsSettled();
};

const ARM = 'New Relationship';
const EXISTING = 'New Connection';
const asks = (title: string) => screen.queryByRole('dialog', { name: title }) !== null;
const menuOpen = () => screen.queryByRole('menu', { name: 'Magic Connector' }) !== null;
const opens = (title: string) => screen.findByRole('dialog', { name: title });
/** Waits long enough for a question that waits for nothing, and for an edit to be sent. */
const pause = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)));
/** Waits until these edits were stored, none refused, and the view has read itself after them. */
const stores = async (stored: StoredView, ...edits: readonly string[]) => {
  await waitFor(() => {
    expect(stored.statuses).toEqual(edits.map(() => 200));
  });
  await readsSettled();
  expect(types(stored)).toEqual(edits);
};
/** The objects that the edits added, and the ends of the connections. */
const added = (stored: StoredView) =>
  stored.sent
    .flatMap((each) => (each.type === 'compound' ? each.operations : [each]))
    .flatMap((each) => (each.type === 'addComponents' ? each.components : []))
    .map(({ object }) => object);
const connected = (stored: StoredView) =>
  added(stored).flatMap(({ eClass, source, target }) =>
    eClass === 'DiagramModelArchimateConnection' ? [[source, target]] : [],
  );
const TOGETHER = [[PARENT, CHILD]];

/** The view with a composition from the parent to the child, `given` or not, and what is read fresh. */
const related = async (given = true) => {
  const stored = await openView();
  stored.relate('r0', SIBLING_SERVICE, '1337', ASSOCIATION);
  if (given) {
    stored.relate('r1', PARENT_SERVICE, CHILD_SERVICE, 'CompositionRelationship');
  }
  answersStayFresh();
  await relationsRead(PARENT_SERVICE, CHILD_SERVICE, SIBLING_SERVICE);
  return stored;
};
/** The edits that change it, each held on its way to the app-api. */
const BEFORE = {
  deleted: async () => {
    const stored = await related();
    const held = stored.holdStore('delete');
    await deleteInTree('r1');
    return { stored, held, edit: 'delete' };
  },
  made: async () => {
    const stored = await related(false);
    const held = stored.holdStore('compound');
    await draw();
    return { stored, held, edit: 'compound' };
  },
  'turned round': async () => {
    const stored = await related();
    await shown(stored, 'c1', PARENT, CHILD, 'r1');
    await relationsRead(PARENT_SERVICE, CHILD_SERVICE);
    const held = stored.holdStore('invertRelationships');
    await turn('c1');
    return { stored, held, edit: 'invertRelationships' };
  },
} as const;

describe('a nesting right after its relationship was changed', () => {
  it.each(['deleted', 'turned round'] as const)('asks for a new one once it is %s', async (how) => {
    const { stored, held, edit } = await BEFORE[how]();
    const place = drawnAt(CHILD);
    nest();
    await pause();
    // The element is in its place at once.
    expect(drawnAt(CHILD)).not.toBe(place);
    expect(asks(ARM)).toBe(false);
    held.open();
    await press('dialog', ARM, 'OK');
    await stores(stored, edit, 'compound');
    expect(connected(stored)).toEqual(TOGETHER);
  });

  it('asks nothing once it is made, and adds no second connection', async () => {
    const { stored, held } = await BEFORE.made();
    nest();
    held.open();
    await stores(stored, 'compound', 'reparentComponents');
  });

  it('connects it when its deletion is refused', async () => {
    const { stored, held } = await BEFORE.deleted();
    stored.refuse('delete');
    nest();
    held.open();
    await waitFor(() => {
      expect(stored.statuses).toEqual([409, 200]);
    });
    expect(connected(stored)).toEqual(TOGETHER);
  });
});

/** Deletes a relationship in the tree, held on its way, or lets a held Undo make it again after that. */
const goneOrBack = async (stored: StoredView, id: string, back: boolean) => {
  if (!back) {
    const held = stored.holdStore('delete');
    await deleteInTree(id);
    return held;
  }
  await storedAndRead(stored, () => deleteInTree(id));
  await relationsRead(PARENT_SERVICE);
  const held = stored.holdStore('restore');
  undo();
  return held;
};
/** Nests the child in the parent, as someone else does. */
const nested = async (stored: StoredView) => {
  stored.byAnother.place(CHILD, { x: 40, y: 5, width: 50, height: 20 }, PARENT);
  tellChange('reparentComponents');
  await readsSettled();
};

describe('a move out of an element right after the relationship of its nesting was changed', () => {
  it.each([
    ['no connection once it is deleted', false, ['delete', 'reparentComponents']],
    ['the connection once an Undo has made it again', true, ['delete', 'restore', 'compound']],
  ])('adds %s', async (_name, back, edits) => {
    const stored = await related();
    await nested(stored);
    const held = await goneOrBack(stored, 'r1', back);
    drag(CHILD, 0, 2000);
    held.open();
    await stores(stored, ...edits);
    expect(connected(stored)).toEqual(back ? TOGETHER : []);
  });
});

// A new element has no relationships, but ARM also connects the element that it is in to a connection of
// another child, when a relationship runs between the two (`missingNestedConnections`).
describe('a new element in an element, right after a relationship to a connection there was changed', () => {
  it.each([
    ['adds no connection of the one that is deleted', 'deleted', []],
    ['adds none of the one that is deleted while ARM asks', 'deleted late', []],
    ['connects the one that an Undo has made again', 'back', [[PARENT, 'c2']]],
    ['adds no connection beside the one that was turned round', 'turned round', []],
  ])('%s', async (_name, how, connections) => {
    const stored = await related(false);
    stored.relate('r2', CHILD_SERVICE, SIBLING_SERVICE, ASSOCIATION);
    stored.relate('r3', PARENT_SERVICE, 'r2', ASSOCIATION);
    await nested(stored);
    await shown(stored, 'c2', CHILD, SIBLING, 'r2');
    const create = () => {
      fireEvent.click(tool('Business Service'));
      click(PARENT);
    };
    if (how === 'deleted late') {
      create();
      await opens(ARM);
      await deleteInTree('r3');
    } else {
      let held = stored.holdStore('invertRelationships');
      if (how === 'turned round') {
        await shown(stored, 'c3', PARENT, 'c2', 'r3');
        await relationsRead(PARENT_SERVICE);
        await turn('c3');
      } else {
        await relationsRead(PARENT_SERVICE);
        held = await goneOrBack(stored, 'r3', how === 'back');
      }
      create();
      await pause();
      expect(asks(ARM)).toBe(false);
      held.open();
    }
    await press('dialog', ARM, 'None');
    await waitFor(() => {
      expect(types(stored).at(-1)).toBe('compound');
      expect(stored.statuses).toEqual(stored.sent.map(() => 200));
    });
    expect(connected(stored)).toEqual(connections);
  });
});

describe('a connection drawn, or the Magic Connector, right after a relationship was changed', () => {
  const tools = ['Composition relation', 'Magic Connector'] as const;
  it.each(
    tools.flatMap((name) =>
      (['deleted', 'made', 'turned round'] as const).map((how) => [name, how] as const),
    ),
  )('%s goes by the one that is %s', async (name, how) => {
    const { stored, held, edit } = await BEFORE[how]();
    await draw(name);
    await pause();
    expect(asks(EXISTING)).toBe(false);
    // The menu waits for an edit that is handed over, and not for one that still reads, as a turn does.
    expect(menuOpen() && how !== 'turned round').toBe(false);
    held.open();
    if (name === 'Magic Connector') {
      await press('menu', name, 'Composed of');
    }
    if (how === 'made') {
      await press('dialog', EXISTING, 'Select');
    }
    await stores(stored, edit, how === 'made' ? 'addComponents' : 'compound');
    expect(stored.related().filter(([source]) => source === PARENT_SERVICE)).toHaveLength(1);
  });
});

describe('a connection drawn behind an edit of the view that still reads or asks', () => {
  it.each<readonly [string, () => void | Promise<void>]>([
    // Beside the point where the connection starts.
    [
      'a nesting',
      () => {
        nest(40);
      },
    ],
    [
      'a drop into an element',
      () => {
        drop(CHILD_SERVICE, pointIn(PARENT));
      },
    ],
    ['another connection drawn', () => draw()],
  ])('offers the relationship that %s makes', async (name, make) => {
    const stored = await related(false);
    stored.relate('r2', '1337', SIBLING_SERVICE, ASSOCIATION);
    const relations = stored.holdRelations();
    tellChange('createRelationship');
    await make();
    await draw();
    relations.open();
    if (name !== 'another connection drawn') {
      await opens(ARM);
      await pause();
      expect(asks(EXISTING)).toBe(false);
      await press('dialog', ARM, 'OK');
    }
    await press('dialog', EXISTING, 'Select');
    await stores(stored, 'compound', 'addComponents');
  });

  it.each([
    ['asks at once behind an Order ▸, which changes no relationship', false],
    ['waits for a delete in the model tree that waits behind the Order ▸ (#510)', true],
  ])('%s', async (_name, deleted) => {
    const stored = await related();
    const reads = await storedUnread(stored, drawNote);
    await bringToFront(SIBLING);
    if (deleted) {
      await deleteInTree('r1');
    }
    await draw();
    await pause();
    expect(asks(EXISTING)).toBe(!deleted);
    expect(types(stored)).toEqual(['addComponents']);
    reads.open();
    if (!deleted) {
      await press('dialog', EXISTING, 'Select');
    }
    const last = deleted ? ['delete', 'compound'] : ['addComponents'];
    await stores(stored, 'addComponents', 'reorderComponents', ...last);
  });
});

describe('a drop from the model tree right after a relationship of its element was changed', () => {
  it.each(['deleted', 'made', 'turned round'] as const)(
    'connects it as the model is once it is %s',
    async (how) => {
      const { stored, held, edit } = await BEFORE[how]();
      drop(CHILD_SERVICE, OUTSIDE);
      held.open();
      await stores(stored, edit, 'addComponents');
      const id = added(stored).find(({ archimateElement }) => archimateElement)?.id;
      const connections = { deleted: [], made: [[PARENT, id]], 'turned round': [[id, PARENT]] };
      expect(connected(stored).slice(how === 'made' ? 1 : 0)).toEqual(connections[how]);
    },
  );
});

describe('the question of a nesting behind an edit that changes no relationship of the two', () => {
  it.each<readonly [string, (stored: StoredView) => Promise<Gate>, readonly string[]]>([
    [
      'a drag',
      (stored) => {
        const held = stored.holdStore('setBounds');
        drag(SIBLING, 0, 40);
        return Promise.resolve(held);
      },
      ['setBounds'],
    ],
    [
      'the Undo of a drag',
      async (stored) => {
        await storedAndRead(stored, () => {
          drag(SIBLING, 0, 40);
        });
        const held = stored.holdStore('setBounds');
        undo();
        return held;
      },
      ['setBounds', 'setBounds'],
    ],
    [
      'a nesting that makes one between two others',
      async (stored) => {
        const held = stored.holdStore('compound');
        // Two services of another group.
        const [from, to] = [pointIn('4102'), pointIn('4103')];
        drag('4102', to.clientX - from.clientX, to.clientY - from.clientY);
        await press('dialog', ARM, 'OK');
        await waitFor(() => {
          expect(stored.sent).toHaveLength(1);
        });
        return held;
      },
      ['compound'],
    ],
  ])('opens at once behind %s, by what was read before', async (_name, make, edits) => {
    const stored = await related(false);
    const held = await make(stored);
    const answers = stored.statuses.length;
    // The relationships could not be read any more.
    await relationsRead(PARENT_SERVICE, CHILD_SERVICE);
    const relations = stored.holdRelations();
    nest();
    await opens(ARM);
    expect(stored.statuses).toHaveLength(answers);
    held.open();
    relations.open();
    await press('dialog', ARM, 'None');
    await stores(stored, ...edits, 'reparentComponents');
  });
});

describe('the relationships that were read before', () => {
  it('are read again when a read from before the edit is still under way', async () => {
    const stored = await related();
    stored.relate('r2', SIBLING_SERVICE, '1337', ASSOCIATION);
    tellChange('createRelationship');
    const late = stored.holdRelations();
    const reads = relationsRead(PARENT_SERVICE, CHILD_SERVICE).catch(() => undefined);
    await pause();
    // The reads after these are answered at once.
    stored.holdRelations().open();
    await deleteInTree('r1');
    nest();
    await opens(ARM);
    late.open();
    await reads;
    await press('dialog', ARM, 'OK');
    await stores(stored, 'delete', 'compound');
  });

  it.each([
    ['deleted one', 'delete', 'unrelate'],
    ['turned one round, and the view with them', 'invertRelationships', 'turnRound'],
  ] as const)(
    'are read again when another tab %s, while an own edit holds the reads',
    async (_name, type, change) => {
      const stored = await related();
      await shown(stored, 'c1', PARENT, CHILD, 'r1');
      await relationsRead(PARENT_SERVICE, CHILD_SERVICE);
      const held = stored.holdStore('setBounds');
      drag(SIBLING, 0, 40);
      stored.byAnother[change]('r1');
      tellChange(type);
      nest();
      if (change === 'unrelate') {
        // The question waits for no answer to the drag.
        await opens(ARM);
      }
      held.open();
      await press('dialog', ARM, 'None');
      // No second connection of the one that was turned.
      await stores(stored, 'setBounds', 'reparentComponents');
    },
  );
});

describe('a question that is open while a relationship is changed elsewhere', () => {
  it('of ARM comes once more for the element whose relationship is gone', async () => {
    const stored = await related();
    await select(CHILD);
    for (const type of ['pointerdown', 'pointerup']) {
      point(type, { ...pointIn(SIBLING), shiftKey: true });
    }
    nest();
    await opens(ARM);
    // The tree is in reach while the view that asks is behind another tab.
    await deleteInTree('r1');
    await waitFor(() => {
      expect(stored.statuses).toEqual([200]);
    });
    await press('dialog', ARM, 'OK');
    await pause();
    await press('dialog', ARM, 'OK');
    await stores(stored, 'delete', 'compound');
    expect(connected(stored)).toEqual([[PARENT, SIBLING], ...TOGETHER]);
  });

  it('of ARM makes none for the element that got one meanwhile, and connects that one', async () => {
    const stored = await related(false);
    nest();
    await opens(ARM);
    stored.relate('r1', PARENT_SERVICE, CHILD_SERVICE, 'CompositionRelationship');
    tellChange('createRelationship');
    await press('dialog', ARM, 'OK');
    await stores(stored, 'compound');
    expect(connected(stored)).toEqual(TOGETHER);
    expect(stored.related()).toHaveLength(2);
  });

  it('of ARM is stored as answered when the relationships cannot be read again', async () => {
    const stored = await related(false);
    nest();
    await opens(ARM);
    server.use(
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', () =>
        HttpResponse.json({ code: 'InternalError', message: 'Not now' }, { status: 500 }),
      ),
    );
    tellChange('delete');
    await press('dialog', ARM, 'OK');
    await stores(stored, 'compound');
    expect(connected(stored)).toEqual(TOGETHER);
  });

  it('of a drop leaves out the connection of the one that is gone', async () => {
    const stored = await related(false);
    stored.relate('r2', CHILD_SERVICE, SIBLING_SERVICE, ASSOCIATION);
    tellChange('createRelationship');
    drop(CHILD_SERVICE, pointIn(PARENT));
    await opens(ARM);
    stored.byAnother.unrelate('r2');
    tellChange('delete');
    await press('dialog', ARM, 'OK');
    await stores(stored, 'compound');
    expect(connected(stored)).toHaveLength(1);
  });

  it('of a connection drawn makes a new one when the one chosen is gone', async () => {
    const stored = await related();
    await draw();
    await opens(EXISTING);
    await deleteInTree('r1');
    await waitFor(() => {
      expect(stored.statuses).toEqual([200]);
    });
    await press('dialog', EXISTING, 'Select');
    await stores(stored, 'delete', 'compound');
  });
});
