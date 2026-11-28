// Conditional reads (performance plan F9, #77): a read answers an ETag made of the app-api's
// release, the model's own triples, and the caller's access; the same read with that ETag in
// If-None-Match answers 304 after one call, the read of the model's own triples; and a read that
// is answered in full reads those triples no more often than before.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { modelIri } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import { namesToken, readToken } from '../src/routes/read-token.ts';
import { BASE_IRI, operate, operationsApp, versionOf } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../packages/semantic-install/assets/generated/Archisurance.archimate',
  import.meta.url,
);
const archisurance = () => loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const LAYERED_VIEW = '4056';
const READS = [
  '/api/models/m1',
  '/api/models/m1/tree',
  `/api/models/m1/views/${LAYERED_VIEW}`,
  '/api/models/m1/search?text=customer',
] as const;

/** The app over Archisurance, counting the reads of the model's own triples. */
async function appCountingOwnReads() {
  const model = encodeURIComponent(modelIri(BASE_IRI, 'm1'));
  let own = 0;
  const built = await operationsApp([['m1', archisurance()]], {
    beforeCall: (request) => {
      if (request.method === 'GET' && request.url.includes(`subjectValue=${model}&`)) {
        own += 1;
      }
      return Promise.resolve();
    },
  });
  const ownReadsOf = async (run: () => Promise<void>) => {
    own = 0;
    await run();
    return own;
  };
  return { ...built, ownReadsOf };
}

describe('conditional reads (performance plan F9, #77)', () => {
  it('answers 304 to the ETag of an unchanged read, after reading only the model itself', async () => {
    const { app, healthyData } = await appCountingOwnReads();
    for (const url of READS) {
      const first = await app.inject({ url });
      expect(first.statusCode, url).toBe(200);
      const etag = first.headers.etag;
      expect(etag, url).toMatch(/^"[\w-]+"$/);
      expect(first.headers['cache-control'], url).toBe('private, no-cache');
      const before = healthyData.calls();
      const again = await app.inject({ url, headers: { 'if-none-match': String(etag) } });
      expect(again.statusCode, url).toBe(304);
      expect(again.body, url).toBe('');
      expect(again.headers.etag, url).toBe(etag);
      expect(healthyData.calls() - before, url).toBe(1);
      // nginx makes the ETag of a compressed answer weak, and a browser sends it so.
      const weak = await app.inject({ url, headers: { 'if-none-match': `W/${String(etag)}` } });
      expect(weak.statusCode, url).toBe(304);
    }
  });

  it('answers in full, with a new ETag, once the model has changed', async () => {
    const { app } = await appCountingOwnReads();
    const url = `/api/models/m1/views/${LAYERED_VIEW}`;
    const first = await app.inject({ url });
    const version = await versionOf(app, { kind: 'model' });
    const renamed = await operate(app, {
      type: 'rename',
      target: { kind: 'model' },
      name: 'Renamed',
      expected: version,
    });
    expect(renamed.statusCode).toBe(200);
    const after = await app.inject({
      url,
      headers: { 'if-none-match': String(first.headers.etag) },
    });
    expect(after.statusCode).toBe(200);
    expect(after.headers.etag).not.toBe(first.headers.etag);
  });

  it('reads the model itself no more often for a read answered in full', async () => {
    const { app, ownReadsOf } = await appCountingOwnReads();
    const counted: Record<string, number> = {};
    for (const url of READS) {
      counted[url] = await ownReadsOf(async () => {
        expect((await app.inject({ url })).statusCode).toBe(200);
      });
    }
    // As the reads made them before they were conditional: before and after the read, as the
    // check of consistency does (ADR-0011), and the model's details read them once more. The read
    // for the token is the one before.
    expect(counted).toEqual({
      '/api/models/m1': 3,
      '/api/models/m1/tree': 2,
      [`/api/models/m1/views/${LAYERED_VIEW}`]: 2,
      '/api/models/m1/search?text=customer': 2,
    });
  });

  it('makes the token of the release, the model, and the access, and compares it weakly', () => {
    const parts = { release: 'abc start-1', fingerprint: 't1 t2', access: { role: 'reader' } };
    const token = readToken(parts);
    expect(readToken({ ...parts })).toBe(token);
    expect(readToken({ ...parts, release: 'abc start-2' })).not.toBe(token);
    expect(readToken({ ...parts, fingerprint: 't1 t3' })).not.toBe(token);
    expect(readToken({ ...parts, access: { role: 'editor' } })).not.toBe(token);
    expect(namesToken(token, token)).toBe(true);
    expect(namesToken(`W/${token}`, token)).toBe(true);
    expect(namesToken(`"other", ${token}`, token)).toBe(true);
    expect(namesToken('*', token)).toBe(true);
    expect(namesToken('"other"', token)).toBe(false);
    expect(namesToken(undefined, token)).toBe(false);
  });
});
