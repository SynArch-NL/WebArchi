// @vitest-environment happy-dom

// The connections of a gesture that follows another one before the view has read itself again (#603):
// an element that is nested, taken out, and nested again keeps one connection per relationship
// between the two objects, and elements added from the model tree one after the other get the
// connections between them. Each is held to what the app-api stores (`storedView.ts`), which is what
// Archi's commands leave, as Archi shows each one's result before the next
// (CreateNestedArchimateConnectionsWithDialogCommand, ArchimateDNDEditPolicy).

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Operation, RelationsResponse } from '@webarchi/app-api-client';
import { TREE_DRAG_FORMAT, treeDragModelFormat } from '@webarchi/editing';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import * as fixtures from './fixtures/archisurance.ts';
import {
  drag,
  host,
  openView,
  pointIn,
  redo,
  storedAndRead,
  tellChange,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { readsSettled, server } from './render.tsx';
import { LAYERED, type StoredView } from './storedView.ts';

/** Three objects of External Business Services, each with the service that it shows. */
const PARENT = { object: '4079', concept: '1202' };
const CHILD = { object: '4080', concept: '1214' };
const SIBLING = { object: '4081', concept: '1226' };

useLayeredView();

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

/** A relationship from one element to another, as the app-api answers it. */
const relation = (
  id: string,
  source: string,
  target: string,
): RelationsResponse['items'][number] => ({
  relationship: {
    id,
    kind: 'relationship',
    type: 'CompositionRelationship',
    name: '',
    label: '',
    text: '',
    usedInViews: true,
  },
  source: { id: source, kind: 'element', type: 'BusinessService', name: source, label: source },
  target: { id: target, kind: 'element', type: 'BusinessService', name: target, label: target },
  direction: 'outgoing',
});
/** Answers the relationships that `all` holds when they are read. */
const relationsOf = (all: () => readonly RelationsResponse['items'][number][]) => {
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
/** Gives the model a composition from one element to another. */
const compose = (stored: StoredView, ...pairs: readonly (readonly [string, string, string])[]) => {
  for (const [id] of pairs) {
    stored.addConcept(id, 'relationship', 'CompositionRelationship');
  }
  relationsOf(() => pairs.map((pair) => relation(...pair)));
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
/** The relationships of the connections that the edits added, each with its ends. */
const connected = (stored: StoredView) =>
  parts(stored).flatMap((each) =>
    each.type === 'addComponents'
      ? each.components.flatMap(({ object }) =>
          object.eClass === 'DiagramModelArchimateConnection'
            ? [[object.archimateRelationship, object.source, object.target]]
            : [],
        )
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

describe('nesting an element again before the view has read itself', () => {
  it('stores one connection for the relationship between the two', async () => {
    const stored = await openView();
    compose(stored, ['r1', PARENT.concept, CHILD.concept]);
    nest(CHILD.object);
    takeOut(CHILD.object);
    nest(CHILD.object);
    await answered(stored, 3);
    expect(stored.childrenOf(PARENT.object)).toContain(CHILD.object);
    expect(connected(stored)).toEqual([['r1', PARENT.object, CHILD.object]]);
  });

  it('asks once for a relationship, and stores the one chosen once', async () => {
    const stored = await openView();
    relationsOf(() =>
      parts(stored).flatMap((each) =>
        each.type === 'createRelationship'
          ? [relation(each.id ?? '', each.source, each.target)]
          : [],
      ),
    );
    nest(CHILD.object);
    takeOut(CHILD.object);
    nest(CHILD.object);
    const dialog = await screen.findByRole('dialog', { name: 'New Relationship' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await answered(stored, 3);
    expect(screen.queryByRole('dialog', { name: 'New Relationship' })).toBeNull();
    expect(parts(stored).filter(({ type }) => type === 'createRelationship')).toHaveLength(1);
    expect(connected(stored)).toHaveLength(1);
  });

  it('stores no second connection when the view cannot be read', async () => {
    const stored = await openView();
    compose(stored, ['r1', PARENT.concept, CHILD.concept]);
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
    compose(stored, ['r1', PARENT.concept, CHILD.concept]);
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
    compose(stored, ['r1', PARENT.concept, CHILD.concept]);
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
    compose(stored, ['r1', PARENT.concept, CHILD.concept]);
    stored.byAnother.connect('theirs', PARENT.object, CHILD.object, 'r1');
    tellChange('addComponents');
    nest(CHILD.object);
    await answered(stored, 1);
    expect(stored.childrenOf(PARENT.object)).toContain(CHILD.object);
    expect(held(stored)).toEqual(['theirs']);
  });

  it('waits for no read of the view when another child of the same parent is nested', async () => {
    const stored = await openView();
    compose(stored, ['r1', PARENT.concept, CHILD.concept], ['r2', PARENT.concept, SIBLING.concept]);
    // An edit that had to read the view itself would add no connection.
    viewUnreadable();
    nest(CHILD.object, 60);
    nest(SIBLING.object);
    await answered(stored, 2);
    expect(connected(stored)).toEqual([
      ['r1', PARENT.object, CHILD.object],
      ['r2', PARENT.object, SIBLING.object],
    ]);
  });
});

describe('adding elements from the model tree one after the other', () => {
  const drop = (id: string, at: { clientX: number; clientY: number }) => {
    const event = new MouseEvent('drop', { bubbles: true, cancelable: true, ...at });
    const items = [{ id, kind: 'element', type: 'BusinessService' }];
    Object.defineProperty(event, 'dataTransfer', {
      value: {
        types: [TREE_DRAG_FORMAT, treeDragModelFormat(fixtures.MODEL_ID)],
        dropEffect: 'move',
        getData: () => JSON.stringify({ modelId: fixtures.MODEL_ID, items }),
      },
    });
    host().dispatchEvent(event);
  };
  /** Above and left of the view's origin, where no object is. */
  const OUTSIDE = { clientX: -50, clientY: -50 };
  /** The object of an element that a drop added. */
  const objectOf = (stored: StoredView, element: string) =>
    parts(stored).flatMap((each) =>
      each.type === 'addComponents'
        ? each.components.flatMap(({ object }) =>
            object.archimateElement === element ? [object.id] : [],
          )
        : [],
    )[0];

  it('connects the second to the first, which the view does not show yet', async () => {
    const stored = await openView();
    compose(stored, ['r1', 'x1', 'x2']);
    for (const id of ['x1', 'x2']) {
      stored.addConcept(id, 'element', 'BusinessService');
      drop(id, OUTSIDE);
    }
    await answered(stored, 2);
    expect(connected(stored)).toEqual([['r1', objectOf(stored, 'x1'), objectOf(stored, 'x2')]]);
  });
});
