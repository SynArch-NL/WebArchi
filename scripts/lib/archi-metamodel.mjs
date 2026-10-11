// Reads Archi's metamodel sources and builds the neutral metamodel description that the
// generator renders as TypeScript for packages/core and as Turtle for packages/semantic-install.
//
// Archi sources (MIT, see THIRD_PARTY_NOTICES.md), relative to archi-master/ (ARCHI_SOURCE_FILES):
//   com.archimatetool.model/model/archimate.ecore             classes, supertypes, attributes, enums
//   com.archimatetool.model/model/relationships.xml and
//   com.archimatetool.model/model/relationships-keys.xml      relationship matrix (RelationshipsMatrix)
//   com.archimatetool.model/model/viewpoints.xml              viewpoints (ViewpointManager, Viewpoint)
//   …/model/util/ArchimateModelUtils.java                     get*Classes(): categories and order
//   …/model/viewpoints/ViewpointManager.java                  viewpoint collections such as $BusinessElements$
//   …/model/IAccessRelationship.java, …/model/IJunction.java  access types and junction types
//   com.archimatetool.editor/…/ui/factory/{elements,relationships}/messages.properties
//                                                             default names of the concept types
//   com.archimatetool.editor/…/ui/factory/{model,diagram,sketch}/messages.properties and
//   com.archimatetool.canvas/…/canvas/factory/messages.properties
//                                                             default names of folders and views
//   …/model/messages.properties                               folder type labels
//   …/model/impl/ArchimateModel.java                          default folders and folder placement
//   …/model/util/ConverterExtendedMetadata.java               legacy type and attribute names
//   …/model/ModelVersion.java                                 the current model version
//   …/model/impl/*.java and …/model/I*.java                   defaults of the Java implementation
//                                                             (*_EDEFAULT), which win over the ecore
//
// Deviation from Archi: Archi logs and skips inconsistent entries when it loads these files at
// runtime. This generator fails instead, so a change in the sources can never silently drop rules.

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { childrenNamed, parseXml } from './xml.mjs';

/** The Archi reference source, relative to the repository root. */
export const ARCHI_DIR = 'archi-master';

const MODEL = 'com.archimatetool.model';
const MODEL_SRC = `${MODEL}/src/com/archimatetool/model`;
const UI_FACTORY = 'com.archimatetool.editor/src/com/archimatetool/editor/ui/factory';

/** The Archi source files the generator reads, relative to {@link ARCHI_DIR}. */
export const ARCHI_SOURCE_FILES = {
  ecore: `${MODEL}/model/archimate.ecore`,
  relationships: `${MODEL}/model/relationships.xml`,
  relationshipKeys: `${MODEL}/model/relationships-keys.xml`,
  viewpoints: `${MODEL}/model/viewpoints.xml`,
  modelUtils: `${MODEL_SRC}/util/ArchimateModelUtils.java`,
  viewpointManager: `${MODEL_SRC}/viewpoints/ViewpointManager.java`,
  accessRelationship: `${MODEL_SRC}/IAccessRelationship.java`,
  junction: `${MODEL_SRC}/IJunction.java`,
  elementNames: `${UI_FACTORY}/elements/messages.properties`,
  relationshipNames: `${UI_FACTORY}/relationships/messages.properties`,
  modelMessages: `${MODEL_SRC}/messages.properties`,
  folderNames: `${UI_FACTORY}/model/messages.properties`,
  diagramNames: `${UI_FACTORY}/diagram/messages.properties`,
  sketchNames: `${UI_FACTORY}/sketch/messages.properties`,
  canvasNames: 'com.archimatetool.canvas/src/com/archimatetool/canvas/factory/messages.properties',
  archimateModel: `${MODEL_SRC}/impl/ArchimateModel.java`,
  converter: `${MODEL_SRC}/util/ConverterExtendedMetadata.java`,
  modelVersion: `${MODEL_SRC}/ModelVersion.java`,
  javaImplementation: `${MODEL_SRC}/impl/*.java`,
  javaInterfaces: `${MODEL_SRC}/I*.java`,
};

/** Name of the pseudo concept in relationships.xml that stands for every relationship type. */
export const MATRIX_RELATIONSHIP_CONCEPT = 'Relationship';

const ELEMENT_ROOT = 'ArchimateElement';
const RELATIONSHIP_ROOT = 'ArchimateRelationship';
const CONNECTOR_GROUP = 'Connector';
const RELATIONS_GROUP = 'Relations';
const EXTENDED_METADATA = 'http:///org/eclipse/emf/ecore/util/ExtendedMetaData';
/**
 * The classes outside the concepts with a default name, by the UI provider that names them
 * (`providerFor` of each provider): folders, the kinds of view, and the diagram components that
 * have no concept.
 */
const TOOL_NAMED_CLASSES = {
  Folder: 'Folder',
  ArchimateDiagramModel: 'ArchimateDiagramModel',
  SketchModel: 'SketchModel',
  CanvasModel: 'CanvasModel',
  DiagramModelNote: 'Note',
  DiagramModelGroup: 'Group',
  DiagramModelConnection: 'LineConnection',
  DiagramModelImage: 'DiagramImage',
  DiagramModelReference: 'DiagramModelReference',
  SketchModelActor: 'SketchActor',
  SketchModelSticky: 'SketchSticky',
};

// ---------------------------------------------------------------------------------------------
// archimate.ecore
// ---------------------------------------------------------------------------------------------

/**
 * @typedef {object} EcoreFeature
 * @property {'attribute' | 'reference'} kind
 * @property {string} name
 * @property {string} type classifier name, for example `EString` or `Folder`
 * @property {number} lowerBound
 * @property {number} upperBound -1 for unbounded
 * @property {string | undefined} defaultValueLiteral
 * @property {boolean} containment
 * @property {boolean} transient
 * @property {boolean} volatile
 * @property {boolean} id
 * @property {{ name?: string, kind?: string }} xml ExtendedMetaData annotations
 */

/**
 * @typedef {object} EcoreClass
 * @property {string} name
 * @property {boolean} abstract
 * @property {boolean} interface
 * @property {string[]} superTypes direct supertypes, in declaration order
 * @property {EcoreFeature[]} features
 * @property {{ name?: string, kind?: string }} xml
 */

/**
 * @typedef {object} EcoreEnum
 * @property {string} name
 * @property {{ name: string, value: number, literal: string }[]} literals
 */

/**
 * @typedef {object} Ecore
 * @property {string} nsURI
 * @property {EcoreClass[]} classes in file order
 * @property {EcoreEnum[]} enums in file order
 * @property {string[]} dataTypes names of the package's own EDataTypes
 */

/** @param {string} reference for example `#//Folder` or `ecore:EDataType http://…/Ecore#//EString` */
function classifierName(reference) {
  const match = /#\/\/(\w+)$/.exec(reference);
  if (!match?.[1]) {
    throw new Error(`Unsupported classifier reference "${reference}" in archimate.ecore`);
  }
  return match[1];
}

/** @param {import('./xml.mjs').XmlElement} element */
function extendedMetadata(element) {
  /** @type {{ name?: string, kind?: string }} */
  const result = {};
  for (const annotation of childrenNamed(element, 'eAnnotations')) {
    if (annotation.attributes.source !== EXTENDED_METADATA) {
      continue;
    }
    for (const detail of childrenNamed(annotation, 'details')) {
      const { key, value } = detail.attributes;
      if ((key === 'name' || key === 'kind') && value !== undefined) {
        result[key] = value;
      }
    }
  }
  return result;
}

/**
 * @param {string} source contents of archimate.ecore
 * @returns {Ecore}
 */
export function parseEcore(source) {
  const root = parseXml(source);
  if (root.name !== 'ecore:EPackage') {
    throw new Error(`archimate.ecore: expected ecore:EPackage, found ${root.name}`);
  }
  /** @type {Ecore} */
  const ecore = { nsURI: root.attributes.nsURI ?? '', classes: [], enums: [], dataTypes: [] };

  for (const classifier of childrenNamed(root, 'eClassifiers')) {
    const { name } = classifier.attributes;
    if (!name) {
      throw new Error('archimate.ecore: classifier without a name');
    }
    switch (classifier.attributes['xsi:type']) {
      case 'ecore:EClass':
        ecore.classes.push({
          name,
          abstract: classifier.attributes.abstract === 'true',
          interface: classifier.attributes.interface === 'true',
          superTypes: (classifier.attributes.eSuperTypes ?? '')
            .split(/\s+/)
            .filter(Boolean)
            .map(classifierName),
          features: childrenNamed(classifier, 'eStructuralFeatures').map((feature) =>
            parseFeature(name, feature),
          ),
          xml: extendedMetadata(classifier),
        });
        break;
      case 'ecore:EEnum':
        ecore.enums.push({
          name,
          literals: childrenNamed(classifier, 'eLiterals').map((literal) => {
            const literalName = literal.attributes.name;
            if (!literalName) {
              throw new Error(`archimate.ecore: literal without a name in ${name}`);
            }
            return {
              name: literalName,
              value: Number(literal.attributes.value ?? '0'),
              literal: literal.attributes.literal ?? literalName,
            };
          }),
        });
        break;
      case 'ecore:EDataType':
        ecore.dataTypes.push(name);
        break;
      default:
        throw new Error(
          `archimate.ecore: unsupported classifier type ${classifier.attributes['xsi:type']}`,
        );
    }
  }
  return ecore;
}

/**
 * @param {string} className
 * @param {import('./xml.mjs').XmlElement} element
 * @returns {EcoreFeature}
 */
function parseFeature(className, element) {
  const { attributes } = element;
  const type = attributes['xsi:type'];
  if (type !== 'ecore:EAttribute' && type !== 'ecore:EReference') {
    throw new Error(`archimate.ecore: unsupported feature type ${type} in ${className}`);
  }
  if (!attributes.name || !attributes.eType) {
    throw new Error(`archimate.ecore: feature without a name or type in ${className}`);
  }
  return {
    kind: type === 'ecore:EAttribute' ? 'attribute' : 'reference',
    name: attributes.name,
    type: classifierName(attributes.eType),
    lowerBound: Number(attributes.lowerBound ?? '0'),
    upperBound: Number(attributes.upperBound ?? '1'),
    defaultValueLiteral: attributes.defaultValueLiteral,
    containment: attributes.containment === 'true',
    transient: attributes.transient === 'true',
    volatile: attributes.volatile === 'true',
    id: attributes.iD === 'true',
    xml: extendedMetadata(element),
  };
}

// ---------------------------------------------------------------------------------------------
// ArchimateModelUtils.java and ViewpointManager.java
// ---------------------------------------------------------------------------------------------

/**
 * Reads the `get<Group>Classes()` methods of ArchimateModelUtils.java.
 * @param {string} source contents of ArchimateModelUtils.java
 * @returns {{ groups: Map<string, string[]>, allElementGroups: string[] }} the class names per
 *   group in Archi's preferred order, and the group order of `getAllArchimateClasses()`
 */
export function parseClassGroups(source) {
  /** @type {Map<string, string[]>} */
  const groups = new Map();
  const methodPattern =
    /public static EClass\[\] get(\w+)Classes\(\)\s*\{\s*return new EClass\[\]\s*\{([^}]*)\};/g;
  for (const match of source.matchAll(methodPattern)) {
    const [, group = '', body = ''] = match;
    const classes = [...body.matchAll(/IArchimatePackage\.eINSTANCE\.get(\w+)\(\)/g)].map(
      (call) => call[1] ?? '',
    );
    if (classes.length === 0) {
      throw new Error(`ArchimateModelUtils.java: get${group}Classes() lists no classes`);
    }
    groups.set(group, classes);
  }

  const allMethod =
    /public static EClass\[\] getAllArchimateClasses\(\)\s*\{([\s\S]*?)\breturn\b/.exec(source);
  if (!allMethod?.[1]) {
    throw new Error('ArchimateModelUtils.java: getAllArchimateClasses() not found');
  }
  const allElementGroups = [...allMethod[1].matchAll(/\bget(\w+)Classes\(\)/g)].map(
    (call) => call[1] ?? '',
  );
  for (const group of [...allElementGroups, CONNECTOR_GROUP, RELATIONS_GROUP]) {
    if (!groups.has(group)) {
      throw new Error(`ArchimateModelUtils.java: get${group}Classes() not found`);
    }
  }
  return { groups, allElementGroups };
}

/**
 * @typedef {{ token: string, group: string } | { token: string, relationshipSupertype: string }} ViewpointCollection
 */

/**
 * Reads the collection tokens (`$BusinessElements$` and so on) from ViewpointManager.java.
 * @param {string} source contents of ViewpointManager.java
 * @returns {ViewpointCollection[]}
 */
export function parseViewpointCollections(source) {
  const constants = new Map(
    [...source.matchAll(/private static final String (\w+) = "(\$\w+\$)";/g)].map((match) => [
      match[1],
      match[2],
    ]),
  );
  /** @type {ViewpointCollection[]} */
  const collections = [];
  const putPattern =
    /CONCEPTS_MAP\.put\((\w+),\s*(?:ArchimateModelUtils\.get(\w+)Classes\(\)|getTypedRelationships\(IArchimatePackage\.eINSTANCE\.get(\w+)\(\)\))\);/g;
  for (const [, constant = '', group, supertype] of source.matchAll(putPattern)) {
    const token = constants.get(constant);
    if (!token) {
      throw new Error(`ViewpointManager.java: unknown collection constant ${constant}`);
    }
    collections.push(group ? { token, group } : { token, relationshipSupertype: supertype ?? '' });
  }
  if (collections.length === 0) {
    throw new Error('ViewpointManager.java: no viewpoint collections found');
  }
  return collections;
}

// ---------------------------------------------------------------------------------------------
// relationships-keys.xml, relationships.xml, viewpoints.xml
// ---------------------------------------------------------------------------------------------

/**
 * @param {string} source contents of relationships-keys.xml
 * @returns {{ letter: string, relationship: string }[]} in file order
 */
export function parseRelationshipKeys(source) {
  const root = parseXml(source);
  return childrenNamed(root, 'key').map((key) => ({
    letter: key.attributes.char ?? '',
    relationship: key.attributes.relationship ?? '',
  }));
}

/**
 * @typedef {object} RelationshipsSource
 * @property {string} version
 * @property {{ concept: string, targets: { concept: string, relations: string }[] }[]} sources
 */

/**
 * @param {string} source contents of relationships.xml
 * @returns {RelationshipsSource}
 */
export function parseRelationships(source) {
  const root = parseXml(source);
  return {
    version: root.attributes.version ?? '',
    sources: childrenNamed(root, 'source').map((element) => ({
      concept: element.attributes.concept ?? '',
      targets: childrenNamed(element, 'target').map((target) => ({
        concept: target.attributes.concept ?? '',
        relations: target.attributes.relations ?? '',
      })),
    })),
  };
}

/**
 * @typedef {object} ViewpointsSource
 * @property {string} version
 * @property {{ id: string, name: string, concepts: string[] }[]} viewpoints
 */

/**
 * @param {string} source contents of viewpoints.xml
 * @returns {ViewpointsSource}
 */
export function parseViewpoints(source) {
  const root = parseXml(source);
  return {
    version: root.attributes.version ?? '',
    viewpoints: childrenNamed(root, 'viewpoint').map((viewpoint) => ({
      id: viewpoint.attributes.id ?? '',
      name: (childrenNamed(viewpoint, 'name')[0]?.text ?? '').trim(),
      concepts: childrenNamed(viewpoint, 'concept').map((concept) => concept.text.trim()),
    })),
  };
}

/**
 * Reads a Java .properties file with simple `key=value` lines.
 * @param {string} source
 * @returns {Map<string, string>}
 */
export function parseProperties(source) {
  /** @type {Map<string, string>} */
  const result = new Map();
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#') || line.startsWith('!')) {
      continue;
    }
    const separator = line.search(/[=:]/);
    if (separator < 0) {
      throw new Error(`messages.properties: no separator in "${line}"`);
    }
    const value = line
      .slice(separator + 1)
      .trim()
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, code) => String.fromCharCode(parseInt(code, 16)));
    result.set(line.slice(0, separator).trim(), value);
  }
  return result;
}

/** @param {string} constant for example `READ_WRITE` @returns {string} for example `readWrite` */
function constantToName(constant) {
  return constant.toLowerCase().replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
}

/**
 * Reads the access types (`int WRITE_ACCESS = 0;`) of IAccessRelationship.java.
 * @param {string} source
 * @returns {{ name: string, value: number }[]}
 */
export function parseAccessTypes(source) {
  const types = [...source.matchAll(/^\s*int (\w+)_ACCESS = (\d+);/gm)].map((match) => ({
    name: constantToName(match[1] ?? ''),
    value: Number(match[2]),
  }));
  if (types.length === 0) {
    throw new Error('IAccessRelationship.java: no access types found');
  }
  return types;
}

/**
 * Reads the junction types (`String OR_JUNCTION_TYPE = "or";`) of IJunction.java.
 * Commented-out types are skipped.
 * @param {string} source
 * @returns {{ name: string, value: string }[]}
 */
export function parseJunctionTypes(source) {
  const types = [...source.matchAll(/^\s*String (\w+)_JUNCTION_TYPE = "([^"]*)";/gm)].map(
    (match) => ({ name: constantToName(match[1] ?? ''), value: match[2] ?? '' }),
  );
  if (types.length === 0) {
    throw new Error('IJunction.java: no junction types found');
  }
  return types;
}

/**
 * Reads the default folders of `ArchimateModel.addDefaultFolders()`, in their order.
 * @param {string} source contents of ArchimateModel.java
 * @returns {string[]} FolderType constant names, for example `IMPLEMENTATION_MIGRATION`
 */
export function parseDefaultFolders(source) {
  const method = /void addDefaultFolders\(\)\s*\{([\s\S]*?)\n\s*\}/.exec(source);
  const folders = [...(method?.[1] ?? '').matchAll(/createDefaultFolder\(FolderType\.(\w+),/g)].map(
    (match) => match[1] ?? '',
  );
  if (folders.length === 0) {
    throw new Error('ArchimateModel.java: no default folders found in addDefaultFolders()');
  }
  return folders;
}

/**
 * Reads the folder placement of `ArchimateModel.getDefaultFolderForObject()`, in its order: the
 * first rule whose class matches decides.
 * @param {string} source contents of ArchimateModel.java
 * @returns {{ interfaceName: string, folderType: string }[]}
 */
export function parseDefaultFolderRules(source) {
  const method = /getDefaultFolderForObject\(EObject object\)\s*\{([\s\S]*?)\n\s*\}/.exec(source);
  const rules = [
    ...(method?.[1] ?? '').matchAll(/case (I\w+) e -> getFolder\(FolderType\.(\w+)\)/g),
  ].map((match) => ({ interfaceName: match[1] ?? '', folderType: match[2] ?? '' }));
  if (rules.length === 0) {
    throw new Error('ArchimateModel.java: no folder rules found in getDefaultFolderForObject()');
  }
  return rules;
}

/** `SERVING_RELATIONSHIP` -> `ServingRelationship`. */
function literalToClassName(/** @type {string} */ literal) {
  return literal.toLowerCase().replace(/(^|_)([a-z])/g, (_, __, letter) => letter.toUpperCase());
}

/**
 * Reads the legacy names of ConverterExtendedMetadata.java: type names of older models
 * (`Map.entry("UsedByRelationship", IArchimatePackage.Literals.SERVING_RELATIONSHIP)`) and
 * attribute names (`"relationship".equals(name) && eClass == …`).
 * @param {string} source
 * @returns {{ types: { legacyName: string, className: string }[],
 *   attributes: { className: string, xmlName: string, featureName: string }[] }}
 */
export function parseLegacyNames(source) {
  const types = [
    ...source.matchAll(/Map\.entry\("(\w+)",\s*IArchimatePackage\.Literals\.(\w+)\)/g),
  ].map((match) => ({
    legacyName: match[1] ?? '',
    className: literalToClassName(match[2] ?? ''),
  }));
  const attributes = [
    ...source.matchAll(
      /"(\w+)"\.equals\(name\) && eClass == IArchimatePackage\.eINSTANCE\.get(\w+)\(\)\)\s*\{\s*return IArchimatePackage\.Literals\.(\w+)__(\w+);/g,
    ),
  ].map((match) => {
    const featureName = literalToClassName(match[4] ?? '');
    return {
      xmlName: match[1] ?? '',
      className: match[2] ?? '',
      featureName: featureName.charAt(0).toLowerCase() + featureName.slice(1),
    };
  });
  if (types.length === 0) {
    throw new Error('ConverterExtendedMetadata.java: no legacy type names found');
  }
  if (attributes.length === 0) {
    throw new Error('ConverterExtendedMetadata.java: no legacy attribute names found');
  }
  return { types, attributes };
}

/**
 * Reads `String VERSION = "5.0.0";` of ModelVersion.java.
 * @param {string} source
 * @returns {string}
 */
export function parseModelVersion(source) {
  const version = /String VERSION = "([^"]+)"/.exec(source)?.[1];
  if (!version) {
    throw new Error('ModelVersion.java: no VERSION found');
  }
  return version;
}

/**
 * Reads the `int` constants of Java interfaces, such as
 * `int CONNECTION_TEXT_POSITION_MIDDLE = 1;` of IDiagramModelConnection.java. A name that two
 * interfaces define with different values maps to `null`: a default must not use it unqualified.
 * @param {string[]} sources
 * @returns {Map<string, string | null>}
 */
export function parseJavaConstants(sources) {
  /** @type {Map<string, string | null>} */
  const constants = new Map();
  for (const source of sources) {
    for (const match of source.matchAll(/^\s*int (\w+) = (-?\d+);/gm)) {
      const name = match[1] ?? '';
      const value = match[2] ?? '';
      const known = constants.get(name);
      constants.set(name, known === undefined || known === value ? value : null);
    }
  }
  return constants;
}

/**
 * Reads the default values of an implementation class (`protected static final int
 * TEXT_POSITION_EDEFAULT = 0;`) by feature name, with constants resolved.
 * A constant may be qualified by its interface (`IDiagramModelConnection.CONNECTION_TEXT_POSITION_MIDDLE`).
 * @param {string} source
 * @param {Map<string, string | null>} constants
 * @returns {Map<string, string>} the Java literal of the default by feature name, such as `textPosition`
 */
export function parseJavaDefaults(source, constants) {
  const defaults = new Map();
  for (const match of source.matchAll(/static final \w+ (\w+)_EDEFAULT = ([^;]+);/g)) {
    const featureName = (match[1] ?? '')
      .toLowerCase()
      .replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
    const literal = (match[2] ?? '').trim();
    const constantName = literal.replace(/^I\w+\./, '');
    const constant = constants.get(constantName);
    if (constant === null) {
      throw new Error(
        `Java default of ${featureName}: the constant ${constantName} has more than one value`,
      );
    }
    defaults.set(featureName, constant ?? literal);
  }
  return defaults;
}

/**
 * The value of a Java default literal for an attribute of the given type.
 * @param {string} literal
 * @param {string} type
 * @param {Map<string, Ecore['enums'][number]>} enumsByName
 * @returns {MetamodelValue}
 */
function javaDefaultValue(literal, type, enumsByName) {
  if (literal === 'null') {
    return null;
  }
  const eEnum = enumsByName.get(type);
  if (eEnum) {
    const name = /^\w+\.(\w+)$/.exec(literal)?.[1]?.toLowerCase();
    const match = eEnum.literals.find((item) => item.name.toLowerCase() === name);
    if (!match) {
      throw new Error(`Java default ${literal} is not a literal of ${type}`);
    }
    return match.literal;
  }
  switch (type) {
    case 'EString':
      return JSON.parse(literal);
    case 'EInt': {
      // An unresolved constant is not a number; it must not become a default silently.
      const value = Number(literal);
      if (!/^-?\d+$/.test(literal) || !Number.isInteger(value)) {
        throw new Error(`Java default ${literal} is not an integer`);
      }
      return value;
    }
    case 'EBoolean':
      if (literal !== 'true' && literal !== 'false') {
        throw new Error(`Java default ${literal} is not a boolean`);
      }
      return literal === 'true';
    default:
      throw new Error(`Java default ${literal} of unsupported type ${type}`);
  }
}

/**
 * Applies the defaults of Archi's Java implementation where they differ from the ecore: Archi runs
 * that code, so its default is what a file without the attribute means. Only a class's own
 * features are supported; a different default for an inherited feature fails.
 * @param {MetamodelClass[]} classes
 * @param {Map<string, Map<string, string>>} javaDefaults by class name
 * @param {Map<string, Ecore['enums'][number]>} enumsByName
 * @returns {MetamodelClass[]}
 */
function applyJavaDefaults(classes, javaDefaults, enumsByName) {
  const byName = new Map(classes.map((eClass) => [eClass.name, eClass]));
  /** @type {(className: string, featureName: string) => MetamodelAttribute | undefined} */
  const findAttribute = (className, featureName) => {
    const eClass = byName.get(className);
    if (!eClass) {
      return undefined;
    }
    return (
      eClass.attributes.find((attribute) => attribute.name === featureName) ??
      eClass.superTypes.map((superType) => findAttribute(superType, featureName)).find(Boolean)
    );
  };
  return classes.map((eClass) => {
    const defaults = javaDefaults.get(eClass.name);
    if (!defaults) {
      return eClass;
    }
    const attributes = eClass.attributes.map((attribute) => ({ ...attribute }));
    for (const [featureName, literal] of defaults) {
      const own = attributes.find((attribute) => attribute.name === featureName);
      const attribute = own ?? findAttribute(eClass.name, featureName);
      if (!attribute) {
        throw new Error(`impl/${eClass.name}.java: default for unknown feature ${featureName}`);
      }
      const value = javaDefaultValue(literal, attribute.type, enumsByName);
      if (value === attribute.defaultValue) {
        continue;
      }
      if (!own) {
        throw new Error(
          `impl/${eClass.name}.java: the inherited feature ${featureName} has another default`,
        );
      }
      own.defaultValue = value;
    }
    return { ...eClass, attributes };
  });
}

// ---------------------------------------------------------------------------------------------
// Building and validating the metamodel
// ---------------------------------------------------------------------------------------------

/**
 * @typedef {string | number | boolean | null} MetamodelValue
 */

/**
 * @typedef {object} Metamodel
 * @property {string} archiCommit
 * @property {string} archiCopyright the copyright line of Archi's License.txt
 * @property {{ id: string, elementTypes: string[] }[]} elementCategories
 * @property {string[]} elementTypes
 * @property {string[]} relationshipTypes
 * @property {{ letter: string, relationshipType: string }[]} relationshipKeys sorted by letter
 * @property {{ version: string, sources: { source: string, targets: { target: string, keys: string }[] }[] }} relationshipMatrix
 * @property {{ version: string, list: { id: string, name: string, elementTypes: string[], relationshipTypes: string[] }[] }} viewpoints
 * @property {MetamodelClass[]} classes
 * @property {EcoreEnum[]} enums
 * @property {{ type: string, name: string }[]} defaultNames Archi's default name per concept type
 * @property {{ type: string, name: string }[]} toolDefaultNames Archi's default name of a folder, of each kind of view, and of the diagram components without a concept
 * @property {{ name: string, value: number }[]} accessTypes the values of AccessRelationship.accessType
 * @property {{ name: string, value: string }[]} junctionTypes the values of Junction.type
 * @property {{ name: string, value: number, label: string }[]} folderTypes the folder types with their labels
 * @property {string[]} defaultFolders the folder types of a new model, in Archi's order
 * @property {{ className: string, folderType: string }[]} defaultFolderRules folder placement, first match wins
 * @property {string} namespace the namespace URI of archimate.ecore
 * @property {string} modelVersion the model version that Archi writes (ModelVersion.VERSION)
 * @property {{ legacyName: string, className: string }[]} legacyTypeNames type names of older models
 * @property {{ className: string, xmlName: string, featureName: string }[]} legacyAttributeNames
 */

/**
 * The classes that a containment reference typed as `EObject` in archimate.ecore may contain.
 * Archi's folders hold concepts and views (`IFolder.getElements`, and the folder rules of
 * `ArchimateModel.getDefaultFolderForObject`), which WebArchi makes explicit so the model types,
 * the parser, and the serialiser share one definition.
 * @type {ReadonlyMap<string, string[]>}
 */
export const EOBJECT_REFERENCE_TYPES = new Map([
  ['Folder.elements', ['ArchimateConcept', 'DiagramModel']],
]);

/**
 * @typedef {object} MetamodelClass
 * @property {string} name
 * @property {boolean} abstract
 * @property {boolean} interface
 * @property {string[]} superTypes
 * @property {string[]} featureOrder the names of the own features in declaration order
 * @property {string | undefined} xmlName
 * @property {MetamodelAttribute[]} attributes
 * @property {MetamodelReference[]} references
 */

/**
 * @typedef {object} MetamodelAttribute
 * @property {string} name
 * @property {string} type
 * @property {boolean} many
 * @property {boolean} required
 * @property {MetamodelValue} defaultValue the value EMF uses when the attribute is not set
 * @property {boolean} id
 * @property {boolean} transient
 * @property {string | undefined} xmlName
 * @property {string | undefined} xmlKind
 */

/**
 * @typedef {object} MetamodelReference
 * @property {string} name
 * @property {string} type
 * @property {boolean} many
 * @property {boolean} required
 * @property {boolean} containment
 * @property {boolean} transient
 * @property {boolean} volatile
 * @property {string | undefined} xmlName
 * @property {string | undefined} xmlKind
 * @property {string[] | undefined} allowedTypes for an `EObject` reference: the classes it may hold
 */

/**
 * @typedef {object} ArchiSources
 * @property {string} archiCommit
 * @property {string} archiCopyright
 * @property {Ecore} ecore
 * @property {{ groups: Map<string, string[]>, allElementGroups: string[] }} classGroups
 * @property {ViewpointCollection[]} viewpointCollections
 * @property {{ letter: string, relationship: string }[]} relationshipKeys
 * @property {RelationshipsSource} relationships
 * @property {ViewpointsSource} viewpoints
 * @property {Map<string, string>} elementNames messages.properties of the element UI providers
 * @property {Map<string, string>} relationshipNames messages.properties of the relationship UI providers
 * @property {{ name: string, value: number }[]} accessTypes
 * @property {{ name: string, value: string }[]} junctionTypes
 * @property {Map<string, string>} modelMessages messages.properties of the model plug-in
 * @property {Map<string, string>} toolNames messages.properties of the UI providers of folders and views
 * @property {string[]} defaultFolders FolderType constant names
 * @property {{ interfaceName: string, folderType: string }[]} defaultFolderRules
 * @property {{ types: { legacyName: string, className: string }[], attributes: { className: string, xmlName: string, featureName: string }[] }} legacyNames
 * @property {string} modelVersion
 * @property {Map<string, Map<string, string>>} [javaDefaults] the defaults of impl/<Class>.java by class
 */

/** @param {string} group for example `ImplementationMigration` */
function categoryId(group) {
  return group.charAt(0).toLowerCase() + group.slice(1);
}

/**
 * @param {ArchiSources} sources
 * @returns {Metamodel}
 */
export function buildMetamodel(sources) {
  const { ecore } = sources;
  const classesByName = new Map(ecore.classes.map((eClass) => [eClass.name, eClass]));
  const enumsByName = new Map(ecore.enums.map((eEnum) => [eEnum.name, eEnum]));

  /** @type {Map<string, Set<string>>} */
  const allSuperTypesCache = new Map();
  /** @param {string} name @returns {Set<string>} */
  const allSuperTypes = (name) => {
    const cached = allSuperTypesCache.get(name);
    if (cached) {
      return cached;
    }
    const eClass = classesByName.get(name);
    if (!eClass) {
      throw new Error(`archimate.ecore: unknown class ${name}`);
    }
    const result = new Set();
    for (const superType of eClass.superTypes) {
      result.add(superType);
      for (const inherited of allSuperTypes(superType)) {
        result.add(inherited);
      }
    }
    allSuperTypesCache.set(name, result);
    return result;
  };
  /** EMF `isSuperTypeOf` semantics: a class is a subtype of itself. */
  const isSubtypeOf = (/** @type {string} */ name, /** @type {string} */ superType) =>
    name === superType || allSuperTypes(name).has(superType);
  const concreteSubtypes = (/** @type {string} */ root) =>
    ecore.classes
      .filter((eClass) => !eClass.abstract && !eClass.interface && isSubtypeOf(eClass.name, root))
      .map((eClass) => eClass.name);

  // Element categories and relationship types, in Archi's order.
  const { groups, allElementGroups } = sources.classGroups;
  const elementCategories = [...allElementGroups, CONNECTOR_GROUP].map((group) => ({
    id: categoryId(group),
    elementTypes: groups.get(group) ?? [],
  }));
  const elementTypes = elementCategories.flatMap((category) => category.elementTypes);
  const relationshipTypes = groups.get(RELATIONS_GROUP) ?? [];
  expectSameSet('element types', elementTypes, concreteSubtypes(ELEMENT_ROOT));
  expectSameSet('relationship types', relationshipTypes, concreteSubtypes(RELATIONSHIP_ROOT));

  // Relationship key letters, sorted by letter as Archi's TreeMap does.
  /** @type {Map<string, string>} */
  const keyMap = new Map();
  for (const { letter, relationship } of sources.relationshipKeys) {
    if (letter.length !== 1) {
      throw new Error(`relationships-keys.xml: key letter "${letter}" is not a single character`);
    }
    const key = letter.toLowerCase();
    if (keyMap.has(key)) {
      throw new Error(`relationships-keys.xml: duplicate key letter "${letter}"`);
    }
    if (!relationshipTypes.includes(relationship)) {
      throw new Error(`relationships-keys.xml: unknown relationship "${relationship}"`);
    }
    if ([...keyMap.values()].includes(relationship)) {
      throw new Error(`relationships-keys.xml: duplicate relationship "${relationship}"`);
    }
    keyMap.set(key, relationship);
  }
  expectSameSet('relationship key letters', [...keyMap.values()], relationshipTypes);
  const relationshipKeys = [...keyMap]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([letter, relationshipType]) => ({ letter, relationshipType }));

  // Relationship matrix.
  const matrixConcepts = new Set([...elementTypes, MATRIX_RELATIONSHIP_CONCEPT]);
  const seenSources = new Set();
  const matrixSources = sources.relationships.sources.map(({ concept: source, targets }) => {
    if (!matrixConcepts.has(source)) {
      throw new Error(`relationships.xml: unknown source concept "${source}"`);
    }
    if (seenSources.has(source)) {
      throw new Error(`relationships.xml: duplicate source concept "${source}"`);
    }
    seenSources.add(source);
    const seenTargets = new Set();
    return {
      source,
      targets: targets.map(({ concept: target, relations }) => {
        if (!matrixConcepts.has(target)) {
          throw new Error(`relationships.xml: unknown target concept "${target}" for ${source}`);
        }
        if (seenTargets.has(target)) {
          throw new Error(`relationships.xml: duplicate target "${target}" for ${source}`);
        }
        seenTargets.add(target);
        const seenRelationships = new Set();
        for (const letter of relations) {
          const relationship = keyMap.get(letter.toLowerCase());
          if (!relationship) {
            throw new Error(
              `relationships.xml: unknown key "${letter}" for ${source} -> ${target}`,
            );
          }
          if (seenRelationships.has(relationship)) {
            throw new Error(
              `relationships.xml: duplicate key "${letter}" for ${source} -> ${target}`,
            );
          }
          seenRelationships.add(relationship);
        }
        return { target, keys: relations };
      }),
    };
  });

  // Viewpoints, with collections expanded as ViewpointManager does.
  /** @type {Map<string, string[]>} */
  const collections = new Map();
  for (const collection of sources.viewpointCollections) {
    if ('group' in collection) {
      const classes = groups.get(collection.group);
      if (!classes) {
        throw new Error(`ViewpointManager.java: unknown class group ${collection.group}`);
      }
      collections.set(collection.token, classes);
    } else {
      if (!classesByName.has(collection.relationshipSupertype)) {
        throw new Error(
          `ViewpointManager.java: unknown relationship supertype ${collection.relationshipSupertype}`,
        );
      }
      collections.set(
        collection.token,
        relationshipTypes.filter((type) => isSubtypeOf(type, collection.relationshipSupertype)),
      );
    }
  }
  const seenViewpoints = new Set();
  const viewpointList = sources.viewpoints.viewpoints.map(({ id, name, concepts }) => {
    if (!id) {
      throw new Error('viewpoints.xml: viewpoint without an id');
    }
    if (seenViewpoints.has(id)) {
      throw new Error(`viewpoints.xml: duplicate viewpoint "${id}"`);
    }
    seenViewpoints.add(id);
    if (!name) {
      throw new Error(`viewpoints.xml: viewpoint "${id}" has no name`);
    }
    const allowed = new Set();
    for (const concept of concepts) {
      const expanded = collections.get(concept) ?? [concept];
      for (const type of expanded) {
        if (!elementTypes.includes(type) && !relationshipTypes.includes(type)) {
          throw new Error(`viewpoints.xml: unknown concept "${type}" in viewpoint "${id}"`);
        }
        allowed.add(type);
      }
    }
    return {
      id,
      name,
      elementTypes: elementTypes.filter((type) => allowed.has(type)),
      relationshipTypes: relationshipTypes.filter((type) => allowed.has(type)),
    };
  });

  // Default names, as Archi's UI providers name new concepts (`<Type>UIProvider_0`).
  const defaultNames = [...elementTypes, ...relationshipTypes].map((type) => {
    const names = elementTypes.includes(type) ? sources.elementNames : sources.relationshipNames;
    const name = names.get(`${type}UIProvider_0`);
    if (!name) {
      throw new Error(`messages.properties: no default name for ${type}`);
    }
    return { type, name };
  });

  // Default names of folders and views, as their UI providers name them (`<Class>UIProvider_0`).
  const toolDefaultNames = Object.entries(TOOL_NAMED_CLASSES).map(([type, provider]) => {
    const name = sources.toolNames.get(`${provider}UIProvider_0`);
    if (!name) {
      throw new Error(`messages.properties: no default name for ${type}`);
    }
    return { type, name };
  });

  expectUnique(
    'access types',
    sources.accessTypes.map((type) => type.name),
  );
  expectUnique(
    'access type values',
    sources.accessTypes.map((type) => String(type.value)),
  );
  expectUnique(
    'junction types',
    sources.junctionTypes.map((type) => type.name),
  );
  expectUnique(
    'junction type values',
    sources.junctionTypes.map((type) => type.value),
  );

  // Folder types with Archi's labels (`FolderType_<value>`), default folders, and folder placement.
  const folderTypeEnum = ecore.enums.find((eEnum) => eEnum.name === 'FolderType');
  if (!folderTypeEnum) {
    throw new Error('archimate.ecore: no FolderType enum');
  }
  const folderTypes = folderTypeEnum.literals.map(({ name, value }) => {
    const label = sources.modelMessages.get(`FolderType_${value}`);
    if (!label) {
      throw new Error(`messages.properties: no label for folder type ${name}`);
    }
    return { name, value, label };
  });
  const folderTypeOf = (/** @type {string} */ constant) => {
    const name = constant.toLowerCase();
    if (!folderTypes.some((type) => type.name === name)) {
      throw new Error(`ArchimateModel.java: unknown folder type ${constant}`);
    }
    return name;
  };
  const defaultFolders = sources.defaultFolders.map(folderTypeOf);
  const defaultFolderRules = sources.defaultFolderRules.map(({ interfaceName, folderType }) => {
    const className = interfaceName.slice(1);
    if (!classesByName.has(className)) {
      throw new Error(`ArchimateModel.java: folder rule for unknown class ${className}`);
    }
    return { className, folderType: folderTypeOf(folderType) };
  });

  // Legacy names must point to existing classes and features.
  for (const { legacyName, className } of sources.legacyNames.types) {
    const eClass = classesByName.get(className);
    if (!eClass || eClass.abstract || eClass.interface) {
      throw new Error(
        `ConverterExtendedMetadata.java: ${legacyName} maps to unknown class ${className}`,
      );
    }
  }
  for (const { className, featureName } of sources.legacyNames.attributes) {
    if (!classesByName.get(className)?.features.some((feature) => feature.name === featureName)) {
      throw new Error(
        `ConverterExtendedMetadata.java: unknown feature ${className}.${featureName}`,
      );
    }
  }

  return {
    archiCommit: sources.archiCommit,
    archiCopyright: sources.archiCopyright,
    elementCategories,
    elementTypes,
    relationshipTypes,
    relationshipKeys,
    relationshipMatrix: { version: sources.relationships.version, sources: matrixSources },
    viewpoints: { version: sources.viewpoints.version, list: viewpointList },
    classes: applyJavaDefaults(
      ecore.classes.map((eClass) => toMetamodelClass(eClass, classesByName, enumsByName)),
      sources.javaDefaults ?? new Map(),
      enumsByName,
    ),
    enums: ecore.enums,
    defaultNames,
    toolDefaultNames,
    accessTypes: sources.accessTypes,
    junctionTypes: sources.junctionTypes,
    folderTypes,
    defaultFolders,
    defaultFolderRules,
    namespace: ecore.nsURI,
    modelVersion: sources.modelVersion,
    legacyTypeNames: sources.legacyNames.types,
    legacyAttributeNames: sources.legacyNames.attributes,
  };
}

/**
 * @param {string} what
 * @param {string[]} values
 */
function expectUnique(what, values) {
  const duplicates = values.filter((value, index) => values.indexOf(value) !== index);
  if (duplicates.length > 0) {
    throw new Error(`Duplicate ${what}: ${duplicates.join(', ')}`);
  }
}

/**
 * @param {EcoreClass} eClass
 * @param {Map<string, EcoreClass>} classesByName
 * @param {Map<string, EcoreEnum>} enumsByName
 * @returns {MetamodelClass}
 */
function toMetamodelClass(eClass, classesByName, enumsByName) {
  for (const superType of eClass.superTypes) {
    if (!classesByName.has(superType)) {
      throw new Error(`archimate.ecore: ${eClass.name} has unknown supertype ${superType}`);
    }
  }
  /** @type {MetamodelAttribute[]} */
  const attributes = [];
  /** @type {MetamodelReference[]} */
  const references = [];
  for (const feature of eClass.features) {
    const common = {
      name: feature.name,
      type: feature.type,
      many: feature.upperBound === -1 || feature.upperBound > 1,
      required: feature.lowerBound > 0,
      transient: feature.transient,
      xmlName: feature.xml.name,
      xmlKind: feature.xml.kind,
    };
    if (feature.kind === 'attribute') {
      attributes.push({
        ...common,
        defaultValue: defaultValue(eClass.name, feature, enumsByName),
        id: feature.id,
      });
    } else {
      const allowedTypes =
        feature.type === 'EObject'
          ? EOBJECT_REFERENCE_TYPES.get(`${eClass.name}.${feature.name}`)
          : [feature.type];
      if (allowedTypes === undefined) {
        throw new Error(
          `archimate.ecore: no allowed classes for the EObject reference ${eClass.name}.${feature.name}`,
        );
      }
      for (const type of allowedTypes) {
        if (!classesByName.has(type)) {
          throw new Error(
            `archimate.ecore: ${eClass.name}.${feature.name} refers to unknown class ${type}`,
          );
        }
      }
      references.push({
        ...common,
        containment: feature.containment,
        volatile: feature.volatile,
        allowedTypes: feature.type === 'EObject' ? allowedTypes : undefined,
      });
    }
  }
  return {
    name: eClass.name,
    abstract: eClass.abstract,
    interface: eClass.interface,
    superTypes: eClass.superTypes,
    featureOrder: eClass.features.map((feature) => feature.name),
    xmlName: eClass.xml.name,
    attributes,
    references,
  };
}

/**
 * The value EMF uses for an attribute that is not set.
 * @param {string} className
 * @param {EcoreFeature} feature
 * @param {Map<string, EcoreEnum>} enumsByName
 * @returns {MetamodelValue}
 */
function defaultValue(className, feature, enumsByName) {
  const literal = feature.defaultValueLiteral;
  const eEnum = enumsByName.get(feature.type);
  if (eEnum) {
    const match =
      literal === undefined
        ? eEnum.literals[0]
        : eEnum.literals.find((item) => item.literal === literal || item.name === literal);
    if (!match) {
      throw new Error(`archimate.ecore: invalid default for ${className}.${feature.name}`);
    }
    return match.literal;
  }
  switch (feature.type) {
    case 'EString':
      return literal ?? null;
    case 'EInt': {
      const value = Number(literal ?? '0');
      if (!Number.isInteger(value)) {
        throw new Error(
          `archimate.ecore: invalid integer default for ${className}.${feature.name}`,
        );
      }
      return value;
    }
    case 'EBoolean':
      return literal === 'true';
    default:
      if (literal !== undefined) {
        throw new Error(
          `archimate.ecore: unsupported default for ${className}.${feature.name} (${feature.type})`,
        );
      }
      return null;
  }
}

/**
 * @param {string} what
 * @param {string[]} actual
 * @param {string[]} expected
 */
function expectSameSet(what, actual, expected) {
  const duplicates = actual.filter((item, index) => actual.indexOf(item) !== index);
  const missing = expected.filter((item) => !actual.includes(item));
  const unexpected = actual.filter((item) => !expected.includes(item));
  if (duplicates.length > 0 || missing.length > 0 || unexpected.length > 0) {
    throw new Error(
      `Inconsistent ${what}: duplicates [${duplicates.join(', ')}], missing [${missing.join(', ')}], ` +
        `unexpected [${unexpected.join(', ')}]`,
    );
  }
}

// ---------------------------------------------------------------------------------------------
// Reading the files
// ---------------------------------------------------------------------------------------------

/**
 * Reads and parses the Archi sources from the checked-out submodule.
 * @param {string} repoRoot
 * @returns {ArchiSources}
 */
export function readArchiSources(repoRoot) {
  const archiDir = join(repoRoot, ARCHI_DIR);
  const read = (/** @type {string} */ file) => {
    try {
      return readFileSync(join(archiDir, file), 'utf8');
    } catch (error) {
      throw new Error(`Cannot read ${ARCHI_DIR}/${file}; run "git submodule update --init" first`, {
        cause: error,
      });
    }
  };
  const licence = read('License.txt');
  const archiCopyright = /^Copyright .*$/m.exec(licence)?.[0];
  if (!archiCopyright) {
    throw new Error('archi-master/License.txt: no copyright line found');
  }
  return {
    archiCopyright,
    archiCommit: execFileSync('git', ['-C', archiDir, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).trim(),
    ecore: parseEcore(read(ARCHI_SOURCE_FILES.ecore)),
    classGroups: parseClassGroups(read(ARCHI_SOURCE_FILES.modelUtils)),
    viewpointCollections: parseViewpointCollections(read(ARCHI_SOURCE_FILES.viewpointManager)),
    relationshipKeys: parseRelationshipKeys(read(ARCHI_SOURCE_FILES.relationshipKeys)),
    relationships: parseRelationships(read(ARCHI_SOURCE_FILES.relationships)),
    viewpoints: parseViewpoints(read(ARCHI_SOURCE_FILES.viewpoints)),
    elementNames: parseProperties(read(ARCHI_SOURCE_FILES.elementNames)),
    relationshipNames: parseProperties(read(ARCHI_SOURCE_FILES.relationshipNames)),
    accessTypes: parseAccessTypes(read(ARCHI_SOURCE_FILES.accessRelationship)),
    junctionTypes: parseJunctionTypes(read(ARCHI_SOURCE_FILES.junction)),
    modelMessages: parseProperties(read(ARCHI_SOURCE_FILES.modelMessages)),
    toolNames: new Map([
      ...parseProperties(read(ARCHI_SOURCE_FILES.folderNames)),
      ...parseProperties(read(ARCHI_SOURCE_FILES.diagramNames)),
      ...parseProperties(read(ARCHI_SOURCE_FILES.sketchNames)),
      ...parseProperties(read(ARCHI_SOURCE_FILES.canvasNames)),
    ]),
    defaultFolders: parseDefaultFolders(read(ARCHI_SOURCE_FILES.archimateModel)),
    defaultFolderRules: parseDefaultFolderRules(read(ARCHI_SOURCE_FILES.archimateModel)),
    legacyNames: parseLegacyNames(read(ARCHI_SOURCE_FILES.converter)),
    modelVersion: parseModelVersion(read(ARCHI_SOURCE_FILES.modelVersion)),
    javaDefaults: readJavaDefaults(archiDir),
  };
}

/**
 * The defaults of every implementation class in impl/, by class name.
 * @param {string} archiDir
 * @returns {Map<string, Map<string, string>>}
 */
function readJavaDefaults(archiDir) {
  const modelDir = join(archiDir, MODEL_SRC);
  const constants = parseJavaConstants(
    readdirSync(modelDir)
      .filter((file) => /^I\w+\.java$/.test(file))
      .map((file) => readFileSync(join(modelDir, file), 'utf8')),
  );
  const implDir = join(modelDir, 'impl');
  return new Map(
    readdirSync(implDir)
      .filter((file) => file.endsWith('.java'))
      .map((file) => [
        file.slice(0, -'.java'.length),
        parseJavaDefaults(readFileSync(join(implDir, file), 'utf8'), constants),
      ]),
  );
}
