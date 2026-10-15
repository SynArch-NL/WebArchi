// The rules of ARM (Automatic Relationship Management) for nested objects: a port of
// archi-master/com.archimatetool.editor/src/com/archimatetool/editor/:
// - preferences/ConnectionPreferences.java (the settings, their order, and their defaults from
//   preferences/PreferenceInitializer.java);
// - model/DiagramModelUtils.java (isNestedConnectionTypeRelationship and
//   hasDiagramModelArchimateConnection);
// - diagram/commands/CreateNestedArchimateConnectionsWithDialogCommand.java
//   (canAddNewRelationship and createNewConnectionCommands);
// - diagram/dialog/NewNestedRelationDialog.java and NestedConnectionInfo.java (the relationships
//   the dialog offers, a specialization from the child to the parent).
// MIT licence; see THIRD_PARTY_NOTICES.md.
//
// Deviations from Archi:
// - The settings are a value that the caller passes, the model's in WebArchi (archi-analysis
//   §4.4), instead of the workspace's preferences; their relationship types are lists, not bit
//   masks.
// - For a relationship from a relationship to the parent, Archi adds a connection from the parent
//   to that relationship's connection, which turns the relationship round in the model. Here the
//   connection keeps the relationship's direction.
// - The view is a list of connections and of the parent's children, not EMF objects.

import type { RelationshipType } from './generated/metamodel.ts';
import { isRelationshipType } from './metamodel.ts';
import { relationshipsMatrix, type RelationshipsMatrix } from './relationships-matrix.ts';
import {
  isValidRelationship,
  type ConceptRef,
  type RelationshipGraph,
  type RelationshipRef,
} from './relationship-rules.ts';
import type { AllowedInView } from './magic-connector.ts';

/**
 * The ARM settings (Archi's preference page Connections ▸ ARM): whether nested objects stand for
 * their connections, when a new relationship is offered, which types it offers from the parent
 * to the child and the other way round, and which types a nesting hides.
 */
export interface ArmSettings {
  /** "Enable implicit connections in Views for nested elements" (USE_NESTED_CONNECTIONS). */
  readonly useNestedConnections: boolean;
  /** "Offer to create new relation when creating new element from Palette". */
  readonly createRelationWhenAddingNewElement: boolean;
  /** "Offer to create new relation when adding element from Model Tree". */
  readonly createRelationWhenAddingModelTreeElement: boolean;
  /** "Offer to create new relation when moving an element to a new parent element". */
  readonly createRelationWhenMovingElement: boolean;
  /** "Relation types offered when creating new relations" (NEW_RELATIONS_TYPES). */
  readonly newRelationsTypes: readonly RelationshipType[];
  /** "Reverse relation types offered when creating new relations" (NEW_REVERSE_RELATIONS_TYPES). */
  readonly newReverseRelationsTypes: readonly RelationshipType[];
  /** "Relation types to hide when elements are nested" (HIDDEN_RELATIONS_TYPES). */
  readonly hiddenRelationsTypes: readonly RelationshipType[];
}

/**
 * The relationship types in the order of ARM (ConnectionPreferences.RELATION_KEYMAP), in which
 * the settings list them and the dialog offers them.
 */
export const ARM_RELATIONSHIP_ORDER: readonly RelationshipType[] = [
  'CompositionRelationship',
  'AggregationRelationship',
  'AccessRelationship',
  'AssignmentRelationship',
  'RealizationRelationship',
  'ServingRelationship',
  'InfluenceRelationship',
  'SpecializationRelationship',
  'AssociationRelationship',
  'TriggeringRelationship',
  'FlowRelationship',
];

/** Archi's defaults (PreferenceInitializer). */
export const DEFAULT_ARM_SETTINGS: ArmSettings = {
  useNestedConnections: true,
  createRelationWhenAddingNewElement: true,
  createRelationWhenAddingModelTreeElement: true,
  createRelationWhenMovingElement: true,
  newRelationsTypes: [
    'CompositionRelationship',
    'AggregationRelationship',
    'AccessRelationship',
    'AssignmentRelationship',
    'RealizationRelationship',
    'SpecializationRelationship',
  ],
  newReverseRelationsTypes: [],
  hiddenRelationsTypes: ARM_RELATIONSHIP_ORDER,
};

/** The types of a setting in ARM's order, each once (getRelationsClasses). */
export function inArmOrder(types: Iterable<RelationshipType>): RelationshipType[] {
  const chosen = new Set(types);
  return ARM_RELATIONSHIP_ORDER.filter((type) => chosen.has(type));
}

/** When a new relationship may be offered: the settings' offers, each under the main switch. */
export type ArmOffer = 'newElement' | 'modelTreeElement' | 'movedElement';

/** Whether ARM offers a new relationship in that case (ConnectionPreferences.createRelationWhen*). */
export function offersNewRelationship(settings: ArmSettings, offer: ArmOffer): boolean {
  if (!settings.useNestedConnections) {
    return false;
  }
  switch (offer) {
    case 'newElement':
      return settings.createRelationWhenAddingNewElement;
    case 'modelTreeElement':
      return settings.createRelationWhenAddingModelTreeElement;
    case 'movedElement':
      return settings.createRelationWhenMovingElement;
  }
}

/**
 * Whether a nesting stands for a relationship of the type, so that its connection between a
 * parent and its child is hidden (DiagramModelUtils `isNestedConnectionTypeRelationship`).
 */
export function isNestedConnectionTypeRelationship(
  settings: ArmSettings,
  type: RelationshipType,
): boolean {
  return settings.hiddenRelationsTypes.includes(type);
}

/**
 * Whether a connection between a parent and its direct child is hidden
 * (DiagramModelUtils `shouldBeHiddenConnection`, for the nested pair): a plain connection always,
 * a relationship's when its type is hidden; nothing without the main switch.
 */
export function hidesNestedConnection(
  settings: ArmSettings,
  relationshipType: string | undefined,
): boolean {
  if (!settings.useNestedConnections) {
    return false;
  }
  return (
    relationshipType === undefined ||
    !isRelationshipType(relationshipType) ||
    isNestedConnectionTypeRelationship(settings, relationshipType)
  );
}

/**
 * Whether ARM may offer a new relationship between a parent element and a child element
 * (`canAddNewRelationship`): not when the model has one of an offered type already (from the
 * parent to the child, a specialization from the child to the parent, or a reverse type from the
 * child to the parent), and only when an offered type is valid.
 */
export function canAddNewRelationship(
  graph: RelationshipGraph,
  parent: ConceptRef,
  child: ConceptRef,
  settings: ArmSettings,
  matrix: RelationshipsMatrix = relationshipsMatrix,
): boolean {
  const offered = new Set(settings.newRelationsTypes);
  const reverse = new Set(settings.newReverseRelationsTypes);
  for (const relationship of graph.outgoing(parent.id)) {
    if (relationship.target.id === child.id && offered.has(relationship.type)) {
      return false;
    }
  }
  for (const relationship of graph.incoming(parent.id)) {
    if (relationship.source.id !== child.id) {
      continue;
    }
    // A specialization is offered from the child to the parent.
    if (relationship.type === 'SpecializationRelationship' && offered.has(relationship.type)) {
      return false;
    }
    if (reverse.has(relationship.type)) {
      return false;
    }
  }
  return (
    inArmOrder(offered).some((type) => isValidRelationship(graph, parent, child, type, matrix)) ||
    inArmOrder(reverse).some((type) => isValidRelationship(graph, child, parent, type, matrix))
  );
}

/**
 * A relationship that the ARM dialog offers: its type, its source and target (a specialization of
 * the offered types goes from the child to the parent), and whether it is a reverse type.
 */
export interface NestedRelationshipOption {
  readonly type: RelationshipType;
  readonly source: ConceptRef;
  readonly target: ConceptRef;
  readonly reverse: boolean;
}

/**
 * The relationships that the ARM dialog offers between a parent and a child
 * (NewNestedRelationDialog `createValidRelationships`): the offered types valid from the parent to
 * the child, then the reverse types valid from the child to the parent, each allowed by the view.
 */
export function nestedRelationshipOptions(
  graph: RelationshipGraph,
  parent: ConceptRef,
  child: ConceptRef,
  settings: ArmSettings,
  allowed: AllowedInView = () => true,
  matrix: RelationshipsMatrix = relationshipsMatrix,
): NestedRelationshipOption[] {
  const options: NestedRelationshipOption[] = [];
  for (const type of inArmOrder(settings.newRelationsTypes)) {
    if (allowed(type) && isValidRelationship(graph, parent, child, type, matrix)) {
      // NestedConnectionInfo inverts a specialization: the child specializes the parent.
      options.push(
        type === 'SpecializationRelationship'
          ? { type, source: child, target: parent, reverse: false }
          : { type, source: parent, target: child, reverse: false },
      );
    }
  }
  for (const type of inArmOrder(settings.newReverseRelationsTypes)) {
    if (allowed(type) && isValidRelationship(graph, child, parent, type, matrix)) {
      options.push(
        type === 'SpecializationRelationship'
          ? { type, source: parent, target: child, reverse: true }
          : { type, source: child, target: parent, reverse: true },
      );
    }
  }
  return options;
}

/** A connection of a view, as ARM looks at it. */
export interface ViewConnection {
  readonly sourceId: string;
  readonly targetId: string;
  readonly relationshipId?: string;
}

/**
 * Whether the view has a connection of the relationship from one component to the other
 * (DiagramModelUtils `hasDiagramModelArchimateConnection`): the direction counts.
 */
export function hasRelationshipConnection(
  connections: readonly ViewConnection[],
  sourceId: string,
  targetId: string,
  relationshipId: string,
): boolean {
  return connections.some(
    (connection) =>
      connection.relationshipId === relationshipId &&
      connection.sourceId === sourceId &&
      connection.targetId === targetId,
  );
}

/** An object of a view that shows a concept. */
export interface ConceptObject {
  readonly objectId: string;
  readonly concept: ConceptRef;
}

/** A connection that ARM adds for an existing relationship. */
export interface MissingConnection {
  readonly relationship: RelationshipRef;
  readonly sourceId: string;
  readonly targetId: string;
}

/**
 * The connections that ARM adds when children are nested in a parent
 * (`createNewConnectionCommands`):
 * - for each child, the relationships of a hidden type from the parent to it, unless one of them
 *   has a connection from the parent to the child already; and the same from the child to the
 *   parent;
 * - for each relationship between the parent and a relationship whose connection is attached to a
 *   child of the parent, a connection between the parent and that connection, in the
 *   relationship's direction, unless the view has it.
 *
 * `children` are the nested objects; `parentChildren` are all the objects directly in the
 * parent, after the nesting; `connections` are the view's connections, with their IDs.
 */
export function missingNestedConnections(
  graph: RelationshipGraph,
  parent: ConceptObject,
  children: readonly ConceptObject[],
  parentChildren: readonly string[],
  connections: readonly (ViewConnection & { readonly id: string })[],
  settings: ArmSettings,
): MissingConnection[] {
  const missing: MissingConnection[] = [];
  const nestedType = (relationship: RelationshipRef) =>
    isNestedConnectionTypeRelationship(settings, relationship.type);
  for (const child of children) {
    const down = [...graph.outgoing(parent.concept.id)].filter(
      (relationship) => relationship.target.id === child.concept.id && nestedType(relationship),
    );
    if (
      !down.some((relationship) =>
        hasRelationshipConnection(connections, parent.objectId, child.objectId, relationship.id),
      )
    ) {
      for (const relationship of down) {
        missing.push({ relationship, sourceId: parent.objectId, targetId: child.objectId });
      }
    }
    const up = [...graph.incoming(parent.concept.id)].filter(
      (relationship) => relationship.source.id === child.concept.id && nestedType(relationship),
    );
    if (
      !up.some((relationship) =>
        hasRelationshipConnection(connections, child.objectId, parent.objectId, relationship.id),
      )
    ) {
      for (const relationship of up) {
        missing.push({ relationship, sourceId: child.objectId, targetId: parent.objectId });
      }
    }
  }
  // The connection of a relationship attached to a child of the parent (`findConnection`: the
  // first one found among the children's connections).
  const inParent = new Set(parentChildren);
  const connectionOf = (relationshipId: string) =>
    connections.find(
      (connection) =>
        connection.relationshipId === relationshipId &&
        (inParent.has(connection.sourceId) || inParent.has(connection.targetId)),
    );
  for (const relationship of graph.outgoing(parent.concept.id)) {
    if (!isRelationshipType(relationship.target.type)) {
      continue;
    }
    const connection = connectionOf(relationship.target.id);
    if (
      connection !== undefined &&
      !hasRelationshipConnection(connections, parent.objectId, connection.id, relationship.id)
    ) {
      missing.push({ relationship, sourceId: parent.objectId, targetId: connection.id });
    }
  }
  for (const relationship of graph.incoming(parent.concept.id)) {
    if (!isRelationshipType(relationship.source.type)) {
      continue;
    }
    const connection = connectionOf(relationship.source.id);
    if (
      connection !== undefined &&
      !hasRelationshipConnection(connections, connection.id, parent.objectId, relationship.id)
    ) {
      missing.push({ relationship, sourceId: connection.id, targetId: parent.objectId });
    }
  }
  return missing;
}

/**
 * The features of a model that hold its ARM settings (WebArchi: the settings are the model's,
 * archi-analysis §4.4). A setting at Archi's default is not stored. An `.archimate` file keeps the
 * features, and Archi ignores them.
 */
export const ARM_FEATURES = {
  useNestedConnections: 'arm.useNestedConnections',
  createRelationWhenAddingNewElement: 'arm.createRelationWhenAddingNewElement',
  createRelationWhenAddingModelTreeElement: 'arm.createRelationWhenAddingModelTreeElement',
  createRelationWhenMovingElement: 'arm.createRelationWhenMovingElement',
  newRelationsTypes: 'arm.newRelationsTypes',
  newReverseRelationsTypes: 'arm.newReverseRelationsTypes',
  hiddenRelationsTypes: 'arm.hiddenRelationsTypes',
} as const satisfies Record<keyof ArmSettings, string>;

type FlagSetting = {
  [Key in keyof ArmSettings]: ArmSettings[Key] extends boolean ? Key : never;
}[keyof ArmSettings];
type TypesSetting = Exclude<keyof ArmSettings, FlagSetting>;

const FLAG_SETTINGS: readonly FlagSetting[] = [
  'useNestedConnections',
  'createRelationWhenAddingNewElement',
  'createRelationWhenAddingModelTreeElement',
  'createRelationWhenMovingElement',
];
const TYPES_SETTINGS: readonly TypesSetting[] = [
  'newRelationsTypes',
  'newReverseRelationsTypes',
  'hiddenRelationsTypes',
];

/**
 * The ARM settings that a model's features hold, Archi's defaults for those it does not: a flag
 * is `true` or `false`, a list of types the class names in ARM's order, separated by commas. A
 * value that is not one of these, or a name that is not a relationship type, gives the default.
 */
export function armSettingsOf(
  features: readonly { readonly name: string; readonly value: string }[],
): ArmSettings {
  const valueOf = (name: string) => features.find((feature) => feature.name === name)?.value;
  const settings: Record<string, unknown> = { ...DEFAULT_ARM_SETTINGS };
  for (const key of FLAG_SETTINGS) {
    const value = valueOf(ARM_FEATURES[key]);
    if (value === 'true' || value === 'false') {
      settings[key] = value === 'true';
    }
  }
  for (const key of TYPES_SETTINGS) {
    const value = valueOf(ARM_FEATURES[key]);
    if (value === undefined) {
      continue;
    }
    const names = value === '' ? [] : value.split(',');
    if (names.every((name) => ARM_RELATIONSHIP_ORDER.includes(name as RelationshipType))) {
      settings[key] = inArmOrder(names as RelationshipType[]);
    }
  }
  return settings as unknown as ArmSettings;
}

/**
 * The features of a model with its ARM settings: the settings at Archi's default leave the model,
 * the others replace their feature or are added at the end, once each; the other features stay as
 * they are.
 */
export function withArmSettings<Feature extends { readonly name: string; readonly value: string }>(
  features: readonly Feature[],
  settings: ArmSettings,
  create: (name: string, value: string) => Feature,
): Feature[] {
  const values = new Map<string, string | undefined>();
  for (const key of FLAG_SETTINGS) {
    values.set(
      ARM_FEATURES[key],
      settings[key] === DEFAULT_ARM_SETTINGS[key] ? undefined : String(settings[key]),
    );
  }
  for (const key of TYPES_SETTINGS) {
    const types = inArmOrder(settings[key]);
    const same =
      types.length === DEFAULT_ARM_SETTINGS[key].length &&
      inArmOrder(DEFAULT_ARM_SETTINGS[key]).every((type, index) => types[index] === type);
    values.set(ARM_FEATURES[key], same ? undefined : types.join(','));
  }
  const names = new Set<string>(Object.values(ARM_FEATURES));
  const result: Feature[] = [];
  for (const feature of features) {
    if (!names.has(feature.name)) {
      result.push(feature);
      continue;
    }
    // A second feature of the same setting leaves.
    if (!values.has(feature.name)) {
      continue;
    }
    const value = values.get(feature.name);
    if (value !== undefined) {
      result.push(create(feature.name, value));
    }
    values.delete(feature.name);
  }
  for (const [name, value] of values) {
    if (value !== undefined) {
      result.push(create(name, value));
    }
  }
  return result;
}
