// ARM in a view (iteration 12): the plan of a nesting from the model's settings
// (CreateNestedArchimateConnectionsWithDialogCommand), and the operations after the dialog, as
// pure functions of the plan; the dialog itself is the web app's (its test there).

import {
  createRelationshipGraph,
  DEFAULT_ARM_SETTINGS,
  relationshipsMatrix,
  type ArmSettings,
  type RelationshipRef,
} from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import {
  armOperations,
  armPlan,
  leavingConnections,
  missingOperations,
  sameChoice,
  type ArmInput,
  type ArmObject,
} from '../src/arm.ts';

const actor: ArmObject = {
  objectId: 'o-actor',
  concept: { id: 'actor', type: 'BusinessActor' },
  name: 'Client',
};
const role: ArmObject = {
  objectId: 'o-role',
  concept: { id: 'role', type: 'BusinessRole' },
  name: 'Insurant',
};
const otherActor: ArmObject = {
  objectId: 'o-other',
  concept: { id: 'other', type: 'BusinessActor' },
  name: 'Broker',
};
const junction: ArmObject = {
  objectId: 'o-junction',
  concept: { id: 'junction', type: 'Junction' },
  name: 'Junction',
};

const input = (
  overrides: Partial<ArmInput> & { readonly relationships?: readonly RelationshipRef[] } = {},
): ArmInput => ({
  settings: DEFAULT_ARM_SETTINGS,
  offer: 'movedElement',
  parent: actor,
  children: [role],
  parentChildren: ['o-role'],
  connections: [],
  graph: createRelationshipGraph(overrides.relationships ?? []),
  matrix: relationshipsMatrix,
  allowed: () => true,
  ...overrides,
});

const assigned: RelationshipRef = {
  id: 'assigned',
  type: 'AssignmentRelationship',
  source: { id: 'actor', type: 'BusinessActor' },
  target: { id: 'role', type: 'BusinessRole' },
};

describe('the plan of ARM for a nesting (CreateNestedArchimateConnectionsWithDialogCommand)', () => {
  it('offers the valid types of the settings from the parent to the child', () => {
    const plan = armPlan(input());
    expect(plan?.rows.map((row) => row.child.objectId)).toEqual(['o-role']);
    expect(plan?.rows[0]?.options.map((option) => option.type)).toEqual(['AssignmentRelationship']);
    expect(plan?.missing).toEqual([]);
  });

  it('does nothing when the settings do not offer it for this kind of nesting', () => {
    const settings: ArmSettings = {
      ...DEFAULT_ARM_SETTINGS,
      createRelationWhenMovingElement: false,
    };
    expect(armPlan(input({ settings }))).toBeUndefined();
    expect(armPlan(input({ settings, offer: 'newElement' }))).toBeDefined();
    expect(
      armPlan(input({ settings: { ...DEFAULT_ARM_SETTINGS, useNestedConnections: false } })),
    ).toBeUndefined();
  });

  it('offers nothing for a child with a relationship of an offered type, and adds its missing connection', () => {
    const plan = armPlan(input({ relationships: [assigned] }));
    expect(plan?.rows).toEqual([]);
    expect(plan?.missing).toEqual([
      { relationship: assigned, sourceId: 'o-actor', targetId: 'o-role' },
    ]);
    // Not when the view has its connection already.
    const shown = armPlan(
      input({
        relationships: [assigned],
        connections: [
          { id: 'c', sourceId: 'o-actor', targetId: 'o-role', relationshipId: 'assigned' },
        ],
      }),
    );
    expect(shown?.missing).toEqual([]);
  });

  it('leaves out a junction, and a child whose valid types the viewpoint does not allow', () => {
    expect(armPlan(input({ children: [junction] }))?.rows).toEqual([]);
    expect(armPlan(input({ allowed: (type) => type !== 'AssignmentRelationship' }))?.rows).toEqual(
      [],
    );
  });

  it('offers a specialization from the child to the parent', () => {
    const plan = armPlan(input({ children: [otherActor], parentChildren: ['o-other'] }));
    const specialization = plan?.rows[0]?.options.find(
      (option) => option.type === 'SpecializationRelationship',
    );
    expect(specialization?.source.id).toBe('other');
    expect(specialization?.target.id).toBe('actor');
  });
});

describe('the connections of what a move takes out of an element (#604)', () => {
  const uses: RelationshipRef = {
    id: 'uses',
    type: 'ServingRelationship',
    source: { id: 'role', type: 'BusinessRole' },
    target: { id: 'actor', type: 'BusinessActor' },
  };
  const leaving = (
    overrides: Partial<Parameters<typeof leavingConnections>[0]> & {
      readonly relationships?: readonly RelationshipRef[];
    } = {},
  ) =>
    leavingConnections({
      settings: DEFAULT_ARM_SETTINGS,
      parent: actor,
      children: [role],
      connections: [],
      graph: createRelationshipGraph(overrides.relationships ?? [assigned, uses]),
      ...overrides,
    });

  it('are those of the relationships between the two that the view lacks, each in its direction', () => {
    let next = 0;
    expect(missingOperations(leaving(), () => `new-${String((next += 1))}`)).toEqual([
      {
        type: 'addComponents',
        components: [
          {
            container: { kind: 'component', id: 'o-actor' },
            object: {
              eClass: 'DiagramModelArchimateConnection',
              id: 'new-1',
              archimateRelationship: 'assigned',
              source: 'o-actor',
              target: 'o-role',
            },
          },
        ],
      },
      {
        type: 'addComponents',
        components: [
          {
            container: { kind: 'component', id: 'o-role' },
            object: {
              eClass: 'DiagramModelArchimateConnection',
              id: 'new-2',
              archimateRelationship: 'uses',
              source: 'o-role',
              target: 'o-actor',
            },
          },
        ],
      },
    ]);
  });

  it('are none for a relationship that the view connects already, and none of another child', () => {
    const missing = leaving({
      relationships: [assigned],
      children: [role, otherActor],
      connections: [
        { id: 'c1', sourceId: 'o-actor', targetId: 'o-role', relationshipId: 'assigned' },
      ],
    });
    expect(missing).toEqual([]);
  });

  it('are one for a relationship of an element to itself, between two objects of it', () => {
    const again: ArmObject = { ...actor, objectId: 'o-again' };
    const toItself: RelationshipRef = {
      id: 'self',
      type: 'AssociationRelationship',
      source: actor.concept,
      target: actor.concept,
    };
    const ends = (connections: ArmInput['connections']) =>
      leaving({ children: [again], relationships: [toItself], connections }).map(
        ({ sourceId, targetId }) => [sourceId, targetId],
      );
    expect(ends([])).toEqual([['o-actor', 'o-again']]);
    // None beside one that the view has, whichever way it runs.
    const [one, other] = ['o-actor', 'o-again'];
    for (const [sourceId = '', targetId = ''] of [
      [one, other],
      [other, one],
    ]) {
      expect(ends([{ id: 'c1', sourceId, targetId, relationshipId: 'self' }])).toEqual([]);
    }
  });

  it('are none of a type that a nesting does not hide', () => {
    const settings: ArmSettings = {
      ...DEFAULT_ARM_SETTINGS,
      hiddenRelationsTypes: ['AssignmentRelationship'],
    };
    expect(leaving({ settings }).map(({ relationship }) => relationship.id)).toEqual(['assigned']);
  });

  it('are none when a nesting stands for no relationship, whether ARM offers new ones at a move or not', () => {
    const without = (setting: 'useNestedConnections' | 'createRelationWhenMovingElement') =>
      leaving({ settings: { ...DEFAULT_ARM_SETTINGS, [setting]: false } }).length;
    expect(without('useNestedConnections')).toBe(0);
    expect(without('createRelationWhenMovingElement')).toBe(2);
  });
});

describe('the operations of ARM after the dialog', () => {
  it('creates each chosen relationship with its connection, then the missing connections', () => {
    const plan = armPlan(
      input({ children: [role, otherActor], parentChildren: ['o-role', 'o-other'] }),
    );
    if (plan === undefined) {
      throw new Error('No plan');
    }
    const specialization = plan.rows
      .find((row) => row.child.objectId === 'o-other')
      ?.options.find((option) => option.type === 'SpecializationRelationship');
    if (specialization === undefined) {
      throw new Error('No specialization offered');
    }
    let next = 0;
    const operations = armOperations(
      { ...plan, missing: [{ relationship: assigned, sourceId: 'o-actor', targetId: 'o-role' }] },
      new Map([['o-other', specialization]]),
      () => `new-${String((next += 1))}`,
    );
    expect(operations).toEqual([
      {
        type: 'createRelationship',
        relationshipType: 'SpecializationRelationship',
        source: 'other',
        target: 'actor',
        id: 'new-1',
      },
      {
        type: 'addComponents',
        components: [
          {
            container: { kind: 'component', id: 'o-other' },
            object: {
              eClass: 'DiagramModelArchimateConnection',
              id: 'new-2',
              archimateRelationship: 'new-1',
              source: 'o-other',
              target: 'o-actor',
            },
          },
        ],
      },
      {
        type: 'addComponents',
        components: [
          {
            container: { kind: 'component', id: 'o-actor' },
            object: {
              eClass: 'DiagramModelArchimateConnection',
              id: 'new-3',
              archimateRelationship: 'assigned',
              source: 'o-actor',
              target: 'o-role',
            },
          },
        ],
      },
    ]);
  });

  it("connects the parent's and the child's objects when the child shows the parent's element", () => {
    const again: ArmObject = { ...actor, objectId: 'o-actor-again' };
    const plan = armPlan(input({ children: [again], parentChildren: ['o-actor-again'] }));
    const options = plan?.rows[0]?.options ?? [];
    const composition = options.find((option) => option.type === 'CompositionRelationship');
    const specialization = options.find((option) => option.type === 'SpecializationRelationship');
    if (plan === undefined || composition === undefined || specialization === undefined) {
      throw new Error('No composition or specialization offered');
    }
    const endsOf = (option: typeof composition) => {
      const [, connection] = armOperations(plan, new Map([['o-actor-again', option]]), () => 'id');
      return connection?.type === 'addComponents'
        ? connection.components.map(({ object }) => [object.source, object.target])
        : [];
    };
    expect(endsOf(composition)).toEqual([['o-actor', 'o-actor-again']]);
    expect(endsOf(specialization)).toEqual([['o-actor-again', 'o-actor']]);
  });

  it('copies a choice to another row as the same type in the same direction (Mapping.setSelected)', () => {
    const options = [
      {
        type: 'AssignmentRelationship',
        source: actor.concept,
        target: role.concept,
        reverse: false,
      },
    ] as const;
    expect(sameChoice(options, options[0])).toBe(options[0]);
    expect(sameChoice(options, { ...options[0], reverse: true })).toBe('keep');
    expect(sameChoice(options, undefined)).toBeUndefined();
  });
});
