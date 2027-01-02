// The contract of the operations route (ADR-0014): one route for every edit of a model, with a
// closed union of operation types, each with its own schema. The TypeBox schemas are the single
// source for validation, OpenAPI, and the TypeScript types.

import { MAX_ARCHIVE_ENTRIES } from '@webarchi/archimate-io';
import { Type, type Static } from 'typebox';
import { Compile } from 'typebox/compile';

import { ErrorResponse } from '../errors.ts';
import { Violation } from './contract.ts';
import {
  READ_BUDGET_MS,
  READ_LIMITS_TRIPLES,
  READ_MAX_BUDGET_MS,
  READ_MAX_MEMORY_MB,
  READ_MAX_WAIT_MS,
  READ_MEMORY_MB,
  READ_MEMORY_TRIPLES,
  READ_QUEUE_LENGTH,
  READ_WAIT_MS,
} from './reading-limits.ts';
import {
  LAYOUT_BUDGET_MS,
  LAYOUT_MEMORY_MB,
  LAYOUT_QUEUE_LENGTH,
  LAYOUT_WAIT_MS,
} from './layout.ts';
import {
  AppearanceDefaults,
  ArchiId,
  ArmSettings,
  KeyValue,
  LastChange,
  Version,
} from './read-contract.ts';
import { MAX_RESTORE_PROOF_LENGTH } from './restore-proof.ts';

/**
 * The kinds of object that an operation addresses by their Archi ID: a folder, a concept, a view,
 * or a diagram component (an object or a connection of a view). A component has a version of its
 * own (ADR-0014), which the view read model answers with the view.
 */
export const ObjectKind = Type.Union([
  Type.Literal('folder'),
  Type.Literal('concept'),
  Type.Literal('view'),
  Type.Literal('component'),
]);
export type ObjectKind = Static<typeof ObjectKind>;

export const ObjectTarget = Type.Object(
  { kind: ObjectKind, id: ArchiId },
  { description: 'A folder, concept, view, or diagram component, by its Archi ID.' },
);
export type ObjectTarget = Static<typeof ObjectTarget>;

export const ConceptTarget = Type.Object(
  { kind: Type.Literal('concept'), id: ArchiId },
  { description: 'A concept, by its Archi ID.' },
);
export type ConceptTarget = Static<typeof ConceptTarget>;

export const ModelTarget = Type.Object(
  { kind: Type.Literal('model') },
  { description: 'The model itself.' },
);
export type ModelTarget = Static<typeof ModelTarget>;

export const Target = Type.Union([ModelTarget, ObjectTarget], {
  description: 'The object that an operation changes.',
});
export type Target = Static<typeof Target>;

export const ProfileTarget = Type.Object(
  { kind: Type.Literal('profile'), id: ArchiId },
  { description: 'A specialization (profile) of the model, by its Archi ID.' },
);
export type ProfileTarget = Static<typeof ProfileTarget>;

/** Every object whose version an operation answers or expects. */
export const VersionedTarget = Type.Union([ModelTarget, ObjectTarget, ProfileTarget], {
  description: 'An object with a version: the model, an object of it, or a specialization.',
});
export type VersionedTarget = Static<typeof VersionedTarget>;

/**
 * The most items of a request's array whose size follows a selection or the model: the objects
 * that an operation names, the objects that an inverse puts back, the properties of an object. It
 * is more than a model holds of anything within the default capacity budget of a dataset
 * (ADR-0010, 200,000 triples: an element takes five triples, a property six, a diagram object
 * nine), so that no edit of a stored model, and no inverse of one, is refused for it; an inverse
 * carries what the model held, not what the client selected, and an edit whose inverse did not
 * fit would be refused (ADR-0014). That holds up to a budget of about 500,000 triples: an
 * installation that raises the budget beyond it can hold a model with more items of one kind
 * than this, and an edit whose inverse would carry more is refused as `RequestTooLarge` (issue
 * #359).
 *
 * Every array that the contract describes has a `maxItems`, and every record a `maxProperties`,
 * this one or a smaller one of its own (issues #294 and #359; `request-limits.test.ts`). The
 * objects of the model that an operation carries (`ModelObjectJson`) are open objects: the items
 * of the arrays inside them, at any depth, count together against this limit, which the editor
 * checks before it reads (`operation-size.ts`, issue #359). The app-api reads the objects of an
 * operation a few at a time (`CALLS_AT_ONCE`), however many it names.
 */
export const MAX_OPERATION_ITEMS = 100_000;

const Expected = Type.String({
  description:
    'The version of the target as the client read it. When the stored object has another ' +
    'version, the operation answers 409 ConflictingChange and changes nothing.',
});

export const RenameOperation = Type.Object(
  {
    type: Type.Literal('rename'),
    target: Target,
    name: Type.String({
      description: 'The new name; empty is allowed, as in Archi. Line breaks are kept.',
    }),
    expected: Expected,
  },
  {
    description:
      'Renames a concept, a view, a user folder, the model (Archi: RenameCommandHandler), or a ' +
      'diagram component with a name of its own: a group, a note, or a plain connection (Archi: ' +
      'PartDirectEditTitlePolicy). The top-level folders keep their names (400 FixedFolder). A ' +
      'component that shows a concept or a view takes its name from it (400 NotApplicable).',
  },
);

export const SetDocumentationOperation = Type.Object(
  {
    type: Type.Literal('setDocumentation'),
    target: ObjectTarget,
    documentation: Type.String({ description: 'The new documentation; empty removes it.' }),
    expected: Expected,
  },
  {
    description:
      "Changes the documentation of a concept, a view, a folder (Archi's Main tab: Change " +
      'Documentation), or a diagram component that has documentation of its own: a group, an ' +
      'image, or a plain connection (400 NotApplicable for the others). The model has a purpose ' +
      'instead.',
  },
);

export const SetContentOperation = Type.Object(
  {
    type: Type.Literal('setContent'),
    target: ObjectTarget,
    content: Type.String({ description: 'The new text; empty removes it. Line breaks are kept.' }),
    expected: Expected,
  },
  {
    description:
      "Changes the text of a note (Archi's Main tab of a note, and the direct edit of a note in a " +
      'view: TextContent.content). Only a note has text (400 NotApplicable for the others).',
  },
);

export const SetPurposeOperation = Type.Object(
  {
    type: Type.Literal('setPurpose'),
    purpose: Type.String({ description: 'The new purpose; empty removes it.' }),
    expected: Expected,
  },
  { description: "Changes the purpose of the model (Archi's model properties)." },
);

const PropertyIndex = Type.Integer({
  minimum: 0,
  description: 'The place of a property in the list of its object, from 0.',
});

const PropertyKey = Type.String({ description: 'The key; keys may repeat within one list.' });

export const AddPropertyOperation = Type.Object(
  {
    type: Type.Literal('addProperty'),
    target: Target,
    index: Type.Optional(
      Type.Integer({
        minimum: 0,
        description: 'Where the property goes in the list; at its end without it.',
      }),
    ),
    key: PropertyKey,
    value: Type.String(),
    expected: Expected,
  },
  {
    description:
      'Adds a property to a concept, folder, view, the model, or a diagram component with ' +
      'properties of its own (a group, a note, an image, or a plain connection; a component that ' +
      'shows a concept has the properties of the concept: 400 NotApplicable), at an index or at ' +
      'the end (Archi: NewPropertyCommand of UserPropertiesSection). The other property ' +
      'operations address the same objects.',
  },
);

export const SetPropertyOperation = Type.Object(
  {
    type: Type.Literal('setProperty'),
    target: Target,
    index: PropertyIndex,
    key: Type.Optional(PropertyKey),
    value: Type.Optional(Type.String()),
    expected: Expected,
  },
  {
    description:
      'Changes the key, the value, or both of a property (Archi: Set Property Name, Set ' +
      'Property Value).',
  },
);

export const RemovePropertyOperation = Type.Object(
  {
    type: Type.Literal('removeProperty'),
    target: Target,
    index: PropertyIndex,
    expected: Expected,
  },
  { description: 'Removes a property (Archi: RemovePropertyCommand).' },
);

export const MovePropertyOperation = Type.Object(
  {
    type: Type.Literal('moveProperty'),
    target: Target,
    from: PropertyIndex,
    to: PropertyIndex,
    expected: Expected,
  },
  { description: 'Moves a property to another place in its list (Archi: MovePropertyCommand).' },
);

export const SortPropertiesOperation = Type.Object(
  { type: Type.Literal('sortProperties'), target: Target, expected: Expected },
  {
    description:
      'Sorts the properties by key (Archi: SortPropertiesCommand). A list in order changes nothing.',
  },
);

export const SetPropertiesOperation = Type.Object(
  {
    type: Type.Literal('setProperties'),
    target: Target,
    properties: Type.Array(KeyValue, { maxItems: MAX_OPERATION_ITEMS }),
    expected: Expected,
  },
  { description: 'Replaces the properties of an object, as the inverse of a sort does.' },
);

export const MoveOperation = Type.Object(
  {
    type: Type.Literal('move'),
    moves: Type.Array(
      Type.Object({
        target: ObjectTarget,
        expected: Expected,
        folder: ArchiId,
        position: Type.Optional(
          Type.Integer({
            minimum: 0,
            description:
              'Its place in the folder, as the inverse of a move gives it; at the end without ' +
              'it, or when another object has that place.',
          }),
        ),
      }),
      {
        minItems: 1,
        maxItems: MAX_OPERATION_ITEMS,
        description: 'The objects to move, in the order of the selection.',
      },
    ),
  },
  {
    description:
      'Moves concepts, views, and user folders to the end of a folder, in the order of the ' +
      'selection (Archi: MoveObjectCommand, MoveFolderCommand). The folder lies within the same ' +
      'top-level folder (400 WrongFolder), and is never a moved folder or below one (400 ' +
      'IntoOwnSubtree); top-level folders stay (400 FixedFolder). An object that is in the folder ' +
      'already stays where it is (TreeModelViewerDragDropHandler). A diagram component moves ' +
      'within its view by a view operation, not by this one (400 NotApplicable).',
  },
);

export const DeleteOperation = Type.Object(
  {
    type: Type.Literal('delete'),
    targets: Type.Array(Type.Object({ target: ObjectTarget, expected: Expected }), {
      minItems: 1,
      maxItems: MAX_OPERATION_ITEMS,
      description: 'The concepts, views, and user folders to delete, with their versions as read.',
    }),
  },
  {
    description:
      'Deletes concepts, views, and user folders from the model, as Archi deletes from its model ' +
      'tree (DeleteCommandHandler): with everything a folder contains, every relationship ' +
      'attached to a deleted concept (also to a deleted relationship), every diagram component ' +
      'that shows a deleted concept in any view with what is nested in or attached to it, and ' +
      'every view reference to a deleted view. Top-level folders stay. A diagram component is ' +
      "deleted from its view only, as Archi's Delete from View does (DiagramCommandFactory): with " +
      'the objects nested in it and the connections attached to it, and to those. Delete from ' +
      'View (keep children) is a compound of reparentComponents of the children and this ' +
      'delete. A dry run reports the impact without deleting.',
  },
);

export const ContainerRef = Type.Object(
  {
    kind: Type.Union([Type.Literal('folder'), Type.Literal('view'), Type.Literal('component')]),
    id: ArchiId,
  },
  { description: 'The folder, view, or diagram component that holds a restored object.' },
);
export type ContainerRef = Static<typeof ContainerRef>;

/** An object of the model with what it contains, as the read models give it. */
export const ModelObjectJson = Type.Unsafe<Record<string, unknown>>({
  type: 'object',
  required: ['eClass'],
  properties: { eClass: { type: 'string' } },
  additionalProperties: true,
  description:
    'An object of the model with what it contains, as the in-memory model of @webarchi/core ' +
    'holds it: eClass, the features of its class, and the objects it contains. References are ' +
    'Archi IDs. The items of the lists inside the objects that one operation carries, at any ' +
    'depth, count together: at most 100,000 (400 InvalidObject beyond).',
});

export const RestoredObject = Type.Object({
  container: ContainerRef,
  position: Type.Optional(
    Type.Integer({
      minimum: 0,
      description:
        'Its place in the list of its container; when another object has taken it, it goes to ' +
        'the end.',
    }),
  ),
  object: ModelObjectJson,
});
export type RestoredObject = Static<typeof RestoredObject>;

const StoredPositions = Type.Record(ArchiId, Type.Integer({ minimum: 0 }), {
  maxProperties: MAX_OPERATION_ITEMS,
  description:
    'The stored place of every object within a restored object, by its Archi ID, as the delete ' +
    'gives it: a list keeps the gaps that deletes and moves leave. Without it, the objects within ' +
    'take the places of their order.',
});

export const RestoreOperation = Type.Object(
  {
    type: Type.Literal('restore'),
    targets: Type.Array(ObjectTarget, {
      minItems: 1,
      maxItems: MAX_OPERATION_ITEMS,
      description:
        'What the delete deleted on purpose: the inverse of the restore deletes it again, so ' +
        'there is at least one, as a delete has.',
    }),
    objects: Type.Array(RestoredObject, { minItems: 1, maxItems: MAX_OPERATION_ITEMS }),
    targetPositions: Type.Record(Type.String(), Type.Integer({ minimum: 0 }), {
      maxProperties: MAX_OPERATION_ITEMS,
      description:
        'The places of the restored connections among the connections that end at their target, ' +
        'by Archi ID.',
    }),
    positions: Type.Optional(StoredPositions),
  },
  {
    description:
      'Restores what a delete deleted, as its inverse: the objects at their containers and ' +
      'places, with everything they contain. Answers 409 ObjectExists when an object is stored ' +
      'already, and 409 ConflictingChange when its container or a referenced object is gone. ' +
      'References are checked against the restored objects and the current model.',
  },
);

const NewId = Type.Optional(
  Type.String({
    minLength: 1,
    maxLength: 200,
    description:
      'The Archi ID of the new object, from the client (createArchiId of @webarchi/core), so ' +
      'that a redo creates the same object again. Without it, the app-api makes one. An ID that ' +
      'the model has already answers 409 ObjectExists.',
  }),
);

export const CreateElementOperation = Type.Object(
  {
    type: Type.Literal('createElement'),
    folder: ArchiId,
    elementType: Type.String({
      description: 'The class of the element, such as BusinessActor, Junction, or Grouping.',
    }),
    id: NewId,
    name: Type.Optional(
      Type.String({
        description:
          "The name; without it, the profile's name with a profile, or Archi's default name of " +
          'the class.',
      }),
    ),
    profile: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: 200,
        description:
          'The Archi ID of a profile of the model that specializes exactly the class, which the ' +
          "new element gets as its specialization (Archi's New menu offers the specializations " +
          'of the layer); 400 NotApplicable when it specializes another class.',
      }),
    ),
  },
  {
    description:
      'Creates an element at the end of a folder (Archi: NewElementCommand). The folder is the ' +
      'top-level folder of the layer of the element, or a folder below it ' +
      '(TreeModelViewActionFactory); otherwise the answer is 400 WrongFolder.',
  },
);

export const CreateFolderOperation = Type.Object(
  {
    type: Type.Literal('createFolder'),
    parent: ArchiId,
    id: NewId,
    name: Type.Optional(Type.String({ description: 'The name; "New Folder" without it.' })),
  },
  {
    description:
      'Creates a user folder at the end of the subfolders of a folder (Archi: NewFolderCommand).',
  },
);

export const CreateViewOperation = Type.Object(
  {
    type: Type.Literal('createView'),
    folder: ArchiId,
    viewType: Type.Union([Type.Literal('ArchimateDiagramModel'), Type.Literal('SketchModel')]),
    id: NewId,
    name: Type.Optional(
      Type.String({
        description: 'The name; "New ArchiMate View" or "New Sketch" without it.',
      }),
    ),
    viewpoint: Type.Optional(
      Type.String({
        maxLength: 200,
        description:
          'The viewpoint of a new ArchiMate view, the ID of an installed one, such as layered; ' +
          'none without it, or when it is empty. One that is not installed answers 400 ' +
          'UnknownViewpoint; one for a sketch, 400 NotApplicable.',
      }),
    ),
  },
  {
    description:
      'Creates an empty ArchiMate view or sketch at the end of the Views folder or a folder ' +
      'below it (Archi: NewDiagramCommand, whose new view has no viewpoint); otherwise the ' +
      'answer is 400 WrongFolder.',
  },
);

export const DuplicateOperation = Type.Object(
  {
    type: Type.Literal('duplicate'),
    targets: Type.Array(
      Type.Object({
        target: Type.Object(
          { kind: Type.Union([Type.Literal('concept'), Type.Literal('view')]), id: ArchiId },
          { description: 'An element or a view, by its Archi ID.' },
        ),
        id: NewId,
      }),
      {
        minItems: 1,
        maxItems: MAX_OPERATION_ITEMS,
        description:
          'The elements and views to duplicate, in the order of the selection. The objects within ' +
          "a copied view get IDs derived from the copy's ID and their original's, so that a redo " +
          'with the same ID creates the same copy again.',
      },
    ),
  },
  {
    description:
      "Duplicates elements and views, as Archi's DuplicateCommandHandler does: each copy is " +
      'named with " (copy)" and goes to the end of the folder of its original. An element keeps ' +
      'its documentation, properties, features, and specialization, without relationships. A ' +
      'view is copied with everything it contains, with new IDs and its connections between the ' +
      'copies; its components keep their concepts and view references. Relationships cannot be ' +
      'duplicated (400 NotApplicable).',
  },
);

export const CreateRelationshipOperation = Type.Object(
  {
    type: Type.Literal('createRelationship'),
    relationshipType: Type.String({
      description: 'The class of the relationship, such as ServingRelationship.',
    }),
    source: ArchiId,
    target: ArchiId,
    folder: Type.Optional(ArchiId),
    id: NewId,
    name: Type.Optional(
      Type.String({ description: 'The name; none without it, as Archi gives a new relationship.' }),
    ),
    profile: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: 200,
        description:
          'The Archi ID of a profile of the model that specializes exactly the class, which the ' +
          "new relationship gets as its specialization (the relationship tools of the palette's " +
          'Specializations); 400 NotApplicable when it specializes another class.',
      }),
    ),
  },
  {
    description:
      'Creates a relationship from a source to a target concept of the model, at the end of the ' +
      'Relations folder or of the given folder below it (ArchimateModel.getDefaultFolderForObject). ' +
      'The installed relationship rules decide (ArchimateModelUtils.isValidRelationship): the ' +
      'relationships matrix; at a junction, the concepts on its other side and one type of ' +
      'relationship; and never between a relationship and a concept it connects already ' +
      '(hasDirectRelationship). Otherwise the answer is 400 InvalidRelationship. Several ' +
      'relationships of one type between the same concepts are allowed.',
  },
);

export const SetAccessTypeOperation = Type.Object(
  {
    type: Type.Literal('setAccessType'),
    target: ConceptTarget,
    accessType: Type.Union(
      [
        Type.Literal('write'),
        Type.Literal('read'),
        Type.Literal('access'),
        Type.Literal('readWrite'),
      ],
      { description: "As the read model gives it: access is Archi's unspecified access." },
    ),
    expected: Expected,
  },
  {
    description:
      'Changes the access type of an access relationship (Archi: AccessRelationshipSection). ' +
      'Write, the default, is stored as absent.',
  },
);

export const SetDirectedOperation = Type.Object(
  {
    type: Type.Literal('setDirected'),
    target: ConceptTarget,
    directed: Type.Boolean(),
    expected: Expected,
  },
  {
    description:
      'Changes whether an association relationship is directed (Archi: ' +
      'AssociationRelationshipSection). Undirected, the default, is stored as absent.',
  },
);

export const SetStrengthOperation = Type.Object(
  {
    type: Type.Literal('setStrength'),
    target: ConceptTarget,
    strength: Type.String({ description: 'The strength, such as + or ++; empty removes it.' }),
    expected: Expected,
  },
  {
    description:
      'Changes the strength of an influence relationship (Archi: InfluenceRelationshipSection).',
  },
);

export const SetSpecializationOperation = Type.Object(
  {
    type: Type.Literal('setSpecialization'),
    target: ConceptTarget,
    profile: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: 200,
        description: 'The Archi ID of a profile of the model; none without it.',
      }),
    ),
    expected: Expected,
    restore: Type.Optional(
      Type.Boolean({
        description:
          'Gives a concept back the specialization it had, as the inverse does: also a profile ' +
          'that is no specialization, which an imported model may give a concept. The profile ' +
          'is still one of the class of the concept.',
      }),
    ),
  },
  {
    description:
      'Gives a concept a specialization, or none (Archi: SetProfileCommand). The profile is a ' +
      'specialization of exactly the class of the concept (400 NotApplicable otherwise); a concept ' +
      'has at most one. Managing profiles is not part of it. The inverse gives back what the ' +
      'concept had (restore).',
  },
);

export const SetJunctionTypeOperation = Type.Object(
  {
    type: Type.Literal('setJunctionType'),
    target: ConceptTarget,
    junctionType: Type.Union([Type.Literal('and'), Type.Literal('or')]),
    expected: Expected,
  },
  {
    description:
      'Changes the type of a junction (Archi: JunctionTypeSection). And, the default, is stored ' +
      'as absent; the relationships at the junction stay as they are.',
  },
);

export const SetViewpointOperation = Type.Object(
  {
    type: Type.Literal('setViewpoint'),
    target: Type.Object(
      { kind: Type.Literal('view'), id: ArchiId },
      { description: 'An ArchiMate view, by its Archi ID.' },
    ),
    viewpoint: Type.String({
      maxLength: 200,
      description:
        'The ID of an installed viewpoint, such as layered; empty for none, which is stored as ' +
        'absent.',
    }),
    expected: Expected,
    restore: Type.Optional(
      Type.Boolean({
        description:
          'Sets back the viewpoint that was stored, as the inverse does: also one that is not ' +
          'installed, which an imported model may hold.',
      }),
    ),
  },
  {
    description:
      'Changes the viewpoint of an ArchiMate view (Archi: ViewpointSection). A viewpoint that is ' +
      'not installed answers 400 UnknownViewpoint; a sketch or canvas, 400 NotApplicable. The ' +
      'inverse sets the old viewpoint back (restore).',
  },
);

// The view operations (iteration 11): what Archi's diagram commands do to the objects of a view,
// at the granularity of ADR-0008 (a gesture is one operation when it ends).

export const ComponentContainer = Type.Object(
  {
    kind: Type.Union([Type.Literal('view'), Type.Literal('component')]),
    id: ArchiId,
  },
  {
    description:
      'The view, or the diagram object, that holds a diagram object. Notes, view references, ' +
      'images, and junctions hold nothing (400 WrongContainer).',
  },
);
export type ComponentContainer = Static<typeof ComponentContainer>;

export const Bounds = Type.Object(
  {
    x: Type.Integer(),
    y: Type.Integer(),
    width: Type.Integer({ minimum: -1 }),
    height: Type.Integer({ minimum: -1 }),
  },
  {
    description:
      'The bounds of a diagram object, relative to its container, as Archi stores them. A width ' +
      'or height of -1 is the default size of its figure; 0 is refused (400 InvalidObject).',
  },
);
export type Bounds = Static<typeof Bounds>;

const ComponentTarget = Type.Object(
  { kind: Type.Literal('component'), id: ArchiId },
  { description: 'A diagram object, by its Archi ID.' },
);

export const AddComponentsOperation = Type.Object(
  {
    type: Type.Literal('addComponents'),
    components: Type.Array(
      Type.Object({
        container: ComponentContainer,
        position: Type.Optional(
          Type.Integer({
            minimum: 0,
            description:
              'Its place among the children of the container, the z-order; at the end without ' +
              'it, or when another child has that place. A connection is placed among the ' +
              'connections of its source.',
          }),
        ),
        object: ModelObjectJson,
      }),
      {
        minItems: 1,
        maxItems: MAX_OPERATION_ITEMS,
        description:
          'The components to add, each without children or connections of its own: a ' +
          'DiagramModelArchimateObject with its archimateElement, a DiagramModelGroup, a ' +
          'DiagramModelNote, a DiagramModelReference with its referencedModel, or a connection ' +
          '(DiagramModelArchimateConnection with its archimateRelationship, or ' +
          'DiagramModelConnection) with its source and target, whose container is its source.',
      },
    ),
    targetPositions: Type.Optional(
      Type.Record(ArchiId, Type.Integer({ minimum: 0 }), {
        maxProperties: MAX_OPERATION_ITEMS,
        description:
          'The place of an added connection among the connections that end at its target, by ' +
          'Archi ID; at the end without it.',
      }),
    ),
  },
  {
    description:
      'Adds diagram objects and connections to a view (Archi: AddDiagramObjectCommand, ' +
      'AddDiagramModelReferenceCommand, CreateDiagramObjectCommand, and the connections that ' +
      'ArchimateDNDEditPolicy adds): an object for an existing element, a group, a note, a view ' +
      'reference, or a connection for an existing relationship between two components of the ' +
      'same view, each in its container with its bounds. A new element with its object is a ' +
      'compound of createElement and addComponents (CreateDiagramArchimateObjectCommand). The ' +
      'IDs are the client’s (409 ObjectExists); a concept or view that is not in the model is ' +
      '404 ObjectNotFound; a relationship whose ends are not the concepts of the connected ' +
      'components is 400 InvalidRelationship. The inverse deletes the components from the view.',
  },
);

export const SetBoundsOperation = Type.Object(
  {
    type: Type.Literal('setBounds'),
    changes: Type.Array(
      Type.Object({ target: ComponentTarget, expected: Expected, bounds: Bounds }),
      {
        minItems: 1,
        maxItems: MAX_OPERATION_ITEMS,
        description: 'The objects with their new bounds, in any order.',
      },
    ),
    restore: Type.Optional(
      Type.Boolean({
        description:
          'Puts bounds back as they were stored, as the inverse does: without the checks of a ' +
          'width or height of 0 and of a negative place inside a diagram object, since an ' +
          'imported model may hold them.',
      }),
    ),
  },
  {
    description:
      'Moves or resizes diagram objects in one edit (Archi: SetConstraintObjectCommand, ' +
      '"Move/Resize"; also Default Size, the alignment actions, and Match Width, Height, and ' +
      'Size). Inside a diagram object, x and y stay at or above 0, as Archi refuses, and no ' +
      'width or height is 0 (400 InvalidObject). The objects nested in a moved object keep ' +
      'their relative bounds. A connection has no bounds (400 NotApplicable). The inverse sets ' +
      'the bounds back (restore).',
  },
);

export const ReparentComponentsOperation = Type.Object(
  {
    type: Type.Literal('reparentComponents'),
    moves: Type.Array(
      Type.Object({
        target: ComponentTarget,
        expected: Expected,
        container: ComponentContainer,
        bounds: Bounds,
        position: Type.Optional(
          Type.Integer({
            minimum: 0,
            description:
              'Its place among the children of the new container, as the inverse gives it; at ' +
              'the end without it, or when another child has that place.',
          }),
        ),
      }),
      {
        minItems: 1,
        maxItems: MAX_OPERATION_ITEMS,
        description: 'The objects to move, each with its new container and bounds.',
      },
    ),
    restore: Type.Optional(
      Type.Boolean({
        description:
          'Puts objects back where they were stored, as the inverse does: also into the figure ' +
          'of a junction, and with bounds that setBounds refuses, since an imported model may ' +
          'hold them. The container is still one that holds diagram objects.',
      }),
    ),
  },
  {
    description:
      'Moves diagram objects into another container of the same view, the view itself or a ' +
      'diagram object that can hold them, with their bounds relative to it (Archi: the layout ' +
      "policy's AddObjectCommand on a drop into another object). Never into themselves or an " +
      'object nested in them (400 IntoOwnSubtree), never into another view or the figure of a ' +
      'junction (400 WrongContainer). The bounds are checked as setBounds checks them. The ' +
      'connections of the moved objects stay. The inverse moves them back (restore).',
  },
);

export const ReorderComponentsOperation = Type.Object(
  {
    type: Type.Literal('reorderComponents'),
    changes: Type.Array(
      Type.Object({
        target: ComponentTarget,
        expected: Expected,
        position: Type.Integer({ minimum: 0, description: 'Its new place among its siblings.' }),
      }),
      { minItems: 1, maxItems: MAX_OPERATION_ITEMS },
    ),
  },
  {
    description:
      'Changes the place of diagram objects among the children of their container, the z-order ' +
      '(Archi: ObjectPositionAction, Bring to Front, Bring Forward, Send to Back, Send Backward). ' +
      "The client gives the stored places as Archi's actions compute them from the list; two " +
      'children of one container never share a place (400 InvalidIndex). The inverse sets the ' +
      'places back.',
  },
);

// The connection operations of a view (iteration 12).

export const Bendpoint = Type.Object(
  {
    startX: Type.Integer(),
    startY: Type.Integer(),
    endX: Type.Integer(),
    endY: Type.Integer(),
  },
  {
    description:
      'A bendpoint as Archi stores it: its offsets from the reference points of the ' +
      "connection's source and target (the centre of an object, the middle of a connection).",
  },
);

export const SetBendpointsOperation = Type.Object(
  {
    type: Type.Literal('setBendpoints'),
    changes: Type.Array(
      Type.Object({
        target: Type.Object(
          { kind: Type.Literal('component'), id: ArchiId },
          { description: 'A connection of a view, by its Archi ID.' },
        ),
        expected: Expected,
        bendpoints: Type.Array(Bendpoint, {
          maxItems: 1000,
          description: 'All its bendpoints, in their order from the source; none removes them.',
        }),
      }),
      {
        minItems: 1,
        maxItems: MAX_OPERATION_ITEMS,
        description: 'The connections with their new bendpoints, in any order.',
      },
    ),
  },
  {
    description:
      'Sets the bendpoints of connections in one edit (Archi: CreateBendpointCommand "Create ' +
      'Bendpoint", MoveBendpointCommand "Move Bendpoint", DeleteBendpointCommand "Delete ' +
      'Bendpoint", and DeleteBendpointsAction "Delete Bendpoints"). A diagram object has no ' +
      'bendpoints (400 NotApplicable). The inverse sets the bendpoints back.',
  },
);

export const SetConnectionRouterOperation = Type.Object(
  {
    type: Type.Literal('setConnectionRouter'),
    target: Type.Object({ kind: Type.Literal('view'), id: ArchiId }, { description: 'A view.' }),
    connectionRouterType: Type.Union([Type.Literal(0), Type.Literal(1), Type.Literal(2)], {
      description:
        "The router of the view's connections: 0 along their bendpoints (Archi's Manual), 2 " +
        'Manhattan. 1 is the shortest path router that Archi no longer offers and draws as ' +
        'Manual; it is accepted so that an undo can restore a view that has it.',
    }),
    expected: Expected,
  },
  {
    description:
      'Changes the connection router of a view (Archi: ConnectionRouterAction and ' +
      'ConnectionRouterTypeCommand, "Connection Router"). The bendpoints stay stored under ' +
      'Manhattan, which does not draw them. The inverse sets the router back.',
  },
);

// The connection operations of the model (iteration 12): what changes the ends of relationships,
// and with them their connections in every view, and the ARM settings.

const ConnectionComponent = Type.Object(
  { kind: Type.Literal('component'), id: ArchiId },
  { description: 'A connection of a view, by its Archi ID.' },
);
const RelationshipConcept = Type.Object(
  { kind: Type.Literal('concept'), id: ArchiId },
  { description: 'A relationship, by its Archi ID.' },
);

export const ReconnectOperation = Type.Object(
  {
    type: Type.Literal('reconnect'),
    target: ConnectionComponent,
    expected: Expected,
    end: Type.Union([Type.Literal('source'), Type.Literal('target')]),
    component: Type.String({
      minLength: 1,
      maxLength: 200,
      description:
        'The object or connection of the same view that becomes that end, by its Archi ID.',
    }),
  },
  {
    description:
      'Moves an end of a connection to another component of its view (Archi: ' +
      'ReconnectDiagramConnectionCommand, "Change Source Connection" and "Change Target ' +
      'Connection", with the propagation of ArchimateDiagramConnectionPolicy). A plain ' +
      'connection keeps a note, a group, or a view reference at an end (400 InvalidConnection). ' +
      "A relationship's connection moves the relationship's end in the model when the new " +
      'component shows another concept, under the relationship rules (400 ' +
      "InvalidRelationship); then the relationship's other connections in this view move too, " +
      'and in every other view a connection moves to the first object of the new concept, or ' +
      'is deleted with what is attached to it when the view has none. The answer names those ' +
      'other views in affectedViews, which a dry run gives before the change. A connection from ' +
      'an object to itself without bendpoints gets the three of a new circular connection. The ' +
      'inverse puts every end back exactly and restores what was deleted.',
  },
);

export const InvertRelationshipsOperation = Type.Object(
  {
    type: Type.Literal('invertRelationships'),
    targets: Type.Array(Type.Object({ target: RelationshipConcept, expected: Expected }), {
      minItems: 1,
      maxItems: MAX_OPERATION_ITEMS,
      description: 'The relationships to turn round, with their versions as read.',
    }),
  },
  {
    description:
      'Turns relationships round (Archi: InvertConnectionAction and InvertConnectionCommand, ' +
      '"Invert Connection Direction"): source and target swap in the model and in every ' +
      'connection of every view, whose bendpoints go in reverse order with their offsets ' +
      'swapped, so that the line stays where it was. Only a relationship that the rules allow ' +
      'the other way round (400 InvalidRelationship). The inverse sets the ends back exactly.',
  },
);

const Ends = Type.Object({ source: ArchiId, target: ArchiId });

export const SetConnectionEndsOperation = Type.Object(
  {
    type: Type.Literal('setConnectionEnds'),
    relationships: Type.Array(
      Type.Object({
        target: RelationshipConcept,
        expected: Expected,
        ends: Type.Object(Ends.properties, {
          description: 'The concepts at its ends, by Archi ID.',
        }),
      }),
      {
        maxItems: MAX_OPERATION_ITEMS,
        description:
          'The relationships whose ends change. Every connection of a changed relationship ' +
          'is among the connections (400 InvalidRelationship).',
      },
    ),
    connections: Type.Array(
      Type.Object({
        target: ConnectionComponent,
        expected: Expected,
        ends: Type.Object(Ends.properties, {
          description: 'The components at its ends, in its view, by Archi ID.',
        }),
        position: Type.Optional(
          Type.Integer({
            minimum: 0,
            description:
              'Its place among the connections of its source; kept when the source stays, ' +
              'and after the last one without it, or when another connection has it.',
          }),
        ),
        targetPosition: Type.Optional(
          Type.Integer({
            minimum: 0,
            description: 'Its place among the connections that end at its target, as for position.',
          }),
        ),
        bendpoints: Type.Array(Bendpoint, { maxItems: 1000 }),
      }),
      { maxItems: MAX_OPERATION_ITEMS, description: 'The connections with their new ends.' },
    ),
    restore: Type.Optional(
      Type.Boolean({
        description:
          'Puts ends back as they were stored, as every inverse of this operation does: without ' +
          'the relationship rules and the rule of a plain connection, which an imported model ' +
          'may break already. The rest is still asked: the versions, ends that the model has, ' +
          'a relationship that is no end of itself, its connections among the connections and ' +
          'showing its ends, and the view.',
      }),
    ),
  },
  {
    description:
      'Sets the ends of connections and relationships exactly, with the places and bendpoints ' +
      'of the connections: the inverse of reconnect and invertRelationships. The ends of every ' +
      "relationship's connection show the relationship's ends (400 InvalidRelationship); a " +
      'plain connection keeps a note, a group, or a view reference at an end (400 ' +
      'InvalidConnection); a relationship takes new ends only under the relationship rules, ' +
      'and is never an end of itself (400 InvalidRelationship). The inverse sets the ends back ' +
      '(restore).',
  },
);

export const SetArmSettingsOperation = Type.Object(
  {
    type: Type.Literal('setArmSettings'),
    settings: ArmSettings,
    expected: Expected,
  },
  {
    description:
      "Changes the model's ARM settings (Archi: the preference page Connections ▸ ARM), which " +
      'decide the nested connections that every view hides and what a nesting offers. They ' +
      'are stored as features of the model; a setting at its default is not stored. The ' +
      'inverse sets the settings back.',
  },
);

const Colour = Type.Union(
  [Type.String({ pattern: '^#[0-9a-fA-F]{6}$', description: 'A colour as #rrggbb.' }), Type.Null()],
  { description: 'A colour as #rrggbb, stored in lower case; null for the default.' },
);

const Range = (minimum: number, maximum: number, description: string) =>
  Type.Integer({ minimum, maximum, description });

export const LegendOptions = Type.Object(
  {
    elements: Type.Boolean({ description: 'List the element classes of the view.' }),
    relations: Type.Boolean({ description: 'List the relationship classes of the view.' }),
    specializationElements: Type.Boolean({
      description: 'List the specializations of the elements of the view.',
    }),
    specializationRelations: Type.Boolean({
      description: 'List the specializations of the relationships of the view.',
    }),
    rowsPerColumn: Range(1, 100, 'The entries in a column.'),
    widthOffset: Range(-200, 200, 'The width added between columns.'),
    colorScheme: Range(0, 2, 'The colours of the icons: 0 none, 1 Archi’s, 2 the model’s.'),
    sortMethod: Range(0, 1, 'The order of the entries: 0 by name, 1 by category.'),
  },
  {
    additionalProperties: false,
    description:
      "A legend's options (Archi: LegendSection), stored as its feature legend, " +
      'display=15,rows=15,offset=0,color=1,sort=1.',
  },
);

export const Formats = Type.Object(
  {
    fillColor: Type.Optional(Colour),
    gradient: Type.Optional(
      Range(-1, 3, 'The gradient: -1 none, 0 top, 1 left, 2 right, 3 bottom.'),
    ),
    alpha: Type.Optional(Range(0, 255, 'The fill opacity.')),
    borderColor: Type.Optional(Colour),
    lineColor: Type.Optional(Colour),
    deriveElementLineColor: Type.Optional(
      Type.Boolean({ description: "An object's line colour derives from its fill colour." }),
    ),
    lineWidth: Type.Optional(Range(1, 3, 'The line width: 1 normal, 2 medium, 3 heavy.')),
    lineAlpha: Type.Optional(Range(0, 255, 'The line opacity.')),
    lineStyle: Type.Optional(Range(0, 3, "An object's line: 0 solid, 1 dashed, 2 dotted, 3 none.")),
    borderType: Type.Optional(
      Range(
        0,
        2,
        "A group's border, 0 tabbed or 1 rectangle; a note's, 0 dog ear, 1 rectangle, 2 none.",
      ),
    ),
    iconColor: Type.Optional(Colour),
    textAlignment: Type.Optional(
      Type.Union([Type.Literal(1), Type.Literal(2), Type.Literal(4)], {
        description: 'The text alignment: 1 left, 2 centre, 4 right.',
      }),
    ),
    textPosition: Type.Optional(
      Range(
        0,
        2,
        "An object's text position, 0 top, 1 centre, 2 bottom; a connection's label position, 0 " +
          'source, 1 middle, 2 target.',
      ),
    ),
    font: Type.Optional(
      Type.Union([Type.String({ minLength: 1, maxLength: 500 }), Type.Null()], {
        description:
          "The font as SWT's FontData string, such as 1|Arial|11.0|1| (version, name, height, " +
          'style: 1 bold, 2 italic); null for the default view font.',
      }),
    ),
    fontColor: Type.Optional(Colour),
    nameVisible: Type.Optional(Type.Boolean({ description: 'A connection shows its label.' })),
    textRelativePosition: Type.Optional(
      Type.Union(
        [2, 1, 4, 16, 8, 17, 9, 20, 12].map((value) => Type.Literal(value)),
        {
          description:
            "The offset of a connection's label at its middle: 2 centre, 1 north, 4 south, 16 " +
            'east, 8 west, 17 north-east, 9 north-west, 20 south-east, 12 south-west.',
        },
      ),
    ),
    connectionStyle: Type.Optional(
      Range(
        0,
        255,
        "A plain connection's line and arrows: the line 0 solid, 2 dashed, 4 dotted; the target's " +
          "arrow 1 filled, 16 hollow, 64 line; the source's 8, 32, 128; at most one of each.",
      ),
    ),
    hideJunctionArrows: Type.Optional(
      Type.Boolean({ description: 'The connections of a junction hide their arrowheads at it.' }),
    ),
    figure: Type.Optional(Range(0, 1, "An element's figure: 0 the box with an icon, 1 its shape.")),
    iconVisible: Type.Optional(
      Range(0, 2, 'Show Icon: 0 if no image is defined, 1 always, 2 never.'),
    ),
    imageSource: Type.Optional(
      Range(0, 1, "An element's image: 0 from its specialization, 1 its own."),
    ),
    imagePath: Type.Optional(
      Type.Union([Type.String({ minLength: 1, maxLength: 1000 }), Type.Null()], {
        description: 'The path of an image that the model holds; null for none.',
      }),
    ),
    imagePosition: Type.Optional(
      Range(
        0,
        9,
        'The position of the image: 0 to 8 from top left to bottom right, row by row; 9 fill.',
      ),
    ),
    legend: Type.Optional(LegendOptions),
  },
  {
    additionalProperties: false,
    minProperties: 1,
    description:
      "Formats of a diagram component, as Archi's Appearance, Figure, Image, and Legend tabs " +
      'edit them. A value at its default is stored as absent.',
  },
);
export type Formats = Static<typeof Formats>;

export const SetFormatOperation = Type.Object(
  {
    type: Type.Literal('setFormat'),
    target: ComponentTarget,
    formats: Formats,
    expected: Expected,
    restore: Type.Optional(
      Type.Boolean({
        description:
          'Sets back the formats that were stored, as the inverse does: also an image that the ' +
          'model does not hold, which an imported model may name.',
      }),
    ),
  },
  {
    description:
      'Changes formats of a diagram component (Archi: the formatting commands of the property ' +
      'sections, such as FillColorCommand, FontCompoundCommand, or FeatureCommand, and the ' +
      'Format Painter). A format that the component does not have, as Archi’s sections decide ' +
      '(a junction has no font, an image object no fill colour, a legend no text position), is ' +
      '400 NotApplicable; a value that the format does not take is 400 InvalidFormat; an image ' +
      'that the model does not hold is 404 ObjectNotFound. A selection of several components is ' +
      'a compound of these. The inverse sets the old values of the same formats (restore).',
  },
);

export const SetLabelExpressionOperation = Type.Object(
  {
    type: Type.Literal('setLabelExpression'),
    target: Type.Object(
      {
        kind: Type.Union([Type.Literal('component'), Type.Literal('folder')]),
        id: ArchiId,
      },
      { description: 'A diagram component or a folder, by its Archi ID.' },
    ),
    expression: Type.String({
      maxLength: 10000,
      description: 'The label expression, such as ${name} (${type}); empty for none.',
    }),
    expected: Expected,
  },
  {
    description:
      'Changes the label expression of a diagram component or a folder (Archi: ' +
      'LabelRendererSection), stored as its feature labelExpression; empty is stored as absent. ' +
      "A folder's expression gives the labels of its contents in the model tree. A junction, a " +
      'legend, and an image object have none (400 NotApplicable). The inverse sets the old one.',
  },
);

export const SetAppearanceDefaultsOperation = Type.Object(
  {
    type: Type.Literal('setAppearanceDefaults'),
    defaults: AppearanceDefaults,
    expected: Expected,
  },
  {
    description:
      "Changes the model's appearance defaults (Archi: the preference pages Colours and " +
      'Figures), which give new components their figure and colours. They are stored as ' +
      'features of the model; a class that has no default colour or figure, or a colour that ' +
      'is not one, is 400 InvalidFormat. The inverse sets the defaults back.',
  },
);

// Copy and paste (iteration 14): a snapshot that the app-api reads and the web keeps, and one
// operation that pastes it (Archi: CopySnapshot, PasteAction, PasteSpecialAction).

/** The most components that a copy takes at once, nested children and connections included. */
export const MAX_SNAPSHOT_COMPONENTS = 10000;

export const SnapshotRequest = Type.Object({
  components: Type.Array(ArchiId, {
    minItems: 1,
    maxItems: MAX_SNAPSHOT_COMPONENTS,
    description:
      'The selected diagram objects and connections of the view, by Archi ID. An object brings ' +
      'everything nested in it; IDs that the view does not have are left out.',
  }),
});
export type SnapshotRequest = Static<typeof SnapshotRequest>;

const SnapshotItems = (description: string) =>
  Type.Array(ModelObjectJson, { maxItems: MAX_SNAPSHOT_COMPONENTS, description });

export const CopySnapshot = Type.Object(
  {
    model: Type.String({
      minLength: 1,
      maxLength: 200,
      description:
        'The ID of the model copied from. A paste into another model reads the images of the ' +
        'snapshot from it, for a caller who may copy from it.',
    }),
    viewClass: Type.String({
      description:
        'The class of the view copied from; a paste goes into a view of the same class only.',
    }),
    objects: SnapshotItems(
      'The top-level objects in the order of the view, each with all its nested children and ' +
        'its absolute place; the objects hold no connections.',
    ),
    connections: SnapshotItems(
      'Every connection between the copied objects, selected or not, also to a copied ' +
        'connection, with the IDs of its ends; it holds no connections.',
    ),
    concepts: SnapshotItems(
      'The concepts that the copied components show, in full, as they were at the time of the copy.',
    ),
    profiles: SnapshotItems(
      'The specializations of those concepts, for a paste into another model.',
    ),
  },
  {
    description:
      "A copy of diagram components, as Archi's CopySnapshot keeps it: frozen at the time of the " +
      'copy, so that editing or deleting the originals does not change what a paste makes.',
  },
);
export type CopySnapshot = Static<typeof CopySnapshot>;

export const PasteOperation = Type.Object(
  {
    type: Type.Literal('paste'),
    view: ArchiId,
    snapshot: CopySnapshot,
    offset: Type.Object(
      { x: Type.Integer(), y: Type.Integer() },
      {
        description:
          'How far the top-level objects move from where they were copied: the point pressed in ' +
          'the view less the top left of the copy, or 10 more for every paste without one ' +
          '(nextPasteOffset of @webarchi/core).',
      },
    ),
    special: Type.Optional(
      Type.Union([Type.Literal('reference'), Type.Literal('duplicate')], {
        description:
          "Paste Special with one of the two values of Archi's preference: always a reference to " +
          'the copied concepts (within the model), or always a duplicate of them.',
      }),
    ),
  },
  {
    description:
      'Pastes a snapshot into a view of the same model or of another (Archi: CopySnapshot ' +
      'getPasteCommand). For the whole paste, the app-api decides between references to the ' +
      'concepts and copies of them: copies into another model, when a concept no longer exists, ' +
      'or when the view already shows one of them; references otherwise. Paste Special decides ' +
      'as asked, but copies a concept that no longer exists. Every component gets a new ID and ' +
      'the top-level objects go into the view itself. Copies get new IDs, " (copy)" for elements ' +
      'within the same model, and the top-level folder of their type; copied relationships ' +
      'connect the copies. Into another model, a specialization is matched by name and concept ' +
      'type or copied, and an image is copied with its bytes when the caller may copy from the ' +
      'model that the snapshot names (the role of the snapshot route on it, by a grant); without ' +
      'that right, or when that model no longer holds the image, the image is left out and the ' +
      'paste answers as it does for a model that is not stored. A view reference to a view outside ' +
      'the target model is left out with its connections. The answer names the pasted top-level ' +
      'objects (pasted). The inverse deletes the components and the copied concepts; ' +
      'specializations and images that a paste into another model added stay. A view of another ' +
      'class, or a snapshot with nothing that the view can take, is 400 NotApplicable.',
  },
);
export type PasteOperation = Static<typeof PasteOperation>;

export const GenerateViewOperation = Type.Object(
  {
    type: Type.Literal('generateView'),
    id: NewId,
    elements: Type.Array(ArchiId, {
      minItems: 1,
      maxItems: 1000,
      description: 'The selected elements, in the order of the selection.',
    }),
    viewpoint: Type.String({
      maxLength: 200,
      description:
        "The view's viewpoint: an installed one that allows every selected element, as the " +
        "dialog of Generate View offers them (GenerateViewDialog), or '' for None.",
    }),
    name: Type.String({
      description: 'The name of the view; Archi proposes "Generated View for" the first element.',
    }),
    allConnections: Type.Boolean({
      description:
        '"Add all available connections": a connection for every relationship between the ' +
        'elements of the view, not only for those of a selected element.',
    }),
  },
  {
    description:
      'Generates a view for elements (Archi: GenerateViewCommand) at the end of the top-level ' +
      'Views folder: the selected elements and the elements related to them in either direction ' +
      'that the viewpoint allows, each once, at the default size of its figure under the ' +
      "model's appearance defaults; a connection for every relationship that touches a selected " +
      'element, or for all of them, and for the relationships to those connections. The view ' +
      "is laid out by ELK's layered algorithm on the grid, so that no two objects overlap (Archi " +
      'places them in columns). An element that is not one is 400 NotApplicable, and so is one ' +
      'that the viewpoint does not allow; a viewpoint that is not installed is 400 ' +
      'UnknownViewpoint. The layouts run one at a time, each in its turn. A view is not ' +
      `generated when its layout does not finish within ${String(LAYOUT_BUDGET_MS / 1000)} s ` +
      `(503 LayoutTimeout), takes more than ${String(LAYOUT_MEMORY_MB)} MiB of memory (503 ` +
      'LayoutOutOfMemory), meets a graph in which so many objects follow one another along the ' +
      'relationships, some thousands, that it runs out of its stack (503 LayoutTooDeep), or has ' +
      'not begun ' +
      `${String(LAYOUT_WAIT_MS / 1000)} s after it was asked for, behind other layouts, or ` +
      `finds ${String(LAYOUT_QUEUE_LENGTH)} layouts waiting already (503 LayoutBusy). The ` +
      'inverse deletes the view.',
  },
);
export type GenerateViewOperation = Static<typeof GenerateViewOperation>;

const ImagePath = Type.String({
  minLength: 8,
  maxLength: 1000,
  pattern: '^images/[^/]',
  description:
    "The path of the image in the archive: images/ and a name, which a new image takes in Archi's " +
    'form (images/_ and 22 characters, with the extension of its file).',
});

export const AddImageOperation = Type.Object(
  {
    type: Type.Literal('addImage'),
    path: ImagePath,
    // No length here: a larger image is 413 ImageTooLarge, within the body limit of the route.
    data: Type.String({ description: 'The bytes of the image file in base64.' }),
    restore: Type.Optional(
      Type.Boolean({
        description:
          'Puts a deleted image back as it was, as the inverse of deleteImage does: under its ' +
          'path, without the check of its format and without taking the path of the same bytes, ' +
          'since an imported model may hold either.',
      }),
    ),
  },
  {
    description:
      "Adds an image to the model, as Archi's archive manager loads an image file " +
      '(ArchiveManager.addImageFromFile, addByteContentEntry): a PNG, JPEG, GIF, BMP, TIFF, or ICO ' +
      'file by its first bytes, or an SVG file by its text, of at most 8 MiB (decision K; 413 ' +
      'ImageTooLarge above it, 400 UnsupportedImage for another file). When the model holds the ' +
      'same bytes, nothing changes and the answer names the path they have (image); otherwise the ' +
      'image takes the path, which no other image of the model may have (409 ObjectExists). A ' +
      'dry run tells the path before an edit that shows the image. The inverse deletes the image.',
  },
);
export type AddImageOperation = Static<typeof AddImageOperation>;

export const DeleteImageOperation = Type.Object(
  {
    type: Type.Literal('deleteImage'),
    path: ImagePath,
  },
  {
    description:
      'Deletes an image that no diagram object or specialization of the model shows (400 ' +
      'ImageInUse otherwise), as the image gallery deletes one; Archi drops such images when it ' +
      'saves a model. The inverse adds it again under its path (restore).',
  },
);
export type DeleteImageOperation = Static<typeof DeleteImageOperation>;

const ProfileName = Type.String({
  maxLength: 10_000,
  description:
    'The name: not blank, and no other specialization of the concept type has it, compared ' +
    'without case (400 InvalidName).',
});

const ProfileConceptType = Type.String({
  maxLength: 200,
  description:
    'The class that it specializes: an element type, Junction included, or a relationship type ' +
    "(400 UnknownType otherwise); '' for none, which only a restore gives, as an imported " +
    'model may hold a specialization without a concept type.',
});

const ProfileImage = Type.String({
  minLength: 1,
  maxLength: 1000,
  description:
    'Its image, an image that the model holds (404 ObjectNotFound otherwise); only the ' +
    'specializations of elements other than Junction have one (400 NotApplicable).',
});

export const CreateProfileOperation = Type.Object(
  {
    type: Type.Literal('createProfile'),
    id: ArchiId,
    name: ProfileName,
    conceptType: ProfileConceptType,
    imagePath: Type.Optional(ProfileImage),
    specialization: Type.Optional(
      Type.Boolean({ description: "Archi's flag of a specialization; true without it." }),
    ),
    features: Type.Optional(
      Type.Array(Type.Object({ name: Type.String(), value: Type.String() }), {
        maxItems: 1000,
        description: 'Its features, as the inverse of a delete gives them back.',
      }),
    ),
    position: Type.Optional(
      Type.Integer({
        minimum: 0,
        description:
          "Its place in the model's list of specializations, as stored, which the inverse of a " +
          'delete gives; at the end without it. A place that another specialization has is 400 ' +
          'InvalidIndex.',
      }),
    ),
    concepts: Type.Optional(
      Type.Array(Type.Object({ id: ArchiId, expected: Expected }), {
        maxItems: MAX_OPERATION_ITEMS,
        description:
          'Concepts that take the specialization, each of its concept type (400 NotApplicable ' +
          'otherwise) and of the version expected, beside the specializations they have: the ' +
          'inverse of a delete gives it back to them.',
      }),
    ),
    restore: Type.Optional(
      Type.Boolean({
        description:
          'Puts a specialization back as it was stored, as an inverse does: without the checks ' +
          'of its name, its concept type, its image (also whether the model holds it), and the ' +
          'classes of its concepts, since an imported model may hold a specialization that a ' +
          'new one could not be, such as one with a blank or a shared name, without a concept ' +
          'type, or with an image that the file does not hold.',
      }),
    ),
  },
  {
    description:
      "Creates a specialization at the end of the model's list, as Archi's Specializations " +
      'Manager adds one (ProfilesManagerDialog, AddListMemberCommand). The ID comes from the ' +
      'client; one that the model has is 409 ObjectExists. The inverse deletes it.',
  },
);
export type CreateProfileOperation = Static<typeof CreateProfileOperation>;

export const SetProfileOperation = Type.Object(
  {
    type: Type.Literal('setProfile'),
    target: ProfileTarget,
    name: Type.Optional(ProfileName),
    conceptType: Type.Optional(ProfileConceptType),
    imagePath: Type.Optional(
      Type.Union([ProfileImage, Type.Null()], { description: 'Its image; null removes it.' }),
    ),
    expected: Expected,
    restore: Type.Optional(
      Type.Boolean({
        description:
          'Puts a specialization back as it was stored, as an inverse does: without the checks ' +
          'of its name, its concept type, its image (also whether the model holds it), and the ' +
          'classes of its concepts, since an imported model may hold a specialization that a ' +
          'new one could not be, such as one with a blank or a shared name, without a concept ' +
          'type, or with an image that the file does not hold.',
      }),
    ),
  },
  {
    description:
      "Changes a specialization's name, concept type, or image, as Archi's Specializations " +
      'Manager does (ProfilesManagerDialog, ChangeProfileCommand): the concept type of a ' +
      'specialization that a concept has does not change (400 ProfileInUse), and a type without ' +
      'images takes the image away (400 NotApplicable while it keeps one). The inverse sets the ' +
      'old values back (restore).',
  },
);
export type SetProfileOperation = Static<typeof SetProfileOperation>;

export const DeleteProfileOperation = Type.Object(
  {
    type: Type.Literal('deleteProfile'),
    target: ProfileTarget,
    expected: Expected,
  },
  {
    description:
      "Deletes a specialization, as Archi's Specializations Manager does (DeleteProfileCommand): " +
      'the concepts that have it lose it first. The inverse creates it again at its place, as ' +
      'it was (restore), and gives it back to them.',
  },
);
export type DeleteProfileOperation = Static<typeof DeleteProfileOperation>;

export const ChangePropertyKeysOperation = Type.Object(
  {
    type: Type.Literal('changePropertyKeys'),
    renames: Type.Array(Type.Object({ key: PropertyKey, newKey: PropertyKey }), {
      maxItems: 10_000,
      description: 'The keys to rename, each with its new name.',
    }),
    deletes: Type.Array(PropertyKey, { maxItems: 10_000, description: 'The keys to delete.' }),
  },
  {
    description:
      "Renames and deletes keys of the model's user properties, as Archi's Properties Manager " +
      'does (UserPropertiesManagerDialog: RenamePropertyKeyCommand, DeletePropertyKeyCommand): ' +
      'each property is decided by the key it had, so a property of a deleted key goes and one ' +
      'of a renamed key takes the new name; two keys can swap, and a key renamed to one that ' +
      "exists merges with it. The model's metadata entries are no user properties. A key " +
      'renamed or deleted twice is 400 NotApplicable. It expects no versions: it changes every ' +
      'property with the keys, as Archi does. The inverse sets the earlier lists back.',
  },
);
export type ChangePropertyKeysOperation = Static<typeof ChangePropertyKeysOperation>;

export const SetPropertyListsOperation = Type.Object(
  {
    type: Type.Literal('setPropertyLists'),
    lists: Type.Array(
      Type.Object({
        target: Target,
        properties: Type.Array(KeyValue, { maxItems: MAX_OPERATION_ITEMS }),
        expected: Expected,
      }),
      { minItems: 1, maxItems: MAX_OPERATION_ITEMS },
    ),
  },
  {
    description:
      'Sets the properties of several objects, each at the version it expects (409 ' +
      'ConflictingChange otherwise, for all of them), as the inverse of a change of keys does. ' +
      'An object without properties of its own is 400 NotApplicable.',
  },
);
export type SetPropertyListsOperation = Static<typeof SetPropertyListsOperation>;

/** An image of an imported or restored model: its path in the archive and its bytes. */
export const ModelImage = Type.Object({
  path: Type.String({ minLength: 1, maxLength: 1000 }),
  data: Type.String({ description: 'The bytes of the image, base64.' }),
});
export type ModelImage = Static<typeof ModelImage>;

export const ImportModelOperation = Type.Object(
  {
    type: Type.Literal('importModel'),
    file: Type.String({
      description:
        'The .archimate file to import (XML or an archive with images), base64. The route ' +
        'POST /api/models/:modelId/import takes it as a file.',
    }),
    update: Type.Boolean({ description: '"Update existing objects and folders".' }),
    updateAll: Type.Boolean({
      description: '"Update model information and top-level folders"; it implies update.',
    }),
  },
  {
    description:
      "Imports another model into this one, as Archi's Import ▸ Another Model Into Selected Model " +
      'does it (ModelImporter): objects matched by ID, specializations by type and name; what the ' +
      "model lacks is added with its ID in the source's folders; with update, existing objects " +
      "take the source's attributes, properties, folders, and specializations, and a view its " +
      'content; with updateAll, also the model and its top-level folders. Connections whose ' +
      "relationship changed ends are reconnected or removed. A result that Archi's model " +
      'checker refuses is refused (400 ModelCheckFailed), where Archi applies it and reports the ' +
      'error, and so is one with a text that an .archimate file cannot hold, which a file in ' +
      'XML 1.1 can give or the model held already (400 InvalidText, naming the object and the ' +
      'field). The file is read in a process of its own, one at a time: an archive declares at ' +
      `most ${String(MAX_ARCHIVE_ENTRIES)} entries (400 InvalidFile, ArchiveTooLarge), a model ` +
      'of the file with more triples than the capacity budget is refused there (413 ' +
      'ModelAboveCapacity), and a file is not imported when its reading does not finish within ' +
      `${String(READ_BUDGET_MS / 1000)} s (503 FileReadTimeout), takes more than ` +
      `${String(READ_MEMORY_MB)} MiB of memory (503 FileReadOutOfMemory), or has not begun ` +
      `${String(READ_WAIT_MS / 1000)} s after it was asked for, behind other readings, or ` +
      `finds ${String(READ_QUEUE_LENGTH)} readings waiting already (503 FileReadBusy); under a ` +
      `capacity budget above ${READ_LIMITS_TRIPLES.toLocaleString('en')} triples the time and ` +
      `the wait, and from ${READ_MEMORY_TRIPLES.toLocaleString('en')} the memory, grow with it, ` +
      `up to ${String(READ_MAX_BUDGET_MS / 1000)} s, ${String(READ_MAX_WAIT_MS / 1000)} s, and ` +
      `${READ_MAX_MEMORY_MB.toLocaleString('en')} MiB. The answer has the status log; the ` +
      'inverse is a replaceModel.',
  },
);

const CsvText = Type.String({ maxLength: 32 * 1024 * 1024 });

export const ImportCsvOperation = Type.Object(
  {
    type: Type.Literal('importCsv'),
    elements: Type.Optional(CsvText),
    relations: Type.Optional(CsvText),
    properties: Type.Optional(CsvText),
  },
  {
    description:
      "Imports Archi's CSV files into this model, as Archi's Import ▸ CSV Data Into Selected " +
      'Model does it (CSVImporter): the texts of the elements, relations, and properties files, ' +
      'any of them; concepts updated by ID or created, properties updated by key or added, and ' +
      'nothing deleted. A file that Archi refuses answers 400 InvalidFile with its message, and ' +
      'a result with a text that an .archimate file cannot hold 400 InvalidText, naming the ' +
      'object and the field. The texts are applied to a copy of this model in a process of its ' +
      'own, with the limits and answers of the reading of an importModel file: a copy with more ' +
      'triples than the capacity budget is refused there (413 ModelAboveCapacity), and texts ' +
      'that are not applied within the time or the memory of a reading, or wait too long or ' +
      'behind too many readings, answer 503 FileReadTimeout, FileReadOutOfMemory, or ' +
      'FileReadBusy. The answer has the status log of the import; the inverse is a replaceModel.',
  },
);

export const ReplaceModelOperation = Type.Object(
  {
    type: Type.Literal('replaceModel'),
    expected: Type.String({
      description:
        'The version of the whole content of the model as the operation that answered this one ' +
        'left it. When the stored content has another version, the operation answers 409 ' +
        'ConflictingChange and changes nothing.',
    }),
    model: ModelObjectJson,
    images: Type.Object(
      {
        add: Type.Array(ModelImage, { maxItems: MAX_OPERATION_ITEMS }),
        remove: Type.Array(Type.String({ minLength: 1, maxLength: 1000 }), {
          maxItems: MAX_OPERATION_ITEMS,
        }),
      },
      { description: 'The images to store again, and those to take away, by path.' },
    ),
    restores: Type.Optional(
      Type.String({
        maxLength: MAX_RESTORE_PROOF_LENGTH,
        description:
          'The proof, given by the app-api in the inverse of an importModel, an importCsv, or a ' +
          'replaceModel, that the content is one that this model held: the version of that ' +
          'content with a signature of the app-api. A client sends it back as it was given.',
      }),
    ),
  },
  {
    description:
      'Sets the whole content of the model to the given model, the stored model of the same ID: ' +
      "the inverse of importModel and of itself. The model passes Archi's model checker (400 " +
      'ModelCheckFailed otherwise), and every text of it is one that an .archimate file can ' +
      'hold (400 InvalidText otherwise, naming the object and the field), as the model that an ' +
      'importModel or an importCsv gives is asked, also a text that the stored model holds. ' +
      'The content is checked, mapped, and compared with the stored model in the process of ' +
      'the reading of an importModel file, with its limits and answers: content that is not ' +
      'checked within the time or the memory of a reading, or waits too long or behind too many ' +
      'readings, answers 503 FileReadTimeout, FileReadOutOfMemory, or FileReadBusy. A content ' +
      'with more triples than the capacity budget is refused (413 ModelAboveCapacity), as the ' +
      'model of an imported file is, unless the operation restores it: its restores is the ' +
      "app-api's proof that the model held that very content, as the inverse of an import or " +
      'of a replaceModel carries it, so that the undo and the redo of an import are written.',
  },
);

/**
 * The most characters of an ID that `changeId` takes (issue #372; ADR-0014, "A new ID for a stored
 * object"): fifty times the 200 of `ArchiId`, as a model imported before the rule of issue #326 can
 * hold a longer ID. It bounds the IRIs that the operation renames and the answer that repeats the
 * ID, before anything is read. It does not bound what is stored: a `restore` or a `replaceModel`
 * still stores an object with a longer ID, as every restore takes any ID (ADR-0007, choice 4); such
 * an object is named by the validation, and the way out is to delete or replace what holds it.
 */
export const MAX_STORED_ARCHI_ID_LENGTH = 10_000;

/**
 * An Archi ID as a stored model may hold it (issue #372): also one that no new object may have
 * (ADR-0007, "Which IDs an object may have"), such as one of more characters than `ArchiId` takes,
 * which a model imported before that rule can hold, up to {@link MAX_STORED_ARCHI_ID_LENGTH}.
 */
const StoredArchiId = Type.String({
  minLength: 1,
  maxLength: MAX_STORED_ARCHI_ID_LENGTH,
  description:
    'An Archi ID as the model stores it, also one that no new object may have, of at most ' +
    `${String(MAX_STORED_ARCHI_ID_LENGTH)} characters.`,
});

export const ChangeIdOperation = Type.Object(
  {
    type: Type.Literal('changeId'),
    target: Type.Union(
      [
        Type.Object({ kind: ObjectKind, id: StoredArchiId }),
        Type.Object({ kind: Type.Literal('profile'), id: StoredArchiId }),
      ],
      { description: 'The object, by the ID that it has: an object of the model, or a profile.' },
    ),
    id: StoredArchiId,
    expected: Expected,
    restore: Type.Optional(
      Type.Boolean({
        description:
          'Gives the object back the ID that it had, as the inverse does: also an ID that no new ' +
          'object may have, from any ID.',
      }),
    ),
  },
  {
    description:
      'Gives a stored object whose ID no new object may have (white space, . or .., more than ' +
      '200 characters; 400 NotApplicable for another) the new ID `id`, which a new object may ' +
      'have (400 InvalidObject, before the model is read) and no object of the model has (409 ' +
      'ObjectExists). Both IDs have at most 10,000 characters. Every ' +
      'reference to the object follows, and so do the objects without an ID that it owns. The ' +
      'validation of a model names such objects with their versions (invalidIds). The answer ' +
      'gives the object under its new ID, and every object that refers to it with the version ' +
      "it had; the inverse is a changeId that restores. WebArchi's own repair: Archi has no " +
      'command that changes an ID.',
  },
);

export const SingleOperation = Type.Union(
  [
    RenameOperation,
    SetDocumentationOperation,
    SetContentOperation,
    SetPurposeOperation,
    DeleteOperation,
    RestoreOperation,
    CreateElementOperation,
    CreateFolderOperation,
    CreateViewOperation,
    CreateRelationshipOperation,
    DuplicateOperation,
    SetAccessTypeOperation,
    SetDirectedOperation,
    SetStrengthOperation,
    SetJunctionTypeOperation,
    SetViewpointOperation,
    SetSpecializationOperation,
    AddPropertyOperation,
    SetPropertyOperation,
    RemovePropertyOperation,
    MovePropertyOperation,
    SortPropertiesOperation,
    SetPropertiesOperation,
    MoveOperation,
    AddComponentsOperation,
    SetBoundsOperation,
    ReparentComponentsOperation,
    ReorderComponentsOperation,
    SetBendpointsOperation,
    SetConnectionRouterOperation,
    ReconnectOperation,
    InvertRelationshipsOperation,
    SetConnectionEndsOperation,
    SetArmSettingsOperation,
    SetFormatOperation,
    SetLabelExpressionOperation,
    SetAppearanceDefaultsOperation,
    PasteOperation,
    GenerateViewOperation,
    AddImageOperation,
    DeleteImageOperation,
    CreateProfileOperation,
    SetProfileOperation,
    DeleteProfileOperation,
    ChangePropertyKeysOperation,
    SetPropertyListsOperation,
    ImportModelOperation,
    ImportCsvOperation,
    ReplaceModelOperation,
    ChangeIdOperation,
  ],
  { description: 'One edit of a model.' },
);

/** How many operations a compound holds. */
const COMPOUND_OPERATIONS = { minItems: 1, maxItems: 1000 } as const;

export const CompoundOperation = Type.Object(
  {
    type: Type.Literal('compound'),
    operations: Type.Array(SingleOperation, {
      ...COMPOUND_OPERATIONS,
      description: 'The operations in their order; each sees the changes of the ones before it.',
    }),
  },
  {
    description:
      "Several operations as one edit, in one transaction, as Archi's CompoundCommand does for a " +
      'selection of several objects. Each operation is checked against the state that the ones ' +
      'before it leave; when one fails, nothing changes. The inverse is a compound of the ' +
      "inverses in reverse order. The model's last change names the compound. A dry run reports " +
      'no delete impact; a delete of several objects is one delete with several targets.',
  },
);

export const Operation = Type.Union([SingleOperation, CompoundOperation], {
  description: 'An edit of a model (ADR-0014).',
});

let operationCheck: { Check(value: unknown): boolean } | undefined;

/**
 * Whether a value is an operation of the contract, as the route's answer takes an inverse: an
 * operation checks its inverse with it before it writes anything, so that no edit is stored without
 * an undo that the client can send back.
 */
export function isOperation(value: unknown): boolean {
  operationCheck ??= Compile(Operation);
  return operationCheck.Check(value);
}

/** A compound without its operations, which `refusedOnlyForListLength` checks one by one. */
const CompoundShell = Type.Object({
  type: Type.Literal('compound'),
  operations: Type.Array(Type.Unknown(), COMPOUND_OPERATIONS),
});

const variantChecks = new Map<
  unknown,
  { Errors(value: unknown): readonly { keyword: string }[] }
>();

/**
 * The errors of a value against the operation that its `type` names, or `undefined` when no
 * operation has that type. The union of every operation reports the errors of every operation;
 * this reports only the named one's.
 */
function operationErrors(value: unknown): readonly { keyword: string }[] | undefined {
  const type = (value as { readonly type?: unknown } | null | undefined)?.type;
  const schema =
    type === 'compound'
      ? CompoundShell
      : SingleOperation.anyOf.find((variant) => variant.properties.type.const === type);
  if (typeof value !== 'object' || schema === undefined) {
    return undefined;
  }
  let check = variantChecks.get(schema);
  if (check === undefined) {
    check = Compile(schema);
    variantChecks.set(schema, check);
  }
  return check.Errors(value);
}

/**
 * Whether a value that the contract refuses is refused only because a list of it is longer than
 * the contract takes for that list, as a stored model's list can be, such as the bendpoints of a
 * connection that a model file brought (issue #359): every error of the operation, and of each
 * operation of a compound, is a `maxItems` error. A value refused for anything else, at any place
 * of any list, is not. No union inside an operation holds a list with a `maxItems`
 * (`request-limits.test.ts`), so every `maxItems` error is one of the value's own lists.
 */
export function refusedOnlyForListLength(value: unknown): boolean {
  const errors = operationErrors(value);
  if (errors === undefined) {
    return false;
  }
  const all = [...errors];
  if ((value as { readonly type: unknown }).type === 'compound') {
    const { operations } = value as { readonly operations?: unknown };
    for (const operation of Array.isArray(operations) ? (operations as unknown[]) : []) {
      // A compound holds no compound: the contract refuses it for more than its length.
      const inner = operationErrors(operation);
      if (inner === undefined || (operation as { readonly type: unknown }).type === 'compound') {
        return false;
      }
      all.push(...inner);
    }
  }
  return all.length > 0 && all.every((error) => error.keyword === 'maxItems');
}

export type Operation = Static<typeof Operation>;
export type SingleOperation = Static<typeof SingleOperation>;
export type CompoundOperation = Static<typeof CompoundOperation>;

export const OperationRequest = Type.Object({
  operation: Operation,
  dryRun: Type.Optional(
    Type.Boolean({
      description:
        'Validate what the operation would change, without writing it. A dry run is a POST ' +
        'because it computes.',
    }),
  ),
});
export type OperationRequest = Static<typeof OperationRequest>;

export const DeletedObject = Type.Object({
  id: Type.String(),
  type: Type.String(),
  name: Type.String(),
});

export const DeleteImpact = Type.Object(
  {
    concepts: Type.Array(DeletedObject, {
      description: 'The deleted elements and relationships, the selected ones included.',
    }),
    views: Type.Array(DeletedObject),
    folders: Type.Array(DeletedObject),
    components: Type.Array(Type.Object({ id: Type.String(), type: Type.String() }), {
      description:
        'The diagram components in views that stay, which go with the delete. Archi warns when ' +
        'a selection is shown in views.',
    }),
  },
  { description: 'What a delete takes along.' },
);

export const TargetVersion = Type.Object({
  target: VersionedTarget,
  version: Version,
  previous: Type.Optional(
    Type.String({
      description:
        'The version that the object had before the operation, given for an object that the ' +
        'operation changed without expecting its version: the objects of a change of property ' +
        'keys, of an import, and of its inverse (replaceModel), the concepts of a deleted ' +
        'specialization, and the connections and relationships that a turn or a reconnect takes ' +
        'along. A client follows its own change from it as from an expected version (ADR-0014).',
    }),
  ),
});
export type TargetVersion = Static<typeof TargetVersion>;

export const ImportStatusMessage = Type.Object({
  level: Type.Union([Type.Literal('info'), Type.Literal('warning')]),
  code: Type.String({
    description:
      "The line of Archi's status log, by the key of its message: ElementAdded, " +
      'ViewSynchronized, ConnectionRemoved, and the others of ModelImporter.',
  }),
  labels: Type.Array(Type.String(), {
    description: 'The labels of the objects that the line names, as Archi shows them.',
  }),
  objectIds: Type.Array(Type.String(), { description: 'The Archi IDs of those objects.' }),
});
export type ImportStatusMessage = Static<typeof ImportStatusMessage>;

export const OperationResult = Type.Object(
  {
    dryRun: Type.Boolean(),
    changed: Type.Boolean({
      description:
        'Whether the operation changes anything; an operation that does not is not written.',
    }),
    valid: Type.Boolean({
      description:
        'Whether the model after the operation conforms to the shapes. A write happens only when ' +
        'it does; a dry run reports it with the violations.',
    }),
    violations: Type.Array(Violation, { description: "Trilibre's SHACL violations, if any." }),
    versions: Type.Array(TargetVersion, {
      description:
        'The versions of the objects that the operation changed, after it; of an import and of ' +
        'its inverse, the objects that existed before it.',
    }),
    inverse: Operation,
    impact: Type.Optional(DeleteImpact),
    affectedViews: Type.Optional(
      Type.Array(ArchiId, {
        description:
          'The other views whose connections a reconnect moves or deletes; Archi warns when there ' +
          'are any.',
      }),
    ),
    pasted: Type.Optional(
      Type.Array(ArchiId, {
        description: 'The top-level objects that a paste added, which the view selects.',
      }),
    ),
    image: Type.Optional(
      Type.String({
        description:
          'The path of the image that addImage added, or of the same bytes that the model held ' +
          'already.',
      }),
    ),
    lastChange: Type.Optional(LastChange),
    importLog: Type.Optional(
      Type.Array(ImportStatusMessage, {
        description: "importModel: Archi's status log of the import, in its order.",
      }),
    ),
  },
  {
    description:
      'What an operation changed, its inverse for an undo, and the last change of the model.',
  },
);
export type OperationResult = Static<typeof OperationResult>;
export type DeleteOperation = Static<typeof DeleteOperation>;
export type ImportModelOperation = Static<typeof ImportModelOperation>;
export type ImportCsvOperation = Static<typeof ImportCsvOperation>;
export type ReplaceModelOperation = Static<typeof ReplaceModelOperation>;
export type ChangeIdOperation = Static<typeof ChangeIdOperation>;
export type RestoreOperation = Static<typeof RestoreOperation>;
export type CreateElementOperation = Static<typeof CreateElementOperation>;
export type CreateFolderOperation = Static<typeof CreateFolderOperation>;
export type CreateViewOperation = Static<typeof CreateViewOperation>;
export type CreateRelationshipOperation = Static<typeof CreateRelationshipOperation>;
export type DuplicateOperation = Static<typeof DuplicateOperation>;
export type MoveOperation = Static<typeof MoveOperation>;
export type AddComponentsOperation = Static<typeof AddComponentsOperation>;
export type SetBoundsOperation = Static<typeof SetBoundsOperation>;
export type ReparentComponentsOperation = Static<typeof ReparentComponentsOperation>;
export type ReorderComponentsOperation = Static<typeof ReorderComponentsOperation>;
export type Bendpoint = Static<typeof Bendpoint>;
export type SetBendpointsOperation = Static<typeof SetBendpointsOperation>;
export type SetConnectionRouterOperation = Static<typeof SetConnectionRouterOperation>;
export type ReconnectOperation = Static<typeof ReconnectOperation>;
export type InvertRelationshipsOperation = Static<typeof InvertRelationshipsOperation>;
export type SetConnectionEndsOperation = Static<typeof SetConnectionEndsOperation>;
export type SetArmSettingsOperation = Static<typeof SetArmSettingsOperation>;

export const Conflict = Type.Object({
  target: VersionedTarget,
  expected: Type.String({ description: 'The version that the operation expected.' }),
  version: Type.String({ description: 'The version that the object has now.' }),
});
export type Conflict = Static<typeof Conflict>;

export const OperationErrorResponse = Type.Object(
  {
    ...ErrorResponse.properties,
    conflicts: Type.Optional(
      Type.Array(Conflict, {
        description: 'The objects that changed since the client read them (ConflictingChange).',
      }),
    ),
    violations: Type.Optional(
      Type.Array(Violation, { description: "Trilibre's SHACL violations (ValidationFailed)." }),
    ),
    issues: Type.Optional(
      Type.Array(
        Type.Object({
          code: Type.String(),
          message: Type.String(),
          objectId: Type.Optional(Type.String()),
          line: Type.Optional(Type.Integer()),
          column: Type.Optional(Type.Integer()),
        }),
        {
          description:
            'The problems of an imported file (InvalidFile), of the model an import or ' +
            'replaceModel gives (ModelCheckFailed), or why an import is refused (ImportConflict). ' +
            'Of an imported file at most 100, errors first when it has more, and then one, ' +
            'IssuesNotListed, that says how many more there are.',
        },
      ),
    ),
  },
  { description: 'The error shape of the app-api, with the details of a refused operation.' },
);
export type OperationErrorResponse = Static<typeof OperationErrorResponse>;
