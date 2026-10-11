/**
 * The editor of stored models (ADR-0014): every edit is one operation, applied as one transaction.
 *
 * An operation reads the object it changes with what it owns (its properties, features, and
 * metadata), checks the version that the client expected, changes the object, writes it with the
 * partial mapping of `model-rdf`, and replaces the last change of the model in the same
 * transaction. When another write touched the same resources in between, the model store builds
 * the change again from a new read (ADR-0014). The answer carries the new versions and the inverse
 * operation, which a client sends for an undo.
 *
 * Archi sources (Archi's own code, MIT): `RenameCommandHandler` (what can be renamed: no top-level
 * folder), `EObjectFeatureCommand` (an unchanged value is no change), the Main tab of the properties
 * (`AbstractECorePropertySection`: name and documentation), and `ArchimateModelSection` (purpose).
 */

import { RDF_CLASSES, RDF_TERMS, type ModelObject, type RdfClassMapping } from '@webarchi/core';
import {
  XSD_DATE_TIME,
  XSD_STRING,
  iri,
  isModelId,
  literal,
  modelIri,
  objectsToTriples,
  resourceIri,
  triplesToObjects,
  tripleChange,
  type RdfTriple,
  type StoredRdfTriple,
} from '@webarchi/model-rdf';

import type {
  HealthyDataClient,
  HealthyDataViolation,
  StoredTriple,
  TripleChange,
} from '../healthydata/client.ts';
import {
  ModelStoreError,
  toTripleInput,
  type ModelStore,
  type ModelStoreErrorCode,
} from './model-store.ts';
import type {
  Conflict,
  Operation,
  OperationRequest,
  OperationResult,
  Target,
} from './operations-contract.ts';
import type { LastChange } from './read-contract.ts';
import { belongsTo, objectVersion, storedRdf } from './versions.ts';

export type OperationErrorCode =
  /** No model with the ID is stored. */
  | 'ModelNotFound'
  /** The model has no object of the kind with the ID. */
  | 'ObjectNotFound'
  /** A top-level folder keeps its name (Archi: RenameCommandHandler). */
  | 'FixedFolder'
  /** The text holds characters that an .archimate file (XML 1.0) cannot hold. */
  | 'InvalidText'
  | ModelStoreErrorCode;

export class OperationError extends Error {
  override readonly name = 'OperationError';
  readonly code: OperationErrorCode;
  /** The objects that changed since the client read them (ConflictingChange). */
  readonly conflicts: readonly Conflict[];
  /** HealthyData's SHACL violations (ValidationFailed). */
  readonly violations: readonly HealthyDataViolation[];

  constructor(
    code: OperationErrorCode,
    message: string,
    details: {
      readonly conflicts?: readonly Conflict[];
      readonly violations?: readonly HealthyDataViolation[];
    } = {},
  ) {
    super(message);
    this.code = code;
    this.conflicts = details.conflicts ?? [];
    this.violations = details.violations ?? [];
  }
}

export interface ModelEditor {
  /** Applies one operation to a stored model, or only validates it with `dryRun`. */
  apply(modelId: string, request: OperationRequest): Promise<OperationResult>;
}

export interface ModelEditorOptions {
  readonly client: HealthyDataClient;
  readonly store: ModelStore;
  /** The base of instance IRIs (`SEMANTIC_BASE_IRI`). */
  readonly baseIri: string;
  /** The time of a change; the clock by default. */
  readonly now?: () => Date;
}

const CLASS_BY_IRI: ReadonlyMap<string, RdfClassMapping> = new Map(
  Object.values(RDF_CLASSES as Readonly<Record<string, RdfClassMapping>>).map((mapping) => [
    mapping.iri,
    mapping,
  ]),
);

/** The classes of the objects without an Archi ID: properties, features, bendpoints, metadata. */
const OWNED_CLASSES = Object.values(RDF_CLASSES as Readonly<Record<string, RdfClassMapping>>)
  .filter((mapping) => mapping.iriKind === undefined)
  .map((mapping) => mapping.iri);

const LAST_CHANGE = [
  RDF_TERMS.lastChangedBy,
  RDF_TERMS.lastChangedAt,
  RDF_TERMS.lastOperation,
] as const;

/** Whether a character may appear in XML 1.0, as an .archimate file must hold every text. */
function isXmlCharacter(codePoint: number): boolean {
  return (
    codePoint === 0x9 ||
    codePoint === 0xa ||
    codePoint === 0xd ||
    (codePoint >= 0x20 && codePoint <= 0xd7ff) ||
    (codePoint >= 0xe000 && codePoint <= 0xfffd) ||
    (codePoint >= 0x10000 && codePoint <= 0x10ffff)
  );
}

function assertXmlText(text: string, what: string): void {
  for (const character of text) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (!isXmlCharacter(codePoint)) {
      throw new OperationError(
        'InvalidText',
        `The ${what} holds the character U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}, which an .archimate file cannot hold`,
      );
    }
  }
}

function targetOf(operation: Operation): Target {
  return operation.type === 'setPurpose' ? { kind: 'model' } : operation.target;
}

function describe(target: Target): string {
  return target.kind === 'model' ? 'the model' : `${target.kind} ${target.id}`;
}

/** What an operation reads of its target. */
interface Snapshot {
  readonly subject: string;
  /** The triples of the mapping of the target and what it owns, with their IDs. */
  readonly stored: readonly StoredRdfTriple[];
  /** The raw triples of the target's own resource. */
  readonly own: readonly StoredTriple[];
  /** The raw triples of the model resource, for its last change. */
  readonly modelOwn: readonly StoredTriple[];
  readonly version: string;
}

/** What an operation changes, and what it answers. */
interface Built {
  /** The change to write; none when the operation changes nothing. */
  readonly change: TripleChange | undefined;
  readonly versions: OperationResult['versions'];
  readonly inverse: Operation;
}

export function createModelEditor(options: ModelEditorOptions): ModelEditor {
  const { client, store } = options;
  const now = options.now ?? (() => new Date());
  const actor = `${options.baseIri}actor/local`;

  function subjectOf(model: string, target: Target): string {
    return target.kind === 'model' ? model : resourceIri(model, target.kind, target.id);
  }

  function classesOf(triples: readonly StoredTriple[]): RdfClassMapping[] {
    return triples.flatMap((triple) => {
      const mapping =
        triple.predicate === RDF_TERMS.type ? CLASS_BY_IRI.get(triple.object) : undefined;
      return mapping === undefined ? [] : [mapping];
    });
  }

  async function read<T>(task: () => Promise<T>): Promise<T> {
    try {
      return await task();
    } catch (error: unknown) {
      throw new OperationError(
        'StorageUnavailable',
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  async function snapshot(model: string, modelId: string, target: Target): Promise<Snapshot> {
    const subject = subjectOf(model, target);
    const [own, owned, modelTriples] = await read(() =>
      Promise.all([
        client.triplesOfSubject(subject),
        client.subjectGraphsMatching([
          {
            predicate: RDF_TERMS.container,
            objects: [subject, `${subject}/metadata`].map((value) => ({
              termType: 'iri' as const,
              value,
            })),
          },
          {
            predicate: RDF_TERMS.type,
            objects: OWNED_CLASSES.map((value) => ({ termType: 'iri' as const, value })),
          },
        ]),
        target.kind === 'model' ? Promise.resolve(undefined) : client.triplesOfSubject(model),
      ]),
    );
    const modelOwn = modelTriples ?? own;
    if (!classesOf(modelOwn).some((mapping) => mapping.iriKind === 'model')) {
      throw new OperationError('ModelNotFound', `No model ${modelId} is stored`);
    }
    if (!classesOf(own).some((mapping) => mapping.iriKind === target.kind)) {
      throw new OperationError('ObjectNotFound', `The model has no ${describe(target)}`);
    }
    const stored = storedRdf([...own, ...owned.flatMap((graph) => graph.triples)]).filter(
      ({ triple }) => belongsTo(subject, triple.subject),
    );
    return {
      subject,
      stored,
      own,
      modelOwn,
      version: objectVersion(
        subject,
        stored.map(({ triple }) => triple),
      ),
    };
  }

  /** The new last change of the model, replacing the stored one. */
  function lastChange(
    model: string,
    modelOwn: readonly StoredTriple[],
    change: LastChange,
  ): { readonly deleteIds: string[]; readonly insert: RdfTriple[] } {
    return {
      deleteIds: modelOwn
        .filter((triple) => (LAST_CHANGE as readonly string[]).includes(triple.predicate))
        .map((triple) => triple.id),
      insert: [
        { subject: model, predicate: RDF_TERMS.lastChangedBy, object: iri(change.by) },
        {
          subject: model,
          predicate: RDF_TERMS.lastChangedAt,
          object: literal(change.at, XSD_DATE_TIME),
        },
        {
          subject: model,
          predicate: RDF_TERMS.lastOperation,
          object: literal(change.operation, XSD_STRING),
        },
      ],
    };
  }

  /** The object with a text feature changed, with the inverse that sets it back. */
  function changeText(
    object: ModelObject,
    operation: Operation,
  ): { readonly changed: ModelObject; readonly inverse: (version: string) => Operation } {
    const values = object as unknown as Readonly<Record<string, unknown>>;
    const old = (name: string) => {
      const value = values[name];
      return typeof value === 'string' ? value : '';
    };
    switch (operation.type) {
      case 'rename': {
        assertXmlText(operation.name, 'name');
        if (object.eClass === 'Folder' && values.type !== undefined && values.type !== 'user') {
          throw new OperationError(
            'FixedFolder',
            `The top-level folder ${describe(operation.target)} keeps its name`,
          );
        }
        const previous = old('name');
        return {
          changed: { ...object, name: operation.name } as ModelObject,
          inverse: (version) => ({
            type: 'rename',
            target: operation.target,
            name: previous,
            expected: version,
          }),
        };
      }
      case 'setDocumentation': {
        assertXmlText(operation.documentation, 'documentation');
        const previous = old('documentation');
        return {
          changed: { ...object, documentation: operation.documentation } as ModelObject,
          inverse: (version) => ({
            type: 'setDocumentation',
            target: operation.target,
            documentation: previous,
            expected: version,
          }),
        };
      }
      case 'setPurpose': {
        assertXmlText(operation.purpose, 'purpose');
        const previous = old('purpose');
        return {
          changed: { ...object, purpose: operation.purpose } as ModelObject,
          inverse: (version) => ({ type: 'setPurpose', purpose: previous, expected: version }),
        };
      }
    }
  }

  async function build(
    model: string,
    modelId: string,
    operation: Operation,
    at: string,
  ): Promise<Built> {
    const target = targetOf(operation);
    const read = await snapshot(model, modelId, target);
    if (read.version !== operation.expected) {
      throw new OperationError(
        'ConflictingChange',
        `${describe(target)} has changed since it was read`,
        { conflicts: [{ target, expected: operation.expected, version: read.version }] },
      );
    }
    const object = triplesToObjects(
      read.stored.map(({ triple }) => triple),
      model,
      [read.subject],
    ).get(read.subject);
    if (object === undefined) {
      throw new OperationError('ObjectNotFound', `The model has no ${describe(target)}`);
    }
    const { changed, inverse } = changeText(object, operation);
    const value = (predicate: string) =>
      read.own.find((triple) => triple.predicate === predicate)?.object;
    const container = value(RDF_TERMS.container);
    const position = value(RDF_TERMS.position);
    const next = objectsToTriples(
      [
        {
          object: changed,
          ...(container === undefined ? {} : { container }),
          ...(position === undefined ? {} : { position: Number(position) }),
        },
      ],
      { baseIri: options.baseIri, modelId },
    );
    const version = objectVersion(read.subject, next);
    const set = tripleChange(read.stored, next);
    const versions = [{ target, version }];
    if (set.deleteIds.length === 0 && set.insert.length === 0) {
      return { change: undefined, versions, inverse: inverse(version) };
    }
    const last = lastChange(model, read.modelOwn, { by: actor, at, operation: operation.type });
    return {
      change: {
        deleteTripleIds: [...set.deleteIds, ...last.deleteIds],
        insert: [...set.insert, ...last.insert].map(toTripleInput),
      },
      versions,
      inverse: inverse(version),
    };
  }

  function storeFailure(error: unknown): unknown {
    return error instanceof ModelStoreError
      ? new OperationError(error.code, error.message, { violations: error.violations })
      : error;
  }

  return {
    async apply(modelId, request) {
      if (!isModelId(modelId)) {
        throw new OperationError('ModelNotFound', `No model ${modelId} is stored`);
      }
      const model = modelIri(options.baseIri, modelId);
      const { operation } = request;
      const at = now().toISOString();
      const first = await build(model, modelId, operation, at);
      if (request.dryRun === true) {
        const check =
          first.change === undefined
            ? { valid: true, violations: [] }
            : await store.check(first.change).catch((error: unknown) => {
                throw storeFailure(error);
              });
        return {
          dryRun: true,
          changed: first.change !== undefined,
          valid: check.valid,
          violations: [...check.violations],
          versions: first.versions,
          inverse: first.inverse,
        };
      }
      if (first.change === undefined) {
        return {
          dryRun: false,
          changed: false,
          valid: true,
          violations: [],
          versions: first.versions,
          inverse: first.inverse,
        };
      }
      let latest = first;
      try {
        await store.change(async (attempt) => {
          if (attempt > 1) {
            latest = await build(model, modelId, operation, at);
          }
          return latest.change;
        });
      } catch (error: unknown) {
        throw storeFailure(error);
      }
      return {
        dryRun: false,
        changed: latest.change !== undefined,
        valid: true,
        violations: [],
        versions: latest.versions,
        inverse: latest.inverse,
        ...(latest.change === undefined
          ? {}
          : { lastChange: { by: actor, at, operation: operation.type } }),
      };
    },
  };
}
