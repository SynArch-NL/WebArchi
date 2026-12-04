// The table of the versions that an operation expects (the editing package's `OWN_VERSIONS_OF`)
// against the operations contract: it decides every operation type and names no other, and every
// `expected` that a type's schema carries, wherever it is, comes back as an expectation of the
// object beside it, and is replaced by the version after the client's own edit of that object. A
// new operation with a version, or a new place for one in an operation, fails here until the table
// knows it: without that, the edit after such an operation would meet the client's own change as a
// conflict.
//
// The versions are looked for in a sample filled from each schema. A sample cannot hold every
// form of a schema (a record has no fixed keys, a union is filled with one alternative, and an
// `expected` that may be null is filled with null), so every place where a schema has an
// `expected`, read from the schema itself, must be a place where the sample holds one: an
// `expected` in a form that the sample does not reach fails here, rather than passing unseen.

import { expectations, NO_OBJECT_VERSIONS, OWN_VERSIONS_OF, OwnVersions } from '@webarchi/editing';
import { describe, expect, it } from 'vitest';

import { SingleOperation } from '../src/models/operations-contract.ts';

interface Schema {
  readonly type?: string;
  readonly const?: unknown;
  readonly anyOf?: readonly Schema[];
  readonly properties?: Readonly<Record<string, Schema>>;
  readonly items?: Schema;
  readonly minimum?: number;
}

/** An operation as the editing package takes it: the generated client's type of the contract. */
type Operation = Parameters<typeof expectations>[0];

const schemas = SingleOperation.anyOf as unknown as readonly Schema[];

const typeOf = (schema: Schema): string => {
  const type = schema.properties?.type?.const;
  if (typeof type !== 'string') {
    throw new Error('An operation of the contract has no type');
  }
  return type;
};

/**
 * An operation of a schema with everything it can carry: every optional property, two items in
 * every list, the last alternative of a union (an object with an ID rather than the model), and a
 * string of its own for every text, so that each `expected` and each ID is told apart. It is no
 * valid request (the texts match no pattern); it has the form that the table reads.
 */
function sampleOf(schema: Schema, key: string, counter: { next: number }): unknown {
  if ('const' in schema) {
    return schema.const;
  }
  if (schema.anyOf !== undefined) {
    const last = schema.anyOf.at(-1);
    if (last === undefined) {
      throw new Error(`An empty union at ${key}`);
    }
    return sampleOf(last, key, counter);
  }
  switch (schema.type) {
    case 'object':
      // A record or an object of any form (a model's JSON) has no properties to fill: an
      // `expected` in one is caught by the places of the schema, below.
      return Object.fromEntries(
        Object.entries(schema.properties ?? {}).map(([name, property]) => [
          name,
          sampleOf(property, name, counter),
        ]),
      );
    case 'array': {
      if (schema.items === undefined) {
        throw new Error(`A list without items at ${key}`);
      }
      return [sampleOf(schema.items, key, counter), sampleOf(schema.items, key, counter)];
    }
    case 'string':
      counter.next += 1;
      return `${key}-${String(counter.next)}`;
    case 'integer':
    case 'number':
      return schema.minimum ?? 0;
    case 'boolean':
      return true;
    case 'null':
      return null;
    default:
      throw new Error(`A schema at ${key} that this test cannot fill: ${JSON.stringify(schema)}`);
  }
}

type Holder = Readonly<Record<string, unknown>> & { readonly expected: string };

/** Every object of a value that carries an `expected`, at any depth. */
function holdersOf(value: unknown): Holder[] {
  if (Array.isArray(value)) {
    return value.flatMap(holdersOf);
  }
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  const object = value as Record<string, unknown>;
  const below = Object.values(object).flatMap(holdersOf);
  return typeof object.expected === 'string' ? [object as Holder, ...below] : below;
}

/** The places of a value where an object carries an `expected`, the items of a list as one. */
function placesIn(value: unknown, place: string): string[] {
  if (Array.isArray(value)) {
    return [...new Set(value.flatMap((item) => placesIn(item, `${place}[]`)))];
  }
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  const object = value as Record<string, unknown>;
  const below = Object.entries(object).flatMap(([name, property]) =>
    placesIn(property, `${place}.${name}`),
  );
  return typeof object.expected === 'string' ? [`${place}.expected`, ...below] : below;
}

/** The keywords of a schema whose value is data, not a schema. */
const DATA_KEYWORDS = new Set(['const', 'enum', 'default', 'examples', 'required']);

/**
 * The places where a schema has a property `expected`, in every form it can take: every
 * alternative of a union, the values of a record, and whatever other keyword holds a schema. A
 * place that two alternatives share is given twice, as the sample holds one of them only.
 */
function placesOf(schema: unknown, place: string): string[] {
  if (Array.isArray(schema)) {
    return schema.flatMap((each) => placesOf(each, place));
  }
  if (typeof schema !== 'object' || schema === null) {
    return [];
  }
  return Object.entries(schema).flatMap(([keyword, value]) => {
    if (DATA_KEYWORDS.has(keyword)) {
      return [];
    }
    if (keyword === 'properties') {
      return Object.entries(value as Record<string, unknown>).flatMap(([name, property]) => [
        ...(name === 'expected' ? [`${place}.expected`] : []),
        ...placesOf(property, `${place}.${name}`),
      ]);
    }
    if (keyword === 'patternProperties') {
      return Object.values(value as Record<string, unknown>).flatMap((property) =>
        placesOf(property, `${place}.*`),
      );
    }
    if (keyword === 'additionalProperties') {
      return placesOf(value, `${place}.*`);
    }
    return placesOf(value, keyword === 'items' ? `${place}[]` : place);
  });
}

/** A value with the `expected` of every object that carries one as `after` gives it. */
function withVersions(value: unknown, after: (expected: string) => string): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => withVersions(item, after));
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([name, property]) => [
      name,
      name === 'expected' && typeof property === 'string'
        ? after(property)
        : withVersions(property, after),
    ]),
  );
}

/**
 * The object whose version an `expected` is when no `target` stands beside it: a decision per
 * operation type, so that a new one of this form fails here until it is decided.
 */
const WITHOUT_TARGET: Readonly<Record<string, ((holder: Holder) => unknown) | undefined>> = {
  setPurpose: () => ({ kind: 'model' }),
  setArmSettings: () => ({ kind: 'model' }),
  setAppearanceDefaults: () => ({ kind: 'model' }),
  createProfile: (holder) => ({ kind: 'concept', id: holder.id }),
};

/**
 * The types whose `expected` is no version of an object, each with its reason: the table gives
 * them no expectation on purpose.
 */
const NO_OBJECT: Readonly<Record<string, string | undefined>> = {
  replaceModel:
    'It expects the version of the whole content of the model, which no object has and no ' +
    'answer gives.',
};

const cases = schemas.map((schema) => {
  const type = typeOf(schema);
  const sample = sampleOf(schema, type, { next: 0 }) as Operation;
  return { type, schema, sample, holders: holdersOf(sample) };
});

/** The object whose version a holder of a sample expects. */
const targetOf = (type: string, holder: Holder): unknown =>
  'target' in holder ? holder.target : WITHOUT_TARGET[type]?.(holder);

const byExpected = (a: { expected: string }, b: { expected: string }): number =>
  a.expected.localeCompare(b.expected);

describe('the table of the versions that an operation expects', () => {
  it('decides every operation type of the contract', () => {
    const undecided = cases.map(({ type }) => type).filter((type) => !(type in OWN_VERSIONS_OF));
    expect(undecided).toEqual([]);
  });

  it('names no operation type the contract does not have', () => {
    const types = new Set(cases.map(({ type }) => type));
    const unknown = Object.keys(OWN_VERSIONS_OF).filter((type) => !types.has(type));
    expect(unknown).toEqual([]);
  });

  it('is held against samples that carry the versions of the contract', () => {
    // The samples are filled from the schemas: were the contract to change its form so that they
    // carry nothing, the tests below would pass on nothing.
    const counts = Object.fromEntries(cases.map(({ type, holders }) => [type, holders.length]));
    expect(counts).toMatchObject({
      rename: 1,
      setAppearanceDefaults: 1,
      setBounds: 2,
      setConnectionEnds: 4,
      createProfile: 2,
      setPropertyLists: 2,
      replaceModel: 1,
      createElement: 0,
    });
    expect(cases.filter(({ holders }) => holders.length > 0).length).toBeGreaterThan(30);
  });

  it.each(cases)(
    'has a sample of $type that holds every expected version of its schema',
    ({ schema, sample }) => {
      expect(placesIn(sample, '').sort()).toEqual(placesOf(schema, '').sort());
    },
  );

  it('finds an expected version in the forms of a schema that a sample does not hold', () => {
    const versioned = {
      type: 'object',
      properties: { expected: { type: 'string' } },
    };
    const nullable = { anyOf: [{ type: 'string' }, { type: 'null' }] };
    const forms: Readonly<Record<string, Schema>> = {
      record: {
        type: 'object',
        properties: { positions: { type: 'object', patternProperties: { '^.*$': versioned } } },
      } as Schema,
      'first alternative': {
        type: 'object',
        properties: { end: { anyOf: [versioned, { type: 'null' }] } },
      },
      'both alternatives': {
        type: 'object',
        properties: { end: { anyOf: [versioned, versioned] } },
      },
      nullable: { type: 'object', properties: { expected: nullable } },
    };
    for (const [form, schema] of Object.entries(forms)) {
      const sample = sampleOf(schema, form, { next: 0 });
      expect(placesOf(schema, '').length, form).toBeGreaterThan(0);
      expect(placesIn(sample, '').sort(), form).not.toEqual(placesOf(schema, '').sort());
    }
  });

  it.each(cases)(
    'gives an expectation for every expected version of $type',
    ({ type, sample, holders }) => {
      if (NO_OBJECT[type] !== undefined) {
        expect(expectations(sample)).toEqual([]);
        return;
      }
      const wanted = holders.map((holder) => {
        const target = targetOf(type, holder);
        // An `expected` without a target beside it and without a decision above.
        expect(target, `the object of an expected version of ${type}`).toBeDefined();
        return { target, expected: holder.expected, type };
      });
      expect(expectations(sample).sort(byExpected)).toEqual(wanted.sort(byExpected));
    },
  );

  it.each(cases)(
    "replaces every expected version of $type by the one after the client's own edit",
    ({ type, sample, holders }) => {
      // An own rename of every object whose version the sample expects: a rename changes one
      // field that it names, and no operation depends on that, so every type is moved on over it.
      const own = new OwnVersions();
      const after = (expected: string): string => `${expected}-after`;
      for (const holder of holders) {
        const target = (targetOf(type, holder) ?? { kind: 'model' }) as Extract<
          Operation,
          { type: 'rename' }
        >['target'];
        own.record({ type: 'rename', target, name: 'x', expected: holder.expected }, [
          { target, version: after(holder.expected) },
        ]);
      }
      const moved = NO_OBJECT[type] === undefined ? withVersions(sample, after) : sample;
      expect(own.rebase(sample)).toEqual(moved);
    },
  );

  it('gives no object versions only to a type that carries none, or with a reason', () => {
    const table = OWN_VERSIONS_OF as Readonly<Record<string, unknown>>;
    const without = cases
      .filter(({ type }) => table[type] === NO_OBJECT_VERSIONS)
      .filter(({ type, holders }) => holders.length > 0 && NO_OBJECT[type] === undefined)
      .map(({ type }) => type);
    expect(without).toEqual([]);
    // And a reason stands only for a type that has an `expected` and no expectation.
    for (const type of Object.keys(NO_OBJECT)) {
      expect(table[type], type).toBe(NO_OBJECT_VERSIONS);
      expect(cases.find((each) => each.type === type)?.holders.length, type).toBeGreaterThan(0);
    }
  });
});
