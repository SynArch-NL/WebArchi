// @vitest-environment happy-dom

// The connections that a nesting, a move out of an element, and a drop from the model tree add. An
// element that leaves another one gets the connection of the relationship that the nesting stood for,
// where Archi adds none (#604). A gesture that follows another one before the view has read itself again
// counts what that one changed (#603): an element that is nested, taken out, and nested again keeps one
// connection per relationship between the two objects, and elements added from the model tree one after
// the other get the connections between them, as in Archi, which shows each result before the next
// (CreateNestedArchimateConnectionsWithDialogCommand, ArchimateDNDEditPolicy). A gesture waits for a
// read of the view of its own only when what came before it may matter to it. Each case is held to what
// the app-api stores (`storedView.ts`).

import { focusManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Operation, RelationsResponse } from '@webarchi/app-api-client';
import { TREE_DRAG_FORMAT, treeDragModelFormat } from '@webarchi/editing';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import * as fixtures from './fixtures/archisurance.ts';
import { gate } from './gate.ts';
import {
  answersStayFresh,
  bringToFront,
  drag,
  drawnAt,
  host,
  openView,
  point,
  pointIn,
  redo,
  select,
  storedAndRead,
  storedUnread,
  tellChange,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { readsSettled, server } from './render.tsx';
import { LAYERED, SERVICES, type StoredView } from './storedView.ts';

/** Three objects of External Business Services, each with the service that it shows. */
const PARENT = { object: '4079', concept: '1202' };
const CHILD = { object: '4080', concept: '1214' };
const SIBLING = { object: '4081', concept: '1226' };

useLayeredView();
afterEach(() => {
  focusManager.setFocused(undefined);
});

/**
 * Nests an object in the parent, so far to the right in it, and takes one out to the background far
 * below the view.
 */
const nest = (id: string, right = 0) => {
  const [from, to] = [pointIn(id), pointIn(PARENT.object)];
  drag(id, to.clientX - from.clientX + right, to.clientY - from.clientY);
};
const takeOut = (id: string) => {
  drag(id, 0, 2000);
};

type Relation = RelationsResponse['items'][number];
/** A relationship as the app-api answers it, a composition of two services unless told otherwise. */
const relation = (
  id: string,
  source: string,
  target: string,
  type = 'CompositionRelationship',
): Relation => {
  const end = (of: string) =>
    /^r\d/.test(of)
      ? { id: of, kind: 'relationship' as const, type: 'CompositionRelationship' }
      : { id: of, kind: 'element' as const, type: 'BusinessService' };
  return {
    relationship: {
      id,
      kind: 'relationship',
      type,
      name: '',
      label: '',
      text: '',
      usedInViews: true,
    },
    source: { ...end(source), name: source, label: source },
    target: { ...end(target), name: target, label: target },
    direction: 'outgoing',
  };
};
/** Answers the relationships that `all` holds when they are read. */
const relationsOf = (all: () => readonly Relation[]) => {
  server.use(
    http.get('*/api/models/:modelId/concepts/:conceptId/relations', ({ params }) =>
      HttpResponse.json({
        items: all().filter(({ source, target }) =>
          [source.id, target.id].includes(String(params.conceptId)),
        ),
      }),
    ),
  );
};
/** Gives the model these relationships, by their IDs, sources, targets, and types. */
const relate = (stored: StoredView, ...all: readonly Parameters<typeof relation>[]) => {
  const relations = all.map((each) => relation(...each));
  for (const { relationship } of relations) {
    stored.addConcept(relationship.id, 'relationship', relationship.type);
  }
  relationsOf(() => relations);
};
/** Lets every read of the view fail from now on. */
const viewUnreadable = () => {
  server.use(
    http.get(`*/api/models/:modelId/views/${LAYERED}`, () =>
      HttpResponse.json({ code: 'InternalError', message: 'Not now' }, { status: 500 }),
    ),
  );
};

type Single = Exclude<Operation, { type: 'compound' }>;
const parts = (stored: StoredView): readonly Single[] =>
  stored.sent.flatMap((each) => (each.type === 'compound' ? each.operations : [each]));
/** The objects and connections that the edits added. */
const addedBy = (stored: StoredView) =>
  parts(stored).flatMap((each) =>
    each.type === 'addComponents' ? each.components.map(({ object }) => object) : [],
  );
/** The relationships of the connections that the edits added, each with its ends. */
const connected = (stored: StoredView) =>
  addedBy(stored).flatMap((object) =>
    object.eClass === 'DiagramModelArchimateConnection'
      ? [[object.archimateRelationship, object.source, object.target]]
      : [],
  );
/** The connections of the parent that the view has gained and holds now. */
const held = (stored: StoredView) =>
  stored.childrenOf(PARENT.object).filter((id) => id !== CHILD.object);
/** Waits until so many edits were answered and the view has read itself after them. */
const answered = async (stored: StoredView, count: number) => {
  await waitFor(() => {
    expect(stored.statuses).toEqual(Array.from({ length: count }, () => 200));
  });
  await readsSettled();
};
/** The relationships that the edits made, once they are answered. */
const relationsMade = (stored: StoredView) =>
  stored.statuses.length === 0
    ? []
    : parts(stored).flatMap((each) =>
        each.type === 'createRelationship'
          ? [relation(each.id ?? '', each.source, each.target)]
          : [],
      );
const notices = () => screen.queryAllByRole('alert').map((alert) => alert.textContent);
const question = () => screen.queryByRole('dialog', { name: 'New Relationship' });
const chooseFirst = async () => {
  const dialog = await screen.findByRole('dialog', { name: 'New Relationship' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
};

describe('nesting an element again before the view has read itself', () => {
  it.each([
    ['from the parent to the element', PARENT, CHILD, 'CompositionRelationship'],
    ['from the element to the parent', CHILD, PARENT, 'SpecializationRelationship'],
  ] as const)(
    'stores one connection for a relationship %s',
    async (_name, source, target, type) => {
      const stored = await openView();
      relate(stored, ['r1', source.concept, target.concept, type]);
      nest(CHILD.object);
      takeOut(CHILD.object);
      nest(CHILD.object);
      await answered(stored, 3);
      expect(stored.childrenOf(PARENT.object)).toContain(CHILD.object);
      expect(connected(stored)).toEqual([['r1', source.object, target.object]]);
    },
  );

  it('stores one also when the first nesting is answered, and only its read is late', async () => {
    const stored = await openView();
    relate(stored, ['r1', PARENT.concept, CHILD.concept]);
    const reads = await storedUnread(stored, () => {
      nest(CHILD.object);
    });
    takeOut(CHILD.object);
    nest(CHILD.object);
    reads.open();
    await answered(stored, 3);
    expect(connected(stored)).toEqual([['r1', PARENT.object, CHILD.object]]);
  });

  it('asks once for a relationship, and stores the one chosen once', async () => {
    const stored = await openView();
    // What was read before stays fresh, so the second nesting has to know that it changed.
    answersStayFresh();
    relationsOf(() => relationsMade(stored));
    nest(CHILD.object);
    await chooseFirst();
    takeOut(CHILD.object);
    nest(CHILD.object);
    await answered(stored, 3);
    expect(question()).toBeNull();
    expect(parts(stored).filter(({ type }) => type === 'createRelationship')).toHaveLength(1);
    expect(connected(stored)).toHaveLength(1);
  });

  it('stores no second connection when the view cannot be read', async () => {
    const stored = await openView();
    relate(stored, ['r1', PARENT.concept, CHILD.concept]);
    viewUnreadable();
    nest(CHILD.object);
    takeOut(CHILD.object);
    nest(CHILD.object);
    await answered(stored, 3);
    expect(stored.childrenOf(PARENT.object)).toContain(CHILD.object);
    expect(connected(stored)).toEqual([['r1', PARENT.object, CHILD.object]]);
  });

  it('stores the connection that the Undo of the nesting took away', async () => {
    const stored = await openView();
    relate(stored, ['r1', PARENT.concept, CHILD.concept]);
    await storedAndRead(stored, () => {
      nest(CHILD.object);
    });
    expect(held(stored)).toHaveLength(1);
    undo();
    nest(CHILD.object);
    await answered(stored, 3);
    expect(stored.childrenOf(PARENT.object)).toContain(CHILD.object);
    expect(held(stored)).toHaveLength(1);
  });

  it('stores no second connection beside the one that a Redo of the nesting brought back', async () => {
    const stored = await openView();
    relate(stored, ['r1', PARENT.concept, CHILD.concept]);
    await storedAndRead(stored, () => {
      nest(CHILD.object);
    });
    await storedAndRead(stored, undo);
    redo();
    takeOut(CHILD.object);
    nest(CHILD.object);
    await answered(stored, 5);
    expect(stored.childrenOf(PARENT.object)).toContain(CHILD.object);
    expect(held(stored)).toHaveLength(1);
  });

  it('stores no second connection beside one that another tab drew', async () => {
    const stored = await openView();
    relate(stored, ['r1', PARENT.concept, CHILD.concept]);
    stored.byAnother.connect('theirs', PARENT.object, CHILD.object, 'r1');
    tellChange('addComponents');
    nest(CHILD.object);
    await answered(stored, 1);
    expect(stored.childrenOf(PARENT.object)).toContain(CHILD.object);
    expect(held(stored)).toEqual(['theirs']);
  });

  it('connects the parent to a connection that another tab added', async () => {
    const stored = await openView();
    // r2 runs from the parent to a relationship of the element, to which it has no other one.
    relate(
      stored,
      ['r1', CHILD.concept, SIBLING.concept],
      ['r2', PARENT.concept, 'r1', 'AssociationRelationship'],
    );
    stored.byAnother.connect('theirs', CHILD.object, SIBLING.object, 'r1');
    tellChange('addComponents');
    nest(CHILD.object);
    await chooseFirst();
    await answered(stored, 1);
    expect(connected(stored)).toContainEqual(['r2', PARENT.object, 'theirs']);
  });

  it('connects the parent to a connection that the nesting before it added', async () => {
    const stored = await openView();
    // r3 runs from the parent to the relationship of its first child.
    relate(
      stored,
      ['r1', PARENT.concept, CHILD.concept],
      ['r2', PARENT.concept, SIBLING.concept],
      ['r3', PARENT.concept, 'r1', 'AssociationRelationship'],
    );
    nest(CHILD.object, 60);
    nest(SIBLING.object);
    await answered(stored, 2);
    const first = addedBy(stored).find((object) => object.archimateRelationship === 'r1');
    expect(connected(stored)).toEqual([
      ['r1', PARENT.object, CHILD.object],
      ['r2', PARENT.object, SIBLING.object],
      ['r3', PARENT.object, first?.id],
    ]);
  });
});

describe('taking an element out of another one (#604)', () => {
  /** Handle Claim, and a process nested in it, without a connection between the two. */
  const HOLDER = { object: '4088', concept: '556' };
  const NESTED = { object: '4092', concept: '580' };
  /** An object beside Handle Claim, for another nesting. */
  const OTHER = { object: '4094', concept: '514' };
  const last = (stored: StoredView) => {
    const operation = stored.sent.at(-1);
    return operation?.type === 'compound'
      ? operation.operations.map(({ type }) => type)
      : [operation?.type];
  };

  it('adds the connection that the view lacks, in the edit of the move', async () => {
    const stored = await openView();
    relate(stored, ['r1', HOLDER.concept, NESTED.concept]);
    takeOut(NESTED.object);
    await answered(stored, 1);
    expect(last(stored)).toEqual(['reparentComponents', 'addComponents']);
    expect(connected(stored)).toEqual([['r1', HOLDER.object, NESTED.object]]);
    // One Undo takes both back.
    undo();
    await answered(stored, 2);
    expect(stored.childrenOf(HOLDER.object)).toEqual(['4092', '4093', '4090', '4091']);
  });

  it('adds none beside the one that the view has, whether the view shows it yet or not', async () => {
    const stored = await openView();
    relate(stored, ['r1', PARENT.concept, CHILD.concept]);
    nest(CHILD.object);
    takeOut(CHILD.object);
    await answered(stored, 2);
    nest(CHILD.object);
    await answered(stored, 3);
    takeOut(CHILD.object);
    await answered(stored, 4);
    expect(stored.childrenOf(LAYERED)).toContain(CHILD.object);
    expect(connected(stored)).toEqual([['r1', PARENT.object, CHILD.object]]);
  });

  it('adds the connections to both elements when it goes from the one into the other', async () => {
    const stored = await openView();
    relate(stored, ['r1', HOLDER.concept, NESTED.concept], ['r2', OTHER.concept, NESTED.concept]);
    const [from, to] = [pointIn(NESTED.object), pointIn(OTHER.object)];
    drag(NESTED.object, to.clientX - from.clientX, to.clientY - from.clientY);
    await answered(stored, 1);
    expect(connected(stored)).toEqual([
      ['r1', HOLDER.object, NESTED.object],
      ['r2', OTHER.object, NESTED.object],
    ]);
  });

  it('adds one for each of several objects, which go into a group', async () => {
    const stored = await openView();
    const SECOND = { object: '4093', concept: '588' };
    relate(stored, ['r1', HOLDER.concept, NESTED.concept], ['r2', HOLDER.concept, SECOND.concept]);
    await select(NESTED.object);
    for (const type of ['pointerdown', 'pointerup']) {
      point(type, { ...pointIn(SECOND.object), shiftKey: true });
    }
    const [from, to] = [pointIn(NESTED.object), pointIn(SERVICES)];
    drag(NESTED.object, to.clientX - from.clientX, to.clientY - from.clientY);
    await answered(stored, 1);
    expect(stored.childrenOf(SERVICES)).toEqual(
      expect.arrayContaining([NESTED.object, SECOND.object]),
    );
    expect(connected(stored)).toEqual([
      ['r1', HOLDER.object, NESTED.object],
      ['r2', HOLDER.object, SECOND.object],
    ]);
  });

  it.each([
    ['no connection when the model uses no implicit ones', { useNestedConnections: false }, 0],
    [
      'the connection also when ARM offers no new relationship at a move',
      { createRelationWhenMovingElement: false },
      1,
    ],
  ])('adds %s', async (_name, settings, count) => {
    server.use(
      http.get('*/api/models/:modelId', () =>
        HttpResponse.json({ ...fixtures.model, arm: { ...fixtures.model.arm, ...settings } }),
      ),
    );
    const stored = await openView();
    relate(stored, ['r1', HOLDER.concept, NESTED.concept]);
    takeOut(NESTED.object);
    await answered(stored, 1);
    expect(connected(stored)).toHaveLength(count);
  });

  it('goes by the relationships that the model has by then', async () => {
    const stored = await openView();
    answersStayFresh();
    relate(stored, ['r1', HOLDER.concept, NESTED.concept]);
    takeOut('4093');
    await answered(stored, 1);
    // Deleted since, as in the model tree, while what was read of the parent is still fresh.
    relationsOf(() => []);
    takeOut(NESTED.object);
    await answered(stored, 2);
    expect(last(stored)).toEqual(['reparentComponents']);
  });

  it('waits for no read of the view for a relationship of the parent to another relationship', async () => {
    const stored = await openView();
    relate(
      stored,
      ['r1', PARENT.concept, CHILD.concept],
      ['r2', HOLDER.concept, 'r1', 'AssociationRelationship'],
      ['r3', HOLDER.concept, NESTED.concept],
    );
    // A move that had to read the view itself would add no connection.
    viewUnreadable();
    nest(CHILD.object);
    takeOut(NESTED.object);
    await answered(stored, 2);
    expect(connected(stored)).toContainEqual(['r3', HOLDER.object, NESTED.object]);
  });

  it('moves it alone when the relationships cannot be read', async () => {
    const stored = await openView();
    server.use(
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', () =>
        HttpResponse.json({ code: 'InternalError', message: 'Not now' }, { status: 500 }),
      ),
    );
    takeOut(NESTED.object);
    await answered(stored, 1);
    expect(last(stored)).toEqual(['reparentComponents']);
  });
});

describe('gestures of a user who may only read by the time that they are answered', () => {
  it('are taken back, the one that waited behind the nesting too', async () => {
    const stored = await openView();
    answersStayFresh();
    const refused = refuseAsReader();
    const relations = gate();
    server.use(
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', async () => {
        await relations.passed;
        return HttpResponse.json({ items: [] });
      }),
    );
    const places = [drawnAt(CHILD.object), drawnAt(SIBLING.object)];
    nest(CHILD.object);
    drag(SIBLING.object, 0, 40);
    await waitFor(() => {
      expect(drawnAt(CHILD.object)).not.toBe(places[0]);
      expect(drawnAt(SIBLING.object)).not.toBe(places[1]);
    });
    // The user comes back to the window, where the model is read again with its access.
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => {
      expect(refused.reads()).toBeGreaterThan(0);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    relations.open();
    fireEvent.click(await screen.findByRole('button', { name: 'None' }));
    await waitFor(() => {
      expect(refused.sent()).toBe(1);
    });
    await readsSettled();
    expect([drawnAt(CHILD.object), drawnAt(SIBLING.object)]).toEqual(places);
    expect(refused.sent()).toBe(1);
    expect(stored.sent).toEqual([]);
  });

  /** From now on the user may only read the model, which its next read tells; counts what is asked. */
  function refuseAsReader() {
    let reads = 0;
    let sent = 0;
    server.use(
      http.get('*/api/models/:modelId', () => {
        reads += 1;
        return HttpResponse.json({ ...fixtures.model, access: { role: 'reader', manage: false } });
      }),
      http.post('*/api/models/:modelId/operations', () => {
        sent += 1;
        return HttpResponse.json(
          { statusCode: 403, code: 'Forbidden', message: 'You may read this model' },
          { status: 403 },
        );
      }),
    );
    return { reads: () => reads, sent: () => sent };
  }
});

// An edit that had to read the view itself would add no connection here, or would not be made.
describe('a gesture that needs no read of its own', () => {
  it('is a nesting of another child in the same parent', async () => {
    const stored = await openView();
    relate(stored, ['r1', PARENT.concept, CHILD.concept], ['r2', PARENT.concept, SIBLING.concept]);
    viewUnreadable();
    nest(CHILD.object, 60);
    nest(SIBLING.object);
    await answered(stored, 2);
    expect(connected(stored)).toEqual([
      ['r1', PARENT.object, CHILD.object],
      ['r2', PARENT.object, SIBLING.object],
    ]);
  });

  it('is a nesting once the view has read the one before it', async () => {
    const stored = await openView();
    relate(stored, ['r1', PARENT.concept, CHILD.concept]);
    await storedAndRead(stored, () => {
      nest(CHILD.object);
    });
    await storedAndRead(stored, () => {
      takeOut(CHILD.object);
    });
    // Its connection is deleted by someone else, whom no event tells of: a nesting that read the view
    // itself would find it gone, and add one.
    const [connection = ''] = held(stored);
    stored.byAnother.remove(connection);
    nest(CHILD.object);
    await answered(stored, 3);
    expect(held(stored)).toEqual([]);
  });

  it('is a nesting of an element without a relationship, for which ARM asks at once', async () => {
    const stored = await openView();
    relationsOf(() => []);
    elements(stored, 'x1');
    // So that the drag of it opens no Properties, which read the view too.
    await select(CHILD.object);
    let reads = 0;
    const end = stored.onRead(() => {
      reads += 1;
    });
    // The drop changes the view, but nothing between the two that ARM has to know.
    drop('x1', OUTSIDE);
    nest(CHILD.object);
    await waitFor(() => {
      expect(question()).not.toBeNull();
    });
    expect(reads).toBe(0);
    end();
    await chooseFirst();
    await answered(stored, 2);
    expect(parts(stored).map(({ type }) => type)).toEqual([
      'addComponents',
      'reparentComponents',
      'createRelationship',
      'addComponents',
    ]);
  });

  it('is Order ▸ after a nesting that added a connection', async () => {
    const stored = await openView();
    relate(stored, ['r1', PARENT.concept, CHILD.concept]);
    viewUnreadable();
    nest(CHILD.object);
    await bringToFront(SIBLING.object);
    await answered(stored, 2);
    expect(stored.sent.map(({ type }) => type)).toEqual(['compound', 'reorderComponents']);
  });

  it.each([
    ['views', 'v1', 'v2', false],
    ['copies of elements (Ctrl held)', 'x1', 'x2', true],
  ])('is a drop of %s, which connects nothing', async (_name, first, second, ctrlKey) => {
    const stored = await openView();
    relate(stored, ['r1', 'x1', 'x2']);
    elements(stored, 'x1', 'x2');
    viewUnreadable();
    drop(first, { ...OUTSIDE, ctrlKey });
    drop(second, { ...OUTSIDE, ctrlKey });
    await answered(stored, 2);
    expect(addedBy(stored)).toHaveLength(2);
  });

  it('is a drop from the model tree with nothing before it, into an element or beside it', async () => {
    const stored = await openView();
    relate(stored, ['r1', PARENT.concept, 'x1'], ['r2', SIBLING.concept, 'x2']);
    elements(stored, 'x1', 'x2');
    viewUnreadable();
    drop('x1', pointIn(PARENT.object));
    await answered(stored, 1);
    expect(connected(stored)).toEqual([['r1', PARENT.object, objectOf(stored, 'x1')]]);
  });
});

/** Drops an element from the model tree, a relationship by an ID as `r1`, or a view by one as `v1`. */
const drop = (id: string, at: { clientX: number; clientY: number; ctrlKey?: boolean }) => {
  const event = new MouseEvent('drop', { bubbles: true, cancelable: true, ...at });
  const item = /^r\d/.test(id)
    ? { id, kind: 'relationship', type: 'CompositionRelationship' }
    : /^v\d/.test(id)
      ? { id, kind: 'view', type: 'ArchimateDiagramModel' }
      : { id, kind: 'element', type: 'BusinessService' };
  Object.defineProperty(event, 'dataTransfer', {
    value: {
      types: [TREE_DRAG_FORMAT, treeDragModelFormat(fixtures.MODEL_ID)],
      dropEffect: 'move',
      getData: () => JSON.stringify({ modelId: fixtures.MODEL_ID, items: [item] }),
    },
  });
  host().dispatchEvent(event);
};
/** Above and left of the view's origin, where no object is. */
const OUTSIDE = { clientX: -50, clientY: -50 };
/** What the answers about the test's own concepts share. */
const concept = { version: '', documentation: '', properties: [], specializations: [] };
/** Gives the model these services, which the view does not show. */
const elements = (stored: StoredView, ...ids: readonly string[]) => {
  for (const id of ids) {
    stored.addConcept(id, 'element', 'BusinessService');
  }
  server.use(
    http.get('*/api/models/:modelId/concepts/:conceptId', ({ params }) => {
      const id = String(params.conceptId);
      return ids.includes(id)
        ? HttpResponse.json({ ...concept, id, kind: 'element', type: 'BusinessService', name: id })
        : undefined;
    }),
  );
};
/** The object of an element that a drop added. */
const objectOf = (stored: StoredView, element: string) =>
  addedBy(stored).find((object) => object.archimateElement === element)?.id;

describe('adding from the model tree before the view has read itself', () => {
  it('connects an element to the one that was added before it', async () => {
    const stored = await openView();
    relate(stored, ['r1', 'x1', 'x2']);
    elements(stored, 'x1', 'x2');
    drop('x1', OUTSIDE);
    drop('x2', OUTSIDE);
    await answered(stored, 2);
    expect(connected(stored)).toEqual([['r1', objectOf(stored, 'x1'), objectOf(stored, 'x2')]]);
  });

  it('connects them also when the first is answered, and only its read is late', async () => {
    const stored = await openView();
    relate(stored, ['r1', 'x1', 'x2']);
    elements(stored, 'x1', 'x2');
    const reads = await storedUnread(stored, () => {
      drop('x1', OUTSIDE);
    });
    drop('x2', OUTSIDE);
    reads.open();
    await answered(stored, 2);
    expect(connected(stored)).toEqual([['r1', objectOf(stored, 'x1'), objectOf(stored, 'x2')]]);
  });

  it('connects an element to one that another tab added', async () => {
    const stored = await openView();
    relate(stored, ['r1', 'x1', 'x2']);
    elements(stored, 'x1', 'x2');
    stored.byAnother.addNote('theirs', LAYERED);
    stored.byAnother.change('theirs', {
      eClass: 'DiagramModelArchimateObject',
      archimateElement: 'x1',
    });
    tellChange('addComponents');
    drop('x2', OUTSIDE);
    await answered(stored, 1);
    expect(connected(stored)).toEqual([['r1', 'theirs', objectOf(stored, 'x2')]]);
  });

  it('gives each element added in an element one connection per relationship', async () => {
    const stored = await openView();
    // r4 runs from the parent to the relationship of the first element added.
    relate(
      stored,
      ['r1', 'x1', 'x2'],
      ['r2', PARENT.concept, 'x1'],
      ['r3', PARENT.concept, 'x2'],
      ['r4', PARENT.concept, 'r2', 'AssociationRelationship'],
    );
    elements(stored, 'x1', 'x2', 'x3');
    drop('x1', pointIn(PARENT.object));
    drop('x2', pointIn(PARENT.object));
    await answered(stored, 2);
    const second = addedBy(stored).find((object) => object.archimateRelationship === 'r2')?.id;
    expect(connected(stored).sort()).toEqual([
      ['r1', objectOf(stored, 'x1'), objectOf(stored, 'x2')],
      ['r2', PARENT.object, objectOf(stored, 'x1')],
      ['r3', PARENT.object, objectOf(stored, 'x2')],
      ['r4', PARENT.object, second],
    ]);
  });

  it('connects an element by the relationship that the one added before it got', async () => {
    const stored = await openView();
    answersStayFresh();
    relationsOf(() => relationsMade(stored));
    elements(stored, 'x1');
    drop('x1', pointIn(PARENT.object));
    // The second object of the same element, dropped while ARM asks about the first.
    drop('x1', OUTSIDE);
    await chooseFirst();
    await answered(stored, 2);
    const [made] = relationsMade(stored);
    const objects = addedBy(stored).filter((object) => object.archimateElement === 'x1');
    expect(connected(stored)).toEqual(
      objects.map(({ id }) => [made?.relationship.id, PARENT.object, id]),
    );
    expect(objects).toHaveLength(2);
  });

  it('connects the element that it is added in to a connection there that another tab added', async () => {
    const stored = await openView();
    // r3 runs from the parent to the relationship between its child and another object.
    relate(
      stored,
      ['r1', CHILD.concept, SIBLING.concept],
      ['r2', PARENT.concept, 'x1'],
      ['r3', PARENT.concept, 'r1', 'AssociationRelationship'],
    );
    elements(stored, 'x1', 'x2');
    stored.byAnother.place(CHILD.object, { x: 60, y: 5, width: 50, height: 20 }, PARENT.object);
    stored.byAnother.connect('theirs', CHILD.object, SIBLING.object, 'r1');
    // The second drop reads the view for the first, and once for its whole edit.
    let reads = 0;
    server.use(
      http.get(`*/api/models/:modelId/views/${LAYERED}`, () => {
        reads += 1;
        return reads === 1 ? undefined : HttpResponse.json({}, { status: 500 });
      }),
    );
    drop('x2', OUTSIDE);
    drop('x1', pointIn(PARENT.object));
    await answered(stored, 2);
    expect(connected(stored)).toEqual([
      ['r2', PARENT.object, objectOf(stored, 'x1')],
      ['r3', PARENT.object, 'theirs'],
    ]);
  });

  it('adds no second connection for a relationship that a nesting before it connected', async () => {
    const stored = await openView();
    relate(stored, ['r1', PARENT.concept, CHILD.concept]);
    const { source, target } = relation('r1', PARENT.concept, CHILD.concept);
    server.use(
      http.get('*/api/models/:modelId/concepts/r1', () =>
        HttpResponse.json({
          ...concept,
          id: 'r1',
          kind: 'relationship',
          type: 'CompositionRelationship',
          name: '',
          source,
          target,
        }),
      ),
    );
    nest(CHILD.object);
    takeOut(CHILD.object);
    drop('r1', OUTSIDE);
    await answered(stored, 2);
    expect(connected(stored)).toEqual([['r1', PARENT.object, CHILD.object]]);
  });

  it("connects to a nested connection that the model's ARM settings show", async () => {
    server.use(
      http.get('*/api/models/:modelId', () =>
        HttpResponse.json({
          ...fixtures.model,
          arm: { ...fixtures.model.arm, useNestedConnections: false },
        }),
      ),
    );
    const stored = await openView();
    relate(stored, ['r1', PARENT.concept, CHILD.concept]);
    const { source, target } = relation('r2', SIBLING.concept, 'r1');
    server.use(
      http.get('*/api/models/:modelId/concepts/r2', () =>
        HttpResponse.json({
          ...concept,
          id: 'r2',
          kind: 'relationship',
          type: 'AssociationRelationship',
          name: '',
          source,
          target,
        }),
      ),
    );
    stored.byAnother.place(CHILD.object, { x: 5, y: 5, width: 50, height: 20 }, PARENT.object);
    stored.byAnother.connect('theirs', PARENT.object, CHILD.object, 'r1');
    tellChange('reparentComponents', 'addComponents');
    drop('r2', OUTSIDE);
    await answered(stored, 1);
    expect(connected(stored)).toEqual([['r2', SIBLING.object, 'theirs']]);
  });

  it('puts an element where it was dropped, in a container that another tab moved', async () => {
    const stored = await openView();
    relationsOf(() => []);
    elements(stored, 'x1');
    stored.byAnother.place(SERVICES, { x: 900, y: 500, width: 600, height: 200 });
    tellChange('setBounds', 'addComponents');
    // 12 to the right of the group's left edge and 12 below its top, as the view shows it.
    drop('x1', pointIn(SERVICES));
    await answered(stored, 1);
    const [object] = addedBy(stored);
    expect(stored.childrenOf(SERVICES)).toContain(object?.id);
    expect(object?.bounds).toMatchObject({ x: 12, y: 12 });
  });

  it('reads nothing, and says nothing more, behind an edit that is refused', async () => {
    const stored = await openView();
    relate(stored, ['r1', PARENT.concept, 'x1'], ['r2', 'x1', 'x2']);
    elements(stored, 'x1', 'x2');
    // Someone else took the element out of the view, so the first drop is refused.
    stored.byAnother.remove(PARENT.object);
    drop('x1', pointIn(PARENT.object));
    drop('x2', OUTSIDE);
    let reads = 0;
    await waitFor(() => {
      expect(stored.sent).toHaveLength(1);
    });
    server.use(
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', () => {
        reads += 1;
        return HttpResponse.json({ code: 'InternalError', message: 'Not now' }, { status: 500 });
      }),
    );
    await waitFor(() => {
      expect(notices()).toContainEqual(expect.stringContaining('The edit of this view after it'));
    });
    await readsSettled();
    expect(stored.statuses).toEqual([409]);
    expect(notices().join()).not.toContain('Not now');
    expect(reads).toBe(0);
  });

  it('adds nothing, with a notice, when the view cannot be read', async () => {
    const stored = await openView();
    relate(stored, ['r1', 'x1', 'x2']);
    elements(stored, 'x1', 'x2');
    viewUnreadable();
    drop('x1', OUTSIDE);
    drop('x2', OUTSIDE);
    await waitFor(() => {
      expect(notices()).toContainEqual(expect.stringContaining('Add Elements'));
    });
    expect(stored.sent).toHaveLength(1);
  });
});
