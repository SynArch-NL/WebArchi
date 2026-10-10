// Renders the metamodel built by archi-metamodel.mjs as the TypeScript module
// packages/core/src/generated/metamodel.ts.

import { format, resolveConfig } from 'prettier';

import { ARCHI_DIR, ARCHI_SOURCE_FILES, MATRIX_RELATIONSHIP_CONCEPT } from './archi-metamodel.mjs';

/** Location of the generated module, relative to the repository root. */
export const METAMODEL_MODULE_PATH = 'packages/core/src/generated/metamodel.ts';

const literal = (/** @type {unknown} */ value) => JSON.stringify(value);
const list = (/** @type {unknown[]} */ values) => `[${values.map(literal).join(', ')}]`;

/**
 * @param {import('./archi-metamodel.mjs').MetamodelAttribute | import('./archi-metamodel.mjs').MetamodelReference} feature
 * @returns {string[]} the optional properties that differ from their default
 */
function optionalFeatureProperties(feature) {
  const properties = [];
  if ('id' in feature && feature.id) {
    properties.push('id: true');
  }
  if ('containment' in feature && feature.containment) {
    properties.push('containment: true');
  }
  if (feature.transient) {
    properties.push('transient: true');
  }
  if ('volatile' in feature && feature.volatile) {
    properties.push('volatile: true');
  }
  if (feature.xmlName !== undefined) {
    properties.push(`xmlName: ${literal(feature.xmlName)}`);
  }
  if (feature.xmlKind !== undefined) {
    properties.push(`xmlKind: ${literal(feature.xmlKind)}`);
  }
  if ('allowedTypes' in feature && feature.allowedTypes !== undefined) {
    properties.push(`allowedTypes: ${list(feature.allowedTypes)}`);
  }
  return properties;
}

/** @param {import('./archi-metamodel.mjs').MetamodelClass} eClass */
function renderClass(eClass) {
  const attributes = eClass.attributes.map((attribute) => {
    const properties = [
      `name: ${literal(attribute.name)}`,
      `type: ${literal(attribute.type)}`,
      `many: ${literal(attribute.many)}`,
      `required: ${literal(attribute.required)}`,
      `defaultValue: ${literal(attribute.defaultValue)}`,
      ...optionalFeatureProperties(attribute),
    ];
    return `{ ${properties.join(', ')} }`;
  });
  const references = eClass.references.map((reference) => {
    const properties = [
      `name: ${literal(reference.name)}`,
      `type: ${literal(reference.type)}`,
      `many: ${literal(reference.many)}`,
      `required: ${literal(reference.required)}`,
      ...optionalFeatureProperties(reference),
    ];
    return `{ ${properties.join(', ')} }`;
  });
  const properties = [
    `name: ${literal(eClass.name)}`,
    `abstract: ${literal(eClass.abstract)}`,
    `interface: ${literal(eClass.interface)}`,
    `superTypes: ${list(eClass.superTypes)}`,
    `featureOrder: ${list(eClass.featureOrder)}`,
    ...(eClass.xmlName === undefined ? [] : [`xmlName: ${literal(eClass.xmlName)}`]),
    `attributes: [${attributes.join(', ')}]`,
    `references: [${references.join(', ')}]`,
  ];
  return `{ ${properties.join(', ')} }`;
}

/**
 * Renders the module source without formatting.
 * @param {import('./archi-metamodel.mjs').Metamodel} metamodel
 * @returns {string}
 */
export function renderMetamodelModule(metamodel) {
  const sourceList = Object.values(ARCHI_SOURCE_FILES)
    .map((file) => `//   ${file}`)
    .join('\n');

  const categories = metamodel.elementCategories
    .map(
      (category) => `{ id: ${literal(category.id)}, elementTypes: ${list(category.elementTypes)} }`,
    )
    .join(',\n');

  const keyLetters = metamodel.relationshipKeys
    .map(({ letter, relationshipType }) => `${letter}: ${literal(relationshipType)}`)
    .join(',\n');

  const matrix = metamodel.relationshipMatrix.sources
    .map(
      ({ source, targets }) =>
        `${source}: {\n${targets.map(({ target, keys }) => `${target}: ${literal(keys)}`).join(',\n')}\n}`,
    )
    .join(',\n');

  const viewpoints = metamodel.viewpoints.list
    .map(
      (viewpoint) =>
        `{ id: ${literal(viewpoint.id)}, name: ${literal(viewpoint.name)}, ` +
        `elementTypes: ${list(viewpoint.elementTypes)}, relationshipTypes: ${list(viewpoint.relationshipTypes)} }`,
    )
    .join(',\n');

  const enums = metamodel.enums
    .map(
      (eEnum) =>
        `{ name: ${literal(eEnum.name)}, literals: [${eEnum.literals
          .map(
            (item) =>
              `{ name: ${literal(item.name)}, value: ${literal(item.value)}, literal: ${literal(item.literal)} }`,
          )
          .join(', ')}] }`,
    )
    .join(',\n');

  const defaultNames = metamodel.defaultNames
    .map(({ type, name }) => `${type}: ${literal(name)}`)
    .join(',\n');

  const toolDefaultNames = metamodel.toolDefaultNames
    .map(({ type, name }) => `${type}: ${literal(name)}`)
    .join(',\n');

  const accessTypes = metamodel.accessTypes
    .map(({ name, value }) => `{ name: ${literal(name)}, value: ${literal(value)} }`)
    .join(',\n');

  const folderTypes = metamodel.folderTypes
    .map(
      ({ name, value, label }) =>
        `{ name: ${literal(name)}, value: ${literal(value)}, label: ${literal(label)} }`,
    )
    .join(',\n');

  const folderRules = metamodel.defaultFolderRules
    .map(
      ({ className, folderType }) =>
        `{ className: ${literal(className)}, folderType: ${literal(folderType)} }`,
    )
    .join(',\n');

  const junctionTypes = metamodel.junctionTypes
    .map(({ name, value }) => `{ name: ${literal(name)}, value: ${literal(value)} }`)
    .join(',\n');

  return `// Generated by scripts/generate-metamodel.mjs. Do not edit by hand: change the generator or
// the Archi source and run \`pnpm generate:metamodel\`.
//
// Derived from Archi (https://github.com/archimatetool/archi), MIT licence:
// ${metamodel.archiCopyright}.
// The full notice is in THIRD_PARTY_NOTICES.md. Sources, relative to ${ARCHI_DIR}/:
${sourceList}

/** Commit of the Archi source (\`archi-master/\`) that this module was generated from. */
export const ARCHI_SOURCE_COMMIT = ${literal(metamodel.archiCommit)};

/** The namespace URI of archimate.ecore, used by the \`archimate:\` prefix of \`.archimate\` files. */
export const ARCHIMATE_FILE_NAMESPACE = ${literal(metamodel.namespace)};

/** The model version that Archi writes (\`ModelVersion.VERSION\`). */
export const ARCHI_MODEL_VERSION = ${literal(metamodel.modelVersion)};

/**
 * Type names of older models and the classes that replace them (\`ConverterExtendedMetadata\`), for
 * example \`UsedByRelationship\` for \`ServingRelationship\`.
 */
export const LEGACY_TYPE_NAMES: Readonly<Record<string, string>> = {
${metamodel.legacyTypeNames.map(({ legacyName, className }) => `${legacyName}: ${literal(className)}`).join(',\n')},
};

/** Attribute names of older models and the features that replace them (\`ConverterExtendedMetadata\`). */
export const LEGACY_ATTRIBUTE_NAMES: readonly {
  readonly className: string;
  readonly xmlName: string;
  readonly featureName: string;
}[] = [
${metamodel.legacyAttributeNames.map(({ className, xmlName, featureName }) => `{ className: ${literal(className)}, xmlName: ${literal(xmlName)}, featureName: ${literal(featureName)} }`).join(',\n')},
];

/**
 * ArchiMate element types per category, in Archi's preferred order
 * (\`ArchimateModelUtils.get*Classes()\`; the connector category holds \`Junction\`).
 */
export const ELEMENT_CATEGORIES = [
${categories},
] as const;

export type ElementCategoryId = (typeof ELEMENT_CATEGORIES)[number]['id'];

/** All element types in Archi's order (\`getAllArchimateClasses()\` followed by the connectors). */
export const ELEMENT_TYPES = ${list(metamodel.elementTypes)} as const;

export type ElementType = (typeof ELEMENT_TYPES)[number];

/** All relationship types in Archi's order (\`ArchimateModelUtils.getRelationsClasses()\`). */
export const RELATIONSHIP_TYPES = ${list(metamodel.relationshipTypes)} as const;

export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

export type ConceptType = ElementType | RelationshipType;

/** Archi's default name of a new concept per type (\`<Type>UIProvider_0\` in messages.properties). */
export const DEFAULT_NAMES: Readonly<Record<ConceptType, string>> = {
${defaultNames},
};

/**
 * Archi's default name of a folder, of each kind of view, and of the diagram components without
 * a concept (\`<Provider>UIProvider_0\` in the messages.properties of their UI providers), shown
 * for one without a name and by the label expression \`\${type}\`.
 */
export const TOOL_DEFAULT_NAMES = {
${toolDefaultNames},
} as const;

/**
 * The values of \`AccessRelationship.accessType\` (\`IAccessRelationship\`); the first one is the
 * default when the attribute is not set.
 */
export const ACCESS_TYPES = [
${accessTypes},
] as const;

export type AccessTypeName = (typeof ACCESS_TYPES)[number]['name'];

/**
 * The values of \`Junction.type\` (\`IJunction\`); the first one is the default when the attribute is
 * not set.
 */
export const JUNCTION_TYPES = [
${junctionTypes},
] as const;

export type JunctionTypeName = (typeof JUNCTION_TYPES)[number]['name'];

/** The folder types (\`FolderType\`) with Archi's labels (\`FolderType_<value>\` in messages.properties). */
export const FOLDER_TYPES = [
${folderTypes},
] as const;

export type FolderTypeName = (typeof FOLDER_TYPES)[number]['name'];

/** The folder types of a new model, in Archi's order (\`ArchimateModel.addDefaultFolders()\`). */
export const DEFAULT_FOLDERS = ${list(metamodel.defaultFolders)} as const satisfies readonly FolderTypeName[];

/**
 * The top folder of a concept or view (\`ArchimateModel.getDefaultFolderForObject()\`): the first rule
 * whose class the object's class is or inherits from decides.
 */
export const DEFAULT_FOLDER_RULES: readonly {
  readonly className: string;
  readonly folderType: FolderTypeName;
}[] = [
${folderRules},
];

/** Key letters of the relationship matrix (\`relationships-keys.xml\`), sorted by letter. */
export const RELATIONSHIP_KEY_LETTERS = {
${keyLetters},
} as const satisfies Readonly<Record<string, RelationshipType>>;

export type RelationshipKeyLetter = keyof typeof RELATIONSHIP_KEY_LETTERS;

/** The pseudo concept that stands for every relationship type as a source or target in the matrix. */
export const MATRIX_RELATIONSHIP_CONCEPT = ${literal(MATRIX_RELATIONSHIP_CONCEPT)};

export type MatrixConcept = ElementType | typeof MATRIX_RELATIONSHIP_CONCEPT;

/** Version attribute of \`relationships.xml\` (the ArchiMate version of the rules). */
export const RELATIONSHIP_MATRIX_VERSION = ${literal(metamodel.relationshipMatrix.version)};

/**
 * Allowed relationships per source and target concept as key letters (\`relationships.xml\`).
 * A lowercase letter is a derived relationship, an uppercase letter a direct one.
 */
export const RELATIONSHIP_MATRIX: Readonly<
  Partial<Record<MatrixConcept, Readonly<Partial<Record<MatrixConcept, string>>>>>
> = {
${matrix},
};

/** Version attribute of \`viewpoints.xml\`. */
export const VIEWPOINTS_VERSION = ${literal(metamodel.viewpoints.version)};

export interface ViewpointDefinition {
  readonly id: string;
  /** English name from \`viewpoints.xml\`. */
  readonly name: string;
  /** Allowed element types, collections expanded; empty means all element types. */
  readonly elementTypes: readonly ElementType[];
  /** Allowed relationship types, collections expanded; empty means all relationship types. */
  readonly relationshipTypes: readonly RelationshipType[];
}

/** The viewpoints of \`viewpoints.xml\`, in file order. */
export const VIEWPOINTS: readonly ViewpointDefinition[] = [
${viewpoints},
];

export type MetamodelValue = string | number | boolean | null;

export interface MetamodelAttribute {
  readonly name: string;
  /** \`EString\`, \`EInt\`, \`EBoolean\`, or the name of an enum or data type. */
  readonly type: string;
  readonly many: boolean;
  readonly required: boolean;
  /** The value EMF uses when the attribute is not set; enums use their literal. */
  readonly defaultValue: MetamodelValue;
  readonly id?: true;
  readonly transient?: true;
  /** XML name from the ExtendedMetaData annotation, when it differs from \`name\`. */
  readonly xmlName?: string;
  /** XML kind from the ExtendedMetaData annotation, for example \`element\`. */
  readonly xmlKind?: string;
}

export interface MetamodelReference {
  readonly name: string;
  /** Name of the referenced class, or \`EObject\`. */
  readonly type: string;
  readonly many: boolean;
  readonly required: boolean;
  readonly containment?: true;
  readonly transient?: true;
  readonly volatile?: true;
  readonly xmlName?: string;
  readonly xmlKind?: string;
  /** For a reference typed \`EObject\`: the classes it may hold (a WebArchi decision). */
  readonly allowedTypes?: readonly string[];
}

export interface MetamodelClass {
  readonly name: string;
  readonly abstract: boolean;
  readonly interface: boolean;
  /** Direct supertypes, in declaration order. */
  readonly superTypes: readonly string[];
  /** Names of the own features in declaration order, attributes and references mixed. */
  readonly featureOrder: readonly string[];
  readonly xmlName?: string;
  readonly attributes: readonly MetamodelAttribute[];
  readonly references: readonly MetamodelReference[];
}

/** The classes of \`archimate.ecore\`, in file order. */
export const METAMODEL_CLASSES: readonly MetamodelClass[] = [
${metamodel.classes.map(renderClass).join(',\n')},
];

export interface MetamodelEnum {
  readonly name: string;
  readonly literals: readonly { readonly name: string; readonly value: number; readonly literal: string }[];
}

/** The enums of \`archimate.ecore\`, in file order. */
export const METAMODEL_ENUMS: readonly MetamodelEnum[] = [
${enums},
];
`;
}

/**
 * Renders and formats the module with the repository's Prettier configuration.
 * @param {import('./archi-metamodel.mjs').Metamodel} metamodel
 * @param {string} filePath absolute path of the module, used to resolve the Prettier configuration
 * @returns {Promise<string>}
 */
export async function formatMetamodelModule(metamodel, filePath) {
  const config = await resolveConfig(filePath);
  return format(renderMetamodelModule(metamodel), { ...config, filepath: filePath });
}
