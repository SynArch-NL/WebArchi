// The app-api over one view as it is stored, for a test of what an edit leaves of it: the Layered
// View of Archisurance, whose objects a delete takes out and its inverse puts back at their places,
// as the app-api's do (`gatherDeletion`, `restore`). It keeps the place of each object among its
// siblings, with the gap that a delete leaves. The version of an object follows from its content, so
// that an edit built on another state meets a conflict. Each edit is answered with its inverse, the
// versions of the objects that it made or changed, and the model's last change. It stores the
// relationships that a test gives it too (`relate`), and refuses a connection of one that is gone, or that
// runs otherwise.

import type { QueryClient } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import type {
  LastChange,
  Operation,
  OperationConflict,
  OperationRequest,
  OperationResult,
} from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { expect } from 'vitest';

import { queryKeys } from '../src/api/queries.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate, type Gate } from './gate.ts';
import { readsSettled, server } from './render.tsx';

export const LAYERED = '4056';
/** Its group External Business Services, which has three objects. */
export const SERVICES = '4073';
/** The folder Relations of the model tree. */
const RELATIONS = '408ff6d3';
/** The note that every import adds to that group. */
export const IMPORTED_NOTE = 'imported-note';
/** The note that every paste adds to the view, whatever was copied. */
export const PASTED_NOTE = 'pasted-note';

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

/** A relationship as stored: its ends, by their concepts, its type, and the name of its specialization. */
interface Related {
  readonly source: string;
  readonly target: string;
  readonly type: string;
  readonly specialization?: string | undefined;
}

/** An answer that the app-api refuses an edit with. */
class Refused extends Error {
  /** The object that is not at the version that the edit expected, as the app-api names it. */
  readonly conflicts: readonly OperationConflict[];

  constructor(message: string, ...conflicts: OperationConflict[]) {
    super(message);
    this.conflicts = conflicts;
  }
}

/** Reads of the view that are held until their gate is opened; `begun` tells whether one has begun. */
export type HeldReads = Gate & { readonly begun: () => boolean };

export interface StoredView {
  /** The operations sent, dry runs left out, in their order. */
  readonly sent: Operation[];
  /** The status of each answer to them. */
  readonly statuses: number[];
  /** The IDs of the objects in a container, the view itself by its ID, in their order. */
  readonly childrenOf: (container: string) => string[];
  /** The container of an object, the view itself by its ID, if the view has the object. */
  readonly containerOf: (id: string) => string | undefined;
  /** The place of an object on the canvas, as its containers' places add up. */
  readonly placeOf: (id: string) => { readonly x: number; readonly y: number };
  /** An object as an edit of its bounds names it: with its version and its bounds, as they are stored. */
  readonly boundsAsStored: (id: string) => {
    readonly target: { readonly kind: 'component'; readonly id: string };
    readonly expected: string;
    readonly bounds: Bounds;
  };
  /** Holds the next operation of a type before it is stored. */
  readonly holdStore: (type: Operation['type']) => Gate;
  /** Holds the answer of the next operation of a type, which is stored by then. */
  readonly holdAnswer: (type: Operation['type']) => Gate;
  /** Loses the answer of the next operation of a type, which is stored all the same (status 0). */
  readonly loseAnswer: (type: Operation['type']) => void;
  /** Refuses the next operation of a type as a conflict, and stores nothing of it. */
  readonly refuse: (type: Operation['type']) => void;
  /** Answers the next operation of a type as one that changes nothing, and stores nothing of it. */
  readonly leaveUnchanged: (type: Operation['type']) => void;
  /**
   * Holds every read of the view that begins while `which` holds (`holdStaleReads`, `storedUnread`),
   * whoever makes it: the client gives a read up and starts it again as an answer comes, and it cannot
   * be told here from one that a gesture makes itself. Opened, it opens those asked for before it too.
   */
  readonly holdReadsWhile: (which: () => boolean) => HeldReads;
  /** Holds every read of the view from now on, those that follow one another among them. */
  readonly holdReads: () => Gate;
  /** Calls `tell` as each read of the view begins, until the function that it gives is called. */
  readonly onRead: (tell: () => void) => () => void;
  /** Adds a concept that a read of the view names, for the objects and connections that show it. */
  readonly addConcept: (id: string, kind: 'element' | 'relationship', type: string) => void;
  /**
   * Gives the model a relationship, which the folder Relations of the model tree shows by its ID. From the
   * first one on, the concepts and their relationships are answered as the edits leave them.
   */
  readonly relate: (
    id: string,
    source: string,
    target: string,
    type: string,
    specialization?: string,
  ) => void;
  /** The ends of the relationships that the model has now. */
  readonly related: () => readonly (readonly [source: string, target: string])[];
  /** Holds the answers to the reads of relationships that begin from now on, each of its moment. */
  readonly holdRelations: () => Gate;
  /** What someone else stores in the view, which no operation of the test's own tells. */
  readonly byAnother: {
    /** A note at the end of a container. */
    readonly addNote: (id: string, container: string) => void;
    /** A connection of a relationship from one object to another. */
    readonly connect: (id: string, source: string, target: string, relationship: string) => void;
    /** New bounds of an object, and with a container a place at the end of it. */
    readonly place: (id: string, bounds: Bounds, container?: string) => void;
    /** Other values of an object itself, such as its image. */
    readonly change: (id: string, values: Readonly<Record<string, unknown>>) => void;
    /** An object taken out of the view, with what it holds. */
    readonly remove: (id: string) => void;
  };
}

/**
 * Whether the view is to be read again: an answer to an edit, or another tab's change, marked what was
 * read stale, and no read answered since. It tells the read for the screen from one that the Properties
 * or a gesture make, which may begin while the edit is under way and says nothing of it.
 */
const viewStale = (client: QueryClient) =>
  client.getQueryState(queryKeys.view(fixtures.MODEL_ID, LAYERED))?.isInvalidated === true;

/** Holds the reads of the view after an answer or another tab's change. */
export const holdStaleReads = (client: QueryClient, stored: StoredView): HeldReads =>
  stored.holdReadsWhile(() => viewStale(client));

/**
 * Makes an edit, or undoes one, and waits until the view has read itself after the answer. A read
 * counts when it began once the edit was answered and the client knew that: the status is counted
 * before the answer is on its way.
 */
export async function storedAndRead(
  client: QueryClient,
  stored: StoredView,
  make: () => void | Promise<void>,
): Promise<void> {
  const answers = stored.statuses.length;
  let readAfter = false;
  const end = stored.onRead(() => {
    readAfter ||= stored.statuses.length > answers && viewStale(client);
  });
  await make();
  await waitFor(() => {
    expect(readAfter).toBe(true);
  });
  end();
  await readsSettled();
}

/**
 * Makes an edit, or undoes one, and waits until it is answered and the view has not read it: the read
 * that follows the answer began, and nothing reads the view from then on until the gate that this gives
 * is opened, a gesture that reads it itself neither.
 */
export async function storedUnread(
  client: QueryClient,
  stored: StoredView,
  make: () => void | Promise<void>,
): Promise<HeldReads> {
  const answers = stored.statuses.length;
  const reads = stored.holdReadsWhile(() => stored.statuses.length > answers && viewStale(client));
  await make();
  await waitFor(() => {
    expect(reads.begun()).toBe(true);
  });
  // No read answered since, so nothing on the screen comes from one that has the edit.
  expect(viewStale(client)).toBe(true);
  return reads;
}

/** Answers the reads and the edits of the Layered View from now on (see the header). */
export function storedView(): StoredView {
  const read = JSON.parse(JSON.stringify(fixtures.views[LAYERED])) as {
    view: Record<string, unknown>;
    version: string;
    versions: Record<string, string>;
    concepts: Record<string, unknown>[];
  };
  let router: 0 | 1 | 2 = 0;
  /** The version of the view itself, of which only the router changes here. */
  const viewVersion = () => `${read.version}-${String(router)}`;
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
  const shownElements = () => new Set([...objects.values()].map(({ own }) => own.archimateElement));
  const elements = shownElements();
  // The recorded versions of the rest: an object that left the view has none.
  const otherVersions = Object.fromEntries(
    Object.entries(read.versions).filter(([id]) => !objects.has(id)),
  );
  const addConcept: StoredView['addConcept'] = (id, kind, type) => {
    read.concepts.push({ id, kind, type, name: id, label: id });
  };
  /** The relationships given and made; one that was deleted has nothing. */
  const related = new Map<string, Related | undefined>();
  let heldRelations: Gate | undefined;
  /** The concept that an object or a connection shows. */
  const shownBy = (id: string) => {
    const { archimateElement, archimateRelationship } = objects.get(id)?.own ?? {};
    return archimateElement ?? archimateRelationship;
  };
  const showing = (concepts: readonly string[]) =>
    [...objects.keys()].filter((id) => concepts.includes(shownBy(id) as string));
  const relatedNow = (id: string): Related => {
    const found = related.get(id);
    if (found === undefined) {
      throw new Refused(`${id} is not in the model`);
    }
    return found;
  };
  /** Swaps the ends of a relationship, and of the connections that show it. */
  const turnRound = (relationship: string) => {
    const { source, target, ...rest } = relatedNow(relationship);
    related.set(relationship, { ...rest, source: target, target: source });
    for (const id of showing([relationship])) {
      const { own } = objects.get(id) ?? {};
      const container = String(own?.target);
      const turned = { ...own, source: container, target: own?.source };
      objects.set(id, { own: turned, container, position: placeAtEnd(container) });
    }
  };
  const childrenOf = (container: string): string[] =>
    [...objects]
      .filter(([, object]) => object.container === container)
      .sort(([, one], [, other]) => one.position - other.position)
      .map(([id]) => id);
  const isConnection = (id: string) => String(objects.get(id)?.own.eClass).endsWith('Connection');
  const treeOf = (id: string): Record<string, unknown> => {
    const own = objects.get(id)?.own;
    const within = childrenOf(id);
    const children = within.filter((each) => !isConnection(each)).map(treeOf);
    // The connections that an edit added; those of the fixture stay in the object itself.
    const added = within.filter(isConnection).map(treeOf);
    return {
      ...own,
      ...(children.length === 0 ? {} : { children }),
      ...(added.length === 0
        ? {}
        : { sourceConnections: [...((own?.sourceConnections ?? []) as unknown[]), ...added] }),
    };
  };
  const versionOf = (id: string) => {
    const { own, container, position } = objects.get(id) ?? {};
    return JSON.stringify([own, container, position]);
  };
  const placeOf = (id: string): { x: number; y: number } => {
    const object = objects.get(id);
    if (object === undefined) {
      return { x: 0, y: 0 };
    }
    const origin = placeOf(object.container);
    const { x, y } = object.own.bounds as Bounds;
    return { x: origin.x + x, y: origin.y + y };
  };
  const placeAtEnd = (container: string) =>
    Math.max(-1, ...childrenOf(container).map((id) => objects.get(id)?.position ?? 0)) + 1;
  /** The place that an inverse gives an object back, or the end when another object has it. */
  const placeOrEnd = (container: string, wanted: number | undefined) =>
    wanted === undefined || childrenOf(container).some((id) => objects.get(id)?.position === wanted)
      ? placeAtEnd(container)
      : wanted;
  const forget = (id: string) => {
    childrenOf(id).forEach(forget);
    objects.delete(id);
  };
  const expecting = (id: string, expected: string): StoredObject => {
    const object = objects.get(id);
    if (object === undefined) {
      throw new Refused(`${id} is not as it was read`);
    }
    const version = versionOf(id);
    if (version !== expected) {
      throw new Refused(`${id} is not as it was read`, {
        target: component(id),
        expected,
        version,
      });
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
          ...showing(concepts),
        ];
        const restored = [
          ...concepts.map((id) => ({
            container: { kind: 'folder' as const, id: 'a-folder' },
            object: { eClass: related.get(id)?.type ?? 'BusinessService', id, ...related.get(id) },
          })),
          ...ids.map((id) => ({
            container: containerRef(objects.get(id)?.container ?? LAYERED),
            position: objects.get(id)?.position ?? 0,
            object: treeOf(id) as { eClass: string },
          })),
        ];
        ids.forEach(forget);
        concepts.forEach((id) => related.set(id, undefined));
        return {
          type: 'restore',
          targets: operation.targets.map(({ target }) => target),
          objects: restored,
          targetPositions: {},
        };
      }
      case 'restore': {
        for (const { container, object } of operation.objects) {
          if (container.kind !== 'folder') {
            continue;
          }
          if ('type' in object) {
            related.set(object.id as string, object as unknown as Related);
          } else {
            // An element is there again.
            related.delete(object.id as string);
          }
        }
        const restored = operation.objects.filter(({ container }) => container.kind !== 'folder');
        for (const { container, position, object } of restored) {
          store(object, container.id, placeOrEnd(container.id, position));
        }
        return {
          type: 'delete',
          targets: operation.targets.map((target) => ({
            target,
            expected: target.kind === 'component' ? versionOf(target.id) : '',
          })),
        };
      }
      case 'invertRelationships':
        operation.targets.forEach(({ target }) => {
          turnRound(target.id);
        });
        return operation;
      case 'addComponents': {
        for (const { container, object } of operation.components) {
          if (container.kind === 'component' && !objects.has(container.id)) {
            throw new Refused(`${container.id} is not in the view`);
          }
          const relationship = object.archimateRelationship as string;
          if (related.has(relationship)) {
            const { source, target } = relatedNow(relationship);
            if (
              shownBy(object.source as string) !== source ||
              shownBy(object.target as string) !== target
            ) {
              throw new Refused(`${relationship} runs otherwise`);
            }
          }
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
      case 'createElement':
      case 'createRelationship':
        // What relationships a concept has is the test's own to answer, unless it gave some (`relate`).
        if (operation.type === 'createElement') {
          addConcept(operation.id ?? '', 'element', operation.elementType);
        } else {
          const { id = '', source, target, relationshipType: type } = operation;
          addConcept(id, 'relationship', type);
          related.set(id, { source, target, type });
        }
        return {
          type: 'delete',
          targets: [{ target: { kind: 'concept', id: operation.id ?? '' }, expected: '' }],
        };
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
          const nested = operation.type === 'setBounds' ? undefined : operation.moves[index];
          if (nested?.container.kind === 'component' && !objects.has(nested.container.id)) {
            throw new Refused(`${nested.container.id} is not in the view`);
          }
          objects.set(move.target.id, {
            own: { ...object.own, bounds: { eClass: 'Bounds', ...move.bounds } },
            container: nested?.container.id ?? object.container,
            position:
              nested === undefined
                ? object.position
                : placeOrEnd(nested.container.id, nested.position),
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
              moves: back
                .map((move, index) => ({
                  ...move,
                  container: containerRef(before[index]?.object.container ?? LAYERED),
                  position: before[index]?.object.position ?? 0,
                }))
                .reverse(),
              restore: true,
            };
      }
      case 'setFormat': {
        const { target, formats } = operation;
        const object = expecting(target.id, operation.expected);
        objects.set(target.id, { ...object, own: { ...object.own, ...formats } });
        const before = Object.fromEntries(
          Object.keys(formats).map((key) => [key, object.own[key] ?? null]),
        );
        return { ...operation, formats: before, expected: versionOf(target.id) };
      }
      case 'setConnectionRouter': {
        if (operation.expected !== viewVersion()) {
          throw new Refused('The view is not as it was read');
        }
        const before = router;
        router = operation.connectionRouterType;
        return { ...operation, connectionRouterType: before, expected: viewVersion() };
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
      case 'paste':
        addNote(PASTED_NOTE, LAYERED);
        return {
          type: 'delete',
          targets: [{ target: component(PASTED_NOTE), expected: versionOf(PASTED_NOTE) }],
        };
      case 'rename':
      case 'setDocumentation':
      case 'move':
        // The view as stored has neither the texts of the concepts nor their folders.
        return operation;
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
  const connect = (id: string, source: string, target: string, relationship: string) => {
    const eClass = 'DiagramModelArchimateConnection';
    store(
      { eClass, id, source, target, archimateRelationship: relationship },
      source,
      placeAtEnd(source),
    );
  };
  const relate: StoredView['relate'] = (id, source, target, type, specialization) => {
    addConcept(id, 'relationship', type);
    related.set(id, { source, target, type, specialization });
    const conceptOf = (each: string) => {
      const { type: found } = related.get(each) ?? {};
      const kind = found === undefined ? 'element' : 'relationship';
      return {
        id: each,
        kind,
        type: found ?? 'BusinessService',
        name: each,
        label: each,
        text: each,
      };
    };
    const now = () =>
      [...related].flatMap(([each, ends]) => (ends === undefined ? [] : [{ each, ends }]));
    server.use(
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', async ({ params }) => {
        const items = now()
          .filter(({ ends }) => [ends.source, ends.target].includes(String(params.conceptId)))
          .map(({ each, ends }) => ({
            relationship: {
              ...conceptOf(each),
              usedInViews: true,
              ...(ends.specialization && {
                specialization: { id: ends.specialization, name: ends.specialization },
              }),
            },
            source: conceptOf(ends.source),
            target: conceptOf(ends.target),
            direction: 'outgoing',
          }));
        await heldRelations?.passed;
        return HttpResponse.json({ items });
      }),
      http.get('*/api/models/:modelId/concepts/:conceptId', ({ params }) => {
        const each = String(params.conceptId);
        const ends = related.get(each);
        if (related.has(each) && ends === undefined) {
          return HttpResponse.json(
            { code: 'ConceptNotFound', message: `${each} is not in the model` },
            { status: 404 },
          );
        }
        return HttpResponse.json({
          ...conceptOf(each),
          ...{ version: '', documentation: '', properties: [], specializations: [] },
          ...(ends && { source: conceptOf(ends.source), target: conceptOf(ends.target) }),
        });
      }),
      http.get(`*/api/models/:modelId/tree/${RELATIONS}`, () =>
        HttpResponse.json({
          ...fixtures.folders[RELATIONS],
          items: now().map(({ each }) => conceptOf(each)),
        }),
      ),
    );
  };
  const place = (id: string, bounds: Bounds, container?: string) => {
    const object = objects.get(id);
    if (object === undefined) {
      throw new Error(`The view has no ${id}`);
    }
    objects.set(id, {
      own: { ...object.own, bounds: { eClass: 'Bounds', ...bounds } },
      container: container ?? object.container,
      position: container === undefined ? object.position : placeAtEnd(container),
    });
  };
  const change = (id: string, values: Readonly<Record<string, unknown>>) => {
    const object = objects.get(id);
    if (object === undefined) {
      throw new Error(`The view has no ${id}`);
    }
    objects.set(id, { ...object, own: { ...object.own, ...values } });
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
  /** The gates for the next operations of a type, in the order in which they were asked for. */
  type Held = Map<Operation['type'], Gate[]>;
  const stores: Held = new Map();
  const answers: Held = new Map();
  const lost = new Set<Operation['type']>();
  const refused = new Set<Operation['type']>();
  const unchanged = new Set<Operation['type']>();
  const heldWhile: { readonly gate: Gate; begun: boolean; readonly which: () => boolean }[] = [];
  let heldReads: Gate | undefined;
  const tellRead = new Set<() => void>();
  /** Holds what an operation of a type waits for, once. */
  const holdNext = (held: Held, type: Operation['type']): Gate => {
    const next = gate();
    held.set(type, [...(held.get(type) ?? []), next]);
    return next;
  };
  const passHeld = async (held: Held, type: Operation['type']) => {
    await held.get(type)?.shift()?.passed;
  };
  server.use(
    http.get(`*/api/models/:modelId/views/${LAYERED}`, async () => {
      for (const tell of tellRead) {
        tell();
      }
      const holding = heldWhile.filter(({ which }) => which());
      for (const held of holding) {
        held.begun = true;
      }
      await Promise.all(holding.map(({ gate: { passed } }) => passed));
      await heldReads?.passed;
      return HttpResponse.json({
        ...read,
        version: viewVersion(),
        // An element that no object shows any more is not among the concepts of the view.
        concepts: read.concepts.filter(({ id }) => !elements.has(id) || shownElements().has(id)),
        view: {
          ...read.view,
          connectionRouterType: router,
          children: childrenOf(LAYERED).map(treeOf),
        },
        versions: {
          ...otherVersions,
          ...Object.fromEntries([...objects.keys()].map((id) => [id, versionOf(id)])),
        },
      });
    }),
    // The versions and the names of the concepts and the view, which an edit in the model tree expects.
    http.get('*/api/models/:modelId/versions', ({ request }) =>
      HttpResponse.json({
        items: new URL(request.url).searchParams.getAll('ids').map((id) => ({
          target: { kind: id === LAYERED ? 'view' : 'concept', id },
          version: `v-${id}`,
          name: [...read.concepts, read.view].find((each) => each.id === id)?.name ?? '',
        })),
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
      await passHeld(stores, operation.type);
      if (unchanged.delete(operation.type)) {
        statuses.push(200);
        return HttpResponse.json({ ...answer, changed: false });
      }
      const before = new Map([...objects.keys()].map((id) => [id, versionOf(id)]));
      const viewBefore = viewVersion();
      let inverse: Operation;
      try {
        if (refused.delete(operation.type)) {
          throw new Refused(`${operation.type} is refused`);
        }
        inverse = applyAll(operation);
      } catch (error: unknown) {
        if (!(error instanceof Refused)) {
          throw error;
        }
        statuses.push(409);
        return HttpResponse.json(
          { ...recorded.conflictError, message: error.message, conflicts: error.conflicts },
          { status: 409 },
        );
      }
      // The objects that it made or changed; one that is gone has no version.
      const versions: OperationResult['versions'] = [...objects.keys()]
        .filter((id) => before.get(id) !== versionOf(id))
        .map((id) => ({ target: component(id), version: versionOf(id) }));
      if (viewVersion() !== viewBefore) {
        versions.push({ target: { kind: 'view', id: LAYERED }, version: viewVersion() });
      }
      await passHeld(answers, operation.type);
      if (lost.delete(operation.type)) {
        statuses.push(0);
        return HttpResponse.error();
      }
      statuses.push(200);
      const lastChange: LastChange = {
        by: 'https://example.org/actor/own',
        at: new Date(Date.UTC(2026, 0, 1, 0, 0, statuses.length)).toISOString(),
        operation: operation.type,
      };
      const pasted = operation.type === 'paste' ? { pasted: [PASTED_NOTE] } : {};
      return HttpResponse.json({ ...answer, ...pasted, versions, inverse, lastChange });
    }),
  );
  return {
    sent,
    statuses,
    childrenOf,
    containerOf: (id) => objects.get(id)?.container,
    placeOf,
    boundsAsStored: (id) => ({
      target: { kind: 'component', id },
      expected: versionOf(id),
      bounds: objects.get(id)?.own.bounds as Bounds,
    }),
    holdStore: (type) => holdNext(stores, type),
    holdAnswer: (type) => holdNext(answers, type),
    loseAnswer: (type) => {
      lost.add(type);
    },
    refuse: (type) => {
      refused.add(type);
    },
    leaveUnchanged: (type) => {
      unchanged.add(type);
    },
    holdReadsWhile: (which) => {
      const held = { gate: gate(), begun: false, which };
      const upToHere = heldWhile.push(held);
      const open = () => {
        for (const { gate: each } of heldWhile.slice(0, upToHere)) {
          each.open();
        }
      };
      return { ...held.gate, open, begun: () => held.begun };
    },
    holdReads: () => {
      heldReads = gate();
      return heldReads;
    },
    onRead: (tell) => {
      tellRead.add(tell);
      return () => {
        tellRead.delete(tell);
      };
    },
    addConcept,
    relate,
    related: () =>
      [...related.values()].flatMap((ends) => (ends ? [[ends.source, ends.target] as const] : [])),
    holdRelations: () => {
      heldRelations = gate();
      return heldRelations;
    },
    byAnother: { addNote, connect, place, change, remove: forget },
  };
}
