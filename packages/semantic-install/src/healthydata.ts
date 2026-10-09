// The HealthyData routes that the installation uses (HealthyData README and docs/api/api-layer.md).

import type { Quad, Term } from '@rdfjs/types';

import { datatypeToken } from './triples.ts';

const PAGE_SIZE = 100;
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

interface StoredValue {
  readonly rawValue: string | number | boolean;
  /** OneDB storage type, for example `uri`, `string`, or `integer`. */
  readonly dataType: string;
  readonly rdfTermType?: 'iri' | 'literal';
  readonly rdfDatatype?: string;
}

interface StoredTripleResponse {
  readonly tripleId: string;
  readonly subject: StoredValue;
  readonly predicate: StoredValue;
  readonly object: StoredValue;
}

export class HealthyDataError extends Error {
  /** The HTTP status, when HealthyData answered. */
  readonly status: number | undefined;
  readonly body: unknown;

  constructor(message: string, status: number | undefined, body: unknown) {
    super(message);
    this.name = 'HealthyDataError';
    this.status = status;
    this.body = body;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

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
      undefined,
      value,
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

function toStoredTriple(triple: StoredTripleResponse, objectKind?: ObjectKind): StoredTriple {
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
  /** Needed for `replace`, which deletes triples through `POST /triples/transaction`. */
  readonly mutationToken?: string | undefined;
  readonly timeoutMs?: number;
}

export class HealthyDataClient {
  readonly #baseUrl: string;
  readonly #fetch: typeof fetch;
  readonly #mutationToken: string | undefined;
  readonly #timeoutMs: number;

  constructor(baseUrl: string, options: HealthyDataClientOptions = {}) {
    this.#baseUrl = baseUrl.replace(/\/+$/, '');
    this.#fetch = options.fetch ?? fetch;
    this.#mutationToken = options.mutationToken;
    this.#timeoutMs = options.timeoutMs ?? 120_000;
  }

  get canReplace(): boolean {
    return this.#mutationToken !== undefined && this.#mutationToken !== '';
  }

  async #request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (path === '/triples/transaction' && this.#mutationToken) {
      headers['x-triple-mutation-token'] = this.#mutationToken;
    }
    const response = await this.#fetch(`${this.#baseUrl}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(this.#timeoutMs),
    });
    const text = await response.text();
    // Check the status before parsing: error pages of proxies are not JSON.
    if (!response.ok) {
      const parsed = parseJson(text);
      const message =
        typeof parsed === 'object' && parsed !== null && 'message' in parsed
          ? JSON.stringify(parsed.message)
          : text.slice(0, 500);
      throw new HealthyDataError(
        `${method} ${path.split('?')[0] ?? path} answered HTTP ${response.status}: ${message}`,
        response.status,
        parsed ?? text,
      );
    }
    if (text === '') {
      return undefined as T;
    }
    const parsed = parseJson(text);
    if (parsed === undefined) {
      throw new HealthyDataError(
        `${method} ${path.split('?')[0] ?? path} answered HTTP ${response.status} without JSON`,
        response.status,
        text,
      );
    }
    return parsed as T;
  }

  capabilities(): Promise<Capabilities> {
    return this.#request('GET', '/validation/capabilities');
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
    const result: StoredTriple[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.#request<{
        items: { triples: StoredTripleResponse[] }[];
        nextCursor?: string;
      }>('POST', '/triples/subjects/search', {
        patterns: [
          {
            predicate: { termType: 'iri', value: predicate },
            objects: [{ termType: 'iri', value: objectIri }],
          },
        ],
        limit: PAGE_SIZE,
        includeMetadata: objectKind === undefined,
        ...(cursor === undefined ? {} : { cursor }),
      });
      for (const item of page.items) {
        result.push(...item.triples.map((triple) => toStoredTriple(triple, objectKind)));
      }
      cursor = page.nextCursor;
    } while (cursor !== undefined);
    return result;
  }

  /** All triples of one subject. */
  async triplesOfSubject(subject: string): Promise<StoredTriple[]> {
    const result: StoredTriple[] = [];
    let cursor: string | undefined;
    do {
      const query = new URLSearchParams({
        subjectType: 'uri',
        subjectValue: subject,
        limit: String(PAGE_SIZE),
        includeMetadata: 'true',
        ...(cursor === undefined ? {} : { cursor }),
      });
      const page = await this.#request<{ items: StoredTripleResponse[]; nextCursor?: string }>(
        'GET',
        `/triples?${query.toString()}`,
      );
      result.push(...page.items.map((triple) => toStoredTriple(triple)));
      cursor = page.nextCursor;
    } while (cursor !== undefined);
    return result;
  }

  /** Inserts triples in one all-or-nothing batch, validated by HealthyData as a whole. */
  async insertBatch(items: readonly TripleInput[]): Promise<void> {
    await this.#request('POST', '/triples/batch', {
      mode: 'all-or-nothing',
      includeItems: false,
      items,
    });
  }

  /**
   * Deletes and inserts triples in one transaction: a dry run first for the state hash, then the
   * commit with that hash.
   */
  async replace(deleteTripleIds: readonly string[], insert: readonly TripleInput[]): Promise<void> {
    if (!this.canReplace) {
      throw new Error('Replacing triples needs the HealthyData mutation token');
    }
    const dryRun = await this.#request<{
      expectedStateHash: string;
      validation: { valid: boolean };
    }>('POST', '/triples/transaction', { deleteTripleIds, insert, dryRun: true });
    if (!dryRun.validation.valid) {
      throw new HealthyDataError('The replacement does not conform to the shapes', 400, dryRun);
    }
    await this.#request('POST', '/triples/transaction', {
      deleteTripleIds,
      insert,
      expectedStateHash: dryRun.expectedStateHash,
    });
  }

  /** `POST /validation/dataset`: validates the whole dataset without changing it. */
  validateDataset(): Promise<{ valid: boolean; errors: readonly unknown[] }> {
    return this.#request('POST', '/validation/dataset');
  }
}
