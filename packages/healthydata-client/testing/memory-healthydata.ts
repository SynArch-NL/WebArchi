// HealthyData in memory at the level of HTTP: the one stand-in for HealthyData of the unit tests of
// every package that talks to it (#324). It answers the routes that WebArchi calls: `GET /health`,
// `GET /triples` with its filters and `POST /triples/subjects/search` with every pattern, both paged
// by a keyset cursor (the key of the last item of a page) and with or without metadata as
// HealthyData answers them, `POST /triples/batch` all
// or nothing, `POST /triples/transaction` with its dry run and the hash of the touched subject
// graphs, `GET /validation/capabilities`, and `POST /validation/dataset`.
//
// Every answer and every request body is typed by the client that is generated from the contract
// snapshot (`../src/generated/`), except the capabilities and the transaction, which are still typed
// by hand in `../src/untyped.ts`: so a regenerated client whose types changed breaks this file's
// build, and for those two only the smoke run shows a change.
//
// HealthyData's contract promises no order of the triples and subjects that it reads. The memory
// answers them newest first, the reverse of the order in which they were written: a model is
// written in the order of its positions, so a reader that leaves a sort by position out reads the
// model backwards and fails its test instead of passing by the order of the writes.
//
// It does not validate with SHACL by itself: a test that needs validation passes `validate`, such as
// the SHACL helper of `@webarchi/semantic-install/testing`. With `clients`, it authenticates and
// authorises every call as HealthyData does since W5d (`TLS_CLIENT_CERT=required`, ADR-0015): by the
// client certificate alone, here a stand-in from {@link memoryCertificate}; without them it leaves
// authentication out, as a test of something else needs.

import { createHash } from 'node:crypto';

import { MAX_PAGE_SIZE } from '../src/api.ts';
import { ClientCertificate, type FetchDispatcher } from '../src/client-certificate.ts';
import type {
  CreateTripleDto,
  TripleBatchItemErrorResponseDto,
  TripleComponentDto,
  TripleResponseDto,
  TripleTransactionControllerExecuteData,
  TripleValueResponseDto,
  TriplesControllerCreateTripleBatchData,
  TriplesControllerCreateTripleBatchResponses,
  TriplesControllerFindSubjectGraphsData,
  TriplesControllerFindSubjectGraphsResponses,
  TriplesControllerFindTriplesData,
  TriplesControllerFindTriplesResponses,
  ValidationControllerAuditResponses,
} from '../src/generated/index.ts';
import type { TransactionResult, ValidationCapabilities } from '../src/untyped.ts';

/** A term of a stored triple: an IRI, or a literal with the IRI of its datatype. */
export type MemoryObject =
  | { readonly termType: 'iri'; readonly value: string }
  | { readonly termType: 'literal'; readonly value: string; readonly datatype: string };

/** A triple as the memory stores it; the same form as `RdfTriple` of `@webarchi/model-rdf`. */
export interface MemoryTriple {
  readonly subject: string;
  readonly predicate: string;
  readonly object: MemoryObject;
}

/** A stored triple with HealthyData's ID of it. */
export interface MemoryStored {
  readonly id: string;
  readonly triple: MemoryTriple;
}

/** HealthyData's scopes (its phase 1, ADR-0015). */
export type MemoryScope =
  | 'triples:read'
  | 'triples:write'
  | 'triples:transaction'
  | 'shapes:write'
  | 'validation:read'
  | 'validation:audit';

/** Every scope, for a client that may do everything, such as the installer. */
export const ALL_SCOPES: readonly MemoryScope[] = [
  'triples:read',
  'triples:write',
  'triples:transaction',
  'shapes:write',
  'validation:read',
  'validation:audit',
];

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

/** A violation as HealthyData reports it in `errors`. */
export interface MemoryViolation {
  readonly message: string;
  readonly focusNode?: string;
  readonly path?: string;
  readonly sourceShape?: string;
}

const SHACL = 'http://www.w3.org/ns/shacl#';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const XSD = 'http://www.w3.org/2001/XMLSchema#';
const XSD_STRING = `${XSD}string`;
const XSD_INT = `${XSD}int`;
const XSD_BOOLEAN = `${XSD}boolean`;

/** The capabilities of HealthyData `main` with its default limits. */
export const MEMORY_CAPABILITIES: ValidationCapabilities = {
  engine: 'shacl-engine',
  engineVersion: '1.1.3',
  profile: 'SHACL Core 1.0',
  limits: { maxDataTriples: 250_000, mutationTimeoutMs: 30_000 },
};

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

/** HealthyData's value tables (its ADR 0002): the table of each kind of term, with its ID. */
const TABLES: Readonly<Record<string, readonly [TripleValueResponseDto['dataType'], number]>> = {
  [`${XSD}short`]: ['dtShort', 1],
  [XSD_INT]: ['dtInt', 2],
  [`${XSD}long`]: ['dtLong', 3],
  [`${XSD}decimal`]: ['dtDecimal', 4],
  [`${XSD}integer`]: ['dtInteger', 5],
  [`${XSD}float`]: ['dtFloat', 6],
  [`${XSD}double`]: ['dtDouble', 7],
  [`${XSD}date`]: ['dtDate', 8],
  [`${XSD}time`]: ['dtTime', 9],
  [`${XSD}dateTime`]: ['dtDateTime', 10],
  [XSD_STRING]: ['dtString', 11],
  [XSD_BOOLEAN]: ['dtBoolean', 12],
  [`${XSD}hexBinary`]: ['dtBinary', 13],
};
const IRI_TABLE = ['dtIri', 14] as const;
const TYPED_LITERAL_TABLE = ['dtTypedLiteral', 15] as const;

/** A datatype as HealthyData names it in its metadata: `xsd:` for XML Schema, else the IRI. */
function datatypeToken(datatype: string): string {
  return datatype.startsWith(XSD) ? `xsd:${datatype.slice(XSD.length)}` : datatype;
}

/** The raw value of a term as HealthyData answers it: numbers and booleans as JSON values. */
function rawValue(term: MemoryObject): string | number | boolean {
  if (term.termType === 'literal' && term.datatype === XSD_INT) {
    return Number(term.value);
  }
  if (term.termType === 'literal' && term.datatype === XSD_BOOLEAN) {
    return term.value === 'true';
  }
  return term.value;
}

function matches(triple: MemoryTriple, searched: MemoryObject): boolean {
  return (
    triple.object.termType === searched.termType &&
    triple.object.value === searched.value &&
    (triple.object.termType === 'iri' ||
      (searched.termType === 'literal' && triple.object.datatype === searched.datatype))
  );
}

/**
 * A term of a write or a search as an RDF term: a datatype token such as `xsd:int` becomes its IRI,
 * and a literal without one is an `xsd:string`.
 * @throws Error for a term without its `termType` or `value`, which HealthyData refuses.
 */
function toObject(term: TripleComponentDto): MemoryObject {
  if (term.value === undefined || term.termType === undefined) {
    throw new BadRequest('A term needs its termType and value');
  }
  const value = String(term.value);
  if (term.termType === 'iri') {
    return { termType: 'iri', value };
  }
  const token = term.datatype ?? 'xsd:string';
  const datatype = token.startsWith('xsd:')
    ? `${XSD}${token.slice(4)}`
    : token.replace(/^<|>$/g, '');
  return { termType: 'literal', value, datatype };
}

/** A triple in the input form of a write (`CreateTriple`), as the memory stores it. */
export function memoryTriple(input: CreateTripleDto): MemoryTriple {
  const subject = toObject(input.subject);
  const predicate = toObject(input.predicate);
  return { subject: subject.value, predicate: predicate.value, object: toObject(input.object) };
}

class BadRequest extends Error {}

/** The identity of a triple: two writes of the same triple store it once, as HealthyData does. */
const tripleKey = ({ subject, predicate, object }: MemoryTriple): string =>
  `${subject}\u0000${predicate}\u0000${object.termType}\u0000${object.value}\u0000${
    object.termType === 'literal' ? object.datatype : ''
  }`;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/**
 * The `400` of a write that the shapes refuse, with the fields of HealthyData's report (#533); the
 * stand-in applies no shapes of its own, so it names none.
 */
const validationFailed = (violations: readonly MemoryViolation[]) => {
  const body: Omit<TripleBatchItemErrorResponseDto, 'errors'> & {
    errors: readonly MemoryViolation[];
  } = {
    statusCode: 400,
    message: 'SHACL validation failed',
    errors: violations,
    appliedShapeIds: [],
  };
  return json(body, 400);
};

export interface MemoryHealthyData {
  readonly fetch: typeof globalThis.fetch;
  /** The number of HTTP calls so far. */
  readonly calls: () => number;
  /** The most calls that were open at the same time. */
  readonly maxOpen: () => number;
  /** The stored triples with their IDs, in the order in which they were written. */
  readonly stored: () => readonly MemoryStored[];
  /** Inserts triples as another client would, outside any transaction of the test. */
  readonly insert: (triples: readonly MemoryTriple[]) => void;
  /** Deletes the triples that match, as another client would. */
  readonly remove: (matching: (triple: MemoryTriple) => boolean) => void;
  /** Every answered call, in order. */
  readonly audit: () => readonly MemoryAuditLine[];
}

export interface MemoryHealthyDataOptions {
  /** The time that every call takes, so that parallel calls overlap. */
  readonly latencyMs?: number;
  /**
   * The SHACL violations of the whole dataset after a write, or of the dataset as it is for
   * `POST /validation/dataset`; none by default.
   */
  readonly validate?: (
    triples: readonly MemoryTriple[],
  ) => readonly MemoryViolation[] | Promise<readonly MemoryViolation[]>;
  /** The answer of `GET /validation/capabilities`; {@link MEMORY_CAPABILITIES} by default. */
  readonly capabilities?: ValidationCapabilities;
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
  triples: readonly MemoryTriple[] = [],
  options: MemoryHealthyDataOptions = {},
): MemoryHealthyData {
  // Stored as given, also a triple twice: a test may store what HealthyData would not.
  let stored: MemoryStored[] = triples.map((triple, index) => ({ id: String(index + 1), triple }));
  let nextId = stored.length + 1;
  let bySubject = new Map<string, MemoryStored[]>();
  let keys = new Set<string>();
  /**
   * The key of each subject that was ever stored, in the order of its first write, kept when its
   * triples are deleted: HealthyData's ID of the subject's value, by which its search pages.
   */
  const subjectKeys = new Map<string, number>();
  const reindex = () => {
    bySubject = new Map();
    keys = new Set(stored.map((item) => tripleKey(item.triple)));
    for (const item of stored) {
      if (!subjectKeys.has(item.triple.subject)) {
        subjectKeys.set(item.triple.subject, subjectKeys.size + 1);
      }
      const list = bySubject.get(item.triple.subject);
      if (list === undefined) {
        bySubject.set(item.triple.subject, [item]);
      } else {
        list.push(item);
      }
    }
  };
  const add = (triple: MemoryTriple): void => {
    const key = tripleKey(triple);
    if (!keys.has(key)) {
      keys.add(key);
      stored.push({ id: String(nextId++), triple });
    }
  };
  reindex();
  const subjectKey = (subject: string): number => subjectKeys.get(subject) ?? 0;
  /** The ID of each value, as HealthyData's `valueList` gives one per distinct value. */
  const valueIds = new Map<string, string>();
  const valueListId = (key: string): string => {
    let id = valueIds.get(key);
    if (id === undefined) {
      id = String(valueIds.size + 1);
      valueIds.set(key, id);
    }
    return id;
  };
  let calls = 0;
  let open = 0;
  let maxOpen = 0;
  const audit: MemoryAuditLine[] = [];

  /**
   * A page of items in descending order of their keys, by a keyset cursor as HealthyData pages: the
   * cursor is the key of the last item of the page before, and the page takes the items after it. A
   * write between two pages therefore repeats nothing: what it adds has a newer key and is not
   * answered, and what it deletes does not move the cursor. The search skips nothing either, as a
   * subject keeps its key when its triples are deleted or written again. `GET /triples` does skip a
   * triple that a write replaces before its page is read: the new triple's ID is newer than the
   * cursor. HealthyData, which pages upwards by the ID, answers it on a later page instead.
   */
  const page = <T>(
    items: readonly T[],
    key: (item: T) => number,
    limit: number,
    cursor: string | undefined,
  ) => {
    const after = cursor === undefined ? items : items.filter((item) => key(item) < Number(cursor));
    const slice = after.slice(0, limit);
    const last = slice.at(-1);
    const next = after.length > limit && last !== undefined ? String(key(last)) : undefined;
    return { items: slice, limit, ...(next === undefined ? {} : { nextCursor: next }) };
  };

  /** A value as HealthyData answers it, with its RDF term only when asked for metadata. */
  function value(term: MemoryObject, includeMetadata: boolean): TripleValueResponseDto {
    const [dataType, dataTypeId] =
      term.termType === 'iri' ? IRI_TABLE : (TABLES[term.datatype] ?? TYPED_LITERAL_TABLE);
    const id = valueListId(
      term.termType === 'iri' ? `<${term.value}>` : `${term.value}^^${term.datatype}`,
    );
    return {
      valueListId: id,
      dataType,
      dataTypeId,
      rawValue: rawValue(term),
      ...(includeMetadata
        ? term.termType === 'iri'
          ? { rdfTermType: 'iri' as const }
          : { rdfTermType: 'literal' as const, rdfDatatype: datatypeToken(term.datatype) }
        : {}),
    };
  }

  function response(item: MemoryStored, includeMetadata: boolean): TripleResponseDto {
    const subject = value({ termType: 'iri', value: item.triple.subject }, includeMetadata);
    const predicate = value({ termType: 'iri', value: item.triple.predicate }, includeMetadata);
    const object = value(item.triple.object, includeMetadata);
    return {
      tripleId: item.id,
      subjectValueListId: subject.valueListId,
      predicateValueListId: predicate.valueListId,
      objectValueListId: object.valueListId,
      subject,
      predicate,
      object,
    };
  }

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
        const request = input instanceof Request ? input : new Request(input, init);
        const url = new URL(request.url);
        const failing = options.instead?.(request.clone());
        const access = await authorise(request.clone(), url.pathname, init?.dispatcher);
        const answered = failing ?? access.refusal ?? (await answerOrRefuse(request));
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
      items?: CreateTripleDto[];
      insert?: CreateTripleDto[];
      deleteTripleIds?: string[];
    } & Partial<CreateTripleDto>;
    const inserted = [
      ...(body.items ?? []),
      ...(body.insert ?? []),
      ...(body.subject === undefined ? [] : [body as CreateTripleDto]),
    ];
    const deletedIds = new Set(body.deleteTripleIds ?? []);
    return (
      inserted.some((item) =>
        isShapeTriple(
          String(item.subject.value),
          String(item.predicate.value),
          String(item.object.value),
        ),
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

  async function transaction(body: TripleTransactionControllerExecuteData['body']) {
    const { deleteTripleIds, insert, dryRun, expectedStateHash } = body;
    const ids = new Set(deleteTripleIds);
    const deleted = stored.filter((item) => ids.has(item.id));
    if (ids.size !== deleteTripleIds.length || deleted.length !== ids.size) {
      return json({ statusCode: 409, message: 'Deleted triples are missing or duplicated' }, 409);
    }
    const inserted = insert.map(memoryTriple);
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
    const violations = (await options.validate?.(after)) ?? [];
    const result = (committed: boolean): TransactionResult => ({
      dryRun: !committed,
      expectedStateHash: hash,
      deletedCount: deleted.length,
      insertedCount: inserted.length,
      validation: { valid: violations.length === 0, errors: violations, appliedShapeIds: [] },
    });
    if (dryRun === true) {
      options.afterDryRun?.();
      return json(result(false));
    }
    if (expectedStateHash === undefined) {
      return json({ statusCode: 400, message: 'expectedStateHash is required for a commit' }, 400);
    }
    if (violations.length > 0) {
      return validationFailed(violations);
    }
    stored = stored.filter((item) => !ids.has(item.id));
    // The deleted triples leave the index first: the change may write one of them again.
    reindex();
    inserted.forEach(add);
    reindex();
    return json(result(true));
  }

  async function answerOrRefuse(request: Request): Promise<Response> {
    try {
      return await answer(request);
    } catch (error: unknown) {
      if (error instanceof BadRequest) {
        return json({ statusCode: 400, message: error.message }, 400);
      }
      throw error;
    }
  }

  async function answer(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/triples') {
      const query = Object.fromEntries(url.searchParams) as Record<
        keyof NonNullable<TriplesControllerFindTriplesData['query']>,
        string | undefined
      >;
      const subject = query.subjectValue;
      const predicate = query.predicateValue;
      const limit = Math.min(Number(query.limit ?? 50), MAX_PAGE_SIZE);
      const includeMetadata = query.includeMetadata !== 'false';
      const items = (subject === undefined ? stored : (bySubject.get(subject) ?? []))
        .filter((item) => predicate === undefined || item.triple.predicate === predicate)
        .sort((a, b) => Number(b.id) - Number(a.id));
      const result = page(items, (item) => Number(item.id), limit, query.cursor);
      const body: TriplesControllerFindTriplesResponses[200] = {
        ...result,
        items: result.items.map((item) => response(item, includeMetadata)),
        offset: 0,
      };
      return json(body);
    }
    if (request.method === 'POST' && url.pathname === '/triples/subjects/search') {
      const search = (await request.json()) as TriplesControllerFindSubjectGraphsData['body'];
      if (search.patterns.some((pattern) => pattern.objects.length === 0)) {
        return json({ message: 'objects must contain at least 1 elements' }, 400);
      }
      const includeMetadata = search.includeMetadata !== false;
      const patterns = search.patterns.map((pattern) => ({
        predicate: toObject(pattern.predicate).value,
        objects: pattern.objects.map(toObject),
      }));
      const subjects = [...bySubject.entries()]
        .filter(([, graph]) =>
          patterns.every((pattern) =>
            graph.some(
              ({ triple }) =>
                triple.predicate === pattern.predicate &&
                pattern.objects.some((object) => matches(triple, object)),
            ),
          ),
        )
        .sort(([a], [b]) => subjectKey(b) - subjectKey(a));
      const result = page(
        subjects,
        ([subject]) => subjectKey(subject),
        Math.min(search.limit ?? 50, MAX_PAGE_SIZE),
        search.cursor,
      );
      const body: TriplesControllerFindSubjectGraphsResponses[200] = {
        ...result,
        items: result.items.map(([subject, graph]) => ({
          subjectValueListId: valueListId(`<${subject}>`),
          subject: value({ termType: 'iri', value: subject }, includeMetadata),
          triples: [...graph].reverse().map((item) => response(item, includeMetadata)),
        })),
      };
      return json(body);
    }
    if (request.method === 'POST' && url.pathname === '/triples/transaction') {
      const body = (await request.json()) as TripleTransactionControllerExecuteData['body'];
      if (body.dryRun === true) {
        await options.beforeDryRun?.();
      }
      return transaction(body);
    }
    if (request.method === 'POST' && url.pathname === '/triples/batch') {
      // All or nothing, validated as a whole, as HealthyData's batch insert.
      const { items } = (await request.json()) as TriplesControllerCreateTripleBatchData['body'];
      const inserted = items.map(memoryTriple);
      const violations =
        (await options.validate?.([...stored.map((item) => item.triple), ...inserted])) ?? [];
      if (violations.length > 0) {
        return validationFailed(violations);
      }
      inserted.forEach(add);
      reindex();
      const body: TriplesControllerCreateTripleBatchResponses[201] = {
        mode: 'all-or-nothing',
        total: inserted.length,
        succeeded: inserted.length,
        failed: 0,
        items: [],
      };
      return json(body, 201);
    }
    if (request.method === 'GET' && url.pathname === '/health') {
      return json({ status: 'ok' });
    }
    if (request.method === 'GET' && url.pathname === '/validation/capabilities') {
      return json(options.capabilities ?? MEMORY_CAPABILITIES);
    }
    if (request.method === 'POST' && url.pathname === '/validation/dataset') {
      const violations = (await options.validate?.(stored.map((item) => item.triple))) ?? [];
      // The report of the contract (#533), with the stand-in's violations as its results.
      const body: Omit<ValidationControllerAuditResponses[200], 'errors'> & {
        errors: readonly MemoryViolation[];
      } = { valid: violations.length === 0, errors: violations, appliedShapeIds: [] };
      return json(body);
    }
    return json({ statusCode: 404, message: `No route ${request.method} ${url.pathname}` }, 404);
  }
}
