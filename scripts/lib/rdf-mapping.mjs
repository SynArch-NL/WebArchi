// The RDF mapping of models (ADR-0007), derived from the classes of archimate.ecore: the RDF class
// of every class and how every feature is stored. The mapping table of packages/core
// (rdf-mapping-typescript.mjs) and the mdl: vocabulary and shapes of model data
// (modelling-turtle.mjs) are all rendered from this one description.

import {
  DATATYPES,
  amClassName,
  languageClasses,
  languageProperties,
  words,
} from './metamodel-turtle.mjs';

/** Java interfaces of Archi's implementation without meaning for the data: no mdl: class. */
const TECHNICAL_INTERFACES = new Set(['Adapter', 'Cloneable']);

/** mdl: class names that differ from the archimate.ecore class names. */
const TOOL_CLASS_NAMES = new Map([['ArchimateModel', 'Model']]);

/**
 * mdl: predicates that differ from the feature name (`Class.feature`): a feature name that means
 * different things in different classes is qualified, and a list of references gets a singular.
 */
const TOOL_PROPERTY_NAMES = new Map([
  ['Folder.type', 'folderType'],
  ['DiagramModelArchimateObject.type', 'figure'],
  ['DiagramModelConnection.type', 'connectionStyle'],
  ['DiagramModelConnection.source', 'connectionSource'],
  ['DiagramModelConnection.target', 'connectionTarget'],
  ['Profiles.profiles', 'profile'],
]);

/**
 * mdl: predicates that several features share because they mean the same: the value of a property
 * or feature, the place of the text in a figure or along a connection, and the path of an image in
 * the archive. Any other predicate with more than one feature is a clash, and the generator fails.
 */
const SHARED_PREDICATES = new Map([
  ['value', ['Property.value', 'Feature.value']],
  ['textPosition', ['TextPosition.textPosition', 'DiagramModelConnection.textPosition']],
  ['imagePath', ['DiagramModelImageProvider.imagePath', 'Image.imagePath']],
]);

/** Generic predicates for the name and documentation of every resource (ADR-0006, ADR-0007). */
const GENERIC_PREDICATES = new Map([
  ['name', 'rdfs:label'],
  ['documentation', 'dcterms:description'],
]);

/** Containment features whose objects have no Archi ID: the list segment of their IRIs. */
const SEGMENTS = new Map([
  ['Properties.properties', 'property'],
  ['Features.features', 'feature'],
  ['DiagramModelConnection.bendpoints', 'bendpoint'],
  ['Metadata.entries', 'entry'],
  ['ArchimateModel.metadata', 'metadata'],
]);

/** Containment features whose object is stored as predicates of the container: the bounds. */
const INLINED = new Set(['DiagramModelObject.bounds']);

/**
 * Features that are not stored because they follow from other data: the connections that end at
 * an object are rebuilt from the targets of the connections and `mdl:targetPosition`.
 */
const DERIVED = new Set(['Connectable.targetConnections']);

/** Features that are not stored besides the transient ones: the model version (ADR-0007). */
const OMITTED = new Set(['ArchimateModel.version']);

/**
 * The kind in the IRI of an object with an Archi ID: the first class that the object's class is or
 * inherits from decides.
 * @type {ReadonlyArray<readonly [string, string]>}
 */
const IRI_KINDS = [
  ['ArchimateModel', 'model'],
  ['Folder', 'folder'],
  ['ArchimateConcept', 'concept'],
  ['Profile', 'profile'],
  ['DiagramModel', 'view'],
  ['DiagramModelComponent', 'component'],
];

/**
 * Tool features that every object must have, although archimate.ecore does not require them:
 * Archi's model checker reports them when they are missing (MissingElement, MissingRelationship,
 * MissingConnectionSource, and MissingConnectionTarget).
 */
const REQUIRED_TOOL_FEATURES = new Set([
  'DiagramModelArchimateObject.archimateElement',
  'DiagramModelArchimateConnection.archimateRelationship',
  'DiagramModelConnection.source',
  'DiagramModelConnection.target',
]);

/** Lists that hold at most one value: Archi's model checker reports more (MultipleProfiles). */
const AT_MOST_ONE = new Set(['Profiles.profiles']);

/** Terms of the stored structure that are not features of archimate.ecore (ADR-0007). */
export const STRUCTURE = {
  modelClass: 'mdl:Model',
  imageClass: 'mdl:Image',
  model: 'mdl:model',
  container: 'mdl:container',
  position: 'mdl:position',
  targetPosition: 'mdl:targetPosition',
  imagePath: 'mdl:imagePath',
  imageData: 'mdl:imageData',
  imageSvg: 'mdl:imageSvg',
  // The last change of a model, replaced by every edit (ADR-0009, ADR-0014).
  lastChangedBy: 'mdl:lastChangedBy',
  lastChangedAt: 'mdl:lastChangedAt',
  lastOperation: 'mdl:lastOperation',
  // A model kept as a template (iteration 17): a second class of its model resource, and the path
  // of its key thumbnail among its images.
  templateClass: 'mdl:Template',
  keyThumbnail: 'mdl:keyThumbnail',
};

/** The class of the connections that `mdl:targetPosition` orders, by the derived feature. */
const TARGET_POSITION_FEATURE = 'Connectable.targetConnections';

/**
 * @typedef {object} RdfClass
 * @property {string} name the archimate.ecore class name
 * @property {string} term the RDF class as a prefixed name, for example `mdl:Folder`
 * @property {boolean} concrete
 * @property {boolean} concept whether the class belongs to the ArchiMate language (`am:`)
 * @property {string[]} superTypes the RDF classes of the direct supertypes that have one
 * @property {string | undefined} iriKind the kind in the IRI of an object with an Archi ID
 */

/**
 * @typedef {{ kind: 'literal', predicate: string, datatype: string }
 *   | { kind: 'value', predicate: string, values: { value: string, term: string }[] }
 *   | { kind: 'reference', predicate: string, range: string }
 *   | { kind: 'contained', segment: string | undefined }
 *   | { kind: 'inline' }
 *   | { kind: 'derived' }
 *   | { kind: 'omitted' }} FeatureMapping
 */

/**
 * @typedef {object} RdfFeature
 * @property {string} key `Class.feature` of the declaring class
 * @property {string} owner the declaring class
 * @property {string} name
 * @property {boolean} maxOne whether an object holds at most one value
 * @property {boolean} required whether every object of the class must have a value
 * @property {FeatureMapping} mapping
 */

/**
 * @typedef {object} RdfPredicate
 * @property {string} term the predicate as a prefixed name, for example `mdl:fillColor`
 * @property {string[]} keys the features stored with it (`Class.feature`), or a structure term
 * @property {boolean} object whether its values are resources rather than literals
 * @property {string | undefined} range a datatype, a class, or `skos:Concept` for a value list
 * @property {string[] | undefined} values the terms of the value list
 * @property {string | undefined} domain the RDF class of the resources that use it, if only one
 * @property {boolean} maxOne
 */

/**
 * @typedef {object} RdfMapping
 * @property {RdfClass[]} classes the classes with an RDF class, in archimate.ecore order
 * @property {RdfFeature[]} features every feature, in archimate.ecore order
 * @property {RdfPredicate[]} predicates the mdl: predicates, in order of first use
 * @property {{ term: string, list: boolean }[]} contained the RDF classes of contained objects,
 *   with whether they belong to a list (and so have a position)
 * @property {{ scheme: string, label: string, concepts: { term: string, label: string, notation: string }[] }[]} valueLists
 *   the mdl: value lists
 */

/** `mdl:fillColor` -> `fillColor`. */
export function localName(/** @type {string} */ term) {
  return term.slice(term.indexOf(':') + 1);
}

/**
 * Builds the mapping. Fails on a clash of predicates, a hand-made name for a class or feature that
 * archimate.ecore does not have, and a feature that it cannot map.
 * @param {import('./archi-metamodel.mjs').Metamodel} metamodel
 * @returns {RdfMapping}
 */
export function buildRdfMapping(metamodel) {
  const byName = new Map(metamodel.classes.map((eClass) => [eClass.name, eClass]));
  /** @type {(name: string, superName: string) => boolean} */
  const isSubtypeOf = (name, superName) =>
    name === superName ||
    (byName.get(name)?.superTypes ?? []).some((superType) => isSubtypeOf(superType, superName));
  const isConcrete = (/** @type {string} */ name) => {
    const eClass = byName.get(name);
    return eClass !== undefined && !eClass.abstract && !eClass.interface;
  };

  const keys = new Set(
    metamodel.classes.flatMap((eClass) =>
      [...eClass.attributes, ...eClass.references].map(
        (feature) => `${eClass.name}.${feature.name}`,
      ),
    ),
  );
  const handMadeKeys = [
    ...TOOL_PROPERTY_NAMES.keys(),
    ...[...SHARED_PREDICATES.values()].flat().filter((key) => !key.startsWith('Image.')),
    ...SEGMENTS.keys(),
    ...INLINED,
    ...DERIVED,
    ...OMITTED,
    ...REQUIRED_TOOL_FEATURES,
    ...AT_MOST_ONE,
  ];
  for (const key of handMadeKeys) {
    if (!keys.has(key)) {
      throw new Error(`The RDF mapping names ${key}, which archimate.ecore does not have`);
    }
  }
  for (const name of [
    ...TECHNICAL_INTERFACES,
    ...TOOL_CLASS_NAMES.keys(),
    ...IRI_KINDS.map(([name]) => name),
  ]) {
    if (!byName.has(name)) {
      throw new Error(`The RDF mapping names class ${name}, which archimate.ecore does not have`);
    }
  }

  const conceptNames = new Set(languageClasses(metamodel).map((eClass) => eClass.name));
  /** @type {(key: string) => string[]} */
  const containedTypes = (key) => {
    const [owner, name] = key.split('.');
    const reference = byName.get(owner ?? '')?.references.find((item) => item.name === name);
    return reference?.allowedTypes ?? (reference ? [reference.type] : []);
  };
  const inlinedNames = new Set([...INLINED].flatMap(containedTypes));
  const concreteToolNames = metamodel.classes
    .filter(
      (eClass) =>
        isConcrete(eClass.name) && !conceptNames.has(eClass.name) && !inlinedNames.has(eClass.name),
    )
    .map((eClass) => eClass.name);
  const toolNames = new Set(
    metamodel.classes
      .filter(
        (eClass) =>
          !conceptNames.has(eClass.name) &&
          !TECHNICAL_INTERFACES.has(eClass.name) &&
          concreteToolNames.some((name) => isSubtypeOf(name, eClass.name)),
      )
      .map((eClass) => eClass.name),
  );
  for (const name of TECHNICAL_INTERFACES) {
    const eClass = byName.get(name);
    if (eClass && eClass.attributes.length + eClass.references.length > 0) {
      throw new Error(`${name} declares features, so it cannot be left out of the mdl: vocabulary`);
    }
  }

  /** @type {(name: string) => string | undefined} */
  const classTerm = (name) => {
    if (conceptNames.has(name)) {
      return `am:${amClassName(name)}`;
    }
    return toolNames.has(name) ? `mdl:${TOOL_CLASS_NAMES.get(name) ?? name}` : undefined;
  };

  /** @type {RdfClass[]} */
  const classes = metamodel.classes
    .filter((eClass) => classTerm(eClass.name) !== undefined)
    .map((eClass) => {
      const concrete = isConcrete(eClass.name);
      const identifiable = isSubtypeOf(eClass.name, 'Identifier');
      const iriKind =
        concrete && identifiable
          ? IRI_KINDS.find(([name]) => isSubtypeOf(eClass.name, name))?.[1]
          : undefined;
      if (concrete && identifiable && iriKind === undefined) {
        throw new Error(`${eClass.name} has an Archi ID but no kind for its IRI`);
      }
      const concept = conceptNames.has(eClass.name);
      return {
        name: eClass.name,
        term: /** @type {string} */ (classTerm(eClass.name)),
        concrete,
        concept,
        // The am: hierarchy keeps only its own supertypes (ADR-0006), the mdl: hierarchy too.
        superTypes: eClass.superTypes
          .filter((superType) => conceptNames.has(superType) === concept)
          .flatMap((superType) => classTerm(superType) ?? []),
        iriKind,
      };
    });

  const language = new Map(
    languageProperties(metamodel).map((property) => [property.key, property]),
  );
  const enums = new Map(metamodel.enums.map((eEnum) => [eEnum.name, eEnum]));
  /** @type {RdfMapping['valueLists']} */
  const valueLists = [];

  /**
   * @param {string} owner
   * @param {import('./archi-metamodel.mjs').MetamodelAttribute | import('./archi-metamodel.mjs').MetamodelReference} feature
   * @returns {FeatureMapping}
   */
  function mapFeature(owner, feature) {
    const key = `${owner}.${feature.name}`;
    // A feature of a class that no concrete class inherits (Lockable) cannot hold data.
    const used = metamodel.classes.some(
      (eClass) => isConcrete(eClass.name) && isSubtypeOf(eClass.name, owner),
    );
    if (feature.transient || OMITTED.has(key) || !used) {
      return { kind: 'omitted' };
    }
    if (DERIVED.has(key)) {
      return { kind: 'derived' };
    }
    if (INLINED.has(key)) {
      return { kind: 'inline' };
    }
    if ('containment' in feature && feature.containment) {
      const identifiable = containedTypes(key).every((type) => isSubtypeOf(type, 'Identifier'));
      const segment = SEGMENTS.get(key);
      if (!identifiable && segment === undefined) {
        throw new Error(`${key} holds objects without an Archi ID, but has no IRI segment`);
      }
      if (identifiable && segment !== undefined) {
        throw new Error(`${key} holds objects with an Archi ID, so it needs no IRI segment`);
      }
      return { kind: 'contained', segment };
    }
    const property = language.get(key);
    if (property) {
      const predicate = `am:${property.name}`;
      if (property.valueList) {
        const { concept, values } = property.valueList;
        return {
          kind: 'value',
          predicate,
          values: values.map(({ name, notation }) => ({
            value: notation,
            term: `am:${concept}-${name}`,
          })),
        };
      }
      if (property.isReference) {
        return { kind: 'reference', predicate, range: /** @type {string} */ (property.range) };
      }
      return { kind: 'literal', predicate, datatype: /** @type {string} */ (property.range) };
    }
    if ('id' in feature && feature.id) {
      return { kind: 'literal', predicate: 'mdl:archiId', datatype: 'xsd:string' };
    }
    const generic = GENERIC_PREDICATES.get(feature.name);
    if (generic !== undefined && feature.type === 'EString') {
      return { kind: 'literal', predicate: generic, datatype: 'xsd:string' };
    }
    const predicate = `mdl:${TOOL_PROPERTY_NAMES.get(key) ?? feature.name}`;
    if ('containment' in feature) {
      const range = classTerm(feature.type);
      if (range === undefined) {
        throw new Error(`${key} refers to ${feature.type}, which has no RDF class`);
      }
      return { kind: 'reference', predicate, range };
    }
    const datatype = DATATYPES.get(feature.type);
    if (datatype !== undefined) {
      return { kind: 'literal', predicate, datatype };
    }
    const eEnum = enums.get(feature.type);
    if (eEnum !== undefined) {
      if (!valueLists.some((list) => list.scheme === `mdl:${eEnum.name}s`)) {
        const labels = new Map(
          eEnum.name === 'FolderType'
            ? metamodel.folderTypes.map(({ name, label }) => [name, label])
            : [],
        );
        valueLists.push({
          scheme: `mdl:${eEnum.name}s`,
          label: `${words(eEnum.name, { lowerCase: true }).replace(/^./, (first) => first.toUpperCase())}s`,
          concepts: eEnum.literals.map(({ name, literal }) => ({
            term: `mdl:${eEnum.name}-${name}`,
            label: labels.get(name) ?? name,
            notation: literal,
          })),
        });
      }
      return {
        kind: 'value',
        predicate,
        values: eEnum.literals.map(({ name, literal }) => ({
          value: literal,
          term: `mdl:${eEnum.name}-${name}`,
        })),
      };
    }
    throw new Error(`${key} has the type ${feature.type}, which the RDF mapping cannot store`);
  }

  /** @type {RdfFeature[]} */
  const features = metamodel.classes.flatMap((eClass) =>
    eClass.featureOrder.map((name) => {
      const feature =
        eClass.attributes.find((item) => item.name === name) ??
        eClass.references.find((item) => item.name === name);
      if (feature === undefined) {
        throw new Error(`${eClass.name}.${name} is in the feature order but not in the class`);
      }
      const key = `${eClass.name}.${name}`;
      return {
        key,
        owner: eClass.name,
        name,
        maxOne: !feature.many || AT_MOST_ONE.has(key),
        // An attribute with a default is left out at its default value, so it is never required.
        required:
          (feature.required && !('defaultValue' in feature && feature.defaultValue !== null)) ||
          REQUIRED_TOOL_FEATURES.has(key) ||
          ('id' in feature && feature.id) ||
          language.get(key)?.required === true,
        mapping: mapFeature(eClass.name, feature),
      };
    }),
  );

  // The mdl: predicates: one feature each, except the shared ones; the structure terms are
  // predicates of their own.
  const supertypesOfConcepts = new Set(
    metamodel.classes
      .filter(
        (eClass) => !conceptNames.has(eClass.name) && isSubtypeOf('ArchimateConcept', eClass.name),
      )
      .map((eClass) => eClass.name),
  );
  /** @type {Map<string, RdfPredicate>} */
  const predicates = new Map();
  /** @param {RdfPredicate} predicate */
  function addPredicate(predicate) {
    const existing = predicates.get(predicate.term);
    if (existing === undefined) {
      predicates.set(predicate.term, predicate);
      return;
    }
    const allKeys = [...existing.keys, ...predicate.keys];
    const shared = SHARED_PREDICATES.get(localName(predicate.term));
    if (
      shared === undefined ||
      !allKeys.every((key) => shared.includes(key)) ||
      existing.range !== predicate.range ||
      existing.maxOne !== predicate.maxOne
    ) {
      throw new Error(
        `${predicate.term} would store both ${existing.keys.join(', ')} and ` +
          `${predicate.keys.join(', ')}; add a name to TOOL_PROPERTY_NAMES in ` +
          'scripts/lib/rdf-mapping.mjs',
      );
    }
    predicates.set(predicate.term, { ...existing, keys: allKeys, domain: undefined });
  }

  addPredicate({
    term: STRUCTURE.model,
    keys: [STRUCTURE.model],
    object: true,
    range: STRUCTURE.modelClass,
    values: undefined,
    domain: undefined,
    maxOne: true,
  });
  const inlineOwners = new Map(
    [...INLINED].flatMap((key) => containedTypes(key).map((type) => [type, key.split('.')[0]])),
  );
  for (const feature of features) {
    const { mapping } = feature;
    if (!('predicate' in mapping) || !mapping.predicate.startsWith('mdl:')) {
      continue;
    }
    const domainClass = inlineOwners.get(feature.owner) ?? feature.owner;
    addPredicate({
      term: mapping.predicate,
      keys: [feature.key],
      object: mapping.kind !== 'literal',
      range:
        mapping.kind === 'literal'
          ? mapping.datatype
          : mapping.kind === 'reference'
            ? mapping.range
            : 'skos:Concept',
      values: mapping.kind === 'value' ? mapping.values.map(({ term }) => term) : undefined,
      domain:
        mapping.predicate === 'mdl:archiId' || supertypesOfConcepts.has(domainClass)
          ? undefined
          : classTerm(domainClass),
      maxOne: feature.maxOne,
    });
  }
  const targetPositionClass = containedTypes(TARGET_POSITION_FEATURE)[0];
  for (const [term, range, domain] of [
    [STRUCTURE.container, undefined, undefined],
    [STRUCTURE.position, 'xsd:int', undefined],
    [STRUCTURE.targetPosition, 'xsd:int', classTerm(targetPositionClass ?? '')],
    [STRUCTURE.imagePath, 'xsd:string', STRUCTURE.imageClass],
    [STRUCTURE.imageData, 'xsd:hexBinary', STRUCTURE.imageClass],
    [STRUCTURE.imageSvg, 'xsd:string', STRUCTURE.imageClass],
    [STRUCTURE.lastChangedBy, undefined, STRUCTURE.modelClass],
    [STRUCTURE.lastChangedAt, 'xsd:dateTime', STRUCTURE.modelClass],
    [STRUCTURE.lastOperation, 'xsd:string', STRUCTURE.modelClass],
    [STRUCTURE.keyThumbnail, 'xsd:string', STRUCTURE.templateClass],
  ]) {
    addPredicate({
      term: /** @type {string} */ (term),
      keys: [term === STRUCTURE.imagePath ? 'Image.imagePath' : /** @type {string} */ (term)],
      object: range === undefined,
      range,
      values: undefined,
      domain,
      maxOne: true,
    });
  }

  // The classes of contained objects, and whether they are in a list.
  /** @type {Map<string, boolean>} */
  const contained = new Map();
  for (const feature of features) {
    if (feature.mapping.kind !== 'contained') {
      continue;
    }
    for (const type of containedTypes(feature.key)) {
      const term = classTerm(type);
      const list = !feature.maxOne;
      if (term === undefined) {
        throw new Error(`${feature.key} holds ${type}, which has no RDF class`);
      }
      if (contained.has(term) && contained.get(term) !== list) {
        throw new Error(`${type} is contained both in a list and on its own`);
      }
      contained.set(term, list);
    }
  }

  return {
    classes,
    features,
    predicates: [...predicates.values()],
    contained: [...contained].map(([term, list]) => ({ term, list })),
    valueLists,
  };
}
