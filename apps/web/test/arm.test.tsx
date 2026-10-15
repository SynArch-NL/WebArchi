// @vitest-environment happy-dom

// ARM in a view (iteration 12): the plan of a nesting from the model's settings, the operations
// after the dialog, the dialog for one child and for several (NewNestedRelationDialog,
// NewNestedRelationsDialog), and the ARM settings in the model's properties
// (ConnectionsARMPreferencePage).

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import {
  createRelationshipGraph,
  DEFAULT_ARM_SETTINGS,
  relationshipsMatrix,
  type ArmSettings,
  type RelationshipRef,
} from '@webarchi/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { startI18n } from '../src/i18n/index.ts';
import { ArmDialog } from '../src/workbench/views/ArmDialog.tsx';
import {
  armOperations,
  armPlan,
  sameChoice,
  type ArmInput,
  type ArmObject,
} from '../src/workbench/views/arm.ts';

startI18n();

afterEach(() => {
  cleanup();
});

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

describe('the ARM dialog', () => {
  it("offers one child its relationships, the first chosen, with Archi's sentences", () => {
    const plan = armPlan(input());
    if (plan === undefined) {
      throw new Error('No plan');
    }
    const onDone = vi.fn();
    render(<ArmDialog plan={plan} onDone={onDone} />);
    const dialog = screen.getByRole('dialog', { name: 'New Relationship' });
    expect(dialog.textContent).toContain(
      "Select a relationship type if you wish to create a new relationship between 'Client' and 'Insurant'.",
    );
    const option = within(dialog).getByRole('option', {
      name: 'Assignment relation: Client is assigned to Insurant',
    });
    expect(option.getAttribute('aria-selected')).toBe('true');
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    expect(onDone).toHaveBeenCalledWith(new Map([['o-role', plan.rows[0]?.options[0]]]));
  });

  it('creates nothing with None', () => {
    const plan = armPlan(input());
    if (plan === undefined) {
      throw new Error('No plan');
    }
    const onDone = vi.fn();
    render(<ArmDialog plan={plan} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'None' }));
    expect(onDone).toHaveBeenCalledWith(new Map());
  });

  it('gives several children a row each, the first offered relationship chosen, and copies a choice made with Ctrl', () => {
    const plan = armPlan(
      input({ children: [role, otherActor], parentChildren: ['o-role', 'o-other'] }),
    );
    if (plan === undefined) {
      throw new Error('No plan');
    }
    const onDone = vi.fn();
    render(<ArmDialog plan={plan} onDone={onDone} />);
    const dialog = screen.getByRole('dialog', { name: 'New Relationships' });
    const ofRole = within(dialog).getByRole('combobox', { name: 'Relationship of Insurant' });
    const ofBroker = within(dialog).getByRole('combobox', { name: 'Relationship of Broker' });
    expect((ofRole as HTMLSelectElement).selectedOptions[0]?.textContent).toBe(
      'Assignment relation: Client is assigned to Insurant',
    );
    // (none) for the role, with Ctrl: the broker takes (none) too.
    fireEvent.keyDown(window, { key: 'Control', ctrlKey: true });
    fireEvent.change(ofRole, { target: { value: '0' } });
    fireEvent.keyUp(window, { key: 'Control', ctrlKey: false });
    expect((ofBroker as HTMLSelectElement).value).toBe('0');
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    expect(onDone).toHaveBeenCalledWith(new Map());
  });
});
