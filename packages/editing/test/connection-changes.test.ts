import type { Operation } from '@webarchi/app-api-client';
import { describe, expect, it } from 'vitest';

import { connectionsChangedBy } from '../src/connection-changes.ts';

const connection = (id: string, source: string, target: string) => ({
  container: { kind: 'component' as const, id: source },
  object: { eClass: 'DiagramModelArchimateConnection', id, source, target },
});
const add = (
  ...components: Extract<Operation, { type: 'addComponents' }>['components']
): Extract<Operation, { type: 'addComponents' }> => ({ type: 'addComponents', components });

describe('the connections that an operation adds to a view that exists, or moves', () => {
  it('are those of an addComponents, with their ends, and none of its objects', () => {
    expect(
      connectionsChangedBy(
        add(
          {
            container: { kind: 'view', id: 'v1' },
            object: { eClass: 'DiagramModelNote', id: 'n1' },
          },
          connection('c1', 'o1', 'o2'),
        ),
      ),
    ).toEqual([{ sourceId: 'o1', targetId: 'o2' }]);
  });

  it('are those of every part of a compound, in its order', () => {
    const created: Extract<Operation, { type: 'createRelationship' }> = {
      type: 'createRelationship',
      relationshipType: 'CompositionRelationship',
      source: 'e1',
      target: 'e2',
    };
    expect(
      connectionsChangedBy({
        type: 'compound',
        operations: [add(connection('c1', 'o1', 'o2')), created, add(connection('c2', 'o3', 'o1'))],
      }),
    ).toEqual([
      { sourceId: 'o1', targetId: 'o2' },
      { sourceId: 'o3', targetId: 'o1' },
    ]);
  });

  it.each<readonly [string, Operation]>([
    [
      'a reconnect',
      {
        type: 'reconnect',
        target: { kind: 'component', id: 'c1' },
        expected: 'v',
        end: 'source',
        component: 'o4',
      },
    ],
    [
      'a turn of relationships',
      {
        type: 'invertRelationships',
        targets: [{ target: { kind: 'concept', id: 'r1' }, expected: 'v' }],
      },
    ],
  ])('are some between any two components for %s, which does not tell the ends', (_name, moves) => {
    expect(connectionsChangedBy(moves)).toEqual([{}]);
  });

  it('are none for an operation that adds nothing', () => {
    expect(
      connectionsChangedBy({
        type: 'rename',
        target: { kind: 'concept', id: 'e1' },
        name: 'New',
        expected: 'v',
      }),
    ).toEqual([]);
  });
});
