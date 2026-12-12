// Reads a model back from the triples that OneDB stores (ADR-0007), driven by the generated
// mapping table of @webarchi/core: every resource becomes an object of its class with Archi's
// defaults, lists follow `mdl:position`, and `targetConnections` is rebuilt from the connection
// targets and `mdl:targetPosition`. Predicates outside the mapping, such as the provenance of the
// model, are left alone.

import {
  ARCHI_MODEL_VERSION,
  RDF_CLASSES,
  RDF_FEATURES,
  RDF_TERMS,
  createObject,
  isSubtypeOf,
  type ArchimateModel,
  type ModelClassName,
  type ModelFeature,
  type ModelObject,
} from '@webarchi/core';

import { ModelRdfError } from './errors.ts';
import { fromHex } from './hex.ts';
import { svgBytes } from './images.ts';
import { archiIdOf } from './iris.ts';
import { featurePlan } from './plan.ts';
import {
  XSD_BOOLEAN,
  XSD_HEX_BINARY,
  XSD_INT,
  XSD_STRING,
  type RdfObject,
  type RdfTriple,
} from './triples.ts';

export interface StoredModel {
  readonly model: ArchimateModel;
  /** The images of the model, by their path in the archive, sorted by path. */
  readonly images: ReadonlyMap<string, Uint8Array>;
}

type Predicates = Map<string, RdfObject[]>;
type MutableObject = Record<string, unknown>;

const INT = /^[+-]?\d+$/;
const INT_MIN = -2_147_483_648;
const INT_MAX = 2_147_483_647;

/** The predicate of the Archi ID, through which references are resolved. */
const ARCHI_ID = (() => {
  const mapping = RDF_FEATURES['Identifier.id'];
  if (mapping?.kind !== 'literal') {
    throw new Error('The RDF mapping stores no Archi ID');
  }
  return mapping.predicate;
})();

const CLASS_BY_IRI: ReadonlyMap<string, ModelClassName> = new Map(
  Object.entries(RDF_CLASSES).map(([name, { iri }]) => [iri, name as ModelClassName]),
);

/**
 * A key of an object of a triple: two objects are the same statement's when their keys are equal,
 * an IRI by its value and a literal by its datatype and its value.
 */
function objectKey(object: RdfObject): string {
  return object.termType === 'iri'
    ? `<${object.value}>`
    : `${JSON.stringify(object.datatype)}${object.value}`;
}

function describe(object: RdfObject): string {
  return object.termType === 'iri' ? `<${object.value}>` : JSON.stringify(object.value);
}

/** The value of a literal of the given datatype, or `undefined` when it is not one. */
function literalValue(object: RdfObject, datatype: string): string | number | boolean | undefined {
  if (object.termType !== 'literal' || object.datatype !== datatype) {
    return undefined;
  }
  switch (datatype) {
    case XSD_STRING:
      return object.value;
    case XSD_INT: {
      const value = INT.test(object.value) ? Number(object.value) : Number.NaN;
      return value >= INT_MIN && value <= INT_MAX ? value : undefined;
    }
    case XSD_BOOLEAN:
      return object.value === 'true' || object.value === '1'
        ? true
        : object.value === 'false' || object.value === '0'
          ? false
          : undefined;
    case XSD_HEX_BINARY:
      return fromHex(object.value) === undefined ? undefined : object.value;
    default:
      return undefined;
  }
}

class Reader {
  readonly #root: string;
  /**
   * Whether the triples hold only part of the model (ADR-0011): a reference to a resource outside
   * them resolves to the Archi ID in its IRI, and connections are linked within the part.
   */
  readonly #partial: boolean;
  readonly #subjects = new Map<string, Predicates>();
  /** The resources in each container, by the container's IRI. */
  readonly #contents = new Map<string, string[]>();
  readonly #objects = new Map<string, MutableObject>();
  readonly #classes = new Map<string, ModelClassName>();
  readonly #connections: { target: string; position: number; id: string; subject: string }[] = [];
  /** The keys ({@link objectKey}) of the values of a predicate that has more than one. */
  readonly #valueKeys = new Map<RdfObject[], Set<string>>();

  constructor(triples: Iterable<RdfTriple>, root: string, partial = false) {
    this.#root = root;
    this.#partial = partial;
    for (const { subject, predicate, object } of triples) {
      let predicates = this.#subjects.get(subject);
      if (predicates === undefined) {
        predicates = new Map();
        this.#subjects.set(subject, predicates);
      }
      const objects = predicates.get(predicate);
      if (objects === undefined) {
        predicates.set(predicate, [object]);
      } else {
        // The same triple twice is one statement. A predicate with more than one value keeps the
        // keys of its values in a set beside them, so that this costs no walk of the values
        // (issue #450).
        let keys = this.#valueKeys.get(objects);
        if (keys === undefined) {
          keys = new Set(objects.map(objectKey));
          this.#valueKeys.set(objects, keys);
        }
        const key = objectKey(object);
        if (keys.has(key)) {
          continue;
        }
        keys.add(key);
        objects.push(object);
      }
      if (predicate === RDF_TERMS.container && object.termType === 'iri') {
        const contents = this.#contents.get(object.value);
        if (contents === undefined) {
          this.#contents.set(object.value, [subject]);
        } else {
          contents.push(subject);
        }
      }
    }
  }

  #values(subject: string, predicate: string): readonly RdfObject[] {
    return this.#subjects.get(subject)?.get(predicate) ?? [];
  }

  /** The single value of a predicate, or `undefined`; more than one fails. */
  #single(subject: string, predicate: string): RdfObject | undefined {
    const values = this.#values(subject, predicate);
    if (values.length > 1) {
      throw new ModelRdfError(
        'TooManyValues',
        `<${subject}> has ${String(values.length)} values for <${predicate}>`,
        subject,
      );
    }
    return values[0];
  }

  #classOf(subject: string): ModelClassName {
    const cached = this.#classes.get(subject);
    if (cached !== undefined) {
      return cached;
    }
    const classes = this.#values(subject, RDF_TERMS.type).flatMap((type) =>
      type.termType === 'iri' ? (CLASS_BY_IRI.get(type.value) ?? []) : [],
    );
    const [className] = classes;
    if (className === undefined || classes.length > 1) {
      throw new ModelRdfError(
        'UnknownClass',
        `<${subject}> has ${classes.length === 0 ? 'no known class' : `the classes ${classes.join(', ')}`}`,
        subject,
      );
    }
    this.#classes.set(subject, className);
    return className;
  }

  #literal(
    subject: string,
    predicate: string,
    datatype: string,
  ): string | number | boolean | undefined {
    const object = this.#single(subject, predicate);
    if (object === undefined) {
      return undefined;
    }
    const value = literalValue(object, datatype);
    if (value === undefined) {
      throw new ModelRdfError(
        'InvalidValue',
        `<${subject}> has ${describe(object)} for <${predicate}>, which is no ${datatype}`,
        subject,
      );
    }
    return value;
  }

  /** The Archi ID of a referenced resource of the model. */
  #referencedId(subject: string, object: RdfObject, predicate: string): string {
    if (this.#partial && object.termType === 'iri' && !this.#subjects.has(object.value)) {
      const fromIri = archiIdOf(this.#root, object.value);
      if (fromIri !== undefined) {
        return fromIri;
      }
    }
    const id =
      object.termType === 'iri' && this.#belongsToModel(object.value)
        ? this.#single(object.value, ARCHI_ID)
        : undefined;
    if (id?.termType !== 'literal') {
      throw new ModelRdfError(
        'UnresolvedReference',
        `<${subject}> refers with <${predicate}> to ${describe(object)}, which is no object of the model`,
        subject,
      );
    }
    return id.value;
  }

  #belongsToModel(subject: string): boolean {
    if (subject === this.#root) {
      return true;
    }
    const model = this.#single(subject, RDF_TERMS.model);
    return model?.termType === 'iri' && model.value === this.#root;
  }

  #position(subject: string, predicate: string): number {
    const position = this.#literal(subject, predicate, XSD_INT);
    if (typeof position !== 'number' || position < 0) {
      throw new ModelRdfError(
        'MissingValue',
        `<${subject}> has no position from 0 (<${predicate}>)`,
        subject,
      );
    }
    return position;
  }

  /** The contents of a container that belong to a containment feature, in the order of the list. */
  #contained(
    subject: string,
    feature: ModelFeature & { readonly kind: 'reference' },
    used: Set<string>,
  ) {
    const types = feature.allowedTypes ?? [feature.type];
    const members = (this.#contents.get(subject) ?? []).filter((member) => {
      const className = this.#classOf(member);
      return types.some((type) => isSubtypeOf(className, type));
    });
    for (const member of members) {
      used.add(member);
    }
    if (!feature.many) {
      if (members.length > 1) {
        throw new ModelRdfError(
          'TooManyValues',
          `<${subject}> contains ${String(members.length)} resources for ${feature.name}`,
          subject,
        );
      }
      return members;
    }
    const positioned = members.map((member) => ({
      member,
      position: this.#position(member, RDF_TERMS.position),
    }));
    positioned.sort((a, b) => a.position - b.position);
    for (let index = 1; index < positioned.length; index++) {
      if (positioned[index]?.position === positioned[index - 1]?.position) {
        throw new ModelRdfError(
          'DuplicatePosition',
          `<${subject}> has two resources at position ${String(positioned[index]?.position)} of ${feature.name}`,
          subject,
        );
      }
    }
    return positioned.map(({ member }) => member);
  }

  /**
   * Builds the object of a resource and everything it contains; without contents, the lists of
   * contained objects keep their defaults and the contents need not be in the triples.
   */
  build(subject: string, withContents = true): MutableObject {
    const className = this.#classOf(subject);
    const values: MutableObject = {};
    const used = new Set<string>();
    for (const { feature, mapping, valuesByIri } of featurePlan(className)) {
      switch (mapping.kind) {
        case 'literal': {
          const value = this.#literal(subject, mapping.predicate, mapping.datatype);
          if (value !== undefined) {
            values[feature.name] = value;
          }
          break;
        }
        case 'value': {
          const object = this.#single(subject, mapping.predicate);
          if (object === undefined) {
            break;
          }
          const stored = object.termType === 'iri' ? valuesByIri?.get(object.value) : undefined;
          if (stored === undefined) {
            throw new ModelRdfError(
              'UnknownValue',
              `<${subject}> has ${describe(object)} for <${mapping.predicate}>, which is not one of its values`,
              subject,
            );
          }
          values[feature.name] = feature.type === 'EInt' ? Number(stored) : stored;
          break;
        }
        case 'reference': {
          const ids = this.#values(subject, mapping.predicate).map((object) =>
            this.#referencedId(subject, object, mapping.predicate),
          );
          if (feature.many) {
            values[feature.name] = ids;
          } else if (ids.length > 1) {
            throw new ModelRdfError(
              'TooManyValues',
              `<${subject}> has ${String(ids.length)} values for <${mapping.predicate}>`,
              subject,
            );
          } else if (ids[0] !== undefined) {
            values[feature.name] = ids[0];
          }
          break;
        }
        case 'contained': {
          if (!withContents) {
            break;
          }
          if (feature.kind !== 'reference') {
            throw new Error(`${feature.owner}.${feature.name} is not a reference`);
          }
          const children = this.#contained(subject, feature, used).map((child) =>
            this.build(child),
          );
          values[feature.name] = feature.many ? children : children[0];
          break;
        }
        case 'inline':
          // Every diagram object has bounds: Archi's editor relies on them (ADR-0007).
          values[feature.name] = this.#inline(subject, feature.type);
          break;
        case 'derived':
        case 'omitted':
          break;
      }
    }

    const id = values.id;
    if (isSubtypeOf(className, 'Identifier') && typeof id !== 'string') {
      throw new ModelRdfError('MissingValue', `<${subject}> has no Archi ID`, subject);
    }
    for (const member of withContents ? (this.#contents.get(subject) ?? []) : []) {
      if (!used.has(member)) {
        throw new ModelRdfError(
          'UnexpectedResource',
          `<${member}> is in <${subject}>, but in none of its lists`,
          member,
        );
      }
    }
    if (isSubtypeOf(className, 'DiagramModelConnection')) {
      if (typeof values.target !== 'string') {
        throw new ModelRdfError(
          'MissingValue',
          `<${subject}> is a connection without a target`,
          subject,
        );
      }
      this.#connections.push({
        target: values.target,
        position: this.#position(subject, RDF_TERMS.targetPosition),
        id: String(id),
        subject,
      });
    }
    const object = createObject(className, values as never) as unknown as MutableObject;
    this.#objects.set(subject, object);
    return object;
  }

  #inline(subject: string, className: string): MutableObject {
    const values: MutableObject = {};
    for (const { feature, mapping } of featurePlan(className)) {
      if (mapping.kind !== 'literal') {
        throw new Error(`${feature.owner}.${feature.name} cannot be inlined`);
      }
      const value = this.#literal(subject, mapping.predicate, mapping.datatype);
      if (value !== undefined) {
        values[feature.name] = value;
      }
    }
    return createObject(className as ModelClassName, values as never) as unknown as MutableObject;
  }

  /** Rebuilds the lists of connections that end at each object. */
  linkTargetConnections() {
    const byTarget = new Map<string, { position: number; id: string; subject: string }[]>();
    for (const connection of this.#connections) {
      const list = byTarget.get(connection.target) ?? [];
      list.push(connection);
      byTarget.set(connection.target, list);
    }
    const objectsById = new Map<string, MutableObject>();
    for (const object of this.#objects.values()) {
      if (typeof object.id === 'string') {
        objectsById.set(object.id, object);
      }
    }
    for (const [targetId, connections] of byTarget) {
      const target = objectsById.get(targetId);
      if (target === undefined && this.#partial) {
        // The target lies outside the part that was read.
        continue;
      }
      if (target === undefined) {
        throw new ModelRdfError(
          'UnresolvedReference',
          `A connection ends at ${targetId}, which is no object of the model`,
          targetId,
        );
      }
      connections.sort((a, b) => a.position - b.position);
      connections.forEach((connection, index) => {
        if (index > 0 && connections[index - 1]?.position === connection.position) {
          throw new ModelRdfError(
            'DuplicatePosition',
            `Two connections have position ${String(connection.position)} at ${targetId}`,
            connection.subject,
          );
        }
      });
      target.targetConnections = connections.map((connection) => connection.id);
    }
  }

  /** The resources of the model that the model does not reach, other than images. */
  unreached(): string[] {
    const result: string[] = [];
    for (const subject of this.#subjects.keys()) {
      if (
        subject !== this.#root &&
        !this.#objects.has(subject) &&
        this.#belongsToModel(subject) &&
        !this.#isImage(subject)
      ) {
        result.push(subject);
      }
    }
    return result;
  }

  #isImage(subject: string): boolean {
    return this.#values(subject, RDF_TERMS.type).some(
      (type) => type.termType === 'iri' && type.value === RDF_TERMS.imageClass,
    );
  }

  images(): Map<string, Uint8Array> {
    const images: [string, Uint8Array][] = [];
    for (const subject of this.#subjects.keys()) {
      if (!this.#isImage(subject) || !this.#belongsToModel(subject)) {
        continue;
      }
      const path = this.#literal(subject, RDF_TERMS.imagePath, XSD_STRING);
      const data = this.#literal(subject, RDF_TERMS.imageData, XSD_HEX_BINARY);
      const source = this.#literal(subject, RDF_TERMS.imageSvg, XSD_STRING);
      if (data !== undefined && source !== undefined) {
        throw new ModelRdfError(
          'TooManyValues',
          `<${subject}> is an image with both bytes and an SVG source`,
          subject,
        );
      }
      const bytes =
        typeof data === 'string'
          ? fromHex(data)
          : typeof source === 'string'
            ? svgBytes(source)
            : undefined;
      if (typeof path !== 'string' || bytes === undefined) {
        throw new ModelRdfError(
          'MissingValue',
          `<${subject}> is an image without its path, bytes, or SVG source`,
          subject,
        );
      }
      images.push([path, bytes]);
    }
    images.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return new Map(images);
  }

  has(subject: string): boolean {
    return this.#subjects.has(subject);
  }
}

/**
 * Reads the model with the given IRI from triples: the triples of the model resource and of all
 * resources with `mdl:model` set to it. Other triples are ignored. Throws {@link ModelRdfError}
 * when the triples do not form a model: a resource without a known class or without its Archi ID
 * or position, too many values, a reference to a resource outside the model, or a resource that
 * the model does not reach.
 */
export function triplesToModel(triples: Iterable<RdfTriple>, modelIri: string): StoredModel {
  const reader = new Reader(triples, modelIri);
  if (!reader.has(modelIri)) {
    throw new ModelRdfError('ModelNotFound', `The triples hold no model <${modelIri}>`, modelIri);
  }
  const model = reader.build(modelIri);
  reader.linkTargetConnections();
  const [unreached] = reader.unreached();
  if (unreached !== undefined) {
    throw new ModelRdfError(
      'UnexpectedResource',
      `<${unreached}> belongs to the model, but the model does not contain it`,
      unreached,
    );
  }
  return {
    model: { ...(model as unknown as ArchimateModel), version: ARCHI_MODEL_VERSION },
    images: reader.images(),
  };
}

/**
 * Reads the objects of the given resources, with everything they contain, from the triples of a
 * part of a stored model, as the read models of the app-api read it (ADR-0011): a folder with its
 * contents, a concept with its properties, or a view with its diagram components. The objects
 * get Archi's defaults as {@link triplesToModel} gives them.
 *
 * A reference to a resource outside the triples resolves to the Archi ID in its IRI, so a view
 * reads without the concepts it shows. The connections that end at an object of the part are
 * linked as its `targetConnections`. Throws {@link ModelRdfError} as {@link triplesToModel} does,
 * and with `ResourceNotFound` for a requested resource without triples.
 *
 * With `withContents: false`, only the resources themselves are read: their lists of contained
 * objects (properties, folder contents, diagram children) keep their defaults, so the triples of
 * the contents are not needed. The model tree reads the nodes of a folder that way.
 */
export function triplesToObjects(
  triples: Iterable<RdfTriple>,
  modelIri: string,
  subjects: readonly string[],
  options: { readonly withContents?: boolean } = {},
): Map<string, ModelObject> {
  const reader = new Reader(triples, modelIri, true);
  const objects = new Map<string, ModelObject>();
  for (const subject of subjects) {
    if (!reader.has(subject)) {
      throw new ModelRdfError(
        'ResourceNotFound',
        `The triples hold no resource <${subject}>`,
        subject,
      );
    }
    objects.set(
      subject,
      reader.build(subject, options.withContents ?? true) as unknown as ModelObject,
    );
  }
  reader.linkTargetConnections();
  return objects;
}
