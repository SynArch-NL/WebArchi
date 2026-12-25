// The one cache of what the app-api looks up of its users (#316), of which the authentication makes
// one for the signed-in users (performance plan F2, #246) and the access data one for their roles on
// models (F1, #245): requests that arrive together share one lookup, an answer is kept for its time
// from when it was asked, and a lookup under way when the instance's own write forgets it keeps
// nothing, so an answer of before the write never comes back. After a write whose outcome is not
// known, and while one outside the queue runs, nothing is kept. That the users and the roles are
// kept so, and for how long each, is in authentication.test.ts and access-data.test.ts.

import { describe, expect, it } from 'vitest';

import { createLookupCache, LOOKUPS_KEPT } from '../src/access/lookup-cache.ts';

const KEPT_MS = 5_000;

/** A cache by two texts whose lookups the test answers, one by one, on a clock that it sets. */
function controlled() {
  const asked: {
    readonly key: string;
    answer(value: string | undefined): void;
    fail(error: Error): void;
  }[] = [];
  const clock = { now: 0 };
  const cache = createLookupCache({
    lookup: (user: string, model: string) =>
      new Promise<string | undefined>((resolve, reject) => {
        asked.push({ key: `${user} ${model}`, answer: resolve, fail: reject });
      }),
    keptMs: KEPT_MS,
    now: () => clock.now,
  });
  const get = async (user = 'ann', model = 'm1') => (await cache.get(user, model)).value;
  return { asked, cache, clock, get };
}

describe('the kept lookups', () => {
  it('asks once for requests that arrive together', async () => {
    const { asked, get } = controlled();
    const together = Promise.all([1, 2, 3].map(() => get()));
    expect(asked).toHaveLength(1);
    asked[0]?.answer('editor');
    expect(await together).toEqual(['editor', 'editor', 'editor']);
  });

  it('keeps an answer for its time from when it was asked, not from when it came', async () => {
    const { asked, cache, clock, get } = controlled();
    clock.now = 100;
    const slow = cache.get('ann', 'm1');
    clock.now = 3_000;
    asked[0]?.answer('reader');
    expect(await slow).toEqual({ value: 'reader', asked: 100, until: 100 + KEPT_MS });
    clock.now = 100 + KEPT_MS - 1;
    expect(await get()).toBe('reader');
    expect(asked).toHaveLength(1);
    clock.now = 100 + KEPT_MS;
    const later = get();
    expect(asked).toHaveLength(2);
    asked[1]?.answer(undefined);
    expect(await later).toBeUndefined();
  });

  it('keeps an answer of nothing too', async () => {
    const { asked, get } = controlled();
    const first = get();
    asked[0]?.answer(undefined);
    expect(await first).toBeUndefined();
    expect(await get()).toBeUndefined();
    expect(asked).toHaveLength(1);
  });

  it('tells its keys apart by each of their texts', async () => {
    const { asked, get } = controlled();
    void get('a b', 'c');
    void get('a', 'b c');
    void get('a', 'b\nc');
    void get('a\nb', 'c');
    expect(asked).toHaveLength(4);
    asked[1]?.answer('owner');
    expect(await get('a', 'b c')).toBe('owner');
    expect(asked).toHaveLength(4);
  });

  it.each<[string, (cache: ReturnType<typeof controlled>['cache']) => void]>([
    [
      'its key',
      (cache) => {
        cache.forget('ann', 'm1');
      },
    ],
    [
      'everything',
      (cache) => {
        cache.forgetAll();
      },
    ],
  ])('keeps nothing of a lookup under way when it forgets %s', async (_what, forget) => {
    const { asked, cache, get } = controlled();
    // A lookup begins, a write changes what it reads, and it then answers what was there before,
    // after the lookup that began after the write.
    const before = get();
    forget(cache);
    const after = get();
    expect(asked).toHaveLength(2);
    asked[1]?.answer(undefined);
    expect(await after).toBeUndefined();
    asked[0]?.answer('owner');
    expect(await before).toBe('owner');
    // The answer of before was not kept: the next request has the one of after the write.
    expect(await get()).toBeUndefined();
    expect(asked).toHaveLength(2);
    // Forgotten once more, the kept answer goes too.
    forget(cache);
    void get();
    expect(asked).toHaveLength(3);
  });

  it('keeps the answer of one key, and its lookup under way, when it forgets another', async () => {
    const { asked, cache, get } = controlled();
    const lookup = get();
    cache.forget('tom', 'm1');
    cache.forget('ann', 'm2');
    asked[0]?.answer('editor');
    expect(await lookup).toBe('editor');
    cache.forget('tom', 'm1');
    expect(await get()).toBe('editor');
    expect(asked).toHaveLength(1);
  });

  it('keeps no failed lookup, whose failure the requests that joined it share', async () => {
    const { asked, get } = controlled();
    const together = Promise.allSettled([get(), get()]);
    expect(asked).toHaveLength(1);
    asked[0]?.fail(new Error('no answer'));
    expect(await together).toMatchObject([
      { status: 'rejected', reason: { message: 'no answer' } },
      { status: 'rejected', reason: { message: 'no answer' } },
    ]);
    const again = get();
    expect(asked).toHaveLength(2);
    asked[1]?.answer('reader');
    expect(await again).toBe('reader');
  });

  it(`keeps at most ${String(LOOKUPS_KEPT)} answers, the oldest going first`, async () => {
    let calls = 0;
    const cache = createLookupCache<[index: string], string>({
      lookup: () => {
        calls += 1;
        return Promise.resolve('reader');
      },
      keptMs: 60_000,
      now: () => 0,
    });
    for (let index = 0; index <= LOOKUPS_KEPT; index += 1) {
      await cache.get(String(index));
    }
    expect(calls).toBe(LOOKUPS_KEPT + 1);
    // The newest is kept; the oldest went to make room for it.
    await cache.get(String(LOOKUPS_KEPT));
    expect(calls).toBe(LOOKUPS_KEPT + 1);
    await cache.get('0');
    expect(calls).toBe(LOOKUPS_KEPT + 2);
  });
});

describe('a write whose outcome is not known', () => {
  it('forgets what was kept, keeps nothing asked for while it is held, and keeps again after', async () => {
    const { asked, cache, clock, get } = controlled();
    const kept = get();
    asked[0]?.answer('owner');
    await kept;
    const underWay = get('tom');
    expect(cache.heldUntil()).toBe(Number.NEGATIVE_INFINITY);
    cache.hold(1_000);
    expect(cache.heldUntil()).toBe(1_000);
    // A lookup under way when the write failed keeps nothing.
    asked[1]?.answer('owner');
    await underWay;
    void get('tom');
    void get();
    expect(asked).toHaveLength(4);
    asked[3]?.answer('editor');
    expect(await get()).toBe('editor');
    // Not kept: the write may still be committed.
    clock.now = 999;
    const again = get();
    expect(asked).toHaveLength(5);
    asked[4]?.answer('editor');
    await again;
    clock.now = 1_000;
    const after = get();
    expect(asked).toHaveLength(6);
    asked[5]?.answer('reader');
    expect(await after).toBe('reader');
    expect(await get()).toBe('reader');
    expect(asked).toHaveLength(6);
  });

  it('is held for the longest of the failures', () => {
    const { cache, clock } = controlled();
    cache.hold(1_000);
    clock.now = 10;
    cache.hold(100);
    expect(cache.heldUntil()).toBe(1_000);
  });

  it('keeps nothing while a write runs, nothing asked before its end, and after a failure for a while', async () => {
    const { asked, cache, clock, get } = controlled();
    let finish: () => void = () => undefined;
    const deletion = cache.holdWhile(
      () =>
        new Promise<string>((resolve) => {
          finish = () => {
            resolve('deleted');
          };
        }),
      1_000,
    );
    // Asked and answered while the write runs: not kept.
    const during = get();
    asked[0]?.answer('owner');
    expect(await during).toBe('owner');
    const late = get();
    expect(asked).toHaveLength(2);
    clock.now = 10_000;
    finish();
    expect(await deletion).toBe('deleted');
    // Asked while it ran, answered after it ended: kept nowhere.
    asked[1]?.answer('owner');
    expect(await late).toBe('owner');
    const after = get();
    expect(asked).toHaveLength(3);
    asked[2]?.answer(undefined);
    expect(await after).toBeUndefined();
    expect(await get()).toBeUndefined();
    expect(asked).toHaveLength(3);
    // A write that fails holds for its time after it.
    await expect(
      cache.holdWhile(() => Promise.reject(new Error('no answer')), 1_000),
    ).rejects.toThrow('no answer');
    const held = get();
    asked[3]?.answer(undefined);
    await held;
    void get();
    expect(asked).toHaveLength(5);
    expect(cache.heldUntil()).toBe(11_000);
  });

  it('keeps nothing until the last of two such writes has ended', async () => {
    const { asked, cache, get } = controlled();
    const ends: (() => void)[] = [];
    const write = () =>
      cache.holdWhile(() => new Promise<void>((resolve) => ends.push(resolve)), 1_000);
    const first = write();
    const second = write();
    ends[0]?.();
    await first;
    const during = get();
    asked[0]?.answer('owner');
    await during;
    void get();
    expect(asked).toHaveLength(2);
    ends[1]?.();
    await second;
  });
});
