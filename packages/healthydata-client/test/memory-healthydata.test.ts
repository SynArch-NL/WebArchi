// The HealthyData in memory of `testing/` (#324), through the generated client: the order of its
// reads, the metadata of its values, its transaction, and its validation. Its types are held by the
// typecheck: its answers are declared with the generated response types.

import { describe, expect, it } from 'vitest';

import {
  createHealthyDataApi,
  send,
  triplesControllerFindSubjectGraphs,
  triplesControllerFindTriples,
  tripleTransactionControllerExecute,
  validationControllerAudit,
  type ShapeValidationResponseDto,
  type SubjectGraphResponse,
  type TransactionResult,
  type TripleResponse,
} from '../src/index.ts';
import { memoryHealthyData, type MemoryTriple } from '../testing/index.ts';

const XSD = 'http://www.w3.org/2001/XMLSchema#';
const POSITION = 'https://example.org/position';
const TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const ITEM = 'https://example.org/Item';

/** Item `n` at position `n`, written in the order of its positions, as a model is. */
const item = (n: number): MemoryTriple[] => [
  {
    subject: `https://example.org/item/${String(n)}`,
    predicate: TYPE,
    object: { termType: 'iri', value: ITEM },
  },
  {
    subject: `https://example.org/item/${String(n)}`,
    predicate: POSITION,
    object: { termType: 'literal', value: String(n), datatype: `${XSD}int` },
  },
];

function setUp(triples: readonly MemoryTriple[], validate?: () => { message: string }[]) {
  const memory = memoryHealthyData(triples, validate === undefined ? {} : { validate });
  const api = createHealthyDataApi({ baseUrl: 'http://healthydata.test', fetch: memory.fetch });
  const search = (limit: number, cursor?: string, includeMetadata = false) =>
    send<{ items: SubjectGraphResponse[]; nextCursor?: string }>(
      'POST /triples/subjects/search',
      (signal) =>
        triplesControllerFindSubjectGraphs({
          client: api,
          body: {
            patterns: [
              {
                predicate: { termType: 'iri', value: TYPE },
                objects: [{ termType: 'iri', value: ITEM }],
              },
            ],
            limit,
            includeMetadata,
            ...(cursor === undefined ? {} : { cursor }),
          },
          signal,
        }),
      1000,
    );
  const find = (query: {
    subjectValue?: string;
    predicateValue?: string;
    includeMetadata?: boolean;
    limit?: number;
    cursor?: string;
  }) =>
    send<{ items: TripleResponse[]; nextCursor?: string }>(
      'GET /triples',
      (signal) => triplesControllerFindTriples({ client: api, query, signal }),
      1000,
    );
  const transaction = (body: Parameters<typeof tripleTransactionControllerExecute>[0]['body']) =>
    send<TransactionResult>(
      'POST /triples/transaction',
      (signal) => tripleTransactionControllerExecute({ client: api, body, signal }),
      1000,
    );
  return { memory, api, search, find, transaction };
}

const subjectsOf = (page: { items: SubjectGraphResponse[] }) =>
  page.items.map((graph) => String(graph.subject.rawValue).slice(-1));

describe('the HealthyData in memory', () => {
  it('reads subjects newest first, not in the order of their positions, across pages', async () => {
    const { search } = setUp([...item(1), ...item(2), ...item(3)]);
    const first = await search(2);
    expect(subjectsOf(first)).toEqual(['3', '2']);
    expect(first.nextCursor).toBeDefined();
    const second = await search(2, first.nextCursor);
    expect(subjectsOf(second)).toEqual(['1']);
    expect(second.nextCursor).toBeUndefined();
  });

  it('pages the search by the key of its last subject: a write between pages repeats and skips nothing', async () => {
    const { memory, search } = setUp([...item(1), ...item(2), ...item(3)]);
    const first = await search(2);
    expect(subjectsOf(first)).toEqual(['3', '2']);
    memory.insert([...item(4), ...item(5)]);
    // The last subject of the page goes too: the cursor still holds.
    memory.remove((triple) => triple.subject === 'https://example.org/item/2');
    const second = await search(2, first.nextCursor);
    expect(subjectsOf(second)).toEqual(['1']);
    expect(second.nextCursor).toBeUndefined();
  });

  it('keeps the keys of the other subjects when an unread subject is deleted between pages', async () => {
    const { memory, search } = setUp([...item(1), ...item(2), ...item(3), ...item(4)]);
    const first = await search(2);
    expect(subjectsOf(first)).toEqual(['4', '3']);
    memory.remove((triple) => triple.subject === 'https://example.org/item/1');
    const second = await search(2, first.nextCursor);
    expect(subjectsOf(second)).toEqual(['2']);
    expect(second.nextCursor).toBeUndefined();
  });

  it('keeps the key of an unread subject whose triples a transaction writes again between pages', async () => {
    const { memory, search, transaction } = setUp([...item(1), ...item(2), ...item(3)]);
    const first = await search(2);
    expect(subjectsOf(first)).toEqual(['3', '2']);
    const subject = { termType: 'iri' as const, value: 'https://example.org/item/1' };
    const change = {
      deleteTripleIds: memory
        .stored()
        .filter((stored) => stored.triple.subject === subject.value)
        .map((stored) => stored.id),
      insert: [
        {
          subject,
          predicate: { termType: 'iri' as const, value: TYPE },
          object: { termType: 'iri' as const, value: ITEM },
        },
        {
          subject,
          predicate: { termType: 'iri' as const, value: POSITION },
          object: { termType: 'literal' as const, value: '9', datatype: `${XSD}int` },
        },
      ],
    };
    const dryRun = await transaction({ ...change, dryRun: true });
    await transaction({ ...change, dryRun: false, expectedStateHash: dryRun.expectedStateHash });
    const second = await search(2, first.nextCursor);
    expect(subjectsOf(second)).toEqual(['1']);
    expect(second.nextCursor).toBeUndefined();
  });

  it('pages GET /triples by the ID of its last triple: a write between pages repeats nothing', async () => {
    const { memory, find } = setUp([...item(1), ...item(2), ...item(3)]);
    const first = await find({ predicateValue: POSITION, limit: 2 });
    expect(first.items.map((triple) => triple.object.rawValue)).toEqual([3, 2]);
    memory.insert(item(4));
    const second = await find({
      predicateValue: POSITION,
      limit: 2,
      ...(first.nextCursor === undefined ? {} : { cursor: first.nextCursor }),
    });
    expect(second.items.map((triple) => triple.object.rawValue)).toEqual([1]);
    expect(second.nextCursor).toBeUndefined();
  });

  it('answers the triples within a subject graph of the search newest first', async () => {
    const { search } = setUp(item(1));
    const [graph] = (await search(10)).items;
    expect(graph?.triples.map((triple) => triple.predicate.rawValue)).toEqual([POSITION, TYPE]);
  });

  it('reads the triples of GET /triples newest first', async () => {
    const { find } = setUp([...item(1), ...item(2)]);
    const page = await find({ predicateValue: POSITION });
    expect(page.items.map((triple) => triple.object.rawValue)).toEqual([2, 1]);
  });

  it('answers a search without includeMetadata with the RDF terms, as HealthyData does', async () => {
    const { api } = setUp(item(1));
    const page = await send<{ items: SubjectGraphResponse[] }>(
      'POST /triples/subjects/search',
      (signal) =>
        triplesControllerFindSubjectGraphs({
          client: api,
          body: {
            patterns: [
              {
                predicate: { termType: 'iri', value: TYPE },
                objects: [{ termType: 'iri', value: ITEM }],
              },
            ],
            limit: 10,
          },
          signal,
        }),
      1000,
    );
    expect(page.items[0]?.triples.map((triple) => 'rdfTermType' in triple.object)).toEqual([
      true,
      true,
    ]);
  });

  it('answers the RDF terms only with metadata, as HealthyData does', async () => {
    const { search, find } = setUp(item(1));
    const [bare] = (await search(10)).items;
    expect(bare?.triples.map((triple) => 'rdfTermType' in triple.object)).toEqual([false, false]);
    const full = await find({ subjectValue: 'https://example.org/item/1', includeMetadata: true });
    expect(full.items.map((triple) => triple.object)).toEqual([
      expect.objectContaining({
        dataType: 'dtInt',
        rawValue: 1,
        rdfTermType: 'literal',
        rdfDatatype: 'xsd:int',
      }),
      expect.objectContaining({ dataType: 'dtIri', rawValue: ITEM, rdfTermType: 'iri' }),
    ]);
  });

  it('keeps a triple that a transaction deletes and writes again', async () => {
    const { memory, transaction } = setUp(item(1));
    const [typeTriple] = memory.stored();
    const change = {
      deleteTripleIds: [typeTriple?.id ?? ''],
      insert: [
        {
          subject: { termType: 'iri' as const, value: 'https://example.org/item/1' },
          predicate: { termType: 'iri' as const, value: TYPE },
          object: { termType: 'iri' as const, value: ITEM },
        },
      ],
    };
    const dryRun = await transaction({ ...change, dryRun: true });
    await transaction({ ...change, dryRun: false, expectedStateHash: dryRun.expectedStateHash });
    expect(memory.stored().map((stored) => stored.triple)).toEqual([item(1)[1], item(1)[0]]);
  });

  it('refuses a commit whose touched subjects changed after its dry run', async () => {
    const { memory, transaction } = setUp(item(1));
    const change = { deleteTripleIds: [memory.stored()[0]?.id ?? ''], insert: [] };
    const dryRun = await transaction({ ...change, dryRun: true });
    memory.insert([
      {
        subject: 'https://example.org/item/1',
        predicate: TYPE,
        object: { termType: 'iri', value: `${ITEM}2` },
      },
    ]);
    await expect(
      transaction({ ...change, dryRun: false, expectedStateHash: dryRun.expectedStateHash }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('reports the violations of its validation in a dry run, refuses the commit, and audits', async () => {
    const violation = { message: 'Less than 1 values' };
    const { memory, api, transaction } = setUp(item(1), () => [violation]);
    const change = { deleteTripleIds: [memory.stored()[0]?.id ?? ''], insert: [] };
    const dryRun = await transaction({ ...change, dryRun: true });
    expect(dryRun.validation).toEqual({ valid: false, errors: [violation], appliedShapeIds: [] });
    await expect(
      transaction({ ...change, dryRun: false, expectedStateHash: dryRun.expectedStateHash }),
    ).rejects.toMatchObject({ status: 400, violations: [violation] });
    // The 400 of a write carries HealthyData's report fields (#533), the transaction's and the batch's.
    const refusal = {
      statusCode: 400,
      message: 'SHACL validation failed',
      errors: [violation],
      appliedShapeIds: [],
    };
    const post = async (path: string, body: unknown) => {
      const response = await memory.fetch(`http://healthydata.test${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    };
    await expect(
      post('/triples/transaction', {
        ...change,
        dryRun: false,
        expectedStateHash: dryRun.expectedStateHash,
      }),
    ).resolves.toEqual({ status: 400, body: refusal });
    await expect(
      post('/triples/batch', {
        items: [
          {
            subject: { termType: 'iri', value: 'https://example.org/item/2' },
            predicate: { termType: 'iri', value: TYPE },
            object: { termType: 'iri', value: ITEM },
          },
        ],
      }),
    ).resolves.toEqual({ status: 400, body: refusal });
    expect(memory.stored()).toHaveLength(2);
    const audit = await send<ShapeValidationResponseDto>(
      'POST /validation/dataset',
      (signal) => validationControllerAudit({ client: api, signal }),
      1000,
    );
    expect(audit).toEqual({ valid: false, errors: [violation], appliedShapeIds: [] });
  });
});
