// HealthyData in memory at the level of HTTP, for tests that count calls or write: `GET /triples`
// with its filters and `POST /triples/subjects/search` with every pattern, both paged with a cursor
// as HealthyData pages them, and `POST /triples/transaction` with its dry run, mutation token, and
// hash of the touched subject graphs. It answers raw values without metadata, as the app-api reads
// them. It does not validate with SHACL: a test that needs a refusal passes `validate`.

import { createHash } from 'node:crypto';

import { MAX_PAGE_SIZE } from '@webarchi/healthydata-client';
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
}

export interface MemoryHealthyDataOptions {
  /** The time that every call takes, so that parallel calls overlap. */
  readonly latencyMs?: number;
  /** HealthyData's `TRIPLE_MUTATION_TOKEN`; without it, every transaction answers 403. */
  readonly mutationToken?: string;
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
    insert(added) {
      added.forEach(add);
      reindex();
    },
    remove(matching) {
      stored = stored.filter((item) => !matching(item.triple));
      reindex();
    },
    fetch: async (input) => {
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
        return await answer(input);
      } finally {
        open--;
      }
    },
  };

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
    if (
      options.mutationToken === undefined ||
      request.headers.get('x-triple-mutation-token') !== options.mutationToken
    ) {
      return json({ statusCode: 403, message: 'Invalid triple mutation token' }, 403);
    }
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

  async function answer(input: Parameters<typeof globalThis.fetch>[0]): Promise<Response> {
    const request = input instanceof Request ? input : new Request(input);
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
    if (request.method === 'GET' && url.pathname === '/validation/capabilities') {
      return json({
        profile: 'memory',
        limits: { maxDataTriples: 1_000_000, mutationTimeoutMs: 10_000 },
      });
    }
    return json({ message: `No route ${request.method} ${url.pathname}` }, 404);
  }
}
