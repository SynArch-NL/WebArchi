// The HealthyData routes that the installation uses, over the typed HealthyData API of
// `@webarchi/healthydata-client` (HealthyData README and docs/api/api-layer.md).

import type { Quad, Term } from '@rdfjs/types';
import {
  HealthyDataError,
  MAX_PAGE_SIZE,
  allPages,
  createHealthyDataApi,
  send,
  toViolations,
  type ClientCertificate,
  type ClientCertificateFiles,
  type HealthyDataApi,
  type SubjectGraphResponse,
  type TransactionResult,
  type ShapeValidationResponseDto,
  type TripleResponse,
  validationControllerCapabilities,
  triplesControllerFindSubjectGraphs,
  triplesControllerFindTriples,
  triplesControllerCreateTripleBatch,
  tripleTransactionControllerExecute,
  validationControllerAudit,
} from '@webarchi/healthydata-client';

import { datatypeToken } from './triples.ts';

export { HealthyDataError } from '@webarchi/healthydata-client';

const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';

/** A term in HealthyData's structured RDF input form. */
export type TermInput =
  | { readonly termType: 'iri'; readonly value: string }
  | { readonly termType: 'literal'; readonly value: string; readonly datatype: string };

export interface TripleInput {
  readonly subject: TermInput;
  readonly predicate: TermInput;
  readonly object: TermInput;
}

/** A stored triple with its ID and the canonical key of `triples.ts`. */
export interface StoredTriple {
  readonly tripleId: string;
  readonly subject: string;
  /** The object IRI, if the object is an IRI. */
  readonly objectIri: string | undefined;
  readonly key: string;
}

export interface Capabilities {
  readonly profile: string;
  readonly engine: string;
  readonly engineVersion: string;
  readonly limits: { readonly maxDataTriples: number; readonly mutationTimeoutMs: number };
}

/** A stored value of a triple, as HealthyData returns it. */
type StoredValue = TripleResponse['subject'];

function toTermInput(term: Term): TermInput {
  if (term.termType === 'NamedNode') {
    return { termType: 'iri', value: term.value };
  }
  if (term.termType === 'Literal') {
    return { termType: 'literal', value: term.value, datatype: datatypeToken(term.datatype.value) };
  }
  throw new Error(`Unsupported RDF term type ${term.termType} for OneDB`);
}

export function toTripleInput(quad: Quad): TripleInput {
  return {
    subject: toTermInput(quad.subject),
    predicate: toTermInput(quad.predicate),
    object: toTermInput(quad.object),
  };
}

/**
 * True for an IRI, false for a literal. The installation always reads with metadata; without the
 * RDF term type an IRI cannot be told from a string literal, because OneDB stores both as text.
 */
function isIri(value: StoredValue): boolean {
  if (value.rdfTermType === undefined) {
    throw new HealthyDataError(
      'HealthyData returned a triple without its RDF term type; the installation cannot compare it',
      { body: value },
    );
  }
  return value.rdfTermType === 'iri';
}

function storedKey(value: StoredValue): string {
  if (isIri(value)) {
    return `<${String(value.rawValue)}>`;
  }
  // A literal without a datatype is an xsd:string (RDF 1.1).
  return `${JSON.stringify(String(value.rawValue))}^^${value.rdfDatatype ?? 'xsd:string'}`;
}

/**
 * The RDF term type of an object, for subjects whose shape is known in advance. Reading without
 * metadata is many times faster; subjects and predicates are always IRIs.
 */
export type ObjectKind = (
  predicate: string,
) => { readonly termType: 'iri' } | { readonly termType: 'literal'; readonly datatype: string };

function toStoredTriple(triple: TripleResponse, objectKind?: ObjectKind): StoredTriple {
  const subject = String(triple.subject.rawValue);
  const predicate = String(triple.predicate.rawValue);
  const object = String(triple.object.rawValue);
  if (objectKind === undefined) {
    return {
      tripleId: triple.tripleId,
      subject,
      objectIri: isIri(triple.object) ? object : undefined,
      key: `${storedKey(triple.subject)} ${storedKey(triple.predicate)} ${storedKey(triple.object)}`,
    };
  }
  const kind = objectKind(predicate);
  return {
    tripleId: triple.tripleId,
    subject,
    objectIri: kind.termType === 'iri' ? object : undefined,
    key: `<${subject}> <${predicate}> ${
      kind.termType === 'iri' ? `<${object}>` : `${JSON.stringify(object)}^^${kind.datatype}`
    }`,
  };
}

export interface HealthyDataClientOptions {
  readonly fetch?: typeof fetch;
  /**
   * The client certificate presented on every connection (HealthyData's phase 1b.2): the
   * installer's, or the test scripts' when they read through this client. The only credential
   * since W5d (`TLS_CLIENT_CERT=required`, ADR-0015); without it, HealthyData answers 401.
   */
  readonly clientCertificate?: ClientCertificateFiles | ClientCertificate;
  readonly timeoutMs?: number;
}

export class HealthyDataClient {
  readonly #api: HealthyDataApi;
  readonly #authenticated: boolean;
  readonly #timeoutMs: number;

  constructor(baseUrl: string, options: HealthyDataClientOptions = {}) {
    this.#api = createHealthyDataApi({
      baseUrl,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      ...(options.clientCertificate === undefined
        ? {}
        : { clientCertificate: options.clientCertificate }),
    });
    this.#authenticated = options.clientCertificate !== undefined;
    this.#timeoutMs = options.timeoutMs ?? 120_000;
  }

  /**
   * Whether `replace` can be authorised: by the client certificate's client, with its
   * `triples:transaction` (and `shapes:write` for shape triples); HealthyData has no other way
   * since it removed its mutation token and, with W5d, the bearer secrets.
   */
  get canReplace(): boolean {
    return this.#authenticated;
  }

  capabilities(): Promise<Capabilities> {
    return send(
      'GET /validation/capabilities',
      (signal) => validationControllerCapabilities({ client: this.#api, signal }),
      this.#timeoutMs,
    );
  }

  /**
   * All triples of the subjects that have the given `rdf:type`. With `objectKind`, HealthyData
   * returns no metadata and the object kinds come from `objectKind` instead.
   */
  triplesOfSubjectsOfType(type: string, objectKind?: ObjectKind): Promise<StoredTriple[]> {
    return this.triplesOfSubjectsWith(RDF_TYPE, type, objectKind);
  }

  /**
   * All triples of the subjects that have the given IRI as object of the given predicate, such as
   * every resource of a model (`mdl:model`). `objectKind` as for {@link triplesOfSubjectsOfType}.
   */
  async triplesOfSubjectsWith(
    predicate: string,
    objectIri: string,
    objectKind?: ObjectKind,
  ): Promise<StoredTriple[]> {
    const graphs = await allPages((cursor) =>
      send<{ items: SubjectGraphResponse[]; nextCursor?: string }>(
        'POST /triples/subjects/search',
        (signal) =>
          triplesControllerFindSubjectGraphs({
            client: this.#api,
            body: {
              patterns: [
                {
                  predicate: { termType: 'iri', value: predicate },
                  objects: [{ termType: 'iri', value: objectIri }],
                },
              ],
              limit: MAX_PAGE_SIZE,
              includeMetadata: objectKind === undefined,
              ...(cursor === undefined ? {} : { cursor }),
            },
            signal,
          }),
        this.#timeoutMs,
      ),
    );
    return graphs.flatMap((graph) =>
      graph.triples.map((triple) => toStoredTriple(triple, objectKind)),
    );
  }

  /** All triples of one subject. */
  async triplesOfSubject(subject: string): Promise<StoredTriple[]> {
    const triples = await allPages((cursor) =>
      send<{ items: TripleResponse[]; nextCursor?: string }>(
        'GET /triples',
        (signal) =>
          triplesControllerFindTriples({
            client: this.#api,
            query: {
              subjectType: 'uri',
              subjectValue: subject,
              limit: MAX_PAGE_SIZE,
              includeMetadata: true,
              ...(cursor === undefined ? {} : { cursor }),
            },
            signal,
          }),
        this.#timeoutMs,
      ),
    );
    return triples.map((triple) => toStoredTriple(triple));
  }

  /** Inserts triples in one all-or-nothing batch, validated by HealthyData as a whole. */
  async insertBatch(items: readonly TripleInput[]): Promise<void> {
    await send(
      'POST /triples/batch',
      (signal) =>
        triplesControllerCreateTripleBatch({
          client: this.#api,
          body: { mode: 'all-or-nothing', includeItems: false, items: [...items] },
          signal,
        }),
      this.#timeoutMs,
    );
  }

  /**
   * Deletes and inserts triples in one transaction: a dry run first for the state hash, then the
   * commit with that hash.
   */
  async replace(deleteTripleIds: readonly string[], insert: readonly TripleInput[]): Promise<void> {
    if (!this.canReplace) {
      throw new Error('Replacing triples needs the installer client certificate');
    }
    const transaction = (dryRun: boolean, expectedStateHash?: string) =>
      send<TransactionResult>(
        'POST /triples/transaction',
        (signal) =>
          tripleTransactionControllerExecute({
            client: this.#api,
            body: {
              deleteTripleIds: [...deleteTripleIds],
              insert: [...insert],
              dryRun,
              ...(expectedStateHash === undefined ? {} : { expectedStateHash }),
            },
            signal,
          }),
        this.#timeoutMs,
      );
    const dryRun = await transaction(true);
    if (!dryRun.validation.valid) {
      throw new HealthyDataError('The replacement does not conform to the shapes', {
        status: 400,
        violations: toViolations(dryRun.validation.errors),
        body: dryRun,
      });
    }
    await transaction(false, dryRun.expectedStateHash);
  }

  /**
   * `POST /validation/dataset`: validates the whole dataset without changing it. The report is
   * bounded (`truncated` when HealthyData cut it); `valid` counts every result.
   */
  validateDataset(): Promise<ShapeValidationResponseDto> {
    return send(
      'POST /validation/dataset',
      (signal) => validationControllerAudit({ client: this.#api, signal }),
      this.#timeoutMs,
    );
  }
}
