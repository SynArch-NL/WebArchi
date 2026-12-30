// The contracts of the read models (ADR-0011): the model, its tree, a concept with its relations
// and the views that use it, a view, and the search. The TypeBox schemas are the single source for
// validation, OpenAPI, and the TypeScript types.

import {
  ARCHI_ID_PROBLEMS,
  ISSUE_LEVELS,
  RELATIONSHIP_TYPES,
  VALIDATION_CHECKS,
  type ArchiIdProblem,
} from '@webarchi/core';
import { Type, type Static } from 'typebox';

import { ModelSummary } from './contract.ts';

export const ArchiId = Type.String({
  minLength: 1,
  maxLength: 200,
  description: 'An Archi ID, unique within its model.',
});

export const ModelParams = Type.Object({
  modelId: Type.String({
    pattern: '^[A-Za-z0-9._~-]+$',
    maxLength: 200,
    description: 'The ID of a stored model, as the import answered it.',
  }),
});
export type ModelParams = Static<typeof ModelParams>;

export const FolderParams = Type.Object({ ...ModelParams.properties, folderId: ArchiId });
export type FolderParams = Static<typeof FolderParams>;

export const ConceptParams = Type.Object({ ...ModelParams.properties, conceptId: ArchiId });
export type ConceptParams = Static<typeof ConceptParams>;

export const ViewParams = Type.Object({ ...ModelParams.properties, viewId: ArchiId });
export type ViewParams = Static<typeof ViewParams>;

export const ObjectParams = Type.Object({ ...ModelParams.properties, objectId: ArchiId });
export type ObjectParams = Static<typeof ObjectParams>;

export const NodeKind = Type.Union(
  [
    Type.Literal('folder'),
    Type.Literal('element'),
    Type.Literal('relationship'),
    Type.Literal('view'),
  ],
  { description: 'What a node of the model tree is.' },
);
export type NodeKind = Static<typeof NodeKind>;

export const KeyValue = Type.Object({ key: Type.String(), value: Type.String() });
export type KeyValue = Static<typeof KeyValue>;

export const Specialization = Type.Object(
  { id: Type.String(), name: Type.String() },
  { description: 'A specialization (profile) of the model.' },
);
export type Specialization = Static<typeof Specialization>;

export const TreeNode = Type.Object(
  {
    id: Type.String(),
    kind: NodeKind,
    type: Type.String({
      description: 'The class, such as BusinessActor, Folder, or ArchimateDiagramModel.',
    }),
    name: Type.String({ description: 'The stored name; empty when it has none.' }),
    label: Type.String({
      description:
        "Archi's label: the name with line breaks as spaces, or the default name of the class.",
    }),
    text: Type.String({
      description:
        'The text in the model tree: the label, and for a relationship "label (source - target)".',
    }),
    folderType: Type.Optional(
      Type.String({ description: 'The folder type, such as user or business.' }),
    ),
    specialization: Type.Optional(Specialization),
    usedInViews: Type.Optional(
      Type.Boolean({
        description: 'For a concept: whether a view shows it. Archi shows it in italics if not.',
      }),
    ),
    hasChildren: Type.Optional(
      Type.Boolean({
        description:
          'For a folder: whether it has contents. Left out above 100 subfolders of one folder.',
      }),
    ),
    viewpoint: Type.Optional(Type.String({ description: 'For an ArchiMate view: its viewpoint.' })),
    sourceType: Type.Optional(
      Type.String({
        description: "For a relationship: the class of its source, for Archi's viewpoint filter.",
      }),
    ),
    targetType: Type.Optional(
      Type.String({
        description: "For a relationship: the class of its target, for Archi's viewpoint filter.",
      }),
    ),
  },
  { description: 'A node of the model tree.' },
);
export type TreeNode = Static<typeof TreeNode>;

export const ConceptRef = Type.Object(
  {
    id: Type.String(),
    kind: Type.Union([Type.Literal('element'), Type.Literal('relationship')]),
    type: Type.String(),
    name: Type.String(),
    label: Type.String(),
    specialization: Type.Optional(Specialization),
  },
  { description: 'A concept as other read models refer to it.' },
);
export type ConceptRef = Static<typeof ConceptRef>;

export const ViewRef = Type.Object(
  {
    id: Type.String(),
    type: Type.String({ description: 'ArchimateDiagramModel, SketchModel, or CanvasModel.' }),
    name: Type.String(),
    label: Type.String(),
    viewpoint: Type.Optional(Type.String()),
  },
  { description: 'A view as other read models refer to it.' },
);
export type ViewRef = Static<typeof ViewRef>;

/** The version of an object (ADR-0014). */
export const Version = Type.String({
  description:
    "The object's version (ADR-0014): an operation that changes the object sends it back as " +
    'expected, and gets 409 ConflictingChange when the object has changed since.',
});

/** Who changed a model last, when, and with which operation (ADR-0009, ADR-0014). */
export const LastChange = Type.Object(
  {
    by: Type.String({ description: 'The actor, as an IRI.' }),
    at: Type.String({ format: 'date-time' }),
    operation: Type.String({ description: 'The type of the operation, such as rename.' }),
  },
  { description: 'The last change of a model.' },
);
export type LastChange = Static<typeof LastChange>;

export const Profile = Type.Object({
  id: Type.String(),
  name: Type.String(),
  conceptType: Type.String(),
  imagePath: Type.Optional(Type.String()),
});
export type Profile = Static<typeof Profile>;

const RelationshipTypes = Type.Array(
  Type.Unsafe<(typeof RELATIONSHIP_TYPES)[number]>({
    type: 'string',
    enum: [...RELATIONSHIP_TYPES],
  }),
  { maxItems: 11, uniqueItems: true, description: 'Relationship types, in the order of ARM.' },
);

export const ArmSettings = Type.Object(
  {
    useNestedConnections: Type.Boolean({
      description: 'Enable implicit connections in views for nested elements.',
    }),
    createRelationWhenAddingNewElement: Type.Boolean({
      description:
        'Offer to create a new relationship when a new element of the palette is nested.',
    }),
    createRelationWhenAddingModelTreeElement: Type.Boolean({
      description:
        'Offer to create a new relationship when an element from the model tree is nested.',
    }),
    createRelationWhenMovingElement: Type.Boolean({
      description: 'Offer to create a new relationship when an element moves into another.',
    }),
    newRelationsTypes: RelationshipTypes,
    newReverseRelationsTypes: RelationshipTypes,
    hiddenRelationsTypes: RelationshipTypes,
  },
  {
    description:
      "The model's ARM settings (Automatic Relationship Management; Archi's preferences " +
      'Connections ▸ ARM): whether nested objects stand for their relationships, when a nesting ' +
      'offers a new relationship, the types it offers from the parent to the child and the other ' +
      'way round, and the types whose connections a nesting hides. Archi keeps them per ' +
      'workspace; WebArchi per model, as features of the model, with Archi’s defaults.',
  },
);
export type ArmSettings = Static<typeof ArmSettings>;

const DefaultColour = Type.String({ pattern: '^#[0-9a-fA-F]{6}$', description: '#rrggbb.' });

/**
 * The most classes that a record of the appearance defaults takes: far more than the metamodel has
 * (issue #359), so that a request's record of them is bounded as its arrays are.
 */
const MAX_DEFAULT_CLASSES = 1000;

export const AppearanceDefaults = Type.Object(
  {
    fillColours: Type.Record(Type.String(), DefaultColour, {
      maxProperties: MAX_DEFAULT_CLASSES,
      description:
        'The fill colour of new objects by class: an element class, DiagramModelNote, ' +
        'DiagramModelGroup, or DiagramModelLegend. A class without one gets Archi’s colour.',
    }),
    elementLineColour: Type.Union([DefaultColour, Type.Null()], {
      description: 'The line colour of new objects; null for Archi’s.',
    }),
    connectionLineColour: Type.Union([DefaultColour, Type.Null()], {
      description: 'The line colour of new connections; null for Archi’s.',
    }),
    deriveElementLineColours: Type.Boolean({
      description: 'New objects derive their line colour from their fill colour.',
    }),
    figures: Type.Record(Type.String(), Type.Integer({ minimum: 0, maximum: 1 }), {
      maxProperties: MAX_DEFAULT_CLASSES,
      description:
        'The figure of new objects by element class: 1 for its own shape; a class without one ' +
        'gets the box with an icon.',
    }),
  },
  {
    description:
      "The model's appearance defaults (Archi's preferences Colours and Figures), which give new " +
      'components explicit figures and colours, so that a component without a colour keeps ' +
      'Archi’s and Archi shows the model the same. Archi keeps them per workspace; WebArchi per ' +
      'model, as features of the model.',
  },
);
export type AppearanceDefaults = Static<typeof AppearanceDefaults>;

export const LabelPreviewQuery = Type.Object({
  component: ArchiId,
  expression: Type.String({
    maxLength: 2000,
    description: 'The label expression to render, such as ${name} (${type}).',
  }),
});
export type LabelPreviewQuery = Static<typeof LabelPreviewQuery>;

export const LabelPreviewResponse = Type.Object(
  {
    text: Type.Union([Type.String(), Type.Null()], {
      description:
        'The label as the view or the model tree would show it; null for an empty expression, ' +
        'when the figure or item shows its own text, or for a folder without concepts or views.',
    }),
    object: Type.Optional(
      Type.Object(
        { id: ArchiId, name: Type.String() },
        { description: 'For a folder: the concept or view of the folder that the label is of.' },
      ),
    ),
  },
  {
    description:
      'The label of a component or of the first item of a folder with a label expression, for ' +
      'the Label tab.',
  },
);

export const FolderLabelPreviewQuery = Type.Object({
  expression: Type.String({
    maxLength: 2000,
    description: 'The label expression to render, such as ${name} (${type}).',
  }),
});
export type FolderLabelPreviewQuery = Static<typeof FolderLabelPreviewQuery>;
export type LabelPreviewResponse = Static<typeof LabelPreviewResponse>;

export const ImagesResponse = Type.Object(
  {
    items: Type.Array(
      Type.Object({
        path: Type.String({ description: 'The path of the image in the archive.' }),
        bytes: Type.Integer({ minimum: 0, description: 'The size of the image in bytes.' }),
        used: Type.Boolean({
          description:
            'Whether a diagram object or a specialization of the model shows the image. The ' +
            'export writes only the images in use, as Archi saves them; deleteImage takes an ' +
            'image that is not.',
        }),
      }),
      { description: 'The images, the smallest first.' },
    ),
  },
  { description: 'The images that a model holds, used or not, for the image gallery.' },
);
export type ImagesResponse = Static<typeof ImagesResponse>;

export const ProfilesResponse = Type.Object(
  {
    items: Type.Array(
      Type.Object({
        id: Type.String(),
        name: Type.String(),
        conceptType: Type.String({
          description: 'The class it specializes, such as BusinessActor.',
        }),
        imagePath: Type.Optional(
          Type.String({ description: 'Its image, as a path for the image route.' }),
        ),
        specialization: Type.Boolean({
          description:
            "Archi's flag of a specialization; a profile without it is not offered to concepts.",
        }),
        usage: Type.Integer({
          minimum: 0,
          description: "How many concepts have it, as the manager's Instances column shows.",
        }),
        version: Version,
      }),
      { description: 'The specializations, in the order of the model.' },
    ),
  },
  {
    description:
      "The specializations of a model with their usage and versions, for Archi's Specializations " +
      'Manager (ProfilesManagerDialog).',
  },
);
export type ProfilesResponse = Static<typeof ProfilesResponse>;

export const ModelDetails = Type.Object(
  {
    ...ModelSummary.properties,
    purpose: Type.String({ description: "The model's purpose; empty when it has none." }),
    properties: Type.Array(KeyValue, { description: 'The user properties, in order.' }),
    metadata: Type.Array(KeyValue, { description: "The model's metadata entries, in order." }),
    profiles: Type.Array(Profile, { description: 'The specializations, in order.' }),
    arm: ArmSettings,
    appearance: AppearanceDefaults,
    version: Version,
    lastChange: Type.Optional(LastChange),
  },
  { description: 'A stored model with its properties.' },
);
export type ModelDetails = Static<typeof ModelDetails>;

export const TreeResponse = Type.Object({
  items: Type.Array(TreeNode, { description: 'The top-level folders, in model order.' }),
});
export type TreeResponse = Static<typeof TreeResponse>;

export const FolderResponse = Type.Object({
  folder: TreeNode,
  documentation: Type.String({
    description: "The folder's documentation; empty when it has none.",
  }),
  properties: Type.Array(KeyValue, { description: "The folder's user properties, in order." }),
  labelExpression: Type.Optional(
    Type.String({
      description:
        "The folder's own label expression, which renders its contents in the model tree; absent " +
        'when it has none.',
    }),
  ),
  items: Type.Array(TreeNode, {
    description: "The contents of the folder, in the order of Archi's model tree.",
  }),
  version: Version,
});
export type FolderResponse = Static<typeof FolderResponse>;

/** What the figure of a concept depends on besides its type. */
const NotationFields = {
  accessType: Type.Optional(
    Type.String({ description: 'Of an access relationship: write, read, access, or readWrite.' }),
  ),
  strength: Type.Optional(
    Type.String({
      description:
        'Of an influence relationship; a view shows it behind the name in the label of its ' +
        'connection, unless the label holds it already.',
    }),
  ),
  directed: Type.Optional(Type.Boolean({ description: 'Of an association relationship.' })),
  junctionType: Type.Optional(Type.String({ description: 'Of a junction: and or or.' })),
};

export const ConceptDetails = Type.Object(
  {
    id: Type.String(),
    kind: Type.Union([Type.Literal('element'), Type.Literal('relationship')]),
    type: Type.String(),
    name: Type.String(),
    label: Type.String(),
    documentation: Type.String(),
    folderId: Type.String({ description: 'The folder that holds the concept.' }),
    properties: Type.Array(KeyValue, { description: 'The user properties, in order.' }),
    specializations: Type.Array(Specialization, {
      description: 'The specializations; the first is the primary one.',
    }),
    source: Type.Optional(ConceptRef),
    target: Type.Optional(ConceptRef),
    accessType: NotationFields.accessType,
    strength: NotationFields.strength,
    directed: NotationFields.directed,
    junctionType: NotationFields.junctionType,
    version: Version,
  },
  { description: 'A concept with its properties.' },
);
export type ConceptDetails = Static<typeof ConceptDetails>;

export const Relation = Type.Object({
  relationship: Type.Object({
    ...ConceptRef.properties,
    text: Type.String(),
    usedInViews: Type.Boolean({
      description: 'Whether a view shows the relationship. Archi shows it in italics if not.',
    }),
  }),
  source: ConceptRef,
  target: ConceptRef,
  direction: Type.Union([Type.Literal('outgoing'), Type.Literal('incoming')], {
    description: 'Outgoing when the concept is the source, including a relationship to itself.',
  }),
});
export type Relation = Static<typeof Relation>;

export const RelationsResponse = Type.Object({
  items: Type.Array(Relation, {
    description: '"Model Relations": the relationships with the concept as source or target.',
  }),
});
export type RelationsResponse = Static<typeof RelationsResponse>;

export const ConceptViewsResponse = Type.Object({
  items: Type.Array(ViewRef, {
    description: '"Used in Views": the views with a component that refers to the concept.',
  }),
});
export type ConceptViewsResponse = Static<typeof ConceptViewsResponse>;

export const TreePathResponse = Type.Object(
  {
    id: Type.String(),
    kind: NodeKind,
    path: Type.Array(Type.String(), {
      description: 'The IDs of the folders above the object, from the top-level folder down.',
    }),
  },
  { description: 'Where an object is in the model tree.' },
);
export type TreePathResponse = Static<typeof TreePathResponse>;

/** A view as the in-memory model of @webarchi/core holds it; its full schema follows the metamodel. */
export const ViewObject = Type.Unsafe<Record<string, unknown>>({
  type: 'object',
  required: ['eClass', 'id'],
  properties: { eClass: { type: 'string' }, id: { type: 'string' } },
  additionalProperties: true,
  description:
    'The view with its diagram components, as the in-memory model of @webarchi/core holds it: ' +
    'eClass, the features of its class, children, sourceConnections, bounds, and bendpoints. ' +
    'References are Archi IDs.',
});

export const ViewConcept = Type.Object(
  {
    ...ConceptRef.properties,
    ...NotationFields,
    specializationImage: Type.Optional(
      Type.String({
        description:
          'The image of its primary specialization, as a path for the image route; a figure ' +
          'shows it unless its object has an image of its own.',
      }),
    ),
  },
  { description: 'A concept that a view shows, with what its figure depends on.' },
);
export type ViewConcept = Static<typeof ViewConcept>;

export const ViewContent = Type.Object(
  {
    view: ViewObject,
    concepts: Type.Array(ViewConcept, { description: 'The concepts that the view shows.' }),
    views: Type.Array(ViewRef, { description: 'The views that the view refers to.' }),
    labels: Type.Record(Type.String(), Type.String(), {
      description:
        "The text of every diagram component with a label expression, as Archi's text renderers " +
        'render it, by component ID. A component without one shows its name or content.',
    }),
    version: Version,
    versions: Type.Record(Type.String(), Version, {
      description:
        'The version of every diagram component of the view, by its ID (ADR-0014): what a view ' +
        'operation expects of the component it changes. A component has a version of its own, ' +
        "which its bendpoints, features, and properties count towards; the view's version does " +
        'not change with it.',
    }),
  },
  { description: 'The whole content of a view, ready to render.' },
);
export type ViewContent = Static<typeof ViewContent>;

export const ImageQuery = Type.Object({
  path: Type.String({
    minLength: 1,
    maxLength: 1000,
    description: 'The path of the image in the archive, as the model refers to it (imagePath).',
  }),
});
export type ImageQuery = Static<typeof ImageQuery>;

export const ImageResponse = Type.Unsafe<Uint8Array>({
  type: 'string',
  format: 'binary',
  description: 'The bytes of the image, as the imported file held them.',
});

/** No body: the image has the bytes of the ETag that the request named (If-None-Match). */
export const ImageNotModified = Type.Unsafe<undefined>({
  description: 'No body: the image has the bytes of the ETag that the request named.',
});

/** The answer of a conditional read whose ETag the request named (performance plan F9, #77). */
export const ReadNotModified = Type.Unsafe<undefined>({
  description:
    'No body: the answer would be the one of the ETag that the request named in If-None-Match. As in ' +
    'full, it names the last change of the model that it holds in the header x-webarchi-last-change.',
});

export const ViewImageQuery = Type.Object({
  format: Type.Optional(
    Type.Literal('svg', {
      description:
        'The format of the image: SVG, the only one the app-api draws. A PNG needs a rasterizer ' +
        'with fonts, which the app-api does not have; the web app draws its PNG export in the ' +
        'browser.',
    }),
  ),
});
export type ViewImageQuery = Static<typeof ViewImageQuery>;

export const ViewImageResponse = Type.Unsafe<string>({
  type: 'string',
  description:
    "The view as a standalone SVG document, as Archi's SVG export makes it: the whole view with " +
    'a margin, without a background, its text measured approximately (the app-api has no ' +
    'canvas), and the images it shows as data URLs at their natural size.',
});

const Flag = Type.Union([Type.Literal('true'), Type.Literal('false')]);
const List = (description: string) => Type.String({ maxLength: 4000, description });

/** How many matches a search answers when it asks for no limit, and at most. */
export const DEFAULT_SEARCH_LIMIT = 1000;
export const MAX_SEARCH_LIMIT = 5000;
/** The most matches that a search skips, beyond any model of the capacity budget (ADR-0010). */
export const MAX_SEARCH_OFFSET = 1_000_000;

export const SearchQuery = Type.Object({
  text: Type.Optional(Type.String({ maxLength: 500, description: 'The text to find.' })),
  in: Type.Optional(
    List(
      'Where to find the text, comma-separated: name, documentation, properties (default name).',
    ),
  ),
  propertyKeys: Type.Optional(
    List('Only properties with these keys, comma-separated; with no text, any value matches.'),
  ),
  types: Type.Optional(List('Only concepts of these types, comma-separated.')),
  specializations: Type.Optional(List('Only concepts with these specializations (IDs).')),
  views: Type.Optional(Flag),
  matchCase: Type.Optional(Flag),
  regex: Type.Optional(
    Type.Union([Type.Literal('true'), Type.Literal('false')], {
      description:
        'Match the text as a regular expression in RE2 syntax, anywhere in a value; an invalid ' +
        'expression is refused.',
    }),
  ),
  allFolders: Type.Optional(
    Type.Union([Type.Literal('true'), Type.Literal('false')], {
      description: "Answer every folder, also those without matches (Archi's Show All Folders).",
    }),
  ),
  limit: Type.Optional(
    Type.Integer({
      minimum: 1,
      maximum: MAX_SEARCH_LIMIT,
      description: `At most this many matches, the first in the order of the answer after the offset (default ${String(DEFAULT_SEARCH_LIMIT)}).`,
    }),
  ),
  offset: Type.Optional(
    Type.Integer({
      minimum: 0,
      maximum: MAX_SEARCH_OFFSET,
      description:
        'Skip this many matches first, in the order of the answer (default 0): the next page ' +
        'of a search asks for the matches after those it answered, the total counting all of ' +
        'them. A page is of the model as it is when it is read.',
    }),
  ),
});
export type SearchQuery = Static<typeof SearchQuery>;

/** A node of the filtered tree, with the folders above it. */
const SearchNode = Type.Object({
  ...TreeNode.properties,
  path: Type.Array(Type.String(), {
    description: 'The IDs of the folders above the node, from the top-level folder down.',
  }),
});

export const SearchResponse = Type.Object({
  matches: Type.Array(SearchNode, {
    description:
      'The nodes that match, at most the limit after the offset, in the order of the filtered ' +
      "model tree: each folder's contents in Archi's order, depth first.",
  }),
  total: Type.Integer({
    minimum: 0,
    description:
      'How many nodes match in all; more than the offset and the matches together when the ' +
      'limit cut them off.',
  }),
  folders: Type.Array(SearchNode, {
    description:
      'The folders of the filtered tree: those above the matches answered and those among ' +
      'them, or every folder with allFolders; in the same order.',
  }),
});
export type SearchResponse = Static<typeof SearchResponse>;

export const FindQuery = Type.Object({
  text: Type.String({ minLength: 1, maxLength: 500, description: 'The text to find.' }),
  matchCase: Type.Optional(Flag),
  wholeWord: Type.Optional(Flag),
  folders: Type.Optional(Flag),
  relations: Type.Optional(Flag),
  from: Type.Optional(
    Type.String({
      maxLength: 200,
      description:
        "The selection's first object, by Archi ID, or the model's ID: the next match is the " +
        'first one after it in the order of the tree, or before it with backward. Without it, ' +
        'the first or the last match; with an empty value, no next match.',
    }),
  ),
  backward: Type.Optional(Flag),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_SEARCH_LIMIT })),
});
export type FindQuery = Static<typeof FindQuery>;

export const FindMatch = Type.Object({
  id: Type.String({ description: "The Archi ID, or the model's ID for the model." }),
  kind: Type.Union([
    Type.Literal('model'),
    Type.Literal('folder'),
    Type.Literal('element'),
    Type.Literal('relationship'),
    Type.Literal('view'),
  ]),
  type: Type.String(),
  name: Type.String({ description: 'The stored name, which the find searches.' }),
  text: Type.String({ description: 'The text of the node in the model tree.' }),
  folderType: Type.Optional(Type.String()),
  path: Type.Array(Type.String(), {
    description: 'The IDs of the folders above the node, from the top-level folder down.',
  }),
});
export type FindMatch = Static<typeof FindMatch>;

export const FindResponse = Type.Object({
  matches: Type.Array(FindMatch, {
    description:
      'The nodes whose name holds the text, at most the limit, in the order of the model tree ' +
      'from the model down: what Find All selects and Replace All renames.',
  }),
  total: Type.Integer({ minimum: 0, description: 'How many nodes match in all.' }),
  next: Type.Optional(FindMatch),
});
export type FindResponse = Static<typeof FindResponse>;

export const PropertyKeysResponse = Type.Object({
  keys: Type.Array(Type.String(), {
    description:
      'The keys of the user properties in the model, each once, without keys of only white ' +
      'space, sorted ignoring case, as Archi lists them for its search filter.',
  }),
});
export type PropertyKeysResponse = Static<typeof PropertyKeysResponse>;

export const PropertyKeyUsageResponse = Type.Object(
  {
    items: Type.Array(
      Type.Object({
        key: Type.String({ description: 'The key, exactly; empty for properties without one.' }),
        count: Type.Integer({ minimum: 1, description: 'How many properties have it.' }),
      }),
      { description: 'Every key once, sorted without case and then exactly.' },
    ),
  },
  {
    description:
      "The keys of the model's user properties with their usage, as Archi's Properties Manager " +
      "lists them (UserPropertiesManagerDialog); the model's metadata entries are none.",
  },
);
export type PropertyKeyUsageResponse = Static<typeof PropertyKeyUsageResponse>;

/** How many objects one read of versions answers at most. */
export const MAX_VERSION_IDS = 100;

export const VersionsQuery = Type.Object({
  ids: Type.Array(ArchiId, {
    minItems: 1,
    maxItems: MAX_VERSION_IDS,
    description:
      'The Archi IDs of folders, concepts, views, diagram components, and specializations, as a ' +
      'repeated ' +
      'parameter (ids=a&ids=b). A client keeps the query short, as proxies limit the length of ' +
      'a URL.',
  }),
});
export type VersionsQuery = Static<typeof VersionsQuery>;

export const ObjectVersion = Type.Object(
  {
    target: Type.Object(
      {
        kind: Type.Union([
          Type.Literal('folder'),
          Type.Literal('concept'),
          Type.Literal('view'),
          Type.Literal('component'),
          Type.Literal('profile'),
        ]),
        id: Type.String(),
      },
      { description: 'The object, as an operation names it.' },
    ),
    version: Version,
    name: Type.String({
      description:
        'The stored name, from the same read as the version: an edit that derives a new name ' +
        'from it, as a replace does, expects that version (empty when the object has none).',
    }),
  },
  {
    description:
      'The version and the name of a folder, concept, view, diagram component, or specialization.',
  },
);
export type ObjectVersion = Static<typeof ObjectVersion>;

export const VersionsResponse = Type.Object({
  items: Type.Array(ObjectVersion, {
    description: 'The versions of the objects that the model has, in the order of the request.',
  }),
  missing: Type.Array(Type.String(), {
    description:
      'The IDs of the request that name no folder, concept, view, component, or specialization ' +
      'of the model, such as an ' +
      'object deleted since it was read.',
  }),
});
export type VersionsResponse = Static<typeof VersionsResponse>;

export const PropertyValuesQuery = Type.Object({
  key: Type.String({
    maxLength: 10_000,
    description: 'The key whose values are listed, exactly; empty for properties without a key.',
  }),
});
export type PropertyValuesQuery = Static<typeof PropertyValuesQuery>;

export const PropertyValuesResponse = Type.Object({
  values: Type.Array(Type.String(), {
    description:
      'The values used with the key in the model, each once, without values of only white ' +
      "space, sorted ignoring case, as Archi's value cell offers them (UserPropertiesSection).",
  }),
});
export type PropertyValuesResponse = Static<typeof PropertyValuesResponse>;

/** The checks of the validator (iteration 16), in the order in which they run. */
export const ValidationCheck = Type.Unsafe<(typeof VALIDATION_CHECKS)[number]>({
  type: 'string',
  enum: [...VALIDATION_CHECKS],
  description:
    "A check of Archi's Validator: invalidRelations, unusedElements, unusedRelations, " +
    'emptyViews, viewpoint, nesting, duplicateElements, or junctions.',
});

export const ValidationQuery = Type.Object({
  checks: Type.Optional(
    Type.Array(ValidationCheck, {
      minItems: 1,
      maxItems: VALIDATION_CHECKS.length,
      description:
        'The checks to run, as a repeated parameter (checks=nesting&checks=viewpoint); all of ' +
        'them when it is left out.',
    }),
  ),
});
export type ValidationQuery = Static<typeof ValidationQuery>;

export const IssueObject = Type.Object(
  {
    id: ArchiId,
    kind: Type.Union([
      Type.Literal('element'),
      Type.Literal('relationship'),
      Type.Literal('view'),
      Type.Literal('component'),
    ]),
    type: Type.String({
      description: "The class of the object, such as BusinessActor; for a component its element's.",
    }),
    name: Type.String({
      description: "The name, empty when it has none; a component's is its element's.",
    }),
    label: Type.String({
      description: "Archi's label: the name, or the default name of the class when it has none.",
    }),
    conceptId: Type.Optional(
      Type.String({ description: 'For a component: the Archi ID of its element.' }),
    ),
  },
  { description: 'An object of an issue: a concept, a view, or an ArchiMate object in a view.' },
);
export type IssueObject = Static<typeof IssueObject>;

export const ValidationIssue = Type.Object(
  {
    check: ValidationCheck,
    level: Type.Unsafe<(typeof ISSUE_LEVELS)[number]>({
      type: 'string',
      enum: [...ISSUE_LEVELS],
      description: 'error, warning, or advice.',
    }),
    object: IssueObject,
    source: Type.Optional(IssueObject),
    target: Type.Optional(IssueObject),
    view: Type.Optional(IssueObject),
    viewpoint: Type.Optional(Type.Object({ id: Type.String(), name: Type.String() })),
    parent: Type.Optional(IssueObject),
  },
  {
    description:
      'One issue: the ends of an illegal relation (source, target), the view of a component ' +
      '(view), the viewpoint of a view (viewpoint), and the object a component is nested in ' +
      '(parent). The client words its texts.',
  },
);
export type ValidationIssue = Static<typeof ValidationIssue>;

/**
 * An object stored with an ID that no new object may have (ADR-0007, "Which IDs an object may
 * have"; issue #372), as the operation `changeId` names it, with its version.
 */
export const InvalidIdObject = Type.Object(
  {
    kind: Type.Union(
      [
        Type.Literal('folder'),
        Type.Literal('concept'),
        Type.Literal('view'),
        Type.Literal('component'),
        Type.Literal('profile'),
      ],
      { description: 'The kind of object, as the target of changeId names it.' },
    ),
    id: Type.String({ description: 'The ID as it is stored, also one of more characters.' }),
    type: Type.String({ description: 'The class of the object, such as BusinessActor.' }),
    name: Type.String({ description: 'The name, empty when it has none.' }),
    problem: Type.Unsafe<ArchiIdProblem>({
      type: 'string',
      enum: [...ARCHI_ID_PROBLEMS],
      description:
        'Why no new object may have the ID: WhiteSpace, UnpairedSurrogate, DotSegment (. or ..), ' +
        'or TooLong (more than 200 characters).',
    }),
    version: Version,
  },
  {
    description:
      'An object whose ID no new object may have: its export is refused where it comes in again.',
  },
);
export type InvalidIdObject = Static<typeof InvalidIdObject>;

export const ValidationResponse = Type.Object({
  checks: Type.Array(ValidationCheck, { description: 'The checks that ran, in their order.' }),
  validatedAt: Type.String({ format: 'date-time' }),
  lastChange: Type.Optional(LastChange),
  issues: Type.Array(ValidationIssue, {
    description:
      'The errors, then the warnings, then the advice, each in the order of the checks and of ' +
      'the model, as Archi collects them.',
  }),
  invalidIds: Type.Array(InvalidIdObject, {
    description:
      "The objects whose ID no new object may have, in the order of the model: not one of Archi's " +
      'checks, so answered whatever checks are asked. A model stored before WebArchi refused ' +
      'such IDs can hold them; the operation changeId gives each a new ID.',
  }),
});
export type ValidationResponse = Static<typeof ValidationResponse>;
