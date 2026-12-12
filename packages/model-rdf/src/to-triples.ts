// Maps an in-memory model, or a part of one, to the triples that OneDB stores (ADR-0007), driven by
// the generated mapping table of @webarchi/core: one resource per object, `mdl:container` and
// `mdl:position` for the structure, values left out at their default, delegated features not
// stored, and `targetConnections` stored as `mdl:targetPosition` on each connection.

import {
  ARCHI_ID_PROBLEM_TEXT,
  MAX_IMAGE_BYTES,
  RDF_CLASSES,
  RDF_TERMS,
  archiIdProblem,
  isAddressOnlyProblem,
  isSubtypeOf,
  shownArchiId,
  visitModel,
  type ArchimateModel,
  type ModelFeature,
  type ModelObject,
  type RdfClassMapping,
  type RdfIriKind,
} from '@webarchi/core';

import { ModelRdfError } from './errors.ts';
import { toHex } from './hex.ts';
import { svgSource } from './images.ts';
import { imageIri, modelIri as modelIriOf, ownedIri, resourceIri } from './iris.ts';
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
import { firstNonXmlCharacter, firstNonXmlText, nonXmlTextMessage } from './xml-text.ts';

/** The largest image that a model can store (ADR-0007), from `core`. */
export { MAX_IMAGE_BYTES };

export interface ModelToTriplesOptions {
  /** The base of instance IRIs (`SEMANTIC_BASE_IRI`), ending with a slash. */
  readonly baseIri: string;
  /** The ID of the model in WebArchi: a new random ID per import. */
  readonly modelId: string;
  /** The images to store with the model, by their path in the archive. */
  readonly images?: ReadonlyMap<string, Uint8Array>;
  /**
   * Whether an object with this ID is stored already, for a model that replaces a stored one. Of
   * such an object the two rules of an address (`.` and `..`, more than 200 characters) are not
   * asked, as the model checker does not ask them (ADR-0007, issue #326).
   */
  readonly isStoredId?: (id: string) => boolean;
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

/** The lists of the connections that end at each object, as the mapping stores them. */
interface TargetLists {
  /** The place of every connection in the list of the connections that end at its target. */
  readonly positions: Map<string, number>;
  /**
   * The entries of the objects' lists (`targetConnections`) that the mapping leaves out: a
   * connection listed again, one that ends at another object, and every entry of a list of an
   * object that shares its ID with an object before it.
   */
  readonly unstored: number;
}

/**
 * The place of every connection in the list of connections that end at its target: as the target
 * lists them, then the ones that the list misses in the order of the objects. Entries for other
 * connections are left out, so the stored lists always agree with the connection targets.
 */
function targetLists(roots: readonly ModelObject[]): TargetLists {
  const targetOf = new Map<string, string>();
  // Every object's list, also of objects that share an ID, whose lists all count.
  const lists: (readonly [string, readonly string[]])[] = [];
  for (const root of roots) {
    visitModel(root, (object) => {
      const values = object as unknown as Values;
      if (isSubtypeOf(object.eClass, 'DiagramModelConnection')) {
        targetOf.set(idOf(object) ?? '', String(values.target));
      }
      if (Array.isArray(values.targetConnections)) {
        lists.push([idOf(object) ?? '', values.targetConnections as readonly string[]]);
      }
    });
  }
  // Each list with the set of its entries beside it, so that the connections that a list misses
  // are found in time linear in the connections (issue #450).
  const ordered = new Map<string, { readonly list: string[]; readonly listed: Set<string> }>();
  let unstored = 0;
  for (const [targetId, connections] of lists) {
    const kept = [...new Set(connections)].filter(
      (connection) => targetOf.get(connection) === targetId,
    );
    // The mapping keeps one list per ID: of objects that share an ID, the lists after the first
    // count whole, also the connections that end there, which each such list may name again.
    unstored += ordered.has(targetId) ? connections.length : connections.length - kept.length;
    ordered.set(targetId, { list: kept, listed: new Set(kept) });
  }
  for (const [connection, targetId] of targetOf) {
    let entry = ordered.get(targetId);
    if (entry === undefined) {
      entry = { list: [], listed: new Set() };
      ordered.set(targetId, entry);
    }
    if (!entry.listed.has(connection)) {
      entry.list.push(connection);
      entry.listed.add(connection);
    }
  }
  const positions = new Map<string, number>();
  for (const { list } of ordered.values()) {
    list.forEach((connection, index) => positions.set(connection, index));
  }
  return { positions, unstored };
}

/** Where an object sits: its container, and its place in the container's list. */
interface Placement {
  readonly iri: string;
  readonly position: number | undefined;
}

interface Writer {
  /** Writes an object and everything it contains; without a placement, it is the model itself. */
  readonly write: (object: ModelObject, subject: string, placement: Placement | undefined) => void;
}

/**
 * The IRI of every object with an Archi ID in the trees of the given objects. Throws
 * `DuplicateIri` when two objects share an ID or an IRI and, when the objects are a whole model to
 * store (`checkIds`), `InvalidValue` for an ID that an object cannot have (`archiIdProblem` of
 * core; issue #326). The objects of a stored model are not asked that again: an edit writes an
 * object under the ID that it has, and a whole model that replaces a stored one names the IDs
 * that were stored (`isStoredId`), of which the rules of an address are not asked.
 */
function collectIris(
  root: string,
  objects: readonly ModelObject[],
  checkIds = false,
  isStoredId: (id: string) => boolean = () => false,
): Map<string, string> {
  const iris = new Map<string, string>();
  const seen = new Set<string>();
  for (const top of objects) {
    visitModel(top, (object) => {
      const id = idOf(object);
      if (id === undefined) {
        return;
      }
      const { iriKind } = classMapping(object.eClass);
      if (iriKind === undefined) {
        throw new Error(`${object.eClass} has an Archi ID but no IRI kind`);
      }
      const problem = checkIds && iriKind !== 'model' ? archiIdProblem(id) : undefined;
      if (problem !== undefined && !(isAddressOnlyProblem(problem) && isStoredId(id))) {
        throw new ModelRdfError(
          'InvalidValue',
          `The ID '${shownArchiId(id)}' ${ARCHI_ID_PROBLEM_TEXT[problem]}`,
          id,
        );
      }
      const objectIri = iriKind === 'model' ? root : resourceIri(root, iriKind, id);
      if (iris.has(id) || seen.has(objectIri)) {
        throw new ModelRdfError('DuplicateIri', `More than one object has the ID ${id}`, id);
      }
      iris.set(id, objectIri);
      seen.add(objectIri);
    });
  }
  return iris;
}

/**
 * A writer of objects to triples. A reference resolves to the IRI of an object being written, or,
 * through `outside`, to one that is not; otherwise it fails with `UnresolvedReference`. A writer
 * that counts (`standIns`) writes a stand-in for a value that it would refuse, a literal outside
 * its datatype or a value outside its list, and converts no literal: only the number of what it
 * writes counts ({@link modelTripleCount}).
 */
function createWriter(
  root: string,
  iris: ReadonlyMap<string, string>,
  positions: ReadonlyMap<string, number>,
  outside: ((id: string, feature: ModelFeature) => string | undefined) | undefined,
  add: (subject: string, predicate: string, object: RdfObject) => void,
  places: ReadonlyMap<string, number> = new Map(),
  standIns = false,
): Writer {
  const literalOf: typeof toLiteral = standIns
    ? (_value, datatype) => literal('', datatype)
    : toLiteral;
  const referenceIri = (id: unknown, feature: ModelFeature, where: () => string): string => {
    const target = typeof id === 'string' ? (iris.get(id) ?? outside?.(id, feature)) : undefined;
    if (target === undefined) {
      throw new ModelRdfError(
        'UnresolvedReference',
        `${where()} refers to ${JSON.stringify(id)}, which the model does not have`,
        typeof id === 'string' ? id : undefined,
      );
    }
    return target;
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
          literalOf(value, mapping.datatype, () => `${feature.name} of ${where()}`),
        );
      }
    }
  };

  const write = (object: ModelObject, subject: string, container: Placement | undefined) => {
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
            add(subject, mapping.predicate, literalOf(value, mapping.datatype, featureWhere));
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
            if (term === undefined && !standIns) {
              throw new ModelRdfError(
                'UnknownValue',
                `${featureWhere()} is ${JSON.stringify(value)}, which is not one of its values`,
                idOf(object),
              );
            }
            add(subject, mapping.predicate, iri(term ?? root));
          }
          break;
        case 'reference':
          for (const id of Array.isArray(value)
            ? (value as unknown[])
            : value === undefined
              ? []
              : [value]) {
            add(subject, mapping.predicate, iri(referenceIri(id, feature, featureWhere)));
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
              childIri = ownedIri(subject, mapping.segment, feature.many ? index : undefined);
            }
            write(child, childIri, {
              iri: subject,
              position: feature.many
                ? ((id === undefined ? undefined : places.get(id)) ?? index)
                : undefined,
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

  return { write };
}

/**
 * The triples of a model and its images, in a fixed order: each object before what it contains,
 * features in the order of Archi's files. Throws {@link ModelRdfError} when the model cannot be
 * stored: a duplicate Archi ID, an ID that no object can have, a reference to an object that the
 * model lacks, a value outside its value list or datatype, a text or an image path that a model
 * file cannot hold (`InvalidText`), or an image above {@link MAX_IMAGE_BYTES}.
 */
export function modelToTriples(model: ArchimateModel, options: ModelToTriplesOptions): RdfTriple[] {
  const root = modelIriOf(options.baseIri, options.modelId);
  const triples: RdfTriple[] = [];
  const add = (subject: string, predicate: string, object: RdfObject) => {
    triples.push({ subject, predicate, object });
  };
  // The IRI of every object with an Archi ID, so that references can be written in one pass.
  const iris = collectIris(root, [model], true, options.isStoredId);
  // Every text of a whole model, wherever it comes from (an import into a model, a replaceModel, a
  // file as a new model, a template): a file in XML 1.1 holds such a character as a reference, a
  // CSV file or a client any, and the export would drop it silently (ADR-0007, issue #445). A text
  // that a stored model holds already is refused too, as an ID with white space is.
  const text = firstNonXmlText(model);
  if (text !== undefined) {
    throw new ModelRdfError('InvalidText', nonXmlTextMessage(text), text.objectId);
  }
  for (const path of options.images?.keys() ?? []) {
    const character = firstNonXmlCharacter(path);
    if (character !== undefined) {
      throw new ModelRdfError(
        'InvalidText',
        `The path of an image holds the character ${character}, which an .archimate file cannot hold`,
      );
    }
  }
  createWriter(root, iris, targetLists([model]).positions, undefined, add).write(
    model,
    root,
    undefined,
  );

  // Images by path, so that the triples do not depend on the order of the archive.
  const images = [...(options.images ?? [])].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [path, bytes] of images) {
    triples.push(...imageToTriples(root, path, bytes));
  }
  return triples;
}

/** The triples of one image: its class, its model, its path, and its bytes or its SVG source. */
const IMAGE_TRIPLES = 4;

/**
 * The number of triples that {@link modelToTriples} gives a model with its images, counted without
 * making them or encoding an image, also of a model that the mapping refuses: as though it stored
 * whatever it refuses, an ID that no object can have, two objects with one ID, a value outside its
 * datatype or its list, a reference to an object that the model lacks, or an image above
 * {@link MAX_IMAGE_BYTES}. An entry of a list of the connections that end at an object, which the
 * mapping leaves out when the connection is listed again, ends at another object, or is listed by
 * an object that shares its ID with one before it, counts as one: the mapping stores one such list
 * per ID, as the places of the connections, so its length is no part of the triples, while a file
 * can list one connection millions of times, or give thousands of objects one ID that each list
 * the same thousands of connections, in some kilobytes, which the import into a model runs over
 * all the same. The reading of an upload refuses a model above
 * the capacity budget by the count, whatever else the import would refuse the model for (issue
 * #358).
 */
export function modelTripleCount(
  model: ArchimateModel,
  images: ReadonlyMap<string, Uint8Array> = new Map(),
): number {
  // The IRIs are not counted: every object and every reference gets the model's.
  const root = 'urn:webarchi:count';
  let count = 0;
  const add = () => {
    count += 1;
  };
  createWriter(root, new Map(), new Map(), () => root, add, new Map(), true).write(
    model,
    root,
    undefined,
  );
  return count + images.size * IMAGE_TRIPLES + targetLists([model]).unstored;
}

/**
 * The triples of one image of a model (decision K): its path, and its SVG source when it is an SVG
 * file whose UTF-8 text gives back its bytes, or else its bytes ({@link IMAGE_TRIPLES}). Throws
 * {@link ModelRdfError} `ImageTooLarge` above {@link MAX_IMAGE_BYTES}.
 */
export function imageToTriples(model: string, path: string, bytes: Uint8Array): RdfTriple[] {
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw new ModelRdfError(
      'ImageTooLarge',
      `The image ${path} has ${String(bytes.length)} bytes; at most ${String(MAX_IMAGE_BYTES)} can be stored`,
      path,
    );
  }
  const subject = imageIri(model, path);
  const source = svgSource(path, bytes);
  return [
    { subject, predicate: RDF_TERMS.type, object: iri(RDF_TERMS.imageClass) },
    { subject, predicate: RDF_TERMS.model, object: iri(model) },
    { subject, predicate: RDF_TERMS.imagePath, object: literal(path, XSD_STRING) },
    source === undefined
      ? {
          subject,
          predicate: RDF_TERMS.imageData,
          object: literal(toHex(bytes), XSD_HEX_BINARY),
        }
      : { subject, predicate: RDF_TERMS.imageSvg, object: literal(source, XSD_STRING) },
  ];
}

/** An object of a part of a model to write, with where it sits. */
export interface PlacedObject {
  /** The object, with everything it contains that is to be written with it. */
  readonly object: ModelObject;
  /** The IRI of its container; none for the model itself. */
  readonly container?: string;
  /** Its place in the container's list, for an object in a list. */
  readonly position?: number;
  /**
   * Its IRI, for an object without an Archi ID, such as a property (`<owner>/property/<index>`).
   * An object with an ID gets the IRI of its ID.
   */
  readonly iri?: string;
}

export interface ObjectsToTriplesOptions {
  /** The base of instance IRIs (`SEMANTIC_BASE_IRI`), ending with a slash. */
  readonly baseIri: string;
  /** The ID of the model in WebArchi. */
  readonly modelId: string;
  /**
   * The IRI of an object outside the part that a reference names, by its Archi ID. Without an
   * answer, the reference resolves by the kind of IRI of the referenced type, when every stored
   * class of that type has the same kind (a concept, a view, a diagram component, a profile).
   */
  readonly resolve?: (id: string, feature: ModelFeature) => string | undefined;
  /**
   * The place of a connection in the list of connections that end at its target, by its Archi ID,
   * as stored: needed for a connection whose target, or some of whose target's connections, are
   * not in the part. They take precedence; a connection without one gets its place from the part.
   */
  readonly targetPositions?: ReadonlyMap<string, number>;
  /**
   * The place of an object with an Archi ID in the list of its container, by its Archi ID, as
   * stored: a list keeps the gaps that deletes and moves leave, so a restored object puts what it
   * contains back at the stored places. An object without one gets its index in the list.
   */
  readonly positions?: ReadonlyMap<string, number>;
}

const iriKinds = new Map<string, RdfIriKind | undefined>();

/** The kind of IRI that every stored class of a type has, or none when they differ. */
function iriKindOf(type: string): RdfIriKind | undefined {
  if (!iriKinds.has(type)) {
    const kinds = new Set(
      Object.entries(RDF_CLASSES as Readonly<Record<string, RdfClassMapping>>)
        .filter(([name]) => name === type || isSubtypeOf(name, type))
        .map(([, mapping]) => mapping.iriKind),
    );
    const [kind] = kinds;
    iriKinds.set(type, kinds.size === 1 ? kind : undefined);
  }
  return iriKinds.get(type);
}

/**
 * The triples of a part of a model, as {@link modelToTriples} writes them: each object with
 * everything it contains, at its container and position. The edits of the app-api write the
 * objects they change with it (ADR-0014). An object without an Archi ID within an object, such as
 * a property, gets the IRI of its index in its list, which is also its position. A reference to an
 * object outside the part resolves through `resolve` or the kind of the referenced type. Throws
 * {@link ModelRdfError} as {@link modelToTriples} does.
 */
export function objectsToTriples(
  placed: readonly PlacedObject[],
  options: ObjectsToTriplesOptions,
): RdfTriple[] {
  const root = modelIriOf(options.baseIri, options.modelId);
  const triples: RdfTriple[] = [];
  const add = (subject: string, predicate: string, object: RdfObject) => {
    triples.push({ subject, predicate, object });
  };
  const objects = placed.map((item) => item.object);
  const iris = collectIris(root, objects);
  const { positions } = targetLists(objects);
  for (const [id, position] of options.targetPositions ?? []) {
    positions.set(id, position);
  }
  const outside = (id: string, feature: ModelFeature): string | undefined => {
    const resolved = options.resolve?.(id, feature);
    if (resolved !== undefined) {
      return resolved;
    }
    const kind = feature.kind === 'reference' ? iriKindOf(feature.type) : undefined;
    return kind === undefined || kind === 'model' ? undefined : resourceIri(root, kind, id);
  };
  const writer = createWriter(root, iris, positions, outside, add, options.positions);
  for (const item of placed) {
    const id = idOf(item.object);
    const subject = item.iri ?? (id === undefined ? undefined : iris.get(id));
    if (subject === undefined) {
      throw new Error(`A placed ${item.object.eClass} needs an IRI: it has no Archi ID`);
    }
    writer.write(
      item.object,
      subject,
      item.container === undefined ? undefined : { iri: item.container, position: item.position },
    );
  }
  return triples;
}
