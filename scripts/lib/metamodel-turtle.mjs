// Renders the metamodel built by archi-metamodel.mjs as the Turtle assets of
// packages/semantic-install: the am: vocabulary, the relationship rules and viewpoints as data,
// and the SHACL Core shapes for model data (ADR-0003, ADR-0005, ADR-0006).

import {
  AM_NAMESPACE,
  MDL_NAMESPACE,
  PURL_ARCHIMATE_NAMESPACE,
  SHAPES_NAMESPACE,
} from '../../packages/core/src/namespaces.ts';
import { ARCHI_DIR, ARCHI_SOURCE_FILES, MATRIX_RELATIONSHIP_CONCEPT } from './archi-metamodel.mjs';

/** Directory of the generated Turtle assets, relative to the repository root. */
export const TURTLE_ASSET_DIR = 'packages/semantic-install/assets/generated';

export const PREFIXES = {
  am: AM_NAMESPACE,
  dcterms: 'http://purl.org/dc/terms/',
  mdl: MDL_NAMESPACE,
  owl: 'http://www.w3.org/2002/07/owl#',
  pam: PURL_ARCHIMATE_NAMESPACE,
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
  sh: 'http://www.w3.org/ns/shacl#',
  shape: SHAPES_NAMESPACE,
  skos: 'http://www.w3.org/2004/02/skos/core#',
  xsd: 'http://www.w3.org/2001/XMLSchema#',
};

/** The root of the ArchiMate language classes in archimate.ecore. */
export const CONCEPT_ROOT = 'ArchimateConcept';

/**
 * am: class names that differ from the archimate.ecore class names: the language roots follow
 * the ArchiMate specification, and the misspelled `DependendencyRelationship` is corrected.
 */
const CLASS_NAMES = new Map([
  ['ArchimateConcept', 'Concept'],
  ['ArchimateElement', 'Element'],
  ['ArchimateRelationship', 'Relationship'],
  ['DependendencyRelationship', 'DependencyRelationship'],
]);

/** am: property names that differ from the archimate.ecore feature names (`Class.feature`). */
const PROPERTY_NAMES = new Map([['Junction.type', 'junctionType']]);

/** Features that every instance must have, although archimate.ecore does not require them. */
const REQUIRED_FEATURES = new Set(['ArchimateRelationship.source', 'ArchimateRelationship.target']);

export const DATATYPES = new Map([
  ['EString', 'xsd:string'],
  ['EBoolean', 'xsd:boolean'],
  ['EInt', 'xsd:int'],
]);

/**
 * The SHACL constraint on literals of a datatype, as a predicate-object pair.
 *
 * Text is only checked to be a literal: shacl-engine 1.1.3, which HealthyData validates with,
 * checks `xsd:string` with the pattern of rdf-validation 0.1.1, which lacks the Unicode flag and so
 * refuses every character outside the Basic Multilingual Plane, such as an emoji. A name with an
 * emoji would be refused. HealthyData's lockfile holds 0.1.1, and so does the override in
 * pnpm-workspace.yaml for the tests; 0.1.2 adds the flag. packages/model-rdf writes text as `xsd:string` and refuses other
 * datatypes when it reads.
 *
 * The bytes of an image (`xsd:hexBinary`, `mdl:imageData`) are only checked to be a literal too,
 * until HealthyData's `main` validates them of any size (SynArch-NL/HealthyData#89; the revert is
 * #ISSUE-revert): rdf-validation 0.1.1 checks `xsd:hexBinary` with the pattern
 * `^(([0-9a-fA-F]{2})*)$`, which overflows the stack from 4,194,288 bytes, so HealthyData refuses
 * an image from about 4 MiB with `503`. The app-api writes only hexadecimal that it made from
 * bytes, and HealthyData checks the digits itself when it stores the value. Other datatypes keep
 * `sh:datatype`.
 * @param {string} datatype a prefixed name, for example `xsd:int`
 * @returns {[string, string]}
 */
export function literalConstraint(datatype) {
  return datatype === 'xsd:string' || datatype === 'xsd:hexBinary'
    ? ['sh:nodeKind', 'sh:Literal']
    : ['sh:datatype', datatype];
}

/** The class name in the am: vocabulary of an archimate.ecore class or the matrix pseudo concept. */
export function amClassName(/** @type {string} */ ecoreName) {
  if (ecoreName === MATRIX_RELATIONSHIP_CONCEPT) {
    return 'Relationship';
  }
  return CLASS_NAMES.get(ecoreName) ?? ecoreName;
}

const am = (/** @type {string} */ name) => `am:${name}`;

const ESCAPES = new Map([
  ['\n', '\\n'],
  ['\r', '\\r'],
  ['\t', '\\t'],
  ['\b', '\\b'],
  ['\f', '\\f'],
  ['"', '\\"'],
  ['\\', '\\\\'],
]);

/**
 * A Turtle string literal. Quotes, backslashes, and all control characters are escaped, the
 * latter as \\uXXXX when Turtle has no short escape for them.
 */
export function str(/** @type {string} */ value) {
  // eslint-disable-next-line no-control-regex
  const escaped = value.replace(/[\u0000-\u001f\u007f"\\]/g, (character) => {
    return (
      ESCAPES.get(character) ??
      `\\u${character.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`
    );
  });
  return `"${escaped}"`;
}

/** `BusinessActor` -> `Business Actor`, `accessType` -> `access type`. */
export function words(/** @type {string} */ name, { lowerCase = false } = {}) {
  const spaced = name.replace(/([a-z])([A-Z])/g, '$1 $2');
  return lowerCase ? spaced.toLowerCase() : spaced;
}

/**
 * One Turtle statement: a subject with its predicate-object pairs.
 * @param {string} subject
 * @param {[string, string | string[]][]} pairs objects as Turtle terms
 */
export function statement(subject, pairs) {
  const lines = pairs
    .filter(([, object]) => !Array.isArray(object) || object.length > 0)
    .map(([predicate, object]) => {
      const objects = Array.isArray(object) ? object : [object];
      const rendered =
        objects.length > 3 ? `\n        ${objects.join(',\n        ')}` : ` ${objects.join(', ')}`;
      return `    ${predicate}${rendered}`;
    });
  return `${subject}\n${lines.join(' ;\n')} .\n`;
}

/** @param {(keyof typeof PREFIXES)[]} names */
export function prefixes(names) {
  return `${names.map((name) => `@prefix ${name}: <${PREFIXES[name]}> .`).join('\n')}\n`;
}

/** @param {import('./archi-metamodel.mjs').Metamodel} metamodel @param {string} description */
export function header(metamodel, description) {
  const sources = Object.values(ARCHI_SOURCE_FILES)
    .map((file) => `#   ${file}`)
    .join('\n');
  return `# ${description}
#
# Generated by scripts/generate-metamodel.mjs. Do not edit by hand: change the generator or the
# Archi source and run \`pnpm generate:metamodel\`.
#
# Derived from Archi (https://github.com/archimatetool/archi) at ${metamodel.archiCommit},
# MIT licence: ${metamodel.archiCopyright}.
# The full notice is in THIRD_PARTY_NOTICES.md. Sources, relative to ${ARCHI_DIR}/:
${sources}
`;
}

/**
 * @param {import('./archi-metamodel.mjs').Metamodel} metamodel
 * @returns {import('./archi-metamodel.mjs').MetamodelClass[]} the language classes: the concept
 *   root and all its subtypes, in archimate.ecore order
 */
export function languageClasses(metamodel) {
  const byName = new Map(metamodel.classes.map((eClass) => [eClass.name, eClass]));
  /** @type {(name: string) => boolean} */
  const isConcept = (name) =>
    name === CONCEPT_ROOT || (byName.get(name)?.superTypes ?? []).some(isConcept);
  return metamodel.classes.filter((eClass) => isConcept(eClass.name));
}

/**
 * The value lists of the language, keyed by `Class.feature`.
 * @param {import('./archi-metamodel.mjs').Metamodel} metamodel
 */
function valueLists(metamodel) {
  return new Map([
    [
      'AccessRelationship.accessType',
      {
        scheme: 'AccessTypes',
        label: 'Access types',
        concept: 'AccessType',
        values: metamodel.accessTypes.map(({ name, value }) => ({ name, notation: String(value) })),
      },
    ],
    [
      'Junction.type',
      {
        scheme: 'JunctionTypes',
        label: 'Junction types',
        concept: 'JunctionType',
        values: metamodel.junctionTypes.map(({ name, value }) => ({ name, notation: value })),
      },
    ],
  ]);
}

/**
 * The language properties: the features that the language classes declare themselves.
 * @param {import('./archi-metamodel.mjs').Metamodel} metamodel
 */
export function languageProperties(metamodel) {
  const lists = valueLists(metamodel);
  const properties = languageClasses(metamodel).flatMap((eClass) =>
    [...eClass.attributes, ...eClass.references].map((feature) => {
      const key = `${eClass.name}.${feature.name}`;
      const isReference = 'containment' in feature;
      return {
        key,
        domain: amClassName(eClass.name),
        name: PROPERTY_NAMES.get(key) ?? feature.name,
        many: feature.many,
        required: feature.required || REQUIRED_FEATURES.has(key),
        valueList: lists.get(key),
        range: isReference ? am(amClassName(feature.type)) : DATATYPES.get(feature.type),
        isReference,
      };
    }),
  );
  // One am: property per name: a second domain would mean the intersection of both classes.
  const seen = new Map();
  for (const property of properties) {
    const other = seen.get(property.name);
    if (other !== undefined) {
      throw new Error(
        `am:${property.name} would be declared by both ${other} and ${property.key}; ` +
          'add a name to PROPERTY_NAMES in scripts/lib/metamodel-turtle.mjs',
      );
    }
    seen.set(property.name, property.key);
  }
  return properties;
}

/** @param {import('./archi-metamodel.mjs').Metamodel} metamodel */
function renderVocabulary(metamodel) {
  const defaultNames = new Map(metamodel.defaultNames.map(({ type, name }) => [type, name]));
  const concrete = new Set([...metamodel.elementTypes, ...metamodel.relationshipTypes]);
  const purlName = (/** @type {string} */ type) =>
    metamodel.relationshipTypes.includes(type)
      ? type.charAt(0).toLowerCase() + type.slice(1, -'Relationship'.length)
      : type;
  const parts = [
    header(metamodel, 'The am: vocabulary of the ArchiMate language (ADR-0005, ADR-0006).'),
    prefixes(['am', 'dcterms', 'owl', 'pam', 'rdfs', 'skos', 'xsd']),
    statement(`<${AM_NAMESPACE.slice(0, -1)}>`, [
      ['a', 'owl:Ontology'],
      ['rdfs:label', str('ArchiMate language')],
      [
        'rdfs:comment',
        str(
          'Concept classes, relationship rules, viewpoints, and value lists of the ArchiMate ' +
            'language, generated from Archi.',
        ),
      ],
      ['dcterms:source', `<https://github.com/archimatetool/archi/tree/${metamodel.archiCommit}>`],
      [
        'owl:versionInfo',
        str(
          `relationships.xml ${metamodel.relationshipMatrix.version}, ` +
            `viewpoints.xml ${metamodel.viewpoints.version}`,
        ),
      ],
    ]),
    '# Concept classes\n',
  ];

  const language = languageClasses(metamodel);
  const languageNames = new Set(language.map((eClass) => eClass.name));
  for (const eClass of language) {
    const name = amClassName(eClass.name);
    // Supertypes outside the language (Nameable, Properties, …) are tool-level interfaces.
    const superTypes = eClass.superTypes
      .filter((superType) => languageNames.has(superType))
      .map((superType) => am(amClassName(superType)));
    parts.push(
      statement(am(name), [
        ['a', 'owl:Class'],
        ['rdfs:label', str(defaultNames.get(eClass.name) ?? words(name))],
        ['rdfs:subClassOf', superTypes],
        ['skos:exactMatch', concrete.has(eClass.name) ? [`pam:${purlName(eClass.name)}`] : []],
      ]),
    );
  }

  parts.push('# Properties of concepts\n');
  for (const property of languageProperties(metamodel)) {
    const range = property.valueList ? 'skos:Concept' : property.range;
    parts.push(
      statement(am(property.name), [
        [
          'a',
          property.isReference || property.valueList
            ? 'owl:ObjectProperty'
            : 'owl:DatatypeProperty',
        ],
        ['rdfs:label', str(words(property.name, { lowerCase: true }))],
        ['rdfs:domain', am(property.domain)],
        ['rdfs:range', range ? [range] : []],
      ]),
    );
  }

  parts.push('# Value lists\n');
  for (const list of valueLists(metamodel).values()) {
    parts.push(
      statement(am(list.scheme), [
        ['a', 'skos:ConceptScheme'],
        ['rdfs:label', str(list.label)],
      ]),
    );
    for (const value of list.values) {
      parts.push(
        statement(am(`${list.concept}-${value.name}`), [
          ['a', 'skos:Concept'],
          ['skos:inScheme', am(list.scheme)],
          ['skos:prefLabel', str(words(value.name, { lowerCase: true }))],
          ['skos:notation', str(value.notation)],
        ]),
      );
    }
  }

  parts.push(`# Relationship rules and viewpoints as data (relationship-rules.ttl, viewpoints.ttl)

am:RelationshipRule
    a owl:Class ;
    rdfs:label "Relationship rule" ;
    rdfs:comment "The relationships allowed from one source concept class to one target concept class (relationships.xml). am:Relationship stands for every relationship class." .

am:ruleSource
    a owl:ObjectProperty ;
    rdfs:label "rule source" ;
    rdfs:domain am:RelationshipRule .

am:ruleTarget
    a owl:ObjectProperty ;
    rdfs:label "rule target" ;
    rdfs:domain am:RelationshipRule .

am:relationshipKeys
    a owl:DatatypeProperty ;
    rdfs:label "relationship keys" ;
    rdfs:comment "One key letter (am:relationshipKey) per allowed relationship class; a lowercase letter is a derived relationship, an uppercase letter a direct one." ;
    rdfs:domain am:RelationshipRule ;
    rdfs:range xsd:string .

am:relationshipKey
    a owl:DatatypeProperty ;
    rdfs:label "relationship key" ;
    rdfs:comment "The letter of a relationship class in am:relationshipKeys." ;
    rdfs:range xsd:string .

am:Viewpoint
    a owl:Class ;
    rdfs:label "Viewpoint" ;
    rdfs:comment "The concept classes allowed in a view. Junction and Grouping are always allowed; without allowed element classes all elements are allowed, and without allowed relationship classes all relationships." .

am:viewpointId
    a owl:DatatypeProperty ;
    rdfs:label "viewpoint ID" ;
    rdfs:comment "The ID of the viewpoint in Archi models." ;
    rdfs:domain am:Viewpoint ;
    rdfs:range xsd:string .

am:allowedConcept
    a owl:ObjectProperty ;
    rdfs:label "allowed concept" ;
    rdfs:domain am:Viewpoint .
`);
  return parts.join('\n');
}

/** @param {import('./archi-metamodel.mjs').Metamodel} metamodel */
function renderRules(metamodel) {
  const parts = [
    header(
      metamodel,
      'The ArchiMate relationship rules as data (relationships.xml, ADR-0003). Pairs without ' +
        'allowed relationships are left out.',
    ),
    prefixes(['am']),
    '# Key letters\n',
    `${metamodel.relationshipKeys
      .map(
        ({ letter, relationshipType }) =>
          `${am(amClassName(relationshipType))} am:relationshipKey ${str(letter)} .`,
      )
      .join('\n')}\n`,
    `# Rules (relationships.xml version ${metamodel.relationshipMatrix.version})\n`,
  ];
  for (const { source, targets } of metamodel.relationshipMatrix.sources) {
    for (const { target, keys } of targets) {
      if (keys === '') {
        continue;
      }
      parts.push(
        statement(am(`RelationshipRule-${amClassName(source)}-${amClassName(target)}`), [
          ['a', 'am:RelationshipRule'],
          ['am:ruleSource', am(amClassName(source))],
          ['am:ruleTarget', am(amClassName(target))],
          ['am:relationshipKeys', str(keys)],
        ]),
      );
    }
  }
  return parts.join('\n');
}

/** @param {import('./archi-metamodel.mjs').Metamodel} metamodel */
function renderViewpoints(metamodel) {
  const parts = [
    header(
      metamodel,
      `The ArchiMate viewpoints as data (viewpoints.xml version ${metamodel.viewpoints.version}), ` +
        'with collections expanded.',
    ),
    prefixes(['am', 'rdfs']),
  ];
  for (const viewpoint of metamodel.viewpoints.list) {
    parts.push(
      statement(am(`Viewpoint-${viewpoint.id}`), [
        ['a', 'am:Viewpoint'],
        ['am:viewpointId', str(viewpoint.id)],
        ['rdfs:label', str(viewpoint.name)],
        [
          'am:allowedConcept',
          [...viewpoint.elementTypes, ...viewpoint.relationshipTypes].map((type) =>
            am(amClassName(type)),
          ),
        ],
      ]),
    );
  }
  return parts.join('\n');
}

/** @param {import('./archi-metamodel.mjs').Metamodel} metamodel */
function renderShapes(metamodel) {
  const parts = [
    header(
      metamodel,
      'SHACL Core shapes for ArchiMate model data (ADR-0006). The static metamodel data has no ' +
        'shapes; the installation compares it with the generated assets instead.',
    ),
    prefixes(['am', 'dcterms', 'mdl', 'rdfs', 'sh', 'shape', 'xsd']),
    `# Every concept belongs to one model and keeps its Archi ID (development agreements §3 and §6).

shape:Concept
    a sh:NodeShape ;
    sh:targetClass am:Concept ;
    sh:property shape:Concept-model, shape:Concept-archiId, shape:Concept-label, shape:Concept-description .

shape:Concept-model
    a sh:PropertyShape ;
    sh:path mdl:model ;
    sh:minCount 1 ;
    sh:maxCount 1 ;
    sh:class mdl:Model .

shape:Concept-archiId
    a sh:PropertyShape ;
    sh:path mdl:archiId ;
    sh:minCount 1 ;
    sh:maxCount 1 ;
    sh:nodeKind sh:Literal ;
    sh:minLength 1 .

shape:Concept-label
    a sh:PropertyShape ;
    sh:path rdfs:label ;
    sh:maxCount 1 ;
    sh:nodeKind sh:Literal .

shape:Concept-description
    a sh:PropertyShape ;
    sh:path dcterms:description ;
    sh:maxCount 1 ;
    sh:nodeKind sh:Literal .

# The properties that concept classes declare in archimate.ecore.
`,
  ];

  /** @type {Map<string, ReturnType<typeof languageProperties>>} */
  const byDomain = new Map();
  for (const property of languageProperties(metamodel)) {
    byDomain.set(property.domain, [...(byDomain.get(property.domain) ?? []), property]);
  }
  for (const [domain, properties] of byDomain) {
    const shapeName = (/** @type {string} */ property) => `shape:${domain}-${property}`;
    parts.push(
      statement(`shape:${domain}`, [
        ['a', 'sh:NodeShape'],
        ['sh:targetClass', am(domain)],
        ['sh:property', properties.map((property) => shapeName(property.name))],
      ]),
    );
    for (const property of properties) {
      /** @type {[string, string | string[]][]} */
      const pairs = [
        ['a', 'sh:PropertyShape'],
        ['sh:path', am(property.name)],
      ];
      if (property.required) {
        pairs.push(['sh:minCount', '1']);
      }
      if (!property.many) {
        pairs.push(['sh:maxCount', '1']);
      }
      if (property.valueList) {
        const { concept, values } = property.valueList;
        pairs.push([
          'sh:in',
          `( ${values.map((value) => am(`${concept}-${value.name}`)).join(' ')} )`,
        ]);
      } else if (property.isReference) {
        pairs.push(['sh:class', property.range ?? 'am:Concept']);
      } else if (property.range) {
        pairs.push(literalConstraint(property.range));
      }
      parts.push(statement(shapeName(property.name), pairs));
    }
  }
  return parts.join('\n');
}

/**
 * Renders all Turtle assets.
 * @param {import('./archi-metamodel.mjs').Metamodel} metamodel
 * @returns {Record<string, string>} file name in {@link TURTLE_ASSET_DIR} -> Turtle
 */
export function renderTurtleAssets(metamodel) {
  return {
    'archimate.ttl': renderVocabulary(metamodel),
    'relationship-rules.ttl': renderRules(metamodel),
    'viewpoints.ttl': renderViewpoints(metamodel),
    'archimate-shapes.ttl': renderShapes(metamodel),
  };
}
