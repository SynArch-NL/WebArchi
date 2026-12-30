// The last change of the open model that the tab knows (ADR-0019, #586): what makes a change known, what
// only brings the model's last change, and when changes may have been missed.

import type { LastChange } from '@webarchi/app-api-client';
import { beforeEach, describe, expect, it } from 'vitest';

import { nextEventSequence, queryKeys } from '../src/api/queries.ts';
import { createQueryClient } from '../src/api/queryClient.ts';
import { KnownChange, knownChangeOf } from '../src/editing/knownChange.ts';

const change = (second: number): LastChange => ({
  by: 'someone',
  at: new Date(Date.UTC(2026, 11, 28, 10, 0, second)).toISOString(),
  operation: 'rename',
});
const [FIRST, SECOND, THIRD] = [change(1), change(2), change(3)] as const;

/** The stream that is open, if any. */
let open: string | undefined;
/** How many reads of the model have failed. */
let failed: number;
let known: KnownChange;
beforeEach(() => {
  open = undefined;
  failed = 0;
  known = new KnownChange(
    () => open,
    () => failed,
  );
});
/** The stream opens, with the model's last change; whether changes were missed. */
const opens = (id: string, last: LastChange | null) => {
  open = id;
  return known.opened(last);
};
const breaks = () => {
  open = undefined;
};

describe('what the hello of a stream is compared with', () => {
  it('is nothing as long as nothing was read of the model', () => {
    expect(opens('S1', FIRST)).toBe(false);
  });

  it('is the last change of the first answer about the model', () => {
    expect(known.answered(FIRST, 0)).toBe(false);
    expect(opens('S1', FIRST)).toBe(false);
    breaks();
    expect(opens('S2', SECOND)).toBe(true);
  });

  it('is none for a model that was never changed, which is not the same as nothing known', () => {
    expect(known.answered(null, 0)).toBe(false);
    expect(opens('S1', null)).toBe(false);
    breaks();
    expect(opens('S2', FIRST)).toBe(true);
  });

  it('is the last change of the hello before, whether changes were missed then or not', () => {
    known.answered(FIRST, 0);
    expect(opens('S1', SECOND)).toBe(true);
    breaks();
    expect(opens('S2', SECOND)).toBe(false);
  });

  it('is the last change that the stream told', () => {
    opens('S1', FIRST);
    known.told(SECOND);
    breaks();
    expect(opens('S2', SECOND)).toBe(false);
    breaks();
    expect(opens('S3', FIRST)).toBe(true);
  });

  it('is still the last change that the stream told, after it told of the access', () => {
    opens('S1', FIRST);
    known.told(SECOND);
    known.accessTold();
    breaks();
    expect(opens('S2', SECOND)).toBe(false);
  });
});

describe('an own edit', () => {
  it('is known when the stream that it named is open at its answer', () => {
    opens('S1', FIRST);
    known.own(SECOND, 'S1');
    breaks();
    expect(opens('S2', SECOND)).toBe(false);
  });

  it.each([
    ['before the stream opened', undefined, undefined],
    ['before the stream opened, and answered after it', undefined, 'S1'],
    ['under a stream that broke before its answer', 'S1', undefined],
    ['under a stream before the one that is open at its answer', 'S0', 'S1'],
  ])('that was sent %s does not hide what was missed before it', (_when, named, atAnswer) => {
    opens('S1', FIRST);
    open = atAnswer;
    known.own(THIRD, named);
    breaks();
    expect(opens('S2', THIRD)).toBe(true);
  });

  it('is not known any more when the stream tells of the access, as it may have dropped a change before it', () => {
    opens('S1', FIRST);
    known.told(SECOND);
    known.own(THIRD, 'S1');
    known.accessTold();
    breaks();
    expect(opens('S2', THIRD)).toBe(true);
    // Without an own edit nothing is lost by it.
    known.accessTold();
    breaks();
    expect(opens('S3', THIRD)).toBe(false);
  });

  it('that says nothing of a last change leaves the one known', () => {
    opens('S1', FIRST);
    known.own(undefined, 'S1');
    breaks();
    expect(opens('S2', FIRST)).toBe(false);
  });
});

describe('an own edit that is answered after a read of the model failed (#607)', () => {
  /** The own edit, answered under the open stream that it named. */
  const edited = () => {
    opens('S1', FIRST);
    failed += 1;
    known.own(SECOND, 'S1');
  };

  it('does not hide what no stream told, which the next answer about the model finds, once', () => {
    edited();
    expect(known.answered(SECOND, failed)).toBe(true);
    breaks();
    expect(opens('S2', SECOND)).toBe(false);
  });

  it('does not either when the stream tells of a change after it, or another own edit follows', () => {
    edited();
    known.told(THIRD);
    known.own(THIRD, 'S1');
    expect(known.answered(THIRD, failed)).toBe(true);
    breaks();
    expect(opens('S2', THIRD)).toBe(false);
  });

  it('leaves it to the `hello` when that comes before the answer, and what is told then is known', () => {
    edited();
    breaks();
    expect(opens('S2', SECOND)).toBe(true);
    known.told(THIRD);
    expect(known.answered(THIRD, failed)).toBe(false);
  });

  it('puts in doubt again after that `hello`, as the model was not answered yet', () => {
    edited();
    breaks();
    opens('S2', SECOND);
    known.own(THIRD, 'S2');
    expect(known.answered(THIRD, failed)).toBe(true);
  });

  it('counts again once an answer after the failure was compared, and not before', () => {
    edited();
    known.answered(SECOND, failed);
    known.own(THIRD, 'S1');
    breaks();
    expect(opens('S2', THIRD)).toBe(false);
    // The answer that is compared may be one from before the last failure.
    failed += 2;
    known.answered(THIRD, failed - 1);
    known.own(FIRST, 'S2');
    breaks();
    expect(opens('S3', FIRST)).toBe(true);
  });

  it('is what matters: a change that the stream tells while the read fails is known', () => {
    opens('S1', FIRST);
    failed += 1;
    known.told(SECOND);
    expect(known.answered(SECOND, failed)).toBe(false);
  });
});

describe('an answer about the model that is compared', () => {
  it.each([
    ['while the stream is away', breaks],
    ['while the stream is open, which did not tell of it', () => undefined],
  ])('tells of what was missed %s, once', (_when, before) => {
    opens('S1', FIRST);
    before();
    expect(known.answered(SECOND, 0)).toBe(true);
    expect(known.answered(SECOND, 0)).toBe(false);
    breaks();
    expect(opens('S2', SECOND)).toBe(false);
  });

  it('that finds an own edit known does not keep it known when the stream tells of the access', () => {
    opens('S1', FIRST);
    known.own(SECOND, 'S1');
    failed += 1;
    expect(known.answered(SECOND, failed)).toBe(false);
    known.accessTold();
    breaks();
    expect(opens('S2', SECOND)).toBe(true);
  });

  it('hides nothing when its read began before what the stream told', () => {
    opens('S1', SECOND);
    expect(known.answered(FIRST, 0)).toBe(true);
    breaks();
    expect(opens('S2', SECOND)).toBe(true);
  });
});

describe('the first reads of a model that opens (#656)', () => {
  /** When reads began: with the opening of the model, and once a change was known. */
  let early: number;
  const later = () => nextEventSequence();
  beforeEach(() => {
    early = nextEventSequence();
  });

  it('make known what the first of them holds, and the others that hold it miss nothing', () => {
    expect([known.read(FIRST, early), known.read(FIRST, early)]).toEqual([false, false]);
    expect(known.answered(FIRST, 0)).toBe(false);
    expect(opens('S1', FIRST)).toBe(false);
    expect(known.read(FIRST, early)).toBe(false);
  });

  it.each([
    ['a later one', FIRST, SECOND, { later: SECOND, before: FIRST }],
    ['one before it', SECOND, FIRST, { later: SECOND, before: FIRST }],
    ['one, and the first none', null, FIRST, { later: FIRST, before: null }],
    ['none, and the first one', FIRST, null, { later: FIRST, before: null }],
  ])(
    'miss a change when another holds %s, and the later is known then',
    (_, one, other, expected) => {
      known.read(one, early);
      expect(known.read(other, early)).toBe(true);
      expect(known.answered(expected.later, 0)).toBe(false);
      // What is read again holds it, so only an answer from before still tells of something missed.
      expect(known.read(expected.later, later())).toBe(false);
      expect(known.read(other, early)).toBe(other === expected.before);
      expect(opens('S1', expected.later)).toBe(false);
    },
  );

  it('miss nothing when they hold the one known first, whatever the stream told since', () => {
    known.read(FIRST, early);
    opens('S1', FIRST);
    known.told(SECOND);
    expect(known.read(FIRST, early)).toBe(false);
    known.told(THIRD);
    expect(known.read(FIRST, early)).toBe(false);
    breaks();
    expect(opens('S2', THIRD)).toBe(false);
  });

  it('are compared with a `hello` that came before all of them', () => {
    opens('S1', SECOND);
    expect(known.read(SECOND, early)).toBe(false);
    expect(known.read(FIRST, early)).toBe(true);
  });

  it('leave what a later read holds beyond the change known to the stream, or to the next `hello`', () => {
    known.read(FIRST, early);
    expect(known.read(SECOND, later())).toBe(false);
    expect(opens('S1', SECOND)).toBe(true);
    known.told(THIRD);
    // A read that began before what the stream told, and that it did not concern.
    expect(known.read(SECOND, later())).toBe(false);
  });

  it('miss nothing by an own edit while one is under way, from before it or after it', () => {
    known.read(FIRST, early);
    opens('S1', FIRST);
    known.own(SECOND, 'S1');
    expect([known.read(FIRST, early), known.read(SECOND, early)]).toEqual([false, false]);
    known.own(THIRD, 'S1');
    expect(known.read(FIRST, early)).toBe(false);
  });

  it('are found by the `hello` when the times of two changes lie the other way round', () => {
    // The later change of the two has the earlier time.
    known.read(SECOND, early);
    expect(known.read(FIRST, early)).toBe(true);
    expect(opens('S1', FIRST)).toBe(true);
  });
});

describe('the last change known of a model', () => {
  it('is one for a model, and stays while the client keeps what it read of it', () => {
    const client = createQueryClient({});
    const one = knownChangeOf(client, 'one');
    expect(knownChangeOf(client, 'one')).toBe(one);
    expect(knownChangeOf(client, 'other')).not.toBe(one);
    expect(knownChangeOf(createQueryClient({}), 'one')).not.toBe(one);
    client.removeQueries({ queryKey: queryKeys.model('one') });
    expect(knownChangeOf(client, 'one')).not.toBe(one);
    client.clear();
  });

  it('is in doubt from a failed read of it until an answer after that is compared, not until it came', async () => {
    const client = createQueryClient({});
    const queryKey = queryKeys.model('one');
    const last = knownChangeOf(client, 'one');
    last.answered(FIRST, 0);
    const read = (queryFn: () => Promise<unknown>) =>
      client.query({ queryKey, queryFn, retry: false, staleTime: 0 });
    await expect(read(() => Promise.reject(new Error('starting')))).rejects.toThrow('starting');
    await read(() => Promise.resolve({ lastChange: SECOND }));
    expect(client.getQueryState(queryKey)?.status).toBe('success');
    // Without the doubt, what the stream tells next is known, and the answer finds no difference.
    last.own(SECOND, 'S1');
    last.told(SECOND);
    expect(last.answered(SECOND, client.getQueryState(queryKey)?.errorUpdateCount ?? 0)).toBe(true);
    client.clear();
  });
});
