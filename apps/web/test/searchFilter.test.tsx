// @vitest-environment happy-dom

// The options of the search's filter, which both shells draw (`model/searchFilter.ts`, #305), in the
// order of Archi's drop-down menu (SearchWidget): what is offered, and what choosing it changes. The
// property keys with their read are in search.test.tsx and touchModel.test.tsx, per shell.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { NO_FILTER, type TreeFilter } from '@webarchi/editing';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import {
  filterOptions,
  useSpecializationOptions,
  type FilterOption,
} from '../src/model/searchFilter.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  cleanup();
});

const idsOf = (options: readonly FilterOption[]) => options.map(({ id }) => id);

/** The options of a filter, and the filters that they give when they are chosen. */
function optionsOf(filter: TreeFilter) {
  const given: TreeFilter[] = [];
  const options = filterOptions(
    {
      filter,
      onChange: (next) => {
        given.push(next);
      },
    },
    i18next.t,
  );
  return { options, given };
}

describe('the options of the search filter (#305)', () => {
  it('are those of Archi’s menu, in its order', () => {
    const { options } = optionsOf(NO_FILTER);
    expect(idsOf(options.fields)).toEqual(['name', 'documentation', 'propertyValues']);
    expect(options.types.map(({ id, title }) => [id, title])).toEqual([
      ['strategy', 'Strategy'],
      ['business', 'Business'],
      ['application', 'Application'],
      ['technologyPhysical', 'Technology & Physical'],
      ['motivation', 'Motivation'],
      ['implementationMigration', 'Implementation & Migration'],
      ['other', 'Other'],
      ['relations', 'Relations'],
    ]);
    expect(options.types[3]?.groups.map((group) => idsOf(group)[0])).toEqual(['Node', 'Equipment']);
    expect(options.views.id).toBe('views');
    expect(idsOf(options.ways)).toEqual(['allFolders', 'matchCase', 'regex']);
  });

  it('show what the filter holds, and change that alone', () => {
    const filter: TreeFilter = { ...NO_FILTER, text: 'claim', types: ['BusinessActor'] };
    const { options, given } = optionsOf(filter);
    const [actor, role] = options.types[1]?.groups[0] ?? [];
    expect([actor?.id, actor?.icon, actor?.checked]).toEqual([
      'BusinessActor',
      'BusinessActor',
      true,
    ]);
    expect(role?.checked).toBe(false);
    options.ways[1]?.onChange(true);
    role?.onChange(true);
    actor?.onChange(false);
    expect(given).toEqual([
      { ...filter, matchCase: true },
      { ...filter, types: ['BusinessActor', role?.id] },
      { ...filter, types: [] },
    ]);
  });

  it('list the specializations of elements before those of relationships, each by name', async () => {
    const profile = (id: string, name: string, conceptType: string) => ({ id, name, conceptType });
    server.use(
      http.get('*/api/models/:modelId', () =>
        HttpResponse.json({
          ...fixtures.model,
          profiles: [
            profile('p1', 'Alias', 'AssociationRelationship'),
            profile('p2', 'Team', 'BusinessActor'),
            profile('p3', 'Channel', 'FlowRelationship'),
            profile('p4', 'Branch', 'BusinessActor'),
          ],
        }),
      ),
    );
    const client = new QueryClient();
    const props = { filter: { ...NO_FILTER, specializations: ['p2'] }, onChange: () => undefined };
    const { result } = renderHook(() => useSpecializationOptions(fixtures.MODEL_ID, props), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() => {
      expect(result.current.options?.map(({ label }) => label)).toEqual([
        'Branch',
        'Team',
        'Alias',
        'Channel',
      ]);
    });
    expect(result.current.options?.map(({ checked }) => checked)).toEqual([
      false,
      true,
      false,
      false,
    ]);
  });
});
