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
  readonly status: number;
  readonly body: unknown;

  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = 'HealthyDataError';
    this.status = status;
    this.body = body;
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

function isIri(value: StoredValue): boolean {
  return value.rdfTermType === undefined ? value.dataType === 'uri' : value.rdfTermType === 'iri';
}

function storedKey(value: StoredValue): string {
  if (isIri(value)) {
    return `<${String(value.rawValue)}>`;
  }
  return `${JSON.stringify(String(value.rawValue))}^^${value.rdfDatatype ?? `xsd:${value.dataType}`}`;
}

function toStoredTriple(triple: StoredTripleResponse): StoredTriple {
  return {
    tripleId: triple.tripleId,
    subject: String(triple.subject.rawValue),
    objectIri: isIri(triple.object) ? String(triple.object.rawValue) : undefined,
    key: `${storedKey(triple.subject)} ${storedKey(triple.predicate)} ${storedKey(triple.object)}`,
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
    const parsed: unknown = text === '' ? undefined : JSON.parse(text);
    if (!response.ok) {
      const message =
        typeof parsed === 'object' && parsed !== null && 'message' in parsed
          ? JSON.stringify(parsed.message)
          : text.slice(0, 500);
      throw new HealthyDataError(
        `${method} ${path} answered HTTP ${response.status}: ${message}`,
        response.status,
        parsed,
      );
    }
    return parsed as T;
  }

  capabilities(): Promise<Capabilities> {
    return this.#request('GET', '/validation/capabilities');
  }

  /** All triples of the subjects that have the given `rdf:type`. */
  async triplesOfSubjectsOfType(type: string): Promise<StoredTriple[]> {
    const result: StoredTriple[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.#request<{
        items: { triples: StoredTripleResponse[] }[];
        nextCursor?: string;
      }>('POST', '/triples/subjects/search', {
        patterns: [
          {
            predicate: { termType: 'iri', value: RDF_TYPE },
            objects: [{ termType: 'iri', value: type }],
          },
        ],
        limit: PAGE_SIZE,
        includeMetadata: true,
        ...(cursor === undefined ? {} : { cursor }),
      });
      for (const item of page.items) {
        result.push(...item.triples.map(toStoredTriple));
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
      result.push(...page.items.map(toStoredTriple));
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
