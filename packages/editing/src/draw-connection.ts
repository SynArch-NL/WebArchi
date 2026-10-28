// Drawing a connection in a view (iteration 12), after Archi's connection tools
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/):
// - where a connection of the tool may start and end: ArchimateDiagramConnectionPolicy
//   (isValidConnectionSource, isValidConnection), with the rules of `core` over the installed
//   matrix and the relationships of the ends;
// - what a drawn connection writes: a plain connection (CreateDiagramConnectionCommand), the
//   connection of an existing relationship of the type when the user selects one, or a new
//   relationship with its connection (CreateDiagramArchimateConnectionWithDialogCommand), with the
//   three bendpoints of a connection from an object to itself.

import type { Operation } from '@webarchi/app-api-client';
import {
  DEFAULT_APPEARANCE_DEFAULTS,
  PLAIN_CONNECTION,
  circularConnectionBendpoints,
  connectionEndOf,
  isValidConnection,
  isValidConnectionSource,
  newComponent,
  type AppearanceDefaults,
  type ConceptRef,
  type ConceptType,
  type ConnectionEnd,
  type ConnectionType,
  type RelationshipGraph,
  type RelationshipsMatrix,
} from '@webarchi/core';
import type { Scene } from '@webarchi/notation';

/** The concept that a component of the scene shows: an object's element, a connection's relationship. */
export function conceptIn(scene: Scene, id: string): ConceptRef | undefined {
  const object = scene.objects.find((each) => each.id === id);
  if (object !== undefined) {
    return object.elementId === undefined || object.elementClass === undefined
      ? undefined
      : { id: object.elementId, type: object.elementClass as ConceptType };
  }
  const connection = scene.connections.find((each) => each.id === id);
  return connection?.relationshipId === undefined || connection.relationshipClass === undefined
    ? undefined
    : { id: connection.relationshipId, type: connection.relationshipClass as ConceptType };
}

/** A component of the scene as an end of a connection. */
export function endIn(scene: Scene, id: string): ConnectionEnd {
  const component =
    scene.objects.find((each) => each.id === id) ??
    scene.connections.find((each) => each.id === id && !each.hidden);
  return component === undefined
    ? { kind: 'other' }
    : connectionEndOf(component.eClass, conceptIn(scene, id));
}

/**
 * The rules of drawing a connection, as the diagram engine of `@webarchi/diagram` takes them
 * (its `ConnectRules`, structurally the same): defined here so that the package depends on no
 * engine, and a shell hands them to the engine it uses.
 */
export interface ConnectRules {
  readonly canStart: (sourceId: string) => boolean;
  readonly canConnect: (sourceId: string, targetId: string) => boolean;
  /**
   * Whether the connection may also end where no component takes it, as the Magic Connector ends
   * on empty space, a group, or a note (MagicConnectionCreationTool).
   */
  readonly endsAnywhere?: boolean;
}

/**
 * The rules of a connection tool for the engine, `undefined` for the Magic Connector: the scene and
 * the relationships known so far are read at each check, so that relationships read meanwhile
 * count.
 */
export function connectRulesFor(
  type: ConnectionType | undefined,
  scene: () => Scene,
  graph: () => RelationshipGraph,
  matrix: RelationshipsMatrix,
): ConnectRules {
  return {
    canStart: (id) => isValidConnectionSource(graph(), endIn(scene(), id), type, matrix),
    canConnect: (sourceId, targetId) =>
      isValidConnection(graph(), endIn(scene(), sourceId), endIn(scene(), targetId), type, matrix),
  };
}

/** A connection drawn with a tool, as it is to be written. */
export interface DrawnConnection {
  readonly type: ConnectionType;
  readonly sourceId: string;
  readonly targetId: string;
  /** The Archi ID of the new connection. */
  readonly id: string;
  /**
   * The relationship it shows: a new one of the type, with its Archi ID and the profile of a
   * specialization's tool, or an existing one that the user selected; none for a plain one.
   */
  readonly relationship?:
    | { readonly create: true; readonly id: string; readonly profile?: string }
    | { readonly create: false; readonly id: string };
  /** The stored size of the object at both ends of a connection to itself: -1 for a default. */
  readonly loop?: { readonly width: number; readonly height: number };
}

/**
 * The operation of a drawn connection: an addComponents of the connection in its source, after a
 * createRelationship of a new relationship, as one compound.
 */
export function drawnConnectionOperation(
  scene: Scene,
  drawn: DrawnConnection,
  /** The model's appearance defaults: the line colour of a new connection. */
  defaults: AppearanceDefaults = DEFAULT_APPEARANCE_DEFAULTS,
): Operation {
  const bendpoints =
    drawn.sourceId === drawn.targetId && drawn.loop !== undefined
      ? circularConnectionBendpoints(drawn.loop.width, drawn.loop.height).map((bendpoint) => ({
          eClass: 'DiagramModelBendpoint',
          ...bendpoint,
        }))
      : [];
  // The connection as Archi's factory makes it (createDiagramModelArchimateConnection).
  const eClass =
    drawn.type === PLAIN_CONNECTION ? PLAIN_CONNECTION : 'DiagramModelArchimateConnection';
  const add: Operation = {
    type: 'addComponents',
    components: [
      {
        container: { kind: 'component', id: drawn.sourceId },
        object: newComponent(
          {
            eClass,
            id: drawn.id,
            ...(drawn.relationship === undefined
              ? {}
              : { archimateRelationship: drawn.relationship.id }),
            source: drawn.sourceId,
            target: drawn.targetId,
            ...(bendpoints.length === 0 ? {} : { bendpoints }),
          },
          eClass === PLAIN_CONNECTION ? { eClass } : { eClass, conceptType: drawn.type },
          defaults,
        ),
      },
    ],
  };
  const relationship = drawn.relationship;
  const source = conceptIn(scene, drawn.sourceId);
  const target = conceptIn(scene, drawn.targetId);
  if (
    relationship === undefined ||
    !relationship.create ||
    source === undefined ||
    target === undefined
  ) {
    return add;
  }
  return {
    type: 'compound',
    operations: [
      {
        type: 'createRelationship',
        relationshipType: drawn.type,
        source: source.id,
        target: target.id,
        id: relationship.id,
        ...(relationship.profile === undefined ? {} : { profile: relationship.profile }),
      },
      add,
    ],
  };
}
