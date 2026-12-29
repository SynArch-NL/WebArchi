// The last change of the open model that the tab knows (ADR-0019, #586): what makes a change known, what
// only brings the model's last change, and when changes may have been missed.

import type { LastChange } from '@webarchi/app-api-client';
import { beforeEach, describe, expect, it } from 'vitest';

import { queryKeys } from '../src/api/queries.ts';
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
let known: KnownChange;
beforeEach(() => {
  open = undefined;
  known = new KnownChange(() => open);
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
    expect(known.answered(FIRST)).toBe(false);
    expect(opens('S1', FIRST)).toBe(false);
    breaks();
    expect(opens('S2', SECOND)).toBe(true);
  });

  it('is none for a model that was never changed, which is not the same as nothing known', () => {
    expect(known.answered(null)).toBe(false);
    expect(opens('S1', null)).toBe(false);
    breaks();
    expect(opens('S2', FIRST)).toBe(true);
  });

  it('is the last change of the hello before, whether changes were missed then or not', () => {
    known.answered(FIRST);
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

describe('an answer about the model that is compared', () => {
  it('tells of what was missed while the stream is away, once', () => {
    opens('S1', FIRST);
    breaks();
    expect(known.answered(SECOND)).toBe(true);
    expect(known.answered(SECOND)).toBe(false);
    expect(opens('S2', SECOND)).toBe(false);
  });

  it('leaves what an open stream told: the read may have begun before', () => {
    opens('S1', SECOND);
    expect(known.answered(FIRST)).toBe(true);
    breaks();
    expect(opens('S2', SECOND)).toBe(false);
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
});
