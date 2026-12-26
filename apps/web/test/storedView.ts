// The app-api over one view as it is stored, for a test of what an edit leaves of it: the Layered
// View of Archisurance, whose objects a delete takes out and its inverse puts back at their places,
// as the app-api's do (`gatherDeletion`, `restore`). It keeps the place of each object among its
// siblings, with the gap that a delete leaves, and answers each edit with an inverse, and a version
// of an object that follows from its content, so that an edit built on another state meets a conflict.

import type { Operation, OperationRequest, OperationResult } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';

import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate, type Gate } from './gate.ts';
import { server } from './render.tsx';

export const LAYERED = '4056';
/** Its group External Business Services, which has three objects. */
export const SERVICES = '4073';
/** The note that every import adds to that group. */
export const IMPORTED_NOTE = 'imported-note';

type Single = Exclude<Operation, { type: 'compound' }>;
interface Bounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
/** An object of the view as stored: what it holds itself, its container, and its place there. */
interface StoredObject {
  readonly own: Readonly<Record<string, unknown>>;
  readonly container: string;
  readonly position: number;
}

/** An answer that the app-api refuses an edit with. */
class Refused extends Error {}

export interface StoredView {
  /** The operations sent, dry runs left out, in their order. */
  readonly sent: Operation[];
  /** The status of each answer to them. */
  readonly statuses: number[];
  /** The IDs of the objects in a container, the view itself by its ID, in their order. */
  readonly childrenOf: (container: string) => string[];
  /** Holds the answer of the next operation of a type, which is stored by then. */
  readonly holdAnswer: (type: Operation['type']) => Gate;
  /** Loses the answer of the next operation of a type, which is stored all the same. */
  readonly loseAnswer: (type: Operation['type']) => void;
  /**
   * Holds the next read of the view, which is the one for the screen after an edit; `begun` tells
   * whether it came. What reads the view after it is answered at once.
   */
  readonly holdRead: () => Gate & { readonly begun: () => boolean };
  /** How many times the view was read. */
  readonly reads: () => number;
  /** Stores a note at the end of a container, as someone else's edit does. */
  readonly addNote: (id: string, container: string) => void;
}

/** Answers the reads and the edits of the Layered View from now on (see the header). */
export function storedView(): StoredView {
  const read = JSON.parse(JSON.stringify(fixtures.views[LAYERED])) as {
    view: Record<string, unknown>;
    versions: Record<string, string>;
  };
  const objects = new Map<string, StoredObject>();
  const store = (node: Readonly<Record<string, unknown>>, container: string, position: number) => {
    const { children, ...own } = node as { children?: Record<string, unknown>[]; id: string };
    objects.set(own.id, { own, container, position });
    (children ?? []).forEach((child, index) => {
      store(child, own.id, index);
    });
  };
  ((read.view.children ?? []) as Record<string, unknown>[]).forEach((child, index) => {
    store(child, LAYERED, index);
  });
  const childrenOf = (container: string): string[] =>
    [...objects]
      .filter(([, object]) => object.container === container)
      .sort(([, one], [, other]) => one.position - other.position)
      .map(([id]) => id);
  const treeOf = (id: string): Record<string, unknown> => {
    const children = childrenOf(id).map(treeOf);
    return { ...objects.get(id)?.own, ...(children.length === 0 ? {} : { children }) };
  };
  const versionOf = (id: string) => {
    const { own, container, position } = objects.get(id) ?? {};
    return JSON.stringify([own, container, position]);
  };
  const placeAtEnd = (container: string) =>
    Math.max(-1, ...childrenOf(container).map((id) => objects.get(id)?.position ?? 0)) + 1;
  const expecting = (id: string, expected: string): StoredObject => {
    const object = objects.get(id);
    if (object === undefined || versionOf(id) !== expected) {
      throw new Refused(`${id} is not as it was read`);
    }
    return object;
  };
  const component = (id: string) => ({ kind: 'component' as const, id });
  const containerRef = (id: string) =>
    id === LAYERED ? { kind: 'view' as const, id } : component(id);

  /** Stores an operation, and gives its inverse. */
  const apply = (operation: Single): Single => {
    switch (operation.type) {
      case 'delete': {
        // A delete of a concept, as in the model tree, takes along the objects that show it.
        const concepts = operation.targets.flatMap(({ target }) =>
          target.kind === 'concept' ? [target.id] : [],
        );
        const ids = [
          ...operation.targets.flatMap(({ target, expected }) => {
            if (target.kind !== 'component') {
              return [];
            }
            expecting(target.id, expected);
            return [target.id];
          }),
          ...[...objects].flatMap(([id, { own }]) =>
            concepts.includes(own.archimateElement as string) ? [id] : [],
          ),
        ];
        const restored = [
          ...concepts.map((id) => ({
            container: { kind: 'folder' as const, id: 'a-folder' },
            object: { eClass: 'BusinessService', id },
          })),
          ...ids.map((id) => ({
            container: containerRef(objects.get(id)?.container ?? LAYERED),
            position: objects.get(id)?.position ?? 0,
            object: treeOf(id) as { eClass: string },
          })),
        ];
        const forget = (id: string) => {
          childrenOf(id).forEach(forget);
          objects.delete(id);
        };
        ids.forEach(forget);
        return {
          type: 'restore',
          targets: operation.targets.map(({ target }) => target),
          objects: restored,
          targetPositions: {},
        };
      }
      case 'restore': {
        const restored = operation.objects.filter(({ container }) => container.kind !== 'folder');
        for (const { container, position, object } of restored) {
          store(object, container.id, position ?? placeAtEnd(container.id));
        }
        return {
          type: 'delete',
          targets: restored.map(({ object }) => ({
            target: component(object.id as string),
            expected: versionOf(object.id as string),
          })),
        };
      }
      case 'addComponents': {
        for (const { container, object } of operation.components) {
          store(object, container.id, placeAtEnd(container.id));
        }
        return {
          type: 'delete',
          targets: operation.components.map(({ object }) => ({
            target: component(object.id as string),
            expected: versionOf(object.id as string),
          })),
        };
      }
      case 'reorderComponents': {
        const before = operation.changes.map(({ target, expected, position }) => {
          const object = expecting(target.id, expected);
          objects.set(target.id, { ...object, position });
          return { target, position: object.position };
        });
        return {
          type: 'reorderComponents',
          changes: before.map((change) => ({ ...change, expected: versionOf(change.target.id) })),
        };
      }
      case 'setBounds':
      case 'reparentComponents': {
        const moves = operation.type === 'setBounds' ? operation.changes : operation.moves;
        const before = moves.map((move, index) => {
          const object = expecting(move.target.id, move.expected);
          const container =
            operation.type === 'reparentComponents'
              ? (operation.moves[index]?.container.id ?? LAYERED)
              : object.container;
          objects.set(move.target.id, {
            own: { ...object.own, bounds: { eClass: 'Bounds', ...move.bounds } },
            container,
            position:
              operation.type === 'reparentComponents' ? placeAtEnd(container) : object.position,
          });
          return { target: move.target, object };
        });
        const back = before.map(({ target, object }) => {
          const { x, y, width, height } = object.own.bounds as Bounds;
          return { target, expected: versionOf(target.id), bounds: { x, y, width, height } };
        });
        return operation.type === 'setBounds'
          ? { type: 'setBounds', changes: back }
          : {
              type: 'reparentComponents',
              moves: back.map((move, index) => ({
                ...move,
                container: containerRef(before[index]?.object.container ?? LAYERED),
              })),
            };
      }
      case 'importModel': {
        // An import that updates the view, which has one note more in the file.
        addNote(IMPORTED_NOTE, SERVICES);
        return {
          type: 'replaceModel',
          model: { eClass: 'ArchimateModel' },
          expected: '',
        } as unknown as Single;
      }
      default:
        throw new Error(`The stored view knows no ${operation.type}`);
    }
  };
  const addNote = (id: string, container: string) => {
    store(
      {
        eClass: 'DiagramModelNote',
        id,
        content: 'A note',
        bounds: { eClass: 'Bounds', x: 600, y: 40, width: 80, height: 60 },
      },
      container,
      placeAtEnd(container),
    );
  };
  const applyAll = (operation: Operation): Operation => {
    if (operation.type !== 'compound') {
      return apply(operation);
    }
    const inverses = operation.operations.map((each) => apply(each)).reverse();
    return { type: 'compound', operations: inverses };
  };

  const sent: Operation[] = [];
  const statuses: number[] = [];
  const answers = new Map<Operation['type'], Gate>();
  const lost = new Set<Operation['type']>();
  let heldRead: { gate: Gate; begun: boolean } | undefined;
  let reads = 0;
  server.use(
    http.get(`*/api/models/:modelId/views/${LAYERED}`, async () => {
      reads += 1;
      const held = heldRead?.begun === false ? heldRead : undefined;
      if (held !== undefined) {
        held.begun = true;
        await held.gate.passed;
      }
      return HttpResponse.json({
        ...read,
        view: { ...read.view, children: childrenOf(LAYERED).map(treeOf) },
        versions: {
          ...read.versions,
          ...Object.fromEntries([...objects.keys()].map((id) => [id, versionOf(id)])),
        },
      });
    }),
    // The versions of the concepts, which a delete in the model tree expects.
    http.get('*/api/models/:modelId/versions', ({ request }) =>
      HttpResponse.json({
        items: new URL(request.url).searchParams
          .getAll('ids')
          .map((id) => ({ target: { kind: 'concept', id }, version: `v-${id}` })),
        missing: [],
      }),
    ),
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const { operation, dryRun } = (await request.json()) as OperationRequest;
      const answer: OperationResult = {
        dryRun: dryRun === true,
        changed: true,
        valid: true,
        violations: [],
        versions: [],
        inverse: operation,
      };
      if (dryRun === true) {
        return HttpResponse.json({
          ...answer,
          impact: { concepts: [], views: [], folders: [], components: [] },
        });
      }
      sent.push(operation);
      let inverse: Operation;
      try {
        inverse = applyAll(operation);
      } catch (error: unknown) {
        if (!(error instanceof Refused)) {
          throw error;
        }
        statuses.push(409);
        return HttpResponse.json(
          { ...recorded.conflictError, message: error.message },
          { status: 409 },
        );
      }
      const held = answers.get(operation.type);
      answers.delete(operation.type);
      await held?.passed;
      if (lost.delete(operation.type)) {
        return HttpResponse.error();
      }
      statuses.push(200);
      return HttpResponse.json({ ...answer, inverse });
    }),
  );
  return {
    sent,
    statuses,
    childrenOf,
    holdAnswer: (type) => {
      const held = gate();
      answers.set(type, held);
      return held;
    },
    loseAnswer: (type) => {
      lost.add(type);
    },
    holdRead: () => {
      const held = { gate: gate(), begun: false };
      heldRead = held;
      return { ...held.gate, begun: () => held.begun };
    },
    reads: () => reads,
    addNote,
  };
}
