// Renders the TypeScript types of the in-memory model, packages/core/src/generated/model-types.ts,
// from the classes of archimate.ecore (built by archi-metamodel.mjs).
//
// Every abstract class or interface of the ecore becomes an interface `<Name>Base` with its own
// features that extends the bases of its supertypes; every concrete class becomes an interface
// `<Name>` with the discriminator `eClass`; and every abstract class with concrete subtypes gets a
// union `Any<Name>`. Containment references hold the contained objects, other references the IDs
// of the referenced objects, as in the `.archimate` format.

import { format, resolveConfig } from 'prettier';

import { ARCHI_DIR } from './archi-metamodel.mjs';

/** Location of the generated module, relative to the repository root. */
export const MODEL_TYPES_MODULE_PATH = 'packages/core/src/generated/model-types.ts';

/** Containment references typed as `EObject` in the ecore, and what they may contain. */
const EOBJECT_REFERENCES = new Map([['Folder.elements', 'AnyArchimateConcept | AnyDiagramModel']]);

/**
 * @param {import('./archi-metamodel.mjs').Metamodel} metamodel
 */
function hierarchy(metamodel) {
  const byName = new Map(metamodel.classes.map((eClass) => [eClass.name, eClass]));
  /** @type {(name: string) => boolean} */
  const isAbstract = (name) => {
    const eClass = byName.get(name);
    return eClass !== undefined && (eClass.abstract || eClass.interface);
  };
  /** @type {(name: string, superName: string) => boolean} */
  const isSubtypeOf = (name, superName) =>
    name === superName ||
    (byName.get(name)?.superTypes ?? []).some((s) => isSubtypeOf(s, superName));
  /** @type {(name: string) => string[]} */
  const concreteSubtypes = (name) =>
    metamodel.classes
      .filter((eClass) => !eClass.abstract && !eClass.interface && isSubtypeOf(eClass.name, name))
      .map((eClass) => eClass.name);
  return { byName, isAbstract, concreteSubtypes };
}

/**
 * @param {import('./archi-metamodel.mjs').Metamodel} metamodel
 * @returns {string}
 */
export function renderModelTypesModule(metamodel) {
  const { isAbstract, concreteSubtypes } = hierarchy(metamodel);
  const enums = new Set(metamodel.enums.map((eEnum) => eEnum.name));

  /** The TypeScript type of the objects a reference may point to or contain. */
  const referenceType = (
    /** @type {string} */ owner,
    /** @type {string} */ name,
    /** @type {string} */ type,
  ) => {
    const override = EOBJECT_REFERENCES.get(`${owner}.${name}`);
    if (override) {
      return override;
    }
    if (type === 'EObject') {
      throw new Error(`model types: no type for the EObject reference ${owner}.${name}`);
    }
    return isAbstract(type) || concreteSubtypes(type).length > 1 ? `Any${type}` : type;
  };

  /** @type {(attribute: import('./archi-metamodel.mjs').MetamodelAttribute) => string} */
  const attributeType = (attribute) => {
    if (attribute.type === 'EString') {
      return 'string';
    }
    if (attribute.type === 'EInt') {
      return 'number';
    }
    if (attribute.type === 'EBoolean') {
      return 'boolean';
    }
    if (enums.has(attribute.type)) {
      return `${attribute.type}Name`;
    }
    throw new Error(`model types: unsupported attribute type ${attribute.type}`);
  };

  /** The member declarations of a class's own features, in declaration order. */
  const members = (/** @type {import('./archi-metamodel.mjs').MetamodelClass} */ eClass) => {
    const lines = [];
    for (const name of eClass.featureOrder) {
      const attribute = eClass.attributes.find((item) => item.name === name);
      const reference = eClass.references.find((item) => item.name === name);
      if (attribute !== undefined && !attribute.transient) {
        const type = attributeType(attribute);
        const value = attribute.many ? `readonly ${type}[]` : type;
        // A string attribute without a default can be unset; IDs are always set.
        const optional = !attribute.many && attribute.defaultValue === null && !attribute.id;
        lines.push(`  readonly ${attribute.name}${optional ? '?' : ''}: ${value};`);
      } else if (reference !== undefined && !reference.transient) {
        if (reference.containment) {
          const type = referenceType(eClass.name, reference.name, reference.type);
          lines.push(
            reference.many
              ? `  readonly ${reference.name}: readonly (${type})[];`
              : `  readonly ${reference.name}${reference.required ? '' : '?'}: ${type};`,
          );
        } else {
          lines.push(
            reference.many
              ? `  /** IDs of the referenced objects. */\n  readonly ${reference.name}: readonly string[];`
              : `  /** ID of the referenced object. */\n  readonly ${reference.name}${reference.required ? '' : '?'}: string;`,
          );
        }
      }
    }
    return lines;
  };

  const declaration = (
    /** @type {string} */ name,
    /** @type {string[]} */ bases,
    /** @type {string[]} */ body,
  ) =>
    `export interface ${name}${bases.length > 0 ? ` extends ${bases.join(', ')}` : ''} {\n` +
    `${body.join('\n')}${body.length > 0 ? '\n' : ''}}`;

  const parts = [];
  for (const eClass of metamodel.classes) {
    const abstract = eClass.abstract || eClass.interface;
    const bases = eClass.superTypes.map((superType) => `${superType}Base`);
    const discriminator = `  readonly eClass: '${eClass.name}';`;
    if (abstract) {
      parts.push(declaration(`${eClass.name}Base`, bases, members(eClass)));
    } else if (concreteSubtypes(eClass.name).length > 1) {
      // A concrete class that others extend (BusinessObject, DiagramModelConnection): its features
      // are in its Base interface, which its subtypes extend as well.
      parts.push(declaration(`${eClass.name}Base`, bases, members(eClass)));
      parts.push(declaration(eClass.name, [`${eClass.name}Base`], [discriminator]));
    } else {
      parts.push(declaration(eClass.name, bases, [discriminator, ...members(eClass)]));
    }
  }

  // Concrete classes that other classes extend use their Base interface in the subtypes.
  const unions = metamodel.classes
    .filter((eClass) =>
      eClass.abstract || eClass.interface
        ? concreteSubtypes(eClass.name).length > 0
        : concreteSubtypes(eClass.name).length > 1,
    )
    .map(
      (eClass) =>
        `/** Every concrete class that is or extends \`${eClass.name}\`. */\nexport type Any${eClass.name} = ${concreteSubtypes(eClass.name).join(' | ')};`,
    );

  const concrete = metamodel.classes.filter((eClass) => !eClass.abstract && !eClass.interface);
  // The enum types come with their values from metamodel.ts (FOLDER_TYPES).
  for (const eEnum of metamodel.enums) {
    if (eEnum.name !== 'FolderType') {
      throw new Error(`model types: no TypeScript type for the enum ${eEnum.name}`);
    }
  }

  return `// Generated by scripts/generate-metamodel.mjs from ${ARCHI_DIR}/com.archimatetool.model/model/archimate.ecore.
// Do not edit by hand: change the generator or the Archi source and run \`pnpm generate:metamodel\`.
// Derived from Archi (https://github.com/archimatetool/archi), MIT licence: ${metamodel.archiCopyright}.
// The full notice is in THIRD_PARTY_NOTICES.md.
//
// The in-memory model: one interface per class of archimate.ecore. \`<Name>Base\` interfaces hold the
// features of abstract classes and of concrete classes that others extend; concrete classes carry
// the discriminator \`eClass\`; \`Any<Name>\` is the union of the concrete classes of an abstract one.
// Containment references hold the contained objects, other references the IDs of the referenced
// objects. Optional properties are attributes without a default that may be unset.
//
// Marker classes of the ecore without features of their own (BusinessElement, BehaviorElement, …)
// become empty interfaces on purpose, so the interfaces mirror the ecore one to one.
/* eslint-disable @typescript-eslint/no-empty-object-type */

import type { FolderTypeName } from './metamodel.ts';

${parts.join('\n\n')}

${unions.join('\n\n')}

/** Every object of the in-memory model. */
export type ModelObject = ${concrete.map((eClass) => eClass.name).join(' | ')};

/** The interface of each concrete class. */
export interface ModelObjectByClass {
${concrete.map((eClass) => `  ${eClass.name}: ${eClass.name};`).join('\n')}
}

export type ModelClassName = keyof ModelObjectByClass;
`;
}

/**
 * @param {import('./archi-metamodel.mjs').Metamodel} metamodel
 * @param {string} filePath absolute path of the module, for the Prettier configuration
 */
export async function formatModelTypesModule(metamodel, filePath) {
  const config = await resolveConfig(filePath);
  return format(renderModelTypesModule(metamodel), { ...config, filepath: filePath });
}
