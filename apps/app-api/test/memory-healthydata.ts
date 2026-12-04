// HealthyData in memory at the level of HTTP, for tests that count calls or write: `GET /triples`
// with its filters and `POST /triples/subjects/search` with every pattern, both paged with a cursor
// as HealthyData pages them, and `POST /triples/transaction` with its dry run and the hash of the
// touched subject graphs. It answers raw values without metadata, as the app-api reads them. It
// does not validate with SHACL: a test that needs a refusal passes `validate`. With `clients`, it
// authenticates and authorises every call as HealthyData does since W5d (`TLS_CLIENT_CERT=required`,
// ADR-0015): by the client certificate alone, here a stand-in from {@link memoryCertificate};
// without them it leaves authentication out, as a test of something else needs.

import { createHash } from 'node:crypto';

import {
  ClientCertificate,
  MAX_PAGE_SIZE,
  type FetchDispatcher,
} from '@webarchi/healthydata-client';
import {
  XSD_BOOLEAN,
  XSD_INT,
  XSD_STRING,
  type RdfObject,
  type RdfTriple,
} from '@webarchi/model-rdf';

interface Stored {
  readonly id: string;
  readonly triple: RdfTriple;
}

interface SearchTerm {
  readonly termType: 'iri' | 'literal';
  readonly value: string;
  readonly datatype?: string;
}

interface TermInput {
  readonly termType: 'iri' | 'literal';
  readonly value: string;
  readonly datatype?: string;
}

interface TripleInput {
  readonly subject: TermInput;
  readonly predicate: TermInput;
  readonly object: TermInput;
}

/** HealthyData's scopes (its phase 1, ADR-0015). */
export type MemoryScope =
  | 'triples:read'
  | 'triples:write'
  | 'triples:transaction'
  | 'shapes:write'
  | 'validation:read'
  | 'validation:audit';

/** A client of HealthyData's `AUTH_CLIENTS`: its ID, which is its certificate's CN, and scopes. */
export interface MemoryClient {
  readonly id: string;
  readonly scopes: readonly MemoryScope[];
}

/** The stand-in for a TLS connection that presents a certificate with the given CN. */
interface MemoryDispatcher {
  readonly memoryCertificateSubject: string;
}

function isMemoryDispatcher(value: unknown): value is MemoryDispatcher {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Partial<MemoryDispatcher>).memoryCertificateSubject === 'string'
  );
}

/**
 * A client certificate with the given CN for the HealthyData in memory: its `dispatcher` stands
 * for the TLS connection that presents it, which the memory's `fetch` reads from the `RequestInit`
 * as HealthyData reads the certificate of the connection. It reads no files; its `files` name
 * `memory:<subject>.crt` for messages.
 */
export function memoryCertificate(subject: string): ClientCertificate {
  const dispatcher = { memoryCertificateSubject: subject } as unknown as FetchDispatcher;
  return new (class extends ClientCertificate {
    override dispatcher(): FetchDispatcher {
      return dispatcher;
    }
    override get subject(): string {
      return subject;
    }
  })({ certFile: `memory:${subject}.crt`, keyFile: `memory:${subject}.key` });
}

/** One answered call, as HealthyData's audit line records it. */
export interface MemoryAuditLine {
  readonly route: string;
  readonly status: number;
  /** The client the call authenticated as; `undefined` without `clients`, or when refused. */
  readonly client: string | undefined;
  readonly onBehalfOf: string | null;
}

const SHACL = 'http://www.w3.org/ns/shacl#';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';

/** The scope of a route, or `undefined` for a public one, as HealthyData decorates its routes. */
function scopeOf(method: string, path: string): MemoryScope | undefined {
  if (path === '/health' || path.startsWith('/docs')) {
    return undefined;
  }
  if (method === 'GET' && path.startsWith('/triples')) {
    return 'triples:read';
  }
  if (method === 'POST' && path === '/triples/subjects/search') {
    return 'triples:read';
  }
  if (method === 'POST' && (path === '/triples' || path === '/triples/batch')) {
    return 'triples:write';
  }
  if (method === 'POST' && path === '/triples/transaction') {
    return 'triples:transaction';
  }
  if (method === 'GET' && path.startsWith('/validation/')) {
    return 'validation:read';
  }
  return 'validation:audit';
}

/** A violation as HealthyData reports it in `errors`. */
export interface MemoryViolation {
  readonly message: string;
  readonly focusNode?: string;
}

const XSD = 'http://www.w3.org/2001/XMLSchema#';
/** The datatype tokens of HealthyData's searches and writes, as IRIs. */
const DATATYPE_TOKENS: Readonly<Record<string, string>> = {
  'xsd:string': XSD_STRING,
  'xsd:int': XSD_INT,
  'xsd:boolean': XSD_BOOLEAN,
  'xsd:hexBinary': `${XSD}hexBinary`,
  'xsd:dateTime': `${XSD}dateTime`,
};

function rawValue(triple: RdfTriple): string | number | boolean {
  const { object } = triple;
  if (object.termType === 'literal' && object.datatype === XSD_INT) {
    return Number(object.value);
  }
  if (object.termType === 'literal' && object.datatype === XSD_BOOLEAN) {
    return object.value === 'true';
  }
  return object.value;
}

function response(stored: Stored) {
  return {
    tripleId: stored.id,
    subject: { rawValue: stored.triple.subject },
    predicate: { rawValue: stored.triple.predicate },
    object: { rawValue: rawValue(stored.triple) },
  };
}

function matches(triple: RdfTriple, term: SearchTerm): boolean {
  if (term.termType === 'iri') {
    return triple.object.termType === 'iri' && triple.object.value === term.value;
  }
  const datatype =
    term.datatype === undefined ? XSD_STRING : (DATATYPE_TOKENS[term.datatype] ?? term.datatype);
  return (
    triple.object.termType === 'literal' &&
    triple.object.value === term.value &&
    triple.object.datatype === datatype
  );
}

/** A term of a write as an RDF object: a datatype token such as `xsd:int` becomes its IRI. */
function toObject(term: TermInput): RdfObject {
  if (term.termType === 'iri') {
    return { termType: 'iri', value: term.value };
  }
  const token = term.datatype ?? 'xsd:string';
  const datatype = token.startsWith('xsd:')
    ? `${XSD}${token.slice(4)}`
    : token.replace(/^<|>$/g, '');
  return { termType: 'literal', value: term.value, datatype };
}

const sameTriple = (a: RdfTriple, b: RdfTriple) =>
  a.subject === b.subject &&
  a.predicate === b.predicate &&
  a.object.termType === b.object.termType &&
  a.object.value === b.object.value &&
  (a.object.termType === 'iri' ||
    (b.object.termType === 'literal' && a.object.datatype === b.object.datatype));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export interface MemoryHealthyData {
  readonly fetch: typeof globalThis.fetch;
  /** The number of HTTP calls so far. */
  readonly calls: () => number;
  /** The most calls that were open at the same time. */
  readonly maxOpen: () => number;
  /** The stored triples, with their IDs. */
  readonly stored: () => readonly Stored[];
  /** Inserts triples as another client would, outside any transaction of the test. */
  readonly insert: (triples: readonly RdfTriple[]) => void;
  /** Deletes the triples that match, as another client would. */
  readonly remove: (matching: (triple: RdfTriple) => boolean) => void;
  /** Every answered call, in order. */
  readonly audit: () => readonly MemoryAuditLine[];
}

export interface MemoryHealthyDataOptions {
  /** The time that every call takes, so that parallel calls overlap. */
  readonly latencyMs?: number;
  /** The SHACL violations of the dataset after a change; none by default. */
  readonly validate?: (triples: readonly RdfTriple[]) => readonly MemoryViolation[];
  /** Runs between a dry run and the next call, such as a write of another client. */
  readonly afterDryRun?: () => void;
  /** Runs before a dry run, after the reads of its change: a write of another client between. */
  readonly beforeDryRun?: () => Promise<void>;
  /**
   * Runs before every call is answered, with a copy of its request: a write of another client in
   * the middle of the reads of an edit.
   */
  readonly beforeCall?: (request: Request) => Promise<void>;
  /**
   * A failing HealthyData: asked before every call with a copy of its request. An answer it gives
   * is the call's, in place of the memory's; an error it throws is the call's network failure;
   * with `undefined` the memory answers.
   */
  readonly instead?: (request: Request) => Response | undefined;
  /**
   * HealthyData's clients. With them, every call but `/health` needs the client certificate of one
   * of them ({@link memoryCertificate}; else 401 with `WWW-Authenticate: Bearer`, as HealthyData
   * answers; an `Authorization` header counts for nothing)
   * and the scope of its route (else 403 naming the scope); a write or transaction that inserts or
   * deletes a shape triple needs `shapes:write` too. The shape rule approximates HealthyData's:
   * SHACL terms, and subjects typed with a SHACL class; HealthyData also knows the nodes of its
   * cached shape model.
   */
  readonly clients?: readonly MemoryClient[] | undefined;
}

export function memoryHealthyData(
  triples: readonly RdfTriple[],
  options: MemoryHealthyDataOptions = {},
): MemoryHealthyData {
  let stored: Stored[] = triples.map((triple, index) => ({ id: String(index + 1), triple }));
  let nextId = stored.length + 1;
  let bySubject = new Map<string, Stored[]>();
  const reindex = () => {
    bySubject = new Map();
    for (const item of stored) {
      const list = bySubject.get(item.triple.subject);
      if (list === undefined) {
        bySubject.set(item.triple.subject, [item]);
      } else {
        list.push(item);
      }
    }
  };
  reindex();
  const add = (triple: RdfTriple): void => {
    if (!stored.some((item) => sameTriple(item.triple, triple))) {
      stored.push({ id: String(nextId++), triple });
    }
  };
  let calls = 0;
  let open = 0;
  let maxOpen = 0;
  const audit: MemoryAuditLine[] = [];

  const page = <T>(items: readonly T[], limit: number, cursor: string | null) => {
    const offset = cursor === null ? 0 : Number(cursor);
    const slice = items.slice(offset, offset + limit);
    const next = offset + limit < items.length ? String(offset + limit) : undefined;
    return { items: slice, limit, ...(next === undefined ? {} : { nextCursor: next }) };
  };

  return {
    calls: () => calls,
    maxOpen: () => maxOpen,
    stored: () => stored,
    audit: () => audit,
    insert(added) {
      added.forEach(add);
      reindex();
    },
    remove(matching) {
      stored = stored.filter((item) => !matching(item.triple));
      reindex();
    },
    fetch: async (input, init) => {
      calls++;
      open++;
      maxOpen = Math.max(maxOpen, open);
      try {
        if (options.latencyMs !== undefined) {
          await new Promise((resolve) => setTimeout(resolve, options.latencyMs));
        }
        if (options.beforeCall !== undefined) {
          await options.beforeCall(input instanceof Request ? input.clone() : new Request(input));
        }
        const request = input instanceof Request ? input : new Request(input);
        const url = new URL(request.url);
        const failing = options.instead?.(request.clone());
        const access = await authorise(request.clone(), url.pathname, init?.dispatcher);
        const answered = failing ?? access.refusal ?? (await answer(request));
        audit.push({
          route: `${request.method} ${url.pathname}`,
          status: answered.status,
          client: access.client,
          onBehalfOf: request.headers.get('x-on-behalf-of'),
        });
        return answered;
      } finally {
        open--;
      }
    },
  };

  /** Whether a triple is a shape triple: SHACL vocabulary, or a subject stored as a shape. */
  function isShapeTriple(subject: string, predicate: string, object: string): boolean {
    if ([subject, predicate, object].some((term) => term.startsWith(SHACL))) {
      return true;
    }
    return (bySubject.get(subject) ?? []).some(
      ({ triple }) =>
        triple.predicate === RDF_TYPE &&
        triple.object.termType === 'iri' &&
        triple.object.value.startsWith(SHACL),
    );
  }

  /** Whether a write or transaction inserts or deletes a shape triple. */
  async function touchesShapes(request: Request, path: string): Promise<boolean> {
    if (
      request.method !== 'POST' ||
      !['/triples', '/triples/batch', '/triples/transaction'].includes(path)
    ) {
      return false;
    }
    const body = (await request.json()) as {
      items?: TripleInput[];
      insert?: TripleInput[];
      deleteTripleIds?: string[];
    } & Partial<TripleInput>;
    const inserted = [
      ...(body.items ?? []),
      ...(body.insert ?? []),
      ...(body.subject === undefined ? [] : [body as TripleInput]),
    ];
    const deletedIds = new Set(body.deleteTripleIds ?? []);
    return (
      inserted.some((item) =>
        isShapeTriple(item.subject.value, item.predicate.value, item.object.value),
      ) ||
      stored.some(
        (item) =>
          deletedIds.has(item.id) &&
          isShapeTriple(item.triple.subject, item.triple.predicate, item.triple.object.value),
      )
    );
  }

  /**
   * The client of a call, or the refusal that answers it: by the certificate of its connection
   * alone, as HealthyData under `TLS_CLIENT_CERT=required`.
   */
  async function authorise(
    request: Request,
    path: string,
    dispatcher: unknown,
  ): Promise<{ readonly client?: string; readonly refusal?: Response }> {
    const clients = options.clients;
    const scope = scopeOf(request.method, path);
    if (clients === undefined || scope === undefined) {
      return {};
    }
    const subject = isMemoryDispatcher(dispatcher)
      ? dispatcher.memoryCertificateSubject
      : undefined;
    const client = clients.find((candidate) => candidate.id === subject);
    if (client === undefined) {
      const refusal = json({ statusCode: 401, message: 'Unauthorized' }, 401);
      refusal.headers.set('www-authenticate', 'Bearer');
      return { refusal };
    }
    const needed: MemoryScope[] = [scope];
    if (await touchesShapes(request, path)) {
      needed.push('shapes:write');
    }
    const missing = needed.find((candidate) => !client.scopes.includes(candidate));
    if (missing !== undefined) {
      return {
        client: client.id,
        refusal: json(
          { statusCode: 403, message: `${missing} scope required`, error: 'Forbidden' },
          403,
        ),
      };
    }
    return { client: client.id };
  }

  /** HealthyData's hash: the touched subjects, and every stored triple of them, by ID. */
  function stateHash(subjects: ReadonlySet<string>): string {
    const touched = [...subjects].sort();
    const selected = stored
      .filter((item) => subjects.has(item.triple.subject))
      .sort((a, b) => Number(a.id) - Number(b.id))
      .map((item) => [item.id, item.triple.subject, item.triple.predicate, item.triple.object]);
    return createHash('sha256')
      .update(JSON.stringify({ subjects: touched, triples: selected }))
      .digest('hex');
  }

  function transaction(request: Request, body: unknown): Response {
    const { deleteTripleIds, insert, dryRun, expectedStateHash } = body as {
      deleteTripleIds: string[];
      insert: TripleInput[];
      dryRun?: boolean;
      expectedStateHash?: string;
    };
    const ids = new Set(deleteTripleIds);
    const deleted = stored.filter((item) => ids.has(item.id));
    if (ids.size !== deleteTripleIds.length || deleted.length !== ids.size) {
      return json({ statusCode: 409, message: 'Deleted triples are missing or duplicated' }, 409);
    }
    const inserted: RdfTriple[] = insert.map((item) => ({
      subject: item.subject.value,
      predicate: item.predicate.value,
      object: toObject(item.object),
    }));
    const subjects = new Set([
      ...deleted.map((item) => item.triple.subject),
      ...inserted.map((triple) => triple.subject),
    ]);
    const hash = stateHash(subjects);
    if (expectedStateHash !== undefined && expectedStateHash !== hash) {
      return json({ statusCode: 409, message: 'Touched subject graphs have changed' }, 409);
    }
    const after = [
      ...stored.filter((item) => !ids.has(item.id)).map((item) => item.triple),
      ...inserted,
    ];
    const violations = options.validate?.(after) ?? [];
    const result = {
      expectedStateHash: hash,
      deletedCount: deleted.length,
      insertedCount: inserted.length,
      validation: { valid: violations.length === 0, errors: violations },
    };
    if (dryRun === true) {
      options.afterDryRun?.();
      return json({ dryRun: true, ...result });
    }
    if (expectedStateHash === undefined) {
      return json({ statusCode: 400, message: 'expectedStateHash is required for a commit' }, 400);
    }
    if (violations.length > 0) {
      return json({ statusCode: 400, message: 'SHACL validation failed', errors: violations }, 400);
    }
    stored = stored.filter((item) => !ids.has(item.id));
    inserted.forEach(add);
    reindex();
    return json({ dryRun: false, ...result });
  }

  async function answer(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/triples') {
      const subject = url.searchParams.get('subjectValue');
      const predicate = url.searchParams.get('predicateValue');
      const limit = Math.min(Number(url.searchParams.get('limit') ?? 50), MAX_PAGE_SIZE);
      const items = (subject === null ? stored : (bySubject.get(subject) ?? [])).filter(
        (item) => predicate === null || item.triple.predicate === predicate,
      );
      const result = page(items, limit, url.searchParams.get('cursor'));
      return json({ ...result, items: result.items.map(response), offset: 0 });
    }
    if (request.method === 'POST' && url.pathname === '/triples/subjects/search') {
      const body = (await request.json()) as {
        patterns: { predicate: { value: string }; objects: SearchTerm[] }[];
        limit?: number;
        cursor?: string;
      };
      if (body.patterns.some((pattern) => pattern.objects.length === 0)) {
        return json({ message: 'objects must contain at least 1 elements' }, 400);
      }
      const subjects = [...bySubject.entries()].filter(([, graph]) =>
        body.patterns.every((pattern) =>
          graph.some(
            ({ triple }) =>
              triple.predicate === pattern.predicate.value &&
              pattern.objects.some((term) => matches(triple, term)),
          ),
        ),
      );
      const result = page(subjects, Math.min(body.limit ?? 50, MAX_PAGE_SIZE), body.cursor ?? null);
      return json({
        ...result,
        items: result.items.map(([subject, graph]) => ({
          subjectValueListId: subject,
          subject: { rawValue: subject },
          triples: graph.map(response),
        })),
      });
    }
    if (request.method === 'POST' && url.pathname === '/triples/transaction') {
      const body: unknown = await request.json();
      if ((body as { readonly dryRun?: boolean }).dryRun === true) {
        await options.beforeDryRun?.();
      }
      return transaction(request, body);
    }
    if (request.method === 'POST' && url.pathname === '/triples/batch') {
      // All or nothing, validated as a whole, as HealthyData's batch insert.
      const { items } = (await request.json()) as { items: TripleInput[] };
      const inserted: RdfTriple[] = items.map((item) => ({
        subject: item.subject.value,
        predicate: item.predicate.value,
        object: toObject(item.object),
      }));
      const violations =
        options.validate?.([...stored.map((item) => item.triple), ...inserted]) ?? [];
      if (violations.length > 0) {
        return json(
          { statusCode: 400, message: 'SHACL validation failed', errors: violations },
          400,
        );
      }
      inserted.forEach(add);
      reindex();
      return json({ succeeded: inserted.length, failed: 0 });
    }
    if (request.method === 'GET' && url.pathname === '/health') {
      return json({ status: 'ok' });
    }
    if (request.method === 'GET' && url.pathname === '/validation/capabilities') {
      return json({
        profile: 'memory',
        limits: { maxDataTriples: 1_000_000, mutationTimeoutMs: 10_000 },
      });
    }
    return json({ message: `No route ${request.method} ${url.pathname}` }, 404);
  }
}
