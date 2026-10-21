// An in-memory stand-in for the HealthyData routes that the installation uses. It mimics the
// response shapes of HealthyData main; the real behaviour is covered by the smoke suite.

import type { TermInput, TripleInput } from '../src/index.ts';

interface StoredValue {
  readonly rawValue: string;
  readonly dataType: string;
  readonly rdfTermType: 'iri' | 'literal';
  readonly rdfDatatype?: string;
}

interface StoredTriple {
  readonly tripleId: string;
  readonly subject: StoredValue;
  readonly predicate: StoredValue;
  readonly object: StoredValue;
}

function toStoredValue(term: TermInput): StoredValue {
  return term.termType === 'iri'
    ? { rawValue: term.value, dataType: 'dtString', rdfTermType: 'iri' }
    : {
        rawValue: term.value,
        dataType: 'dtString',
        rdfTermType: 'literal',
        rdfDatatype: term.datatype,
      };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export interface FakeHealthyDataOptions {
  readonly profile?: string;
  readonly maxDataTriples?: number;
  readonly mutationToken?: string;
  /**
   * The bearer credential `<clientId>.<secret>` that HealthyData's phase 1 requires (ADR-0015):
   * with it, every call without exactly this credential answers 401; `undefined` for a
   * HealthyData that requires none.
   */
  readonly credential?: string | undefined;
  /**
   * HealthyData's phase 1: a transaction is authorised by the credential, and the mutation token
   * is not needed. Without it, the transaction needs the token, as HealthyData `main` does.
   */
  readonly transactionsByCredential?: boolean;
}

export class FakeHealthyData {
  readonly triples = new Map<string, StoredTriple>();
  readonly requests: string[] = [];
  /** The `x-triple-mutation-token` of every transaction, `null` when none was sent. */
  readonly transactionTokens: (string | null)[] = [];
  readonly #keys = new Map<string, string>();
  readonly #bySubject = new Map<string, Map<string, StoredTriple>>();
  #nextId = 1;
  readonly #options: FakeHealthyDataOptions;

  constructor(options: FakeHealthyDataOptions = {}) {
    this.#options = options;
  }

  /** Adds triples directly, as earlier installations or model data would have. */
  add(items: readonly TripleInput[]): void {
    for (const item of items) {
      const key = JSON.stringify([item.subject, item.predicate, item.object]);
      if (this.#keys.has(key)) {
        continue;
      }
      const tripleId = String(this.#nextId++);
      this.#keys.set(key, tripleId);
      const triple = {
        tripleId,
        subject: toStoredValue(item.subject),
        predicate: toStoredValue(item.predicate),
        object: toStoredValue(item.object),
      };
      this.triples.set(tripleId, triple);
      const subjectTriples =
        this.#bySubject.get(triple.subject.rawValue) ?? new Map<string, StoredTriple>();
      subjectTriples.set(tripleId, triple);
      this.#bySubject.set(triple.subject.rawValue, subjectTriples);
    }
  }

  /** Deletes a triple by its ID, as another client would. */
  remove(tripleId: string): void {
    this.#delete(tripleId);
  }

  #delete(tripleId: string): void {
    const triple = this.triples.get(tripleId);
    if (!triple) {
      return;
    }
    this.triples.delete(tripleId);
    this.#bySubject.get(triple.subject.rawValue)?.delete(tripleId);
    for (const [key, id] of this.#keys) {
      if (id === tripleId) {
        this.#keys.delete(key);
      }
    }
  }

  #triplesOf(subject: string | null): StoredTriple[] {
    return subject === null ? [] : [...(this.#bySubject.get(subject)?.values() ?? [])];
  }

  readonly fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    // The typed HealthyData API passes a Request; plain calls pass a URL and init.
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    const method = request.method;
    this.requests.push(`${method} ${url.pathname}`);
    if (
      this.#options.credential !== undefined &&
      request.headers.get('authorization') !== `Bearer ${this.#options.credential}`
    ) {
      const refusal = json(401, { statusCode: 401, message: 'Unauthorized' });
      refusal.headers.set('www-authenticate', 'Bearer');
      return refusal;
    }
    const text = await request.text();
    const body: unknown = text === '' ? undefined : JSON.parse(text);
    await Promise.resolve();

    if (method === 'GET' && url.pathname === '/validation/capabilities') {
      return json(200, {
        engine: 'shacl-engine',
        engineVersion: '1.1.2',
        profile: this.#options.profile ?? 'SHACL Core 1.0',
        limits: {
          maxDataTriples: this.#options.maxDataTriples ?? 250_000,
          mutationTimeoutMs: 30_000,
        },
      });
    }
    if (method === 'POST' && url.pathname === '/triples/subjects/search') {
      const { patterns, limit, cursor } = body as {
        patterns: { predicate: { value: string }; objects: { value: string }[] }[];
        limit: number;
        cursor?: string;
      };
      const predicate = patterns[0]?.predicate.value;
      const object = patterns[0]?.objects[0]?.value;
      const subjects = [
        ...new Set(
          [...this.triples.values()]
            .filter(
              (triple) =>
                triple.predicate.rawValue === predicate && triple.object.rawValue === object,
            )
            .map((triple) => triple.subject.rawValue),
        ),
      ].sort();
      const start = cursor === undefined ? 0 : Number(cursor);
      const page = subjects.slice(start, start + limit);
      return json(200, {
        items: page.map((subject) => ({ triples: this.#triplesOf(subject) })),
        limit,
        ...(start + limit < subjects.length ? { nextCursor: String(start + limit) } : {}),
      });
    }
    if (method === 'GET' && url.pathname === '/triples') {
      const subject = url.searchParams.get('subjectValue');
      return json(200, {
        items: this.#triplesOf(subject),
        limit: 100,
        offset: 0,
      });
    }
    if (method === 'POST' && url.pathname === '/triples/batch') {
      const { items } = body as { items: TripleInput[] };
      this.add(items);
      return json(201, {
        mode: 'all-or-nothing',
        total: items.length,
        succeeded: items.length,
        failed: 0,
      });
    }
    if (method === 'POST' && url.pathname === '/triples/transaction') {
      const headers = request.headers;
      this.transactionTokens.push(headers.get('x-triple-mutation-token'));
      if (
        this.#options.transactionsByCredential !== true &&
        (!this.#options.mutationToken ||
          headers.get('x-triple-mutation-token') !== this.#options.mutationToken)
      ) {
        return json(403, {
          statusCode: 403,
          message: 'Triple transaction management token required',
        });
      }
      const { deleteTripleIds, insert, dryRun, expectedStateHash } = body as {
        deleteTripleIds: string[];
        insert: TripleInput[];
        dryRun?: boolean;
        expectedStateHash?: string;
      };
      if (deleteTripleIds.some((id) => !this.triples.has(id))) {
        return json(409, { statusCode: 409, message: 'Deleted triples are missing or duplicated' });
      }
      const hash = 'a'.repeat(64);
      if (dryRun) {
        return json(200, { dryRun: true, expectedStateHash: hash, validation: { valid: true } });
      }
      if (expectedStateHash !== hash) {
        return json(409, { statusCode: 409, message: 'Touched subject graphs have changed' });
      }
      for (const id of deleteTripleIds) {
        this.#delete(id);
      }
      this.add(insert);
      return json(200, { dryRun: false, expectedStateHash: hash, validation: { valid: true } });
    }
    if (method === 'POST' && url.pathname === '/validation/dataset') {
      return json(200, { valid: true, errors: [] });
    }
    return json(404, { statusCode: 404, message: `No fake route for ${method} ${url.pathname}` });
  };
}
