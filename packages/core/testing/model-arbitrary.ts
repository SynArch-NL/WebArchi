// fast-check arbitraries of complete, valid models for property-based tests: every concept and
// view in a fitting folder, relationships between existing concepts, views with nested diagram
// objects, groups, notes, references, images, and connections whose ends show the relationship's
// ends, profiles, properties, features, and metadata. Every attribute gets random values of its
// type, and text includes the characters that XML has to escape.
//
// The models pass checkModel, so they can be written as .archimate files and stored.

import fc from 'fast-check';

import {
  ARCHI_MODEL_VERSION,
  ELEMENT_TYPES,
  METAMODEL_ENUMS,
  RELATIONSHIP_TYPES,
  allFeatures,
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
const feature = fc
  .record({ name: xmlText(), value: xmlText() })
  .map((values) => createObject('Feature', values));
const properties = fc.array(property, { maxLength: 2 });
const features = fc.array(feature, { maxLength: 2 });

interface ConceptPlan {
  readonly eClass: string;
  readonly values: Record<string, unknown>;
  /** For a relationship: indexes of its source and target among the concepts before it. */
  readonly ends: readonly [number, number];
  readonly inSubfolder: boolean;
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
      inSubfolder: fc.boolean(),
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
  readonly inSubfolder: boolean;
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
  inSubfolder: fc.boolean(),
});

export interface ModelPlan {
  readonly values: Record<string, unknown>;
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
  elements: fc.array(conceptPlan(ELEMENT_TYPES), { maxLength: 8 }),
  relationships: fc.array(conceptPlan(RELATIONSHIP_TYPES), { maxLength: 8 }),
  views: fc.array(viewPlan, { maxLength: 3 }),
  profileImages: fc.array(fc.option(xmlText(), { nil: undefined }), { maxLength: 3 }),
  metadata: fc.option(fc.array(property, { maxLength: 2 }), { nil: undefined }),
  properties,
  features,
});

/** Builds the model of a plan, with IDs `id-1`, `id-2`, … in the order of creation. */
export function buildModel(plan: ModelPlan): ArchimateModel {
  let next = 0;
  const newId = () => `id-${String(++next)}`;
  const options = { newId };
  const model = createModel('', options);
  const folders = new Map<string, { folder: Folder; contents: ModelObject[]; sub: ModelObject[] }>(
    model.folders.map((folder) => [folder.type, { folder, contents: [], sub: [] }]),
  );
  const place = (object: ModelObject, type: string, inSubfolder: boolean) => {
    const entry = folders.get(type);
    if (entry !== undefined) {
      (inSubfolder ? entry.sub : entry.contents).push(object);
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
    place(object, defaultFolderType(concept.eClass) ?? 'other', concept.inSubfolder);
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
    place(diagram, 'diagrams', view.inSubfolder);
  });

  const topFolders = model.folders.map((folder) => {
    const entry = folders.get(folder.type);
    if (entry === undefined) {
      return folder;
    }
    const subfolders =
      entry.sub.length === 0
        ? []
        : [
            createObject('Folder', {
              id: newId(),
              name: `Sub ${folderTypeLabel(folder.type)}`,
              elements: entry.sub as never,
            }),
          ];
    return { ...folder, folders: subfolders, elements: entry.contents as never };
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
