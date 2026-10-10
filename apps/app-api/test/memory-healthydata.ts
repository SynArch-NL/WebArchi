// HealthyData in memory at the level of HTTP, for tests that count calls: `GET /triples` with
// its filters and `POST /triples/subjects/search` with every pattern, both paged with a cursor as
// HealthyData pages them. It answers raw values without metadata, as the app-api reads them.

import { XSD_BOOLEAN, XSD_INT, XSD_STRING, type RdfTriple } from '@webarchi/model-rdf';

interface Stored {
  readonly id: string;
  readonly triple: RdfTriple;
}

interface SearchTerm {
  readonly termType: 'iri' | 'literal';
  readonly value: string;
  readonly datatype?: string;
}

const DATATYPE_TOKENS: Readonly<Record<string, string>> = { 'xsd:string': XSD_STRING };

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

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export interface MemoryHealthyData {
  readonly fetch: typeof globalThis.fetch;
  /** The number of HTTP calls so far. */
  readonly calls: () => number;
  /** The most calls that were open at the same time. */
  readonly maxOpen: () => number;
}

export interface MemoryHealthyDataOptions {
  /** The time that every call takes, so that parallel calls overlap. */
  readonly latencyMs?: number;
}

export function memoryHealthyData(
  triples: readonly RdfTriple[],
  options: MemoryHealthyDataOptions = {},
): MemoryHealthyData {
  const stored: Stored[] = triples.map((triple, index) => ({ id: String(index + 1), triple }));
  const bySubject = new Map<string, Stored[]>();
  for (const item of stored) {
    const list = bySubject.get(item.triple.subject);
    if (list === undefined) {
      bySubject.set(item.triple.subject, [item]);
    } else {
      list.push(item);
    }
  }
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
    fetch: async (input) => {
      calls++;
      open++;
      maxOpen = Math.max(maxOpen, open);
      try {
        if (options.latencyMs !== undefined) {
          await new Promise((resolve) => setTimeout(resolve, options.latencyMs));
        }
        return await answer(input);
      } finally {
        open--;
      }
    },
  };

  async function answer(input: Parameters<typeof globalThis.fetch>[0]): Promise<Response> {
    const request = input instanceof Request ? input : new Request(input);
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/triples') {
      const subject = url.searchParams.get('subjectValue');
      const predicate = url.searchParams.get('predicateValue');
      const limit = Math.min(Number(url.searchParams.get('limit') ?? 50), 100);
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
      const result = page(subjects, Math.min(body.limit ?? 50, 100), body.cursor ?? null);
      return json({
        ...result,
        items: result.items.map(([subject, graph]) => ({
          subjectValueListId: subject,
          subject: { rawValue: subject },
          triples: graph.map(response),
        })),
      });
    }
    return json({ message: `No route ${request.method} ${url.pathname}` }, 404);
  }
}
