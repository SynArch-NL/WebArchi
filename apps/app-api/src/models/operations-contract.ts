// The contract of the operations route (ADR-0014): one route for every edit of a model, with a
// closed union of operation types, each with its own schema. The TypeBox schemas are the single
// source for validation, OpenAPI, and the TypeScript types.

import { Type, type Static } from 'typebox';

import { ErrorResponse } from '../errors.ts';
import { Violation } from './contract.ts';
import { ArchiId, KeyValue, LastChange, Version } from './read-contract.ts';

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
    properties: Type.Array(KeyValue),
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
      { minItems: 1, description: 'The objects to move, in the order of the selection.' },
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
      'removed from its view by a view operation, not by this one (400 NotApplicable). A dry run ' +
      'reports the impact without deleting.',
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
    'Archi IDs.',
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
  description:
    'The stored place of every object within a restored object, by its Archi ID, as the delete ' +
    'gives it: a list keeps the gaps that deletes and moves leave. Without it, the objects within ' +
    'take the places of their order.',
});

export const RestoreOperation = Type.Object(
  {
    type: Type.Literal('restore'),
    targets: Type.Array(ObjectTarget, {
      description:
        'What the delete deleted on purpose: the inverse of the restore deletes it again.',
    }),
    objects: Type.Array(RestoredObject, { minItems: 1 }),
    targetPositions: Type.Record(Type.String(), Type.Integer({ minimum: 0 }), {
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
  },
  {
    description:
      'Creates an empty ArchiMate view or sketch at the end of the Views folder or a folder ' +
      'below it (Archi: NewDiagramCommand); otherwise the answer is 400 WrongFolder.',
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
  },
  {
    description:
      'Gives a concept a specialization, or none (Archi: SetProfileCommand). The profile is a ' +
      'specialization of exactly the class of the concept (400 NotApplicable otherwise); a concept ' +
      'has at most one. Managing profiles is not part of it.',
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
  },
  {
    description:
      'Changes the viewpoint of an ArchiMate view (Archi: ViewpointSection). A viewpoint that is ' +
      'not installed answers 400 UnknownViewpoint; a sketch or canvas, 400 NotApplicable.',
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
  ],
  { description: 'One edit of a model.' },
);

export const CompoundOperation = Type.Object(
  {
    type: Type.Literal('compound'),
    operations: Type.Array(SingleOperation, {
      minItems: 1,
      maxItems: 1000,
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

export const TargetVersion = Type.Object({ target: Target, version: Version });
export type TargetVersion = Static<typeof TargetVersion>;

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
    violations: Type.Array(Violation, { description: "HealthyData's SHACL violations, if any." }),
    versions: Type.Array(TargetVersion, {
      description: 'The versions of the objects that the operation changed, after it.',
    }),
    inverse: Operation,
    impact: Type.Optional(DeleteImpact),
    lastChange: Type.Optional(LastChange),
  },
  {
    description:
      'What an operation changed, its inverse for an undo, and the last change of the model.',
  },
);
export type OperationResult = Static<typeof OperationResult>;
export type DeleteOperation = Static<typeof DeleteOperation>;
export type RestoreOperation = Static<typeof RestoreOperation>;
export type CreateElementOperation = Static<typeof CreateElementOperation>;
export type CreateFolderOperation = Static<typeof CreateFolderOperation>;
export type CreateViewOperation = Static<typeof CreateViewOperation>;
export type CreateRelationshipOperation = Static<typeof CreateRelationshipOperation>;
export type DuplicateOperation = Static<typeof DuplicateOperation>;
export type MoveOperation = Static<typeof MoveOperation>;

export const Conflict = Type.Object({
  target: Target,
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
      Type.Array(Violation, { description: "HealthyData's SHACL violations (ValidationFailed)." }),
    ),
  },
  { description: 'The error shape of the app-api, with the details of a refused operation.' },
);
export type OperationErrorResponse = Static<typeof OperationErrorResponse>;
