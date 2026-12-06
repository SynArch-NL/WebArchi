import { describe, expect, it } from 'vitest';

import { expectedAnswer, pathWithIds } from './access-expectations.mjs';

const ROLES = ['anonymous', 'nobody', 'reader', 'editor', 'owner', 'modeladmin', 'admin'];
const table = (/** @type {Record<string, unknown>} */ declaration) =>
  ROLES.map((role) => expectedAnswer(declaration, role));

describe('the oracle of the access matrix', () => {
  it('follows the matrix of the plan (section 2.2) per declaration', () => {
    // anonymous, nobody, reader, editor, owner, modeladmin, admin
    expect(table({ public: true })).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
    expect(table({ signedIn: true })).toEqual([401, 'ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
    expect(table({ level: 'admin' })).toEqual([401, 403, 403, 403, 403, 403, 'ok']);
    // A grant administrator without a grant reaches no content (decision 5.11).
    expect(table({ model: 'reader' })).toEqual([401, 403, 'ok', 'ok', 'ok', 403, 403]);
    expect(table({ model: 'editor' })).toEqual([401, 403, 403, 'ok', 'ok', 403, 403]);
    expect(table({ model: 'owner' })).toEqual([401, 403, 403, 403, 'ok', 403, 403]);
    expect(table({ model: 'manage' })).toEqual([401, 403, 403, 403, 'ok', 'ok', 'ok']);
    expect(table({ model: 'owner', from: 'body.modelId' })).toEqual([
      401,
      403,
      403,
      403,
      'ok',
      403,
      403,
    ]);
    expect(table({ template: 'reader' })).toEqual([401, 'ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
    expect(table({ template: 'owner' })).toEqual([401, 403, 403, 403, 'ok', 403, 403]);
    // No route declares these (#329), so the oracle knows them no more than the app-api does.
    for (const declaration of [
      { level: 'model-admin' },
      { template: 'manage' },
      { something: true },
    ]) {
      expect(() => expectedAnswer(declaration, 'admin')).toThrow(/unknown declaration/);
    }
  });

  it("puts the matrix's IDs in a path, and a harmless value where it has none", () => {
    const ids = { modelId: 'm 1', templateId: 't1', userId: 'u1' };
    expect(pathWithIds('/api/models/{modelId}/views/{viewId}/image', ids)).toBe(
      '/api/models/m%201/views/none/image',
    );
    expect(pathWithIds('/api/templates/{templateId}/thumbnails/{number}', ids)).toBe(
      '/api/templates/t1/thumbnails/1',
    );
    expect(pathWithIds('/api/models/{modelId}/access/{userId}', ids)).toBe(
      '/api/models/m%201/access/u1',
    );
  });
});
