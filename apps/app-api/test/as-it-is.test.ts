// The answers that render text of the request beside a model's content name the coding
// `identity`, so that nginx and a reverse proxy leave them uncompressed (BREACH, #252): the label
// previews, and the Open Exchange export with the query's metadata or language, however the query
// encodes them. The export's archives, compressed already, name it too (#264): the CSV zip here,
// an .archimate file with images in `models.test.ts`. Every other answer names none.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { describe, expect, it } from 'vitest';

import { operationsApp } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../packages/semantic-install/assets/generated/Archisurance.archimate',
  import.meta.url,
);
const archisurance = () => loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const EXPRESSION = encodeURIComponent('request text ${name}');

describe('the answers that render text of the request (BREACH, #252)', { timeout: 60_000 }, () => {
  it('name the coding identity, and no other answer names one', async () => {
    const { app } = await operationsApp([['m1', archisurance()]]);
    const codingOf = async (url: string) => {
      const response = await app.inject({ url });
      expect(response.statusCode, url).toBe(200);
      return response.headers['content-encoding'];
    };
    // The label previews render the expression with the model's text.
    expect(
      await codingOf(
        `/api/models/m1/views/4056/label-preview?component=4103&expression=${EXPRESSION}`,
      ),
    ).toBe('identity');
    expect(
      await codingOf(`/api/models/m1/tree/fa63373b/label-preview?expression=${EXPRESSION}`),
    ).toBe('identity');
    // The Open Exchange file holds the query's metadata and language beside the model.
    for (const query of [
      'format=exchange&dc.title=Archisurance',
      'format=exchange&d%63.title=Archisurance',
      'format=exchange&%64%63%2Etitle=Archisurance',
      'format=exchange&language=en',
    ]) {
      expect(await codingOf(`/api/models/m1/export?${query}`), query).toBe('identity');
    }
    // The CSV zip is compressed already (#264).
    expect(await codingOf('/api/models/m1/export?format=csv')).toBe('identity');
    // The answers that render nothing of the request name no coding.
    for (const url of [
      '/api/models/m1/views/4056',
      '/api/models/m1/tree',
      '/api/models/m1/export?format=exchange',
      '/api/models/m1/export',
    ]) {
      expect(await codingOf(url), url).toBeUndefined();
    }
  });
});
