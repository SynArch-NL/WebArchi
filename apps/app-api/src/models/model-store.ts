/**
 * The storage of models in OneDB (ADR-0007): one model is written in one all-or-nothing batch and
 * read back as the triples of the model resource and of every resource with `mdl:model` set to
 * it. An edit changes triples in one transaction, after a dry run (ADR-0014). The triples come
 * from and go to `@webarchi/model-rdf`; HealthyData stays behind the generic client.
 */

import { RDF_TERMS } from '@webarchi/core';
import { storedObject, type RdfObject, type RdfTriple } from '@webarchi/model-rdf';

import {
  FORBIDDEN,
  HealthyDataError,
  UNAUTHORIZED,
  type HealthyDataClient,
  type HealthyDataViolation,
  type StoredTriple,
  type TermInput,
  type TripleChange,
  type TripleInput,
} from '../healthydata/client.ts';

export type ModelStoreErrorCode =
  /** The model alone has more triples than the capacity budget of a dataset (ADR-0010). */
  | 'ModelAboveCapacity'
  /** The write is larger than the request body limit of HealthyData. */
  | 'RequestTooLarge'
  /** The dataset would exceed its triple limit with the model. */
  | 'DatasetFull'
  /** HealthyData's SHACL validation refused the model. */
  | 'ValidationFailed'
  /**
   * HealthyData refused the request itself (HTTP 400 without SHACL violations): the app-api sent
   * something that HealthyData does not take, a defect that a retry does not cure.
   */
  | 'StorageRejected'
  /** The SHACL validation did not finish within HealthyData's time limit. */
  | 'ValidationTimeout'
  /**
   * The subject graphs that a change touches changed between its dry run and its commit, or a
   * triple to delete is gone, also after the change was built again from a new read.
   */
  | 'ConflictingChange'
  /**
   * HealthyData refused the write: the client certificate is missing or not accepted (401), or
   * the client lacks a scope (403, naming the scope) (ADR-0014, ADR-0015).
   */
  | 'WritesDisabled'
  /** HealthyData could not be reached, or failed otherwise. */
  | 'StorageUnavailable';

export class ModelStoreError extends Error {
  override readonly name = 'ModelStoreError';
  readonly code: ModelStoreErrorCode;
  readonly violations: readonly HealthyDataViolation[];

  constructor(
    code: ModelStoreErrorCode,
    message: string,
    violations: readonly HealthyDataViolation[] = [],
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.code = code;
    this.violations = violations;
  }
}

export interface ModelStoreOptions {
  /** Time allowed for writing a model, including the SHACL validation of the whole dataset. */
  readonly writeTimeoutMs: number;
  /** The request body limit of HealthyData (`HTTP_BODY_LIMIT_BYTES`). */
  readonly maxBodyBytes: number;
  /**
   * The capacity budget of a dataset in triples, semantic assets included (ADR-0010). A model on
   * its own must fit within it, or within HealthyData's own triple limit when that is lower. What
   * the dataset already holds is not counted: HealthyData does not report it, and refuses a write
   * that brings the dataset above its own limit.
   */
  readonly tripleBudget: number;
}

/**
 * How often a change is built and tried, when another write touched its subject graphs between
 * its read and its commit (ADR-0014).
 */
export const CHANGE_ATTEMPTS = 3;

/** What a change wrote. */
export interface ChangeResult {
  readonly deletedCount: number;
  readonly insertedCount: number;
}

/** What a dry run of a change found. */
export interface ChangeCheck {
  readonly valid: boolean;
  readonly violations: readonly HealthyDataViolation[];
}

export interface ModelStore {
  /**
   * Writes the triples of one model all or nothing. Throws {@link ModelStoreError} with a reason
   * code when the model does not fit or HealthyData refuses it.
   */
  write(triples: readonly RdfTriple[]): Promise<void>;
  /**
   * The triples of a model: those of the model resource and of every resource with `mdl:model`
   * set to it, for the predicates of the mapping and the `extra` predicates. Empty when no such
   * model is stored.
   */
  read(
    modelIri: string,
    extra?: (predicate: string, raw: string) => RdfObject | undefined,
  ): Promise<RdfTriple[]>;
  /**
   * Writes a change in one transaction: a dry run, then the commit with its hash. When another
   * write touched the same subject graphs in between, the change is built again from a new read
   * and tried again, up to {@link CHANGE_ATTEMPTS} times; `build` gets the number of the attempt,
   * and answers `undefined` when there is nothing to write (any more), which writes nothing.
   * Throws {@link ModelStoreError}: `ValidationFailed` with the violations when the dataset after
   * the change would not conform to the shapes, `ConflictingChange` when every attempt collided.
   */
  change(build: (attempt: number) => Promise<TripleChange | undefined>): Promise<ChangeResult>;
  /** Validates a change without writing it (a dry run). */
  check(change: TripleChange): Promise<ChangeCheck>;
  /**
   * The most triples of a model that `write` takes: the capacity budget, or HealthyData's own
   * limit when that is lower. The reading of an uploaded file refuses a model above it before the
   * model reaches the thread of the requests, and sizes its limits by it (issue #358). Throws
   * {@link ModelStoreError} as `write` does when HealthyData does not answer.
   */
  capacity(): Promise<number>;
}

const XSD = 'http://www.w3.org/2001/XMLSchema#';

/** HealthyData's input form of an RDF object: XML Schema datatypes as `xsd:` tokens. */
function toTermInput(object: RdfObject): TermInput {
  if (object.termType === 'iri') {
    return object;
  }
  // eslint-disable-next-line no-restricted-syntax -- a datatype: a term of a vocabulary.
  const local = object.datatype.startsWith(XSD) ? object.datatype.slice(XSD.length) : undefined;
  const datatype = local === undefined ? `<${object.datatype}>` : `xsd:${local}`;
  return { termType: 'literal', value: object.value, datatype };
}

export function toTripleInput(triple: RdfTriple): TripleInput {
  return {
    subject: { termType: 'iri', value: triple.subject },
    predicate: { termType: 'iri', value: triple.predicate },
    object: toTermInput(triple.object),
  };
}

/** What the client reads for a refusal of HealthyData that it can act on (#308, ADR-0015). */
export const STORE_REFUSAL_MESSAGES = {
  RequestTooLarge: 'The change is larger than the storage takes in one request',
  ConflictingChange: 'Another change of the same objects came in between; try again',
  ValidationFailed: 'The change does not conform to the shapes',
  DatasetFull:
    'The dataset has no room for the change: validating it would take more than the storage allows',
  ValidationTimeout:
    'The storage did not finish validating the dataset with the change in time; try again later',
} as const;

/**
 * The store's error for a failure of HealthyData. A refusal of the app-api's access (401 for the
 * client certificate, 403 for a scope) stops a write as `WritesDisabled`; on a read it is
 * `StorageUnavailable`, which says that the reads fail, not the writes.
 *
 * HealthyData's own text reaches no client (#308, ADR-0015). A refusal that the client can act on
 * has the store's message ({@link STORE_REFUSAL_MESSAGES}) and HealthyData's error as its cause,
 * for the log; the violations of a refused validation are the contract and stay. The message of
 * a failure of the storage itself (`StorageUnavailable`, `WritesDisabled`, `StorageRejected`) is
 * internal: HealthyData's text, as the client's scope or certificate problem, or the network
 * error. The routes log it and answer a fixed message in its place (`sendDomainError`).
 */
function storeError(error: unknown, access: 'read' | 'write'): ModelStoreError {
  if (!(error instanceof HealthyDataError)) {
    return new ModelStoreError(
      'StorageUnavailable',
      error instanceof Error ? error.message : String(error),
    );
  }
  const refusal = (code: keyof typeof STORE_REFUSAL_MESSAGES): ModelStoreError =>
    new ModelStoreError(
      code,
      STORE_REFUSAL_MESSAGES[code],
      code === 'ValidationFailed' ? error.violations : [],
      { cause: error },
    );
  if (error.status === 413) {
    return refusal('RequestTooLarge');
  }
  if (error.status === 409) {
    return refusal('ConflictingChange');
  }
  if (error.status === UNAUTHORIZED || error.status === FORBIDDEN) {
    return new ModelStoreError(
      access === 'write' ? 'WritesDisabled' : 'StorageUnavailable',
      error.message,
    );
  }
  if (error.status === 400) {
    return error.violations.length > 0
      ? refusal('ValidationFailed')
      : new ModelStoreError('StorageRejected', error.message);
  }
  if (error.code === 'ValidationResourceLimit') {
    return refusal('DatasetFull');
  }
  if (error.code === 'ValidationTimeout') {
    return refusal('ValidationTimeout');
  }
  return new ModelStoreError('StorageUnavailable', error.message);
}

/** Whether two reads of a subject hold the same triples, by their IDs. */
function sameTriples(a: readonly StoredTriple[], b: readonly StoredTriple[]): boolean {
  const ids = new Set(a.map((triple) => triple.id));
  return a.length === b.length && b.every((triple) => ids.has(triple.id));
}

export function createModelStore(
  client: HealthyDataClient,
  options: ModelStoreOptions,
): ModelStore {
  async function capacity(): Promise<number> {
    try {
      return Math.min(options.tripleBudget, (await client.capabilities()).maxDataTriples);
    } catch (error: unknown) {
      throw storeError(error, 'write');
    }
  }

  return {
    capacity,

    async write(triples) {
      const most = await capacity();
      if (triples.length > most) {
        throw new ModelStoreError(
          'ModelAboveCapacity',
          `The model has ${String(triples.length)} triples; a dataset holds at most ${String(most)} in all`,
        );
      }
      try {
        await client.insertAll(triples.map(toTripleInput), {
          timeoutMs: options.writeTimeoutMs,
          maxBodyBytes: options.maxBodyBytes,
        });
      } catch (error: unknown) {
        throw storeError(error, 'write');
      }
    },

    async read(modelIri, extra) {
      let stored: StoredTriple[];
      try {
        // The model's own triples before and after its pages, as the read models check a read
        // (ADR-0011, ADR-0014): when a write came in between, the read is repeated once.
        let before = await client.triplesOfSubject(modelIri);
        for (let attempt = 1; ; attempt++) {
          const graphs = await client.subjectGraphsWith(RDF_TERMS.model, modelIri);
          const own = await client.triplesOfSubject(modelIri);
          stored = [...own];
          for (const graph of graphs) {
            for (const triple of graph.triples) {
              stored.push(triple);
            }
          }
          if (sameTriples(before, own) || attempt === 2) {
            break;
          }
          before = own;
        }
      } catch (error: unknown) {
        throw storeError(error, 'read');
      }
      const triples: RdfTriple[] = [];
      for (const { subject, predicate, object } of stored) {
        const term = storedObject(predicate, object) ?? extra?.(predicate, object);
        if (term !== undefined) {
          triples.push({ subject, predicate, object: term });
        }
      }
      return triples;
    },

    async change(build) {
      for (let attempt = 1; ; attempt++) {
        const change = await build(attempt);
        if (change === undefined) {
          return { deletedCount: 0, insertedCount: 0 };
        }
        try {
          const dryRun = await client.dryRun(change);
          if (!dryRun.valid) {
            throw new ModelStoreError(
              'ValidationFailed',
              STORE_REFUSAL_MESSAGES.ValidationFailed,
              dryRun.violations,
            );
          }
          return await client.commit(change, dryRun.stateHash);
        } catch (error: unknown) {
          const failure = error instanceof ModelStoreError ? error : storeError(error, 'write');
          if (failure.code !== 'ConflictingChange' || attempt >= CHANGE_ATTEMPTS) {
            throw failure;
          }
        }
      }
    },

    async check(change) {
      try {
        const { valid, violations } = await client.dryRun(change);
        return { valid, violations };
      } catch (error: unknown) {
        throw storeError(error, 'write');
      }
    },
  };
}
