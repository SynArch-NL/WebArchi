import type { Operation } from '@webarchi/app-api-client';
import { describe, expect, it } from 'vitest';

import { connectionsAddedBy } from '../src/adds-connections.ts';

const connection = (id: string, source: string, target: string) => ({
  container: { kind: 'component' as const, id: source },
  object: { eClass: 'DiagramModelArchimateConnection', id, source, target },
});
const add = (
  ...components: Extract<Operation, { type: 'addComponents' }>['components']
): Extract<Operation, { type: 'addComponents' }> => ({ type: 'addComponents', components });

describe('the connections that an operation adds to a view that exists', () => {
  it('are those of an addComponents, with their ends, and none of its objects', () => {
    expect(
      connectionsAddedBy(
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
      connectionsAddedBy({
        type: 'compound',
        operations: [add(connection('c1', 'o1', 'o2')), created, add(connection('c2', 'o3', 'o1'))],
      }),
    ).toEqual([
      { sourceId: 'o1', targetId: 'o2' },
      { sourceId: 'o3', targetId: 'o1' },
    ]);
  });

  it('are none for an operation that adds nothing', () => {
    expect(
      connectionsAddedBy({
        type: 'rename',
        target: { kind: 'concept', id: 'e1' },
        name: 'New',
        expected: 'v',
      }),
    ).toEqual([]);
  });
});
