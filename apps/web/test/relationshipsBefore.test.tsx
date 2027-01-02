// @vitest-environment happy-dom

// A gesture that goes by the relationships of its elements, right after an edit that changes one (#609): a
// nesting, a new element in an element, a drop from the model tree, a connection drawn, and the Magic
// Connector's; the touch shell's `⊕` is in `touchConnectDropped.test.tsx`, and a move out of an element,
// which reads after every edit, in `nestedConnections.test.tsx`. The relationship is deleted, made, or
// turned round just before, while what was read of it is still fresh. Each gesture is stored with what the
// model has then, as in Archi, whose commands change the model at once. Its question waits for that edit
// and for no other. The app-api of the tests (`storedView.ts`) refuses a connection of a relationship that
// is gone or that runs otherwise.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { typesGoBy } from '../src/views/connectionEdits.ts';
import {
  answersStayFresh,
  bringToFront,
  canvas,
  click,
  drag,
  drawnAt,
  drawNote,
  drop,
  editElsewhere,
  figure,
  open,
  openView,
  OUTSIDE,
  point,
  pointIn,
  redo,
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
import { model } from './fixtures/archisurance.ts';
import { readsSettled, server } from './render.tsx';
import { SERVICES, type StoredView } from './storedView.ts';

/** Three objects of External Business Services, and the services that they show. */
const [PARENT, CHILD, SIBLING] = ['4079', '4080', '4081'];
const [PARENT_SERVICE, CHILD_SERVICE, SIBLING_SERVICE] = ['1202', '1214', '1226'];
/** Two services of another group. */
const [OTHER, OTHER_PARENT] = ['4102', '4103'];
const ASSOCIATION = 'AssociationRelationship';

useLayeredView();

const tool = (name: string) =>
  within(screen.getByRole('complementary', { name: 'Palette' })).getByRole('button', { name });
const press = async (role: 'dialog' | 'menu', title: string, name: string | RegExp) => {
  const found = within(await screen.findByRole(role, { name: title }));
  fireEvent.click(found.getByRole(role === 'menu' ? 'menuitem' : 'button', { name }));
};
/** Presses the middle of the line of a connection. */
const clickLine = (connection: string) => {
  const line = canvas()?.querySelector(`[data-id="${connection}"] polyline`);
  const numbers = (line?.getAttribute('points') ?? '').split(/[ ,]/).map(Number);
  const [x = 0, y = 0, toX = 0, toY = 0] = numbers;
  const at = { clientX: (x + toX) / 2, clientY: (y + toY) / 2 };
  point('pointerdown', at);
  point('pointerup', at);
  return at;
};
/** Draws from the parent, to the child or as told, and waits until the tool is put away. */
const draw = async (
  name = 'Composition relation',
  end: () => void = () => {
    click(CHILD);
  },
) => {
  fireEvent.click(tool(name));
  click(PARENT);
  end();
  await waitFor(() => {
    expect(tool('Select').getAttribute('aria-pressed')).toBe('true');
  });
};
const nest = (right = 0, child = CHILD, parent = PARENT) => {
  const [from, to] = [pointIn(child), pointIn(parent)];
  drag(child, to.clientX - from.clientX + right, to.clientY - from.clientY);
};
/** Chooses an entry of the menu of a connection. */
const chooseOf = async (connection: string, entry: string | RegExp) => {
  fireEvent.contextMenu(canvas() ?? document.body, clickLine(connection));
  await press('menu', 'View menu', entry);
};
const turn = (connection: string) => chooseOf(connection, 'Invert Connection Direction');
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
/** Makes a relationship from the parent's service in another view, which draws it there alone. */
const makeElsewhere = (id: string, target: string, relationshipType: string) => {
  editElsewhere(
    {
      type: 'createRelationship',
      folder: 'a-folder',
      relationshipType,
      source: PARENT_SERVICE,
      target,
      id,
    },
    'view:another',
  );
};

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
  'made in another view': async () => {
    const stored = await related(false);
    const held = stored.holdStore('createRelationship');
    makeElsewhere('r1', CHILD_SERVICE, 'CompositionRelationship');
    return { stored, held, edit: 'createRelationship' };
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

  it('waits for that edit alone, and not for a drag after it', async () => {
    const { stored, held } = await BEFORE.deleted();
    const dragged = stored.holdStore('setBounds');
    drag(SIBLING, 0, 40);
    nest();
    held.open();
    await opens(ARM);
    expect(stored.statuses).toEqual([200]);
    dragged.open();
    await press('dialog', ARM, 'OK');
    await stores(stored, 'delete', 'setBounds', 'compound');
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

// A new element has no relationships, but ARM also connects the element that it is in to a connection of
// another child, when a relationship runs between the two (`missingNestedConnections`).
describe('a new element in an element, right after a relationship to a connection there was changed', () => {
  it.each([
    ['adds no connection of the one that is deleted', 'deleted', []],
    ['connects the one that is made in another view', 'made in another view', [[PARENT, 'c2']]],
    ['adds none beside the one that is turned round', 'turned round', []],
  ])('%s', async (_name, how, connections) => {
    const stored = await related(false);
    stored.relate('r2', CHILD_SERVICE, SIBLING_SERVICE, ASSOCIATION);
    if (how !== 'made in another view') {
      stored.relate('r3', PARENT_SERVICE, 'r2', ASSOCIATION);
    }
    stored.byAnother.place(CHILD, { x: 40, y: 5, width: 50, height: 20 }, PARENT);
    await shown(stored, 'c2', CHILD, SIBLING, 'r2');
    if (how === 'turned round') {
      await shown(stored, 'c3', PARENT, 'c2', 'r3');
    }
    await relationsRead(PARENT_SERVICE);
    const held = stored.holdStore(
      ({ deleted: 'delete', 'made in another view': 'createRelationship' } as const)[how] ??
        'invertRelationships',
    );
    if (how === 'made in another view') {
      makeElsewhere('r3', 'r2', ASSOCIATION);
    } else {
      await (how === 'deleted' ? deleteInTree('r3') : turn('c3'));
    }
    fireEvent.click(tool('Business Service'));
    click(PARENT);
    await pause();
    expect(asks(ARM)).toBe(false);
    held.open();
    await press('dialog', ARM, 'None');
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 200]);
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

  it.each([
    ['Association relation', [PARENT_SERVICE, CHILD_SERVICE]],
    // It goes by none, so it reads none, of whatever it starts at or comes over.
    ['Connection', []],
  ])('%s reads the relationships of %j as it is drawn (#307)', async (name, reads) => {
    const stored = await openView();
    await storedAndRead(stored, drawNote);
    const [note = ''] = stored.childrenOf(SERVICES).slice(-1);
    const read = new Set<string>();
    server.use(
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', ({ params }) => {
        read.add(String(params.conceptId));
      }),
    );
    // From an object with a concept, and from the note, which has none, over one.
    for (const [from, over] of [
      [PARENT, CHILD],
      [note, PARENT],
    ] as const) {
      fireEvent.click(tool(name));
      click(from);
      point('pointermove', pointIn(over));
      await readsSettled();
      fireEvent.keyDown(canvas() ?? document.body, { key: 'Escape' });
    }
    expect([...read].sort()).toEqual(reads);
  });

  it('makes a new one after a Redo of its deletion', async () => {
    const stored = await related();
    await storedAndRead(stored, () => deleteInTree('r1'));
    await storedAndRead(stored, undo);
    await relationsRead(PARENT_SERVICE);
    const held = stored.holdStore('delete');
    redo();
    await draw();
    await pause();
    expect(asks(EXISTING)).toBe(false);
    held.open();
    await stores(stored, 'delete', 'restore', 'delete', 'compound');
  });

  it('offers the one that the second of two Undos makes again, when the edit of the first is refused', async () => {
    const stored = await related();
    await storedAndRead(stored, () => deleteInTree('r1'));
    await relationsRead(PARENT_SERVICE);
    const held = stored.holdStore('rename');
    stored.refuse('rename');
    fireEvent.click(row('Layered View'));
    fireEvent.keyDown(row('Layered View'), { key: 'F2' });
    const field = await within(row('Layered View')).findByRole('textbox');
    fireEvent.change(field, { target: { value: 'Layers' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => {
      expect(types(stored)).toEqual(['delete', 'rename']);
    });
    undo();
    undo();
    await draw();
    await pause();
    held.open();
    await press('dialog', EXISTING, 'Select');
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 409, 200, 200]);
    });
    expect(types(stored)).toEqual(['delete', 'rename', 'restore', 'addComponents']);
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
    ['a nesting of two others', 'reparentComponents'],
    ['a new element in another one', 'compound'],
  ])('asks at once behind %s, for which ARM still reads', async (_name, type) => {
    const stored = await related();
    const relations = stored.holdRelations();
    if (type === 'compound') {
      fireEvent.click(tool('Business Service'));
      click(OTHER_PARENT);
    } else {
      nest(0, OTHER, OTHER_PARENT);
    }
    await draw();
    await press('dialog', EXISTING, 'Select');
    relations.open();
    await press('dialog', ARM, 'None');
    await stores(stored, type, 'addComponents');
  });

  it.each([
    ['asks at once behind an Order ▸, which changes no relationship', undefined],
    ['waits for a delete in the model tree that waits behind the Order ▸ (#510)', 'the tree'],
    ['waits for a Delete from Model that waits behind the Order ▸', 'the view'],
  ])('%s', async (_name, from) => {
    const stored = await related();
    if (from === 'the view') {
      await shown(stored, 'c1', PARENT, CHILD, 'r1');
      await relationsRead(PARENT_SERVICE);
    }
    const reads = await storedUnread(stored, drawNote);
    await bringToFront(SIBLING);
    if (from === 'the view') {
      await chooseOf('c1', /^Delete from Model/);
      await press('dialog', 'Delete', 'Yes');
    } else if (from === 'the tree') {
      await deleteInTree('r1');
    }
    await draw();
    await pause();
    expect(asks(EXISTING)).toBe(from === undefined);
    expect(types(stored)).toEqual(['addComponents']);
    reads.open();
    if (from === undefined) {
      await press('dialog', EXISTING, 'Select');
    }
    const last = from === undefined ? ['addComponents'] : ['delete', 'compound'];
    await stores(stored, 'addComponents', 'reorderComponents', ...last);
  });
});

describe('a drop from the model tree right after a relationship of its element was changed', () => {
  it.each(['deleted', 'made', 'made in another view', 'turned round'] as const)(
    'connects it as the model is once it is %s',
    async (how) => {
      const { stored, held, edit } = await BEFORE[how]();
      drop(CHILD_SERVICE, OUTSIDE);
      held.open();
      await stores(stored, edit, 'addComponents');
      const id = added(stored).find(({ archimateElement }) => archimateElement)?.id;
      const connections = {
        deleted: [],
        made: [...TOGETHER, [PARENT, id]],
        'made in another view': [[PARENT, id]],
        'turned round': [[id, PARENT]],
      };
      expect(connected(stored)).toEqual(connections[how]);
    },
  );

  // The relationship is selected as it is changed, so that it is read before.
  it.each([
    ['is gone', 'deleted'],
    ['has its connection already', 'turned round'],
  ] as const)(
    'connects nothing for the relationship itself, which %s once it is %s',
    async (_name, how) => {
      const { stored, held, edit } = await BEFORE[how]();
      await readsSettled();
      drop('r1', OUTSIDE);
      // It waits behind the drop, so once it is stored the drop has sent what it adds.
      drawNote();
      held.open();
      await stores(stored, edit, 'addComponents');
      expect(connected(stored)).toEqual([]);
    },
  );

  it('reads it in its turn, once a deletion that waits in the view is stored', async () => {
    const stored = await related();
    await shown(stored, 'c1', PARENT, CHILD, 'r1');
    await relationsRead(CHILD_SERVICE);
    // ARM's question about two others waits for these, and the deletion for its answer.
    const relations = stored.holdRelations();
    nest(0, OTHER, OTHER_PARENT);
    await chooseOf('c1', /^Delete from Model/);
    await press('dialog', 'Delete', 'Yes');
    drop(CHILD_SERVICE, OUTSIDE);
    await pause();
    expect(types(stored)).toEqual([]);
    relations.open();
    await press('dialog', ARM, 'None');
    await stores(stored, 'reparentComponents', 'delete', 'addComponents');
    expect(connected(stored)).toEqual([]);
  });
});

describe('a question behind an edit that changes no relationship of the two', () => {
  it.each([
    ["ARM's", 'a drag', 'setBounds'],
    // Its new relationship has one end in common with the two.
    ["ARM's", 'a nesting of another element in the same one', 'compound'],
    ["the Magic Connector's", 'a nesting of another element in the same one', 'compound'],
  ] as const)('%s opens at once behind %s, by what was read before', async (whose, _name, type) => {
    const stored = await related(false);
    const held = stored.holdStore(type);
    if (type === 'setBounds') {
      drag(SIBLING, 0, 40);
    } else {
      // To the right in the parent, so that what follows is on the parent and not on this one.
      nest(60, SIBLING);
      await press('dialog', ARM, 'OK');
    }
    await waitFor(() => {
      expect(types(stored)).toEqual([type]);
    });
    // The relationships could not be read any more.
    await relationsRead(PARENT_SERVICE, CHILD_SERVICE);
    const relations = stored.holdRelations();
    if (whose === "ARM's") {
      nest();
      await opens(ARM);
    } else {
      await draw('Magic Connector');
      await screen.findByRole('menu', { name: 'Magic Connector' });
    }
    expect(stored.statuses).toEqual([]);
    held.open();
    relations.open();
    if (whose === "ARM's") {
      await press('dialog', ARM, 'None');
    } else {
      await press('menu', 'Magic Connector', 'Composed of');
    }
    await stores(stored, type, whose === "ARM's" ? 'reparentComponents' : 'compound');
    if (whose === "ARM's") {
      expect(stored.containerOf(CHILD)).toBe(PARENT);
    } else {
      expect(stored.related()).toContainEqual([PARENT_SERVICE, CHILD_SERVICE]);
    }
  });

  it('of ARM opens at once after a drag that is answered, whose reads are still to come', async () => {
    const stored = await related(false);
    const held = stored.holdStore('setBounds');
    drag(SIBLING, 0, 40);
    const relations = stored.holdRelations();
    // The gesture under way holds the reads after the drag.
    const [from, to] = [pointIn(CHILD), pointIn(PARENT)];
    point('pointerdown', from);
    point('pointermove', to);
    held.open();
    await waitFor(() => {
      expect(stored.statuses).toEqual([200]);
    });
    await pause();
    point('pointerup', to);
    await press('dialog', ARM, 'None');
    relations.open();
    await stores(stored, 'setBounds', 'reparentComponents');
  });

  it('of the types of a new connection counts every relationship of a junction, as they have one type', () => {
    const [actor, junction] = [
      { id: 'a', type: 'BusinessActor' },
      { id: 'j', type: 'Junction' },
    ] as const;
    expect(typesGoBy(actor, actor)).toEqual([['a', 'a'], []]);
    expect(typesGoBy(actor)).toEqual([['a'], []]);
    expect(typesGoBy(actor, junction)).toEqual([['a', 'j']]);
    expect(typesGoBy(junction)).toEqual([['j']]);
  });
});

describe('the panels, when a gesture reads the relationships while the reads after the edits are held', () => {
  it('read the element that they show once, after the edits', async () => {
    const { stored, held } = await BEFORE.made();
    // It selects the child, whose element the Properties show.
    nest();
    await readsSettled();
    const relations = stored.holdRelations();
    const read: string[] = [];
    const listen = ({ request }: { request: Request }) => {
      const [, concept] = new URL(request.url).pathname.split('/concepts/');
      if (concept !== undefined) {
        read.push(concept);
      }
    };
    server.events.on('request:start', listen);
    try {
      held.open();
      await waitFor(() => {
        expect(read).toHaveLength(2);
      });
      await pause();
      expect(read.sort()).toEqual([`${PARENT_SERVICE}/relations`, `${CHILD_SERVICE}/relations`]);
      relations.open();
      await stores(stored, 'compound', 'reparentComponents');
      await waitFor(() => {
        expect(read).toContain(CHILD_SERVICE);
      });
      await readsSettled();
      expect(read.filter((each) => each === CHILD_SERVICE)).toHaveLength(1);
    } finally {
      server.events.removeListener('request:start', listen);
    }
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
});

describe('a question that is open while something else happens', () => {
  it('of a drop gives each element its own relationship when another user adds one of them', async () => {
    const stored = await related(false);
    stored.relate('r9', 'elA', 'elB', ASSOCIATION);
    drop('r9', pointIn(PARENT));
    const question = 'New Relationships';
    await opens(question);
    stored.addConcept('elA', 'element', 'BusinessService');
    stored.byAnother.change(OTHER, { archimateElement: 'elA' });
    tellChange('addComponents');
    await pause();
    await press('dialog', question, 'OK');
    await stores(stored, 'compound');
    expect(stored.related()).toContainEqual([PARENT_SERVICE, 'elA']);
    expect(stored.related()).toContainEqual([PARENT_SERVICE, 'elB']);
  });

  it('of a drop is stored as answered when the relationships cannot be read any more', async () => {
    const stored = await related(false);
    drop(CHILD_SERVICE, pointIn(PARENT));
    await opens(ARM);
    server.use(
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', () =>
        HttpResponse.json({ code: 'InternalError', message: 'Not now' }, { status: 500 }),
      ),
    );
    tellChange('delete');
    await pause();
    await press('dialog', ARM, 'OK');
    await stores(stored, 'compound');
  });

  it('of a nesting that a refusal drops holds nothing back', async () => {
    const stored = await related(false);
    const held = stored.holdStore('setBounds');
    stored.refuse('setBounds');
    drag(SIBLING, 0, 40);
    nest();
    await opens(ARM);
    const relations = stored.holdRelations();
    held.open();
    await waitFor(() => {
      expect(asks(ARM)).toBe(false);
    });
    drawNote();
    await waitFor(() => {
      expect(stored.statuses).toEqual([409, 200]);
    });
    expect(types(stored)).toEqual(['setBounds', 'addComponents']);
    relations.open();
    await readsSettled();
  });
});

describe('a connection drawn with the tool of a specialization', () => {
  it('tells the relationships there by theirs, and makes a new one with that of the tool', async () => {
    const profile = { id: 'p1', name: 'Leased', conceptType: 'CompositionRelationship' };
    server.use(
      http.get('*/api/models/:modelId', () => HttpResponse.json({ ...model, profiles: [profile] })),
    );
    const stored = await openView();
    const ends = [PARENT_SERVICE, CHILD_SERVICE, 'CompositionRelationship'] as const;
    stored.relate('r1', ...ends, 'Owned');
    stored.relate('r2', ...ends);
    await draw(profile.name);
    const question = within(await opens(EXISTING));
    const names = question.getAllByRole('option').map(({ textContent }) => textContent);
    expect(names).toEqual(['r1 (Owned)', 'r2']);
    fireEvent.click(question.getByRole('button', { name: 'New' }));
    await stores(stored, 'compound');
    const [made] = stored.sent.flatMap((each) => (each.type === 'compound' ? each.operations : []));
    expect(made).toMatchObject({ type: 'createRelationship', profile: profile.id });
  });
});

describe('a connection drawn that a refusal drops while it reads the relationships', () => {
  it('makes nothing, and leaves the text of a new note to be edited', async () => {
    const stored = await related(false);
    // Selected before the note is asked for: another selection after it would leave the note alone (#602).
    await select(SIBLING);
    const reads = await storedUnread(stored, drawNote);
    const held = stored.holdStore('setBounds');
    stored.refuse('setBounds');
    drag(SIBLING, 0, 40);
    const relations = stored.holdRelations();
    tellChange('createRelationship');
    await draw();
    held.open();
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 409]);
    });
    await pause();
    relations.open();
    await pause();
    reads.open();
    expect(await screen.findByRole('textbox', { name: 'Label' })).toBeTruthy();
    expect(types(stored)).toEqual(['addComponents', 'setBounds']);
  });
});
