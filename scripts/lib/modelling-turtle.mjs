// Renders the RDF mapping built by rdf-mapping.mjs as Turtle assets of packages/semantic-install:
// the mdl: vocabulary of the modelling tool and the SHACL Core shapes of the stored tool structure
// (ADR-0005, ADR-0007).

import { MDL_NAMESPACE } from '../../packages/core/src/namespaces.ts';
import { header, literalConstraint, prefixes, statement, str, words } from './metamodel-turtle.mjs';
import { STRUCTURE, buildRdfMapping, localName } from './rdf-mapping.mjs';

/** Comments of classes, by their RDF class. */
const CLASS_COMMENTS = new Map([
  [STRUCTURE.modelClass, 'An ArchiMate model, as one .archimate file in Archi.'],
  [
    STRUCTURE.templateClass,
    'A model kept as a template for new models, as one .architemplate file in Archi. Its model ' +
      'resource has both classes; the name and description of the template are dcterms:title ' +
      'and dcterms:abstract, as they may differ from the name and purpose of its model, and its ' +
      'thumbnails are images under Thumbnails/.',
  ],
  [
    STRUCTURE.imageClass,
    'An image of a model, as a file in the images/ folder of an .archimate archive. Diagram ' +
      'objects and profiles refer to it with mdl:imagePath. An SVG image is stored as its SVG ' +
      'source (mdl:imageSvg), any other image as its bytes (mdl:imageData).',
  ],
]);

/** Labels of predicates that differ from the words of their name. */
const PROPERTY_LABELS = new Map([['mdl:archiId', 'Archi ID']]);

/** Comments of predicates. */
const PROPERTY_COMMENTS = new Map([
  [
    STRUCTURE.model,
    'The model that a resource belongs to. Every resource of a model has exactly one, because ' +
      'OneDB has no named graphs to separate models.',
  ],
  [
    'mdl:archiId',
    'The ID of the object in Archi, unique within its model. It is kept so that an export ' +
      'produces a recognisable .archimate file.',
  ],
  [
    STRUCTURE.container,
    'The resource that contains this one: the model of a profile or metadata, the model or ' +
      'folder of a folder, the folder of a concept or view, the view or diagram object of a diagram object, the source of a ' +
      'connection, and the owner of a property, feature, bendpoint, or metadata entry. The list ' +
      'that a resource is in follows from its class.',
  ],
  [
    STRUCTURE.position,
    'The place of a resource in the list of its container, from 0: the order of folder contents, ' +
      'diagram children (the z-order), connections, bendpoints, properties, features, and ' +
      'metadata entries.',
  ],
  [
    STRUCTURE.targetPosition,
    'The place of a connection in the list of connections that end at its target, from 0. ' +
      'Archi keeps that list (targetConnections); it is rebuilt from this position.',
  ],
  [STRUCTURE.imagePath, 'The path of an image in the archive, for example images/ab12.png.'],
  [STRUCTURE.imageData, 'The bytes of an image other than SVG, such as PNG or JPEG.'],
  [
    STRUCTURE.imageSvg,
    'The source of an SVG image, as text that reads and compares as SVG code. Its UTF-8 ' +
      'encoding gives back the bytes of the file.',
  ],
  [
    STRUCTURE.lastChangedBy,
    'Who changed the model last: the actor of its last edit. Every edit replaces it, so the ' +
      'dataset holds no history (ADR-0009, ADR-0014).',
  ],
  [STRUCTURE.lastChangedAt, 'When the model was changed last: the time of its last edit.'],
  [
    STRUCTURE.lastOperation,
    'The type of the last edit of the model, as the operations of the app-api name it, for ' +
      'example rename.',
  ],
  [
    STRUCTURE.keyThumbnail,
    'The path of the key thumbnail of a template among its images, for example ' +
      'Thumbnails/1.png, as the manifest of an .architemplate file names it.',
  ],
  ['mdl:folderType', 'The type of a folder (FolderType); user folders have none.'],
  ['mdl:figure', 'The alternative figure of an ArchiMate diagram object (type in Archi).'],
  ['mdl:connectionStyle', 'The line style of a connection (type in Archi).'],
  ['mdl:connectionSource', 'The diagram component that a connection starts at (source in Archi).'],
  ['mdl:connectionTarget', 'The diagram component that a connection ends at (target in Archi).'],
  ['mdl:profile', 'The specialization profile of a concept.'],
]);

/** Structure terms with a minimum of 0 for their integer values. */
const POSITIONS = new Set([STRUCTURE.position, STRUCTURE.targetPosition]);

/** @param {import('./archi-metamodel.mjs').Metamodel} metamodel */
function renderVocabulary(metamodel) {
  const mapping = buildRdfMapping(metamodel);
  const parts = [
    header(
      metamodel,
      'The mdl: vocabulary of the modelling tool: the classes and features of archimate.ecore ' +
        'outside the ArchiMate language, and the structure of stored models (ADR-0005, ADR-0007).',
    ),
    prefixes(['am', 'dcterms', 'mdl', 'owl', 'rdfs', 'skos', 'xsd']),
    statement(`<${MDL_NAMESPACE.slice(0, -1)}>`, [
      ['a', 'owl:Ontology'],
      ['rdfs:label', str('Modelling tool')],
      [
        'rdfs:comment',
        str(
          'Models and the other tool-level terms around ArchiMate concepts: folders, profiles, ' +
            'views, diagram components, properties, features, metadata, and images, and the ' +
            'structure in which they are stored. Generated from Archi.',
        ),
      ],
      ['dcterms:source', `<https://github.com/archimatetool/archi/tree/${metamodel.archiCommit}>`],
    ]),
    '# Classes\n',
  ];

  const toolClasses = mapping.classes.filter((eClass) => !eClass.concept);
  for (const eClass of [
    ...toolClasses,
    { term: STRUCTURE.imageClass, superTypes: /** @type {string[]} */ ([]) },
    { term: STRUCTURE.templateClass, superTypes: [STRUCTURE.modelClass] },
  ]) {
    const comment = CLASS_COMMENTS.get(eClass.term);
    parts.push(
      statement(eClass.term, [
        ['a', 'owl:Class'],
        ['rdfs:label', str(words(localName(eClass.term)))],
        ['rdfs:comment', comment === undefined ? [] : [str(comment)]],
        ['rdfs:subClassOf', eClass.superTypes],
      ]),
    );
  }

  parts.push('# Properties\n');
  for (const predicate of mapping.predicates) {
    const comment = PROPERTY_COMMENTS.get(predicate.term);
    parts.push(
      statement(predicate.term, [
        ['a', predicate.object ? 'owl:ObjectProperty' : 'owl:DatatypeProperty'],
        [
          'rdfs:label',
          str(
            PROPERTY_LABELS.get(predicate.term) ??
              words(localName(predicate.term), { lowerCase: true }),
          ),
        ],
        ['rdfs:comment', comment === undefined ? [] : [str(comment)]],
        ['rdfs:domain', predicate.domain === undefined ? [] : [predicate.domain]],
        ['rdfs:range', predicate.range === undefined ? [] : [predicate.range]],
      ]),
    );
  }

  parts.push('# Value lists\n');
  for (const list of mapping.valueLists) {
    parts.push(
      statement(list.scheme, [
        ['a', 'skos:ConceptScheme'],
        ['rdfs:label', str(list.label)],
      ]),
    );
    for (const concept of list.concepts) {
      parts.push(
        statement(concept.term, [
          ['a', 'skos:Concept'],
          ['skos:inScheme', list.scheme],
          ['skos:prefLabel', str(concept.label)],
          ['skos:notation', str(concept.notation)],
        ]),
      );
    }
  }
  return parts.join('\n');
}

/**
 * The constraints on the values of a predicate.
 * @param {import('./rdf-mapping.mjs').RdfPredicate} predicate
 * @returns {[string, string][]}
 */
function valueConstraints(predicate) {
  if (predicate.values !== undefined) {
    return [['sh:in', `( ${predicate.values.join(' ')} )`]];
  }
  if (predicate.object) {
    return predicate.range === undefined
      ? [['sh:nodeKind', 'sh:IRI']]
      : [['sh:class', predicate.range]];
  }
  /** @type {[string, string][]} */
  const constraints = predicate.range === undefined ? [] : [literalConstraint(predicate.range)];
  if (predicate.term === 'mdl:archiId') {
    constraints.push(['sh:minLength', '1']);
  }
  if (POSITIONS.has(predicate.term)) {
    constraints.push(['sh:minInclusive', '0']);
  }
  return constraints;
}

/**
 * A property shape for a predicate.
 * @param {string} name
 * @param {import('./rdf-mapping.mjs').RdfPredicate} predicate
 * @param {{ required: boolean, targetSubjects?: boolean }} options
 */
function propertyShape(name, predicate, { required, targetSubjects = false }) {
  /** @type {[string, string | string[]][]} */
  const pairs = [['a', 'sh:PropertyShape']];
  if (targetSubjects) {
    pairs.push(['sh:targetSubjectsOf', predicate.term]);
  }
  pairs.push(['sh:path', predicate.term]);
  if (required) {
    pairs.push(['sh:minCount', '1']);
  }
  if (predicate.maxOne) {
    pairs.push(['sh:maxCount', '1']);
  }
  pairs.push(...valueConstraints(predicate));
  return statement(name, pairs);
}

/** @param {import('./archi-metamodel.mjs').Metamodel} metamodel */
function renderShapes(metamodel) {
  const mapping = buildRdfMapping(metamodel);
  const byTerm = new Map(mapping.predicates.map((predicate) => [predicate.term, predicate]));
  /** @type {(term: string) => import('./rdf-mapping.mjs').RdfPredicate} */
  const predicateOf = (term) => {
    const predicate = byTerm.get(term);
    if (predicate === undefined) {
      throw new Error(`${term} is not a predicate of the mapping`);
    }
    return predicate;
  };
  /** The generic predicates are not mdl: terms; their values are strings, at most one. */
  /** @type {(term: string) => import('./rdf-mapping.mjs').RdfPredicate} */
  const genericPredicate = (term) => ({
    term,
    keys: [],
    object: false,
    range: 'xsd:string',
    values: undefined,
    domain: undefined,
    maxOne: true,
  });

  const parts = [
    header(
      metamodel,
      'SHACL Core shapes for the tool structure of model data (ADR-0007). Shapes on classes ' +
        'check what every resource of a class must have; shapes on predicates ' +
        '(sh:targetSubjectsOf) check the other values only where they are stored, so that they ' +
        'add no focus nodes for values left at their default.',
    ),
    prefixes(['am', 'dcterms', 'mdl', 'rdfs', 'sh', 'shape', 'xsd']),
    '# The structure: every resource of a model belongs to one model, every contained resource ' +
      'names its\n# container, and every resource in a list has its position. shape:Concept ' +
      'checks the model of concepts.\n',
  ];

  const toolContained = mapping.contained
    .filter(({ term }) => term.startsWith('mdl:'))
    .map(({ term }) => term);
  for (const [name, targets, term] of [
    ['ModelResource', [...toolContained, STRUCTURE.imageClass], STRUCTURE.model],
    ['Contained', mapping.contained.map(({ term }) => term), STRUCTURE.container],
    [
      'ListMember',
      mapping.contained.filter(({ list }) => list).map(({ term }) => term),
      STRUCTURE.position,
    ],
  ]) {
    const shapeName = `shape:${name}`;
    const property = `${shapeName}-${localName(/** @type {string} */ (term))}`;
    parts.push(
      statement(shapeName, [
        ['a', 'sh:NodeShape'],
        ['sh:targetClass', /** @type {string[]} */ (targets)],
        ['sh:property', property],
      ]),
      propertyShape(property, predicateOf(/** @type {string} */ (term)), { required: true }),
    );
  }

  parts.push(
    '# What every resource of a class must have, and its name and documentation: at most one ' +
      'string\n# each, as for concepts.\n',
  );
  /** @type {Map<string, { name: string, predicate: import('./rdf-mapping.mjs').RdfPredicate, required: boolean }[]>} */
  const byClass = new Map();
  const add = (
    /** @type {string} */ classTerm,
    /** @type {import('./rdf-mapping.mjs').RdfPredicate} */ predicate,
    /** @type {boolean} */ required,
  ) => {
    byClass.set(classTerm, [
      ...(byClass.get(classTerm) ?? []),
      { name: localName(predicate.term), predicate, required },
    ]);
  };
  const toolClassTerms = new Map(
    mapping.classes.filter((eClass) => !eClass.concept).map((eClass) => [eClass.name, eClass.term]),
  );
  for (const feature of mapping.features) {
    const classTerm = toolClassTerms.get(feature.owner);
    const { mapping: featureMapping } = feature;
    if (classTerm === undefined || !('predicate' in featureMapping)) {
      continue;
    }
    if (featureMapping.predicate === 'rdfs:label') {
      add(classTerm, { ...genericPredicate('rdfs:label') }, false);
    } else if (featureMapping.predicate === 'dcterms:description') {
      add(classTerm, { ...genericPredicate('dcterms:description') }, false);
    } else if (feature.required) {
      add(classTerm, predicateOf(featureMapping.predicate), true);
    }
  }
  const targetPosition = predicateOf(STRUCTURE.targetPosition);
  if (targetPosition.domain !== undefined) {
    add(targetPosition.domain, targetPosition, true);
  }
  add(STRUCTURE.imageClass, { ...predicateOf(STRUCTURE.imagePath), domain: undefined }, true);
  // The last change of a model: at most one of each, and only on the model (ADR-0014).
  for (const term of [STRUCTURE.lastChangedBy, STRUCTURE.lastChangedAt, STRUCTURE.lastOperation]) {
    add(STRUCTURE.modelClass, predicateOf(term), false);
  }
  // A template: its name, description, and key thumbnail, at most one string each.
  for (const predicate of [
    genericPredicate('dcterms:title'),
    genericPredicate('dcterms:abstract'),
    predicateOf(STRUCTURE.keyThumbnail),
  ]) {
    add(STRUCTURE.templateClass, predicate, false);
  }
  add(STRUCTURE.imageClass, predicateOf(STRUCTURE.imageData), false);
  add(STRUCTURE.imageClass, predicateOf(STRUCTURE.imageSvg), false);
  // An image has its bytes or its SVG source, not both (ADR-0007, decision K).
  const imageForms = [STRUCTURE.imageData, STRUCTURE.imageSvg].map((term) => ({
    shape: `shape:Image-with${localName(term).slice('image'.length)}`,
    predicate: predicateOf(term),
  }));
  /** @type {Map<string, [string, string | string[]][]>} */
  const nodeConstraints = new Map([
    [STRUCTURE.imageClass, [['sh:xone', `( ${imageForms.map(({ shape }) => shape).join(' ')} )`]]],
  ]);

  for (const [classTerm, properties] of byClass) {
    const shapeName = `shape:${localName(classTerm)}`;
    const names = properties.map(
      ({ name, predicate }) =>
        `${shapeName}-${predicate.term === 'rdfs:label' ? 'label' : predicate.term === 'dcterms:description' ? 'description' : name}`,
    );
    parts.push(
      statement(shapeName, [
        ['a', 'sh:NodeShape'],
        ['sh:targetClass', classTerm],
        ['sh:property', names],
        ...(nodeConstraints.get(classTerm) ?? []),
      ]),
      ...properties.map(({ predicate, required }, index) =>
        propertyShape(/** @type {string} */ (names[index]), predicate, { required }),
      ),
    );
  }
  for (const { shape, predicate } of imageForms) {
    parts.push(
      statement(shape, [
        ['a', 'sh:NodeShape'],
        ['sh:property', `${shape}-present`],
      ]),
      statement(`${shape}-present`, [
        ['a', 'sh:PropertyShape'],
        ['sh:path', predicate.term],
        ['sh:minCount', '1'],
      ]),
    );
  }

  parts.push('# The values of the other features, checked on the resources that store them.\n');
  const requiredTerms = new Set(
    mapping.features.flatMap(({ mapping: featureMapping, required }) =>
      required && 'predicate' in featureMapping ? [featureMapping.predicate] : [],
    ),
  );
  for (const predicate of mapping.predicates) {
    // Structure terms have no `Class.feature` key; the class shapes above check them.
    const fromFeatures = predicate.keys.some((key) => key.includes('.'));
    if (!fromFeatures || requiredTerms.has(predicate.term)) {
      continue;
    }
    parts.push(
      propertyShape(`shape:${localName(predicate.term)}`, predicate, {
        required: false,
        targetSubjects: true,
      }),
    );
  }
  return parts.join('\n');
}

/**
 * Renders the Turtle assets of the tool structure.
 * @param {import('./archi-metamodel.mjs').Metamodel} metamodel
 * @returns {Record<string, string>} file name in the generated asset directory -> Turtle
 */
export function renderModellingAssets(metamodel) {
  return {
    'modelling.ttl': renderVocabulary(metamodel),
    'modelling-shapes.ttl': renderShapes(metamodel),
  };
}
