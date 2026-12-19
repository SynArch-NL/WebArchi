import { createHash } from 'node:crypto';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { datasetFingerprint } from '../../tests/integration/read-smoke.mjs';

/**
 * A HealthyData stand-in for `GET /triples` that pages `ids` by cursor, as HealthyData does.
 * @param {string[]} ids the triple IDs, ascending
 * @param {number} page the largest page it serves
 */
function triplesByCursor(ids, page) {
  return vi.fn(async (/** @type {string} */ url) => {
    const query = new URL(url).searchParams;
    if (query.has('offset')) {
      return new Response('{}', { status: 400 });
    }
    const limit = Math.min(Number(query.get('limit')), page);
    const after = BigInt(query.get('cursor') ?? '0');
    const rest = ids.filter((id) => BigInt(id) > after);
    const items = rest.slice(0, limit).map((tripleId) => ({ tripleId }));
    const more = rest.length > limit;
    return Response.json({ items, ...(more ? { nextCursor: rest[limit - 1] } : {}) });
  });
}

describe('datasetFingerprint', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads every page by cursor, without an offset, which HealthyData bounds', async () => {
    const ids = Array.from({ length: 2_501 }, (_, index) => String(index * 3 + 7));
    const fetch = triplesByCursor(ids, 1_000);
    vi.stubGlobal('fetch', fetch);

    const fingerprint = await datasetFingerprint('https://healthydata.test');

    expect(fingerprint).toEqual({
      count: 2_501,
      highest: ids.at(-1),
      hash: createHash('sha256').update(ids.join(',')).digest('hex'),
    });
    const urls = fetch.mock.calls.map(([url]) => new URL(url));
    expect(urls).toHaveLength(3);
    expect(urls.map((url) => url.searchParams.get('cursor'))).toEqual([null, ids[999], ids[1_999]]);
    expect(urls.every((url) => !url.searchParams.has('offset'))).toBe(true);
    expect(urls.every((url) => url.searchParams.get('includeMetadata') === 'false')).toBe(true);
  });

  it('reads an empty dataset in one call, and stops on an error answer', async () => {
    vi.stubGlobal('fetch', triplesByCursor([], 1_000));
    expect(await datasetFingerprint('https://healthydata.test')).toEqual({
      count: 0,
      highest: '0',
      hash: createHash('sha256').update('').digest('hex'),
    });

    vi.stubGlobal('fetch', async () => new Response('{}', { status: 400 }));
    await expect(datasetFingerprint('https://healthydata.test')).rejects.toThrow(
      'GET /triples answered HTTP 400',
    );
  });
});
