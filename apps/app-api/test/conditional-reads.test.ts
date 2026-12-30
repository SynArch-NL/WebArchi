// Conditional reads (performance plan F9, #77): a read answers an ETag made of the app-api's
// release, the model's own triples, and the caller's access; the same read with that ETag in
// If-None-Match answers 304 after one call, the read of the model's own triples; and a read that
// is answered in full reads those triples no more often than before. From the same triples, either
// answer names the last change that it holds, and so does one that says that an object of the model is not
// there (ADR-0019, #656).

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { RDF_TERMS } from '@webarchi/core';
import { XSD_DATE_TIME, XSD_STRING, iri, literal, modelIri } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import { LAST_CHANGE_HEADER, lastChangeHeader } from '../src/models/last-change.ts';
import { namesAny, namesToken, readToken } from '../src/routes/read-token.ts';
import { BASE_IRI, operate, operationsApp, versionOf } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../packages/semantic-install/assets/generated/Archisurance.archimate',
  import.meta.url,
);
const archisurance = () => loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const LAYERED_VIEW = '4056';
const BUSINESS_FOLDER = '8c90fdfa';
const CUSTOMER = '521';
const FIGURE = '4103';
const NAME = encodeURIComponent('${name}');
/** Every conditional read route, at an address of Archisurance. */
const ALL_READS = [
  '/api/models/m1',
  '/api/models/m1/tree',
  `/api/models/m1/tree/${BUSINESS_FOLDER}`,
  `/api/models/m1/concepts/${CUSTOMER}`,
  `/api/models/m1/concepts/${CUSTOMER}/relations`,
  `/api/models/m1/concepts/${CUSTOMER}/views`,
  `/api/models/m1/views/${LAYERED_VIEW}`,
  `/api/models/m1/views/${LAYERED_VIEW}/label-preview?component=${FIGURE}&expression=${NAME}`,
  `/api/models/m1/tree/${BUSINESS_FOLDER}/label-preview?expression=${NAME}`,
  '/api/models/m1/images',
  '/api/models/m1/profiles',
  '/api/models/m1/search?text=customer',
  '/api/models/m1/find?text=customer',
  `/api/models/m1/tree-path/${CUSTOMER}`,
  '/api/models/m1/property-keys',
  '/api/models/m1/property-key-usage',
  '/api/models/m1/property-values?key=Owner',
  `/api/models/m1/versions?ids=${CUSTOMER}`,
] as const;
const READS = [
  '/api/models/m1',
  '/api/models/m1/tree',
  `/api/models/m1/views/${LAYERED_VIEW}`,
  '/api/models/m1/search?text=customer',
] as const;

const SOMEONE = `${BASE_IRI}user/someone`;
/** What every write of a model replaces of the model itself. */
const LAST_CHANGE_TERMS: readonly string[] = [
  RDF_TERMS.lastChangedAt,
  RDF_TERMS.lastChangedBy,
  RDF_TERMS.lastOperation,
];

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
    expect(ALL_READS).toHaveLength(18);
    for (const url of ALL_READS) {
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
      // What nginx makes of the two is the same policy too: neither names one of its own (#303).
      for (const { headers } of [first, again]) {
        expect(headers['content-security-policy'], url).toBeUndefined();
      }
      expect(healthyData.calls() - before, url).toBe(1);
      // nginx makes the ETag of a compressed answer weak, and a browser sends it so.
      const weak = await app.inject({ url, headers: { 'if-none-match': `W/${String(etag)}` } });
      expect(weak.statusCode, url).toBe(304);
    }
  });

  it('names the last change that the answer holds, in full and as 304', async () => {
    const { app } = await appCountingOwnReads();
    const named = async (url: string) => {
      const inFull = await app.inject({ url });
      const headers = { 'if-none-match': String(inFull.headers.etag) };
      const unchanged = await app.inject({ url, headers });
      expect([inFull.statusCode, unchanged.statusCode], url).toEqual([200, 304]);
      expect(unchanged.headers[LAST_CHANGE_HEADER], url).toBe(inFull.headers[LAST_CHANGE_HEADER]);
      return JSON.parse(String(inFull.headers[LAST_CHANGE_HEADER])) as unknown;
    };
    for (const url of ALL_READS) {
      expect(await named(url), url).toBeNull();
    }
    const expected = await versionOf(app, { kind: 'model' });
    const target = { kind: 'model' } as const;
    const renamed = await operate(app, { type: 'rename', target, name: 'Renamed', expected });
    const { lastChange } = renamed.json<{ lastChange: unknown }>();
    expect(lastChange).toMatchObject({ operation: 'rename' });
    for (const url of ALL_READS) {
      expect(await named(url), url).toEqual(lastChange);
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

  it('answers 304 to * for what is there, and no ETag or 304 for what is not or another address', async () => {
    const { app } = await appCountingOwnReads();
    const modelEtag = String((await app.inject({ url: '/api/models/m1' })).headers.etag);
    // `*` names any answer there is: the tree has one, the missing view none.
    const anyTree = await app.inject({
      url: '/api/models/m1/tree',
      headers: { 'if-none-match': '*' },
    });
    expect(anyTree.statusCode).toBe(304);
    expect(anyTree.headers.etag).toMatch(/^"[\w-]+"$/);
    expect(anyTree.headers[LAST_CHANGE_HEADER]).toBe('null');
    for (const ifNoneMatch of [undefined, '*', modelEtag]) {
      const missing = await app.inject({
        url: '/api/models/m1/views/no-such-view',
        headers: ifNoneMatch === undefined ? {} : { 'if-none-match': ifNoneMatch },
      });
      expect(missing.statusCode, ifNoneMatch).toBe(404);
      expect(missing.headers.etag, ifNoneMatch).toBeUndefined();
      // Someone else may be adding the view: the refusal says which change it still holds.
      expect(missing.headers[LAST_CHANGE_HEADER], ifNoneMatch).toBe('null');
    }
    const tree = await app.inject({
      url: '/api/models/m1/tree',
      headers: { 'if-none-match': modelEtag },
    });
    expect(tree.statusCode).toBe(200);
    expect(tree.headers.etag).not.toBe(modelEtag);
  });

  it('names no last change of a model that is there no more, as none is not the same as never changed', async () => {
    const { app, healthyData } = await appCountingOwnReads();
    healthyData.remove(({ subject }) => subject === modelIri(BASE_IRI, 'm1'));
    const missing = await app.inject({ url: '/api/models/m1' });
    expect(missing.json()).toMatchObject({ code: 'ModelNotFound' });
    expect(missing.headers[LAST_CHANGE_HEADER]).toBeUndefined();
  });

  it('answers the ETag and the last change of the state that a read repeated after a write settles on', async () => {
    // A rename of the model lands while the view is read, after its first read of the model's
    // own triples: the read is repeated, and its answer is of the state after the rename.
    const model = encodeURIComponent(modelIri(BASE_IRI, 'm1'));
    const pending: { write: (() => Promise<void>) | undefined } = { write: undefined };
    const { app } = await operationsApp([['m1', archisurance()]], {
      beforeCall: async (request) => {
        const write = pending.write;
        if (write !== undefined && !request.url.includes(`subjectValue=${model}&`)) {
          pending.write = undefined;
          await write();
        }
      },
    });
    const url = `/api/models/m1/views/${LAYERED_VIEW}`;
    const version = await versionOf(app, { kind: 'model' });
    pending.write = async () => {
      const renamed = await operate(app, {
        type: 'rename',
        target: { kind: 'model' },
        name: 'Renamed while read',
        expected: version,
      });
      expect(renamed.statusCode).toBe(200);
    };
    const repeated = await app.inject({ url });
    expect(repeated.statusCode).toBe(200);
    expect(JSON.parse(String(repeated.headers[LAST_CHANGE_HEADER]))).toMatchObject({
      operation: 'rename',
    });
    expect(pending.write).toBeUndefined();
    const again = await app.inject({
      url,
      headers: { 'if-none-match': String(repeated.headers.etag) },
    });
    expect(again.statusCode).toBe(304);
  });

  it('answers no ETag for a read that writes interrupted at both attempts', async () => {
    // A write lands before the second and before the third read of the model's own triples, the
    // checks of the two attempts: the answer may mix two states, so no ETag names it. It holds the
    // state that the second attempt began from, whose last change it names.
    const model = modelIri(BASE_IRI, 'm1');
    const ownReads = `subjectValue=${encodeURIComponent(model)}&`;
    let writing = false;
    let own = 0;
    const { app, healthyData } = await operationsApp([['m1', archisurance()]], {
      beforeCall: (request) => {
        if (writing && request.url.includes(ownReads) && ++own > 1) {
          const at = literal(`2026-12-30T10:00:0${String(own)}.000Z`, XSD_DATE_TIME);
          healthyData.remove(({ predicate }) => LAST_CHANGE_TERMS.includes(predicate));
          healthyData.insert([
            { subject: model, predicate: RDF_TERMS.lastChangedAt, object: at },
            { subject: model, predicate: RDF_TERMS.lastChangedBy, object: iri(SOMEONE) },
            {
              subject: model,
              predicate: RDF_TERMS.lastOperation,
              object: literal('rename', XSD_STRING),
            },
          ]);
        }
        return Promise.resolve();
      },
    });
    writing = true;

    const response = await app.inject({ url: `/api/models/m1/views/${LAYERED_VIEW}` });

    expect(response.statusCode).toBe(200);
    expect(own).toBe(3);
    expect(response.headers.etag).toBeUndefined();
    expect(JSON.parse(String(response.headers[LAST_CHANGE_HEADER]))).toEqual({
      by: SOMEONE,
      at: '2026-12-30T10:00:02.000Z',
      operation: 'rename',
    });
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

  it('writes the last change in ASCII, as a header holds it', () => {
    const lastChange = { by: 'https://example.org/é/𝄞', at: 'now', operation: 'rename' };
    expect(lastChangeHeader(lastChange)).toMatch(/^[ -~]+$/);
    expect(JSON.parse(lastChangeHeader(lastChange))).toEqual(lastChange);
    expect(lastChangeHeader(undefined)).toBe('null');
  });

  it('makes the token of the release, the model, and the access, and compares it weakly', () => {
    const parts = {
      release: 'abc start-1',
      url: '/api/models/m1/tree',
      fingerprint: 't1 t2',
      access: { role: 'reader' },
    };
    const token = readToken(parts);
    expect(readToken({ ...parts })).toBe(token);
    expect(readToken({ ...parts, release: 'abc start-2' })).not.toBe(token);
    expect(readToken({ ...parts, url: '/api/models/m1' })).not.toBe(token);
    expect(readToken({ ...parts, fingerprint: 't1 t3' })).not.toBe(token);
    expect(readToken({ ...parts, access: { role: 'editor' } })).not.toBe(token);
    expect(namesToken(token, token)).toBe(true);
    expect(namesToken(`W/${token}`, token)).toBe(true);
    expect(namesToken(`"other", ${token}`, token)).toBe(true);
    // Whether there is an answer is known only once the read has looked.
    expect(namesToken('*', token)).toBe(false);
    expect(namesToken('"other"', token)).toBe(false);
    expect(namesToken(undefined, token)).toBe(false);
    expect(namesAny('*')).toBe(true);
    expect(namesAny(`${token}, *`)).toBe(true);
    expect(namesAny(token)).toBe(false);
    expect(namesAny(undefined)).toBe(false);
  });
});
