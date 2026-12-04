// The order of nodes that the order of the model tree finds equal (issue #325): the same label
// at the same place in one folder, as two clients that create at the same moment can leave them.
// The search answers them by their ID, ascending, so that its pages are the same at every read.
// Reversed, that tie-break passed every test: no stored model had such a pair.

import { RDF_TERMS } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type { MemoryHealthyData } from './memory-healthydata.ts';
import { operate, operationsApp } from './operations-app.ts';
import { placeOf, rulesModel, subjectOf } from './rules-model.ts';

/** Stores the place of one object as the place of another, as another client's write would. */
function shareThePlace(healthyData: MemoryHealthyData, id: string, of: string) {
  const subject = subjectOf(healthyData, id);
  const place = healthyData
    .stored()
    .find(
      ({ triple }) =>
        triple.subject === subjectOf(healthyData, of) && triple.predicate === RDF_TERMS.position,
    )?.triple.object;
  if (place === undefined) {
    throw new Error(`${of} has no place`);
  }
  healthyData.remove(
    (triple) => triple.subject === subject && triple.predicate === RDF_TERMS.position,
  );
  healthyData.insert([{ subject, predicate: RDF_TERMS.position, object: place }]);
}

async function found(app: AppInstance, text: string): Promise<string[]> {
  const response = await app.inject({
    url: `/api/models/m1/search?text=${encodeURIComponent(text)}`,
  });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<{ matches: { id: string }[] }>().matches.map(({ id }) => id);
}

describe('nodes with the same label at the same place', { timeout: 30_000 }, () => {
  it('are answered by the search in the order of their IDs, whichever was stored first', async () => {
    const { app, healthyData } = await operationsApp([['m1', rulesModel()]]);
    // Created in the order z, a, m, each with the same name, in the folder of the roles.
    for (const id of ['twin-z', 'twin-a', 'twin-m']) {
      const response = await operate(app, {
        type: 'createElement',
        folder: 'sub',
        elementType: 'BusinessRole',
        name: 'Twin',
        id,
      });
      expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
    }
    // By place while their places differ.
    expect(['twin-z', 'twin-a', 'twin-m'].map((id) => placeOf(healthyData, id))).toEqual([3, 4, 5]);
    expect(await found(app, 'Twin')).toEqual(['twin-z', 'twin-a', 'twin-m']);

    shareThePlace(healthyData, 'twin-a', 'twin-z');
    shareThePlace(healthyData, 'twin-m', 'twin-z');
    expect(['twin-z', 'twin-a', 'twin-m'].map((id) => placeOf(healthyData, id))).toEqual([3, 3, 3]);
    expect(await found(app, 'Twin')).toEqual(['twin-a', 'twin-m', 'twin-z']);
    // The pages of the search follow the same order.
    const pages: string[] = [];
    for (const offset of [0, 1, 2]) {
      const response = await app.inject({
        url: `/api/models/m1/search?text=Twin&limit=1&offset=${String(offset)}`,
      });
      pages.push(...response.json<{ matches: { id: string }[] }>().matches.map(({ id }) => id));
    }
    expect(pages).toEqual(['twin-a', 'twin-m', 'twin-z']);
  });

  it('are ordered by label first, and by place before the ID', async () => {
    const { app } = await operationsApp([['m1', rulesModel()]]);
    // role-0, role-1, role-2 at the places 0, 1, 2, named "Role 0", "Role 1", "Role 2".
    expect(await found(app, 'Role')).toEqual(['role-0', 'role-1', 'role-2']);
  });
});
