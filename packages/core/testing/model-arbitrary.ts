// fast-check arbitraries of complete, valid models for property-based tests: every concept and
// view in a fitting folder, relationships between existing concepts, views with nested diagram
// objects, groups, notes, references, images, and connections whose ends show the relationship's
// ends, profiles, properties, features, and metadata. Every attribute gets random values of its
// type, and text includes the characters that XML has to escape.
//
// What a model of Archi may hold and a round trip may trip over is drawn too (issue #326): IDs
// with the characters that an IRI, an address, and XML have to escape; lists of properties that
// repeat a key, which Archi allows; and folders within folders, some levels deep.
//
// The models pass checkModel, so they can be written as .archimate files and stored.

import fc from 'fast-check';

import {
  ARCHI_MODEL_VERSION,
  ELEMENT_TYPES,
  MAX_ARCHI_ID_LENGTH,
  METAMODEL_ENUMS,
  RELATIONSHIP_TYPES,
  allFeatures,
  archiIdProblem,
  createModel,
  createObject,
  defaultFolderType,
  folderTypeLabel,
  type AnyArchimateConcept,
  type AnyDiagramModel,
  type AnyDiagramModelObject,
  type ArchimateModel,
  type Folder,
  type MetamodelValue,
  type ModelClassName,
  type ModelObject,
} from '../src/index.ts';

/** Characters that XML 1.0 does not allow, including unpaired surrogates. */
/* eslint-disable no-control-regex -- control characters are what it finds */
const NOT_XML = new RegExp(
  '[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\uFFFE\\uFFFF]|[\\uD800-\\uDBFF](?![\\uDC00-\\uDFFF])|(?<![\\uD800-\\uDBFF])[\\uDC00-\\uDFFF]',
);
/* eslint-enable no-control-regex */

/** Text that XML 1.0 can hold, with the characters that need escaping more often than by chance. */
export function xmlText(maxLength = 12): fc.Arbitrary<string> {
  const special = fc.constantFrom('&', '<', '>', '"', "'", '\n', '\r', '\t', ']', ' ', 'é', '😀');
  return fc
    .string({
      unit: fc.oneof(special, fc.string({ unit: 'grapheme', minLength: 1, maxLength: 1 })),
      maxLength,
    })
    .filter((text) => !NOT_XML.test(text));
}

/** Attributes that the generator sets itself. */
const FIXED_ATTRIBUTES: ReadonlySet<string> = new Set([
  'id',
  'Folder.type',
  'Profile.conceptType',
  'ArchimateModel.version',
  // Delegated to the element or relationship; Archi stores none.
  'DiagramModelArchimateObject.name',
  'DiagramModelArchimateConnection.name',
]);

function valueArbitrary(
  name: string,
  type: string,
  defaultValue: MetamodelValue,
): fc.Arbitrary<unknown> {
  if (name === 'imagePath') {
    // Mostly paths in the images folder, as Archi makes them, but any text is possible.
    return fc.option(fc.oneof(fc.constantFrom('images/_a.png', 'images/_b.jpg'), xmlText()), {
      nil: undefined,
    });
  }
  switch (type) {
    case 'EString':
      return defaultValue === null ? fc.option(xmlText(), { nil: undefined }) : xmlText();
    case 'EInt':
      return fc.oneof(
        fc.integer({ min: -1, max: 300 }),
        fc.integer({ min: -2147483648, max: 2147483647 }),
      );
    case 'EBoolean':
      return fc.boolean();
    default: {
      const metamodelEnum = METAMODEL_ENUMS.find((item) => item.name === type);
      if (metamodelEnum === undefined) {
        throw new Error(`No arbitrary for attribute type ${type}`);
      }
      return fc.constantFrom(...metamodelEnum.literals.map((literal) => literal.literal));
    }
  }
}

const attributeCache = new Map<string, fc.Arbitrary<Record<string, unknown>>>();

/** Random values for every attribute of a class that the generator does not set itself. */
export function attributeValues(className: string): fc.Arbitrary<Record<string, unknown>> {
  const cached = attributeCache.get(className);
  if (cached !== undefined) {
    return cached;
  }
  const entries: [string, fc.Arbitrary<unknown>][] = [];
  for (const feature of allFeatures(className)) {
    if (
      feature.kind !== 'attribute' ||
      feature.transient === true ||
      feature.id === true ||
      FIXED_ATTRIBUTES.has(`${feature.owner}.${feature.name}`) ||
      FIXED_ATTRIBUTES.has(`${className}.${feature.name}`)
    ) {
      continue;
    }
    entries.push([feature.name, valueArbitrary(feature.name, feature.type, feature.defaultValue)]);
  }
  const result = fc
    .record(Object.fromEntries(entries), { requiredKeys: [] })
    .map((values) =>
      Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)),
    );
  attributeCache.set(className, result);
  return result;
}

const property = fc
  .record({ key: xmlText(), value: xmlText() })
  .map((values) => createObject('Property', values));
/**
 * The properties of an object. One time in three the first key comes back at the end with a value
 * of its own: Archi lets a key repeat, and keeps the order.
 */
const properties = fc
  .tuple(
    fc.array(property, { maxLength: 2 }),
    fc.oneof({ arbitrary: fc.constant(undefined), weight: 2 }, { arbitrary: xmlText(), weight: 1 }),
  )
  .map(([list, again]) => {
    const [first] = list;
    return first === undefined || again === undefined
      ? list
      : [...list, createObject('Property', { key: first.key, value: again })];
  });
const feature = fc
  .record({ name: xmlText(), value: xmlText() })
  .map((values) => createObject('Feature', values));
const features = fc.array(feature, { maxLength: 2 });

/** The deepest folder that the generator nests: far within what a file may nest (xml-limits). */
const MAX_FOLDER_DEPTH = 6;

/**
 * How deep in the folders of its top-level folder an object lies: 0 for the top-level folder
 * itself, mostly there or one folder down, as in the models of Archi, and now and then deeper.
 */
const folderDepth = fc.oneof(
  { arbitrary: fc.constant(0), weight: 3 },
  { arbitrary: fc.constant(1), weight: 3 },
  { arbitrary: fc.integer({ min: 2, max: MAX_FOLDER_DEPTH }), weight: 2 },
);

/** Text that an ID has to be escaped for: in an IRI, in an address, or in XML. */
const ID_SPECIALS = [
  '/',
  '%',
  '%2E',
  '%2F',
  '#',
  '?',
  '&',
  '=',
  '+',
  ':',
  '@',
  '.',
  '..',
  '~',
  '\\',
  '<',
  '>',
  '"',
  "'",
  '(',
  ')',
  '*',
  '!',
  '$',
  ',',
  ';',
  '[',
  ']',
  '{',
  '}',
  '|',
  '^',
  '`',
  'é',
  '😀',
  '0',
] as const;

/**
 * The start of an ID; the generator ends each ID with `-` and a number of its own, which keeps the
 * IDs of a model apart whatever their starts are. Half of the starts are Archi's own `id`, the
 * others any text that an ID may hold: no white space, and short enough for the longest number.
 */
const idStart = fc.oneof(
  fc.constant('id'),
  fc
    .string({
      unit: fc.oneof(
        fc.constantFrom(...ID_SPECIALS),
        fc.string({ unit: 'grapheme', minLength: 1, maxLength: 1 }),
      ),
      maxLength: 6,
    })
    .filter(
      (text) =>
        !NOT_XML.test(text) &&
        text.length <= MAX_ARCHI_ID_LENGTH / 2 &&
        archiIdProblem(`${text}-1`) === undefined,
    ),
);

interface ConceptPlan {
  readonly eClass: string;
  readonly values: Record<string, unknown>;
  /** For a relationship: indexes of its source and target among the concepts before it. */
  readonly ends: readonly [number, number];
  /** How many folders below the top-level folder of its type the concept lies. */
  readonly folderDepth: number;
  readonly profiled: boolean;
  readonly properties: readonly ModelObject[];
  readonly features: readonly ModelObject[];
}

const conceptPlan = (types: readonly string[]): fc.Arbitrary<ConceptPlan> =>
  fc.constantFrom(...types).chain((eClass) =>
    fc.record({
      eClass: fc.constant(eClass),
      values: attributeValues(eClass),
      ends: fc.tuple(fc.nat(), fc.nat()),
      folderDepth,
      profiled: fc.boolean(),
      properties,
      features,
    }),
  );

interface ObjectPlan {
  readonly kind: 'element' | 'group' | 'note' | 'reference' | 'image';
  readonly element: number;
  readonly values: Record<string, unknown>;
  readonly bounds: Record<string, unknown>;
  readonly children: readonly ObjectPlan[];
  readonly properties: readonly ModelObject[];
  readonly features: readonly ModelObject[];
}

const OBJECT_CLASSES = {
  element: 'DiagramModelArchimateObject',
  group: 'DiagramModelGroup',
  note: 'DiagramModelNote',
  reference: 'DiagramModelReference',
  image: 'DiagramModelImage',
} as const;

const objectPlan: fc.Memo<ObjectPlan> = fc.memo((depth) =>
  // Mostly ArchiMate objects, so that views often show both ends of a relationship.
  fc
    .oneof(
      { arbitrary: fc.constant<ObjectPlan['kind']>('element'), weight: 6 },
      {
        arbitrary: fc.constantFrom<ObjectPlan['kind']>('group', 'note', 'reference', 'image'),
        weight: 4,
      },
    )
    .chain((kind) =>
      fc.record({
        kind: fc.constant(kind),
        element: fc.nat(),
        values: attributeValues(OBJECT_CLASSES[kind]),
        bounds: attributeValues('Bounds'),
        children:
          depth > 1 && (kind === 'element' || kind === 'group')
            ? fc.array(objectPlan(depth - 1), { maxLength: 2 })
            : fc.constant([]),
        properties,
        features,
      }),
    ),
);

interface ViewPlan {
  readonly values: Record<string, unknown>;
  readonly objects: readonly ObjectPlan[];
  /** Per relationship (by index), whether its connection is shown when both ends are. */
  readonly connections: readonly boolean[];
  readonly connectionValues: readonly Record<string, unknown>[];
  readonly bendpoints: readonly (readonly Record<string, unknown>[])[];
  readonly plainConnections: readonly (readonly [number, number])[];
  /** How many folders below the top-level folder of the views the view lies. */
  readonly folderDepth: number;
}

const viewPlan: fc.Arbitrary<ViewPlan> = fc.record({
  values: attributeValues('ArchimateDiagramModel'),
  objects: fc.array(objectPlan(3), { maxLength: 5 }),
  connections: fc.array(fc.boolean(), { minLength: 8, maxLength: 8 }),
  connectionValues: fc.array(attributeValues('DiagramModelArchimateConnection'), { maxLength: 8 }),
  bendpoints: fc.array(fc.array(attributeValues('DiagramModelBendpoint'), { maxLength: 2 }), {
    maxLength: 8,
  }),
  plainConnections: fc.array(fc.tuple(fc.nat(), fc.nat()), { maxLength: 2 }),
  folderDepth,
});

export interface ModelPlan {
  readonly values: Record<string, unknown>;
  /** The starts of the IDs, taken in turn; at least one. */
  readonly idStarts: readonly string[];
  readonly elements: readonly ConceptPlan[];
  readonly relationships: readonly ConceptPlan[];
  readonly views: readonly ViewPlan[];
  readonly profileImages: readonly (string | undefined)[];
  readonly metadata: readonly ModelObject[] | undefined;
  readonly properties: readonly ModelObject[];
  readonly features: readonly ModelObject[];
}

/** A plan of a model; {@link buildModel} turns it into the model. */
export const modelPlan: fc.Arbitrary<ModelPlan> = fc.record({
  values: attributeValues('ArchimateModel'),
  idStarts: fc.array(idStart, { minLength: 1, maxLength: 4 }),
  elements: fc.array(conceptPlan(ELEMENT_TYPES), { maxLength: 8 }),
  relationships: fc.array(conceptPlan(RELATIONSHIP_TYPES), { maxLength: 8 }),
  views: fc.array(viewPlan, { maxLength: 3 }),
  profileImages: fc.array(fc.option(xmlText(), { nil: undefined }), { maxLength: 3 }),
  metadata: fc.option(fc.array(property, { maxLength: 2 }), { nil: undefined }),
  properties,
  features,
});

/**
 * Builds the model of a plan, with IDs `<start>-1`, `<start>-2`, … in the order of creation, the
 * starts of the plan taken in turn. The number after the last `-` keeps the IDs apart.
 */
export function buildModel(plan: ModelPlan): ArchimateModel {
  let next = 0;
  const newId = () => {
    const start = plan.idStarts[next % plan.idStarts.length] ?? 'id';
    return `${start}-${String(++next)}`;
  };
  const options = { newId };
  const model = createModel('', options);
  /** Per top-level folder, what lies at each depth below it: `levels[0]` in the folder itself. */
  const folders = new Map<string, { folder: Folder; levels: ModelObject[][] }>(
    model.folders.map((folder) => [folder.type, { folder, levels: [[]] }]),
  );
  const place = (object: ModelObject, type: string, depth: number) => {
    const entry = folders.get(type);
    if (entry !== undefined) {
      (entry.levels[depth] ??= []).push(object);
    }
  };

  // Profiles: one per element class that a planned element wants, as far as there are images.
  const profiles: ModelObject[] = [];
  const profileOf = new Map<string, string>();
  const concepts: { id: string; eClass: string }[] = [];
  const conceptObjects: AnyArchimateConcept[] = [];

  const addConcept = (concept: ConceptPlan, extra: Record<string, unknown>) => {
    const id = newId();
    let profileIds: string[] = [];
    if (concept.profiled && plan.profileImages.length > profileOf.size) {
      let profileId = profileOf.get(concept.eClass);
      if (profileId === undefined) {
        const imagePath = plan.profileImages[profileOf.size];
        profileId = newId();
        profiles.push(
          createObject('Profile', {
            id: profileId,
            name: concept.eClass,
            conceptType: concept.eClass,
            ...(imagePath === undefined ? {} : { imagePath }),
          }),
        );
        profileOf.set(concept.eClass, profileId);
      }
      profileIds = [profileId];
    }
    const object = createObject(
      concept.eClass as ModelClassName,
      {
        ...concept.values,
        ...extra,
        id,
        profiles: profileIds,
        properties: concept.properties,
        features: concept.features,
      },
      options,
    ) as AnyArchimateConcept;
    concepts.push({ id, eClass: concept.eClass });
    conceptObjects.push(object);
    place(object, defaultFolderType(concept.eClass) ?? 'other', concept.folderDepth);
  };

  for (const element of plan.elements) {
    addConcept(element, {});
  }
  const elementCount = concepts.length;
  for (const relationship of plan.relationships) {
    if (concepts.length === 0) {
      break;
    }
    const [source, target] = relationship.ends;
    addConcept(relationship, {
      source: concepts[source % concepts.length]?.id,
      target: concepts[target % concepts.length]?.id,
    });
  }
  const relationships = conceptObjects.slice(elementCount);

  // Views: their IDs first, so that view references can point to any of them.
  const viewIds = plan.views.map(() => newId());
  plan.views.forEach((view, viewIndex) => {
    const elementObjects = new Map<string, string>(); // element ID -> first diagram object ID
    const allObjects: AnyDiagramModelObject[] = [];
    const build = (object: ObjectPlan): AnyDiagramModelObject => {
      const id = newId();
      const bounds = createObject('Bounds', object.bounds);
      const children = object.children.map(build);
      const common = { ...object.values, id, bounds, features: object.features };
      let result: AnyDiagramModelObject;
      if (object.kind === 'element' && elementCount > 0) {
        const element = concepts[object.element % elementCount]?.id ?? '';
        if (!elementObjects.has(element)) {
          elementObjects.set(element, id);
        }
        result = createObject('DiagramModelArchimateObject', {
          ...common,
          archimateElement: element,
          children,
        } as never);
      } else if (object.kind === 'group' || object.kind === 'element') {
        // Without elements, an element object becomes a group with the values that a group has.
        const groupFeatures = new Set(allFeatures('DiagramModelGroup').map((item) => item.name));
        result = createObject('DiagramModelGroup', {
          ...Object.fromEntries(Object.entries(common).filter(([name]) => groupFeatures.has(name))),
          properties: object.properties,
          children,
        } as never);
      } else if (object.kind === 'note') {
        result = createObject('DiagramModelNote', {
          ...common,
          properties: object.properties,
        } as never);
      } else if (object.kind === 'reference') {
        result = createObject('DiagramModelReference', {
          ...common,
          referencedModel: viewIds[object.element % viewIds.length],
        } as never);
      } else {
        result = createObject('DiagramModelImage', {
          ...common,
          properties: object.properties,
        } as never);
      }
      allObjects.push(result);
      return result;
    };
    const children = view.objects.map(build);

    // Connections: from the first diagram object of the source to that of the target.
    const outgoing = new Map<string, ModelObject[]>();
    const incoming = new Map<string, string[]>();
    const connect = (sourceId: string, targetId: string, connection: ModelObject) => {
      outgoing.set(sourceId, [...(outgoing.get(sourceId) ?? []), connection]);
      incoming.set(targetId, [
        ...(incoming.get(targetId) ?? []),
        (connection as { id: string }).id,
      ]);
    };
    relationships.forEach((relationship, index) => {
      const { source, target } = relationship as { source?: string; target?: string };
      const sourceObject = elementObjects.get(source ?? '');
      const targetObject = elementObjects.get(target ?? '');
      if (
        view.connections[index] !== true ||
        sourceObject === undefined ||
        targetObject === undefined
      ) {
        return;
      }
      const connection = createObject('DiagramModelArchimateConnection', {
        ...(view.connectionValues[index] ?? {}),
        id: newId(),
        source: sourceObject,
        target: targetObject,
        archimateRelationship: relationship.id,
        bendpoints: (view.bendpoints[index] ?? []).map((values) =>
          createObject('DiagramModelBendpoint', values),
        ),
      });
      connect(sourceObject, targetObject, connection);
    });
    for (const [from, to] of view.plainConnections) {
      const source = allObjects[from % Math.max(allObjects.length, 1)];
      const target = allObjects[to % Math.max(allObjects.length, 1)];
      if (source !== undefined && target !== undefined) {
        connect(
          source.id,
          target.id,
          createObject('DiagramModelConnection', {
            id: newId(),
            source: source.id,
            target: target.id,
          }),
        );
      }
    }
    const withConnections = (object: AnyDiagramModelObject): AnyDiagramModelObject => ({
      ...object,
      sourceConnections: (outgoing.get(object.id) ?? []) as never,
      targetConnections: incoming.get(object.id) ?? [],
      ...('children' in object ? { children: object.children.map(withConnections) } : {}),
    });
    const diagram = createObject('ArchimateDiagramModel', {
      ...view.values,
      id: viewIds[viewIndex] ?? newId(),
      children: children.map(withConnections),
    }) as AnyDiagramModel;
    place(diagram, 'diagrams', view.folderDepth);
  });

  const topFolders = model.folders.map((folder) => {
    const entry = folders.get(folder.type);
    if (entry === undefined) {
      return folder;
    }
    // One folder per level down to the deepest object, each in the one above it; a level that
    // holds nothing is an empty folder on the way down.
    let below: Folder[] = [];
    for (let depth = entry.levels.length - 1; depth >= 1; depth--) {
      below = [
        createObject('Folder', {
          id: newId(),
          name: `Sub ${folderTypeLabel(folder.type)} ${String(depth)}`,
          folders: below,
          elements: (entry.levels[depth] ?? []) as never,
        }),
      ];
    }
    return { ...folder, folders: below, elements: (entry.levels[0] ?? []) as never };
  });

  return createObject('ArchimateModel', {
    ...plan.values,
    id: model.id,
    version: ARCHI_MODEL_VERSION,
    folders: topFolders,
    profiles: profiles as never,
    properties: plan.properties as never,
    features: plan.features as never,
    ...(plan.metadata === undefined
      ? {}
      : { metadata: createObject('Metadata', { entries: plan.metadata as never }) }),
  });
}

/** Complete, valid models. */
export const archimateModel: fc.Arbitrary<ArchimateModel> = modelPlan.map(buildModel);
