// The table of the versions that an operation expects (the editing package's `OWN_VERSIONS_OF`)
// against the operations contract: it decides every operation type and names no other, and every
// `expected` that a type's schema carries, wherever it is, comes back as an expectation of the
// object beside it. A new operation with a version, or a new place for one in an operation, fails
// here until the table knows it: without that, the edit after such an operation would meet the
// client's own change as a conflict.

import { expectations, NO_OBJECT_VERSIONS, OWN_VERSIONS_OF } from '@webarchi/editing';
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
      // A record or an object of any form (a model's JSON) has no properties to fill.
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
  return { type, sample, holders: holdersOf(sample) };
});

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
    'gives an expectation for every expected version of $type',
    ({ type, sample, holders }) => {
      if (NO_OBJECT[type] !== undefined) {
        expect(expectations(sample)).toEqual([]);
        return;
      }
      const wanted = holders.map((holder) => {
        const target = 'target' in holder ? holder.target : WITHOUT_TARGET[type]?.(holder);
        // An `expected` without a target beside it and without a decision above.
        expect(target, `the object of an expected version of ${type}`).toBeDefined();
        return { target, expected: holder.expected, type };
      });
      expect(expectations(sample).sort(byExpected)).toEqual(wanted.sort(byExpected));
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
