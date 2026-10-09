// Maps an in-memory model to the triples that OneDB stores (ADR-0007), driven by the generated
// mapping table of @webarchi/core: one resource per object, `mdl:container` and `mdl:position` for
// the structure, values left out at their default, delegated features not stored, and
// `targetConnections` stored as `mdl:targetPosition` on each connection.

import {
  RDF_CLASSES,
  RDF_TERMS,
  isSubtypeOf,
  visitModel,
  type ArchimateModel,
  type ModelObject,
  type RdfClassMapping,
} from '@webarchi/core';

import { ModelRdfError } from './errors.ts';
import { toHex } from './hex.ts';
import { svgSource } from './images.ts';
import { imageIri, modelIri as modelIriOf, resourceIri } from './iris.ts';
import { featurePlan } from './plan.ts';
import {
  XSD_BOOLEAN,
  XSD_HEX_BINARY,
  XSD_INT,
  XSD_STRING,
  iri,
  literal,
  type RdfLiteral,
  type RdfObject,
  type RdfTriple,
} from './triples.ts';

/** The largest image that a model can store (ADR-0007); its hexadecimal form is twice as large. */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

export interface ModelToTriplesOptions {
  /** The base of instance IRIs (`SEMANTIC_BASE_IRI`), ending with a slash. */
  readonly baseIri: string;
  /** The ID of the model in WebArchi: a new random ID per import. */
  readonly modelId: string;
  /** The images to store with the model, by their path in the archive. */
  readonly images?: ReadonlyMap<string, Uint8Array>;
}

type Values = Readonly<Record<string, unknown>>;

const INT_MIN = -2_147_483_648;
const INT_MAX = 2_147_483_647;

export function classMapping(className: string): RdfClassMapping {
  const mapping = (RDF_CLASSES as Readonly<Record<string, RdfClassMapping | undefined>>)[className];
  if (mapping === undefined) {
    throw new ModelRdfError('UnknownClass', `${className} is not stored as a resource`);
  }
  return mapping;
}

function idOf(object: ModelObject): string | undefined {
  const { id } = object as { readonly id?: unknown };
  return typeof id === 'string' ? id : undefined;
}

/**
 * The literal of an attribute value; fails when the value does not fit the datatype. `where`
 * describes the value for the error, and is only worked out then.
 */
function toLiteral(value: unknown, datatype: string, where: () => string): RdfLiteral {
  if (datatype === XSD_STRING && typeof value === 'string') {
    return literal(value, datatype);
  }
  if (
    datatype === XSD_INT &&
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= INT_MIN &&
    value <= INT_MAX
  ) {
    return literal(String(value), datatype);
  }
  if (datatype === XSD_BOOLEAN && typeof value === 'boolean') {
    return literal(String(value), datatype);
  }
  throw new ModelRdfError(
    'InvalidValue',
    `${where()} holds ${JSON.stringify(value)}, which is no ${datatype}`,
  );
}

/**
 * The place of every connection in the list of connections that end at its target: as the target
 * lists them, then the ones that the list misses in the order of the model. Entries for other
 * connections are left out, so the stored lists always agree with the connection targets.
 */
function targetPositions(model: ArchimateModel): Map<string, number> {
  const targetOf = new Map<string, string>();
  const listed = new Map<string, readonly string[]>();
  visitModel(model, (object) => {
    const values = object as unknown as Values;
    if (isSubtypeOf(object.eClass, 'DiagramModelConnection')) {
      targetOf.set(idOf(object) ?? '', String(values.target));
    }
    if (Array.isArray(values.targetConnections)) {
      listed.set(idOf(object) ?? '', values.targetConnections as readonly string[]);
    }
  });
  const ordered = new Map<string, string[]>();
  for (const [targetId, connections] of listed) {
    ordered.set(
      targetId,
      [...new Set(connections)].filter((connection) => targetOf.get(connection) === targetId),
    );
  }
  for (const [connection, targetId] of targetOf) {
    const list = ordered.get(targetId) ?? [];
    if (!list.includes(connection)) {
      list.push(connection);
    }
    ordered.set(targetId, list);
  }
  const positions = new Map<string, number>();
  for (const list of ordered.values()) {
    list.forEach((connection, index) => positions.set(connection, index));
  }
  return positions;
}

/**
 * The triples of a model and its images, in a fixed order: each object before what it contains,
 * features in the order of Archi's files. Throws {@link ModelRdfError} when the model cannot be
 * stored: a duplicate Archi ID, a reference to an object that the model lacks, a value outside
 * its value list or datatype, or an image above {@link MAX_IMAGE_BYTES}.
 */
export function modelToTriples(model: ArchimateModel, options: ModelToTriplesOptions): RdfTriple[] {
  const root = modelIriOf(options.baseIri, options.modelId);
  const triples: RdfTriple[] = [];
  const add = (subject: string, predicate: string, object: RdfObject) => {
    triples.push({ subject, predicate, object });
  };

  // The IRI of every object with an Archi ID, so that references can be written in one pass.
  const iris = new Map<string, string>();
  const seen = new Set<string>();
  visitModel(model, (object) => {
    const id = idOf(object);
    if (id === undefined) {
      return;
    }
    const { iriKind } = classMapping(object.eClass);
    if (iriKind === undefined) {
      throw new Error(`${object.eClass} has an Archi ID but no IRI kind`);
    }
    const objectIri = iriKind === 'model' ? root : resourceIri(root, iriKind, id);
    if (iris.has(id) || seen.has(objectIri)) {
      throw new ModelRdfError('DuplicateIri', `More than one object has the ID ${id}`, id);
    }
    iris.set(id, objectIri);
    seen.add(objectIri);
  });
  const positions = targetPositions(model);

  const referenceIri = (id: unknown, where: () => string): string => {
    const target = typeof id === 'string' ? iris.get(id) : undefined;
    if (target === undefined) {
      throw new ModelRdfError(
        'UnresolvedReference',
        `${where()} refers to ${JSON.stringify(id)}, which the model does not have`,
        typeof id === 'string' ? id : undefined,
      );
    }
    return target;
  };

  const writeObject = (
    object: ModelObject,
    subject: string,
    container: { readonly iri: string; readonly position: number | undefined } | undefined,
  ) => {
    const values = object as unknown as Values;
    add(subject, RDF_TERMS.type, iri(classMapping(object.eClass).iri));
    if (container !== undefined) {
      add(subject, RDF_TERMS.model, iri(root));
      add(subject, RDF_TERMS.container, iri(container.iri));
      if (container.position !== undefined) {
        add(subject, RDF_TERMS.position, literal(String(container.position), XSD_INT));
      }
    }
    for (const { feature, mapping } of featurePlan(object.eClass)) {
      const value = values[feature.name];
      const featureWhere = () => `${feature.name} of ${object.eClass} ${idOf(object) ?? subject}`;
      switch (mapping.kind) {
        case 'literal':
          if (
            value !== undefined &&
            (feature.kind !== 'attribute' || value !== feature.defaultValue)
          ) {
            add(subject, mapping.predicate, toLiteral(value, mapping.datatype, featureWhere));
          }
          break;
        case 'value':
          if (
            value !== undefined &&
            feature.kind === 'attribute' &&
            value !== feature.defaultValue
          ) {
            const term =
              typeof value === 'string' || typeof value === 'number'
                ? mapping.values[String(value)]
                : undefined;
            if (term === undefined) {
              throw new ModelRdfError(
                'UnknownValue',
                `${featureWhere()} is ${JSON.stringify(value)}, which is not one of its values`,
                idOf(object),
              );
            }
            add(subject, mapping.predicate, iri(term));
          }
          break;
        case 'reference':
          for (const id of Array.isArray(value)
            ? (value as unknown[])
            : value === undefined
              ? []
              : [value]) {
            add(subject, mapping.predicate, iri(referenceIri(id, featureWhere)));
          }
          break;
        case 'contained': {
          const children = Array.isArray(value)
            ? (value as readonly ModelObject[])
            : value === undefined
              ? []
              : [value as ModelObject];
          children.forEach((child, index) => {
            const id = idOf(child);
            let childIri: string;
            if (id !== undefined) {
              childIri = iris.get(id) ?? '';
            } else if (mapping.segment === undefined) {
              throw new Error(`${feature.owner}.${feature.name} holds objects without an ID`);
            } else {
              childIri = feature.many
                ? `${subject}/${mapping.segment}/${String(index)}`
                : `${subject}/${mapping.segment}`;
            }
            writeObject(child, childIri, {
              iri: subject,
              position: feature.many ? index : undefined,
            });
          });
          break;
        }
        case 'inline':
          if (value !== undefined) {
            writeInline(subject, value as ModelObject, featureWhere);
          }
          break;
        case 'derived':
        case 'omitted':
          break;
      }
    }
    if (isSubtypeOf(object.eClass, 'DiagramModelConnection')) {
      const position = positions.get(idOf(object) ?? '') ?? 0;
      add(subject, RDF_TERMS.targetPosition, literal(String(position), XSD_INT));
    }
  };

  /** The attributes of an inlined object (the bounds) as predicates of its container. */
  const writeInline = (subject: string, object: ModelObject, where: () => string) => {
    const values = object as unknown as Values;
    for (const { feature, mapping } of featurePlan(object.eClass)) {
      const value = values[feature.name];
      if (mapping.kind !== 'literal' || feature.kind !== 'attribute') {
        throw new Error(`${feature.owner}.${feature.name} cannot be inlined`);
      }
      if (value !== undefined && value !== feature.defaultValue) {
        add(
          subject,
          mapping.predicate,
          toLiteral(value, mapping.datatype, () => `${feature.name} of ${where()}`),
        );
      }
    }
  };

  writeObject(model, root, undefined);

  // Images by path, so that the triples do not depend on the order of the archive.
  const images = [...(options.images ?? [])].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [path, bytes] of images) {
    if (bytes.length > MAX_IMAGE_BYTES) {
      throw new ModelRdfError(
        'ImageTooLarge',
        `The image ${path} has ${String(bytes.length)} bytes; at most ${String(MAX_IMAGE_BYTES)} can be stored`,
        path,
      );
    }
    const subject = imageIri(root, path);
    add(subject, RDF_TERMS.type, iri(RDF_TERMS.imageClass));
    add(subject, RDF_TERMS.model, iri(root));
    add(subject, RDF_TERMS.imagePath, literal(path, XSD_STRING));
    const source = svgSource(path, bytes);
    if (source === undefined) {
      add(subject, RDF_TERMS.imageData, literal(toHex(bytes), XSD_HEX_BINARY));
    } else {
      add(subject, RDF_TERMS.imageSvg, literal(source, XSD_STRING));
    }
  }
  return triples;
}
