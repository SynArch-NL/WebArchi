// @vitest-environment happy-dom

// ARM in a view (iteration 12): the dialog for one child and for several (NewNestedRelationDialog,
// NewNestedRelationsDialog), on the plan of `@webarchi/editing`, whose own tests cover the plan
// and the operations after the dialog.

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import {
  createRelationshipGraph,
  DEFAULT_ARM_SETTINGS,
  relationshipsMatrix,
  type RelationshipRef,
} from '@webarchi/core';
import { armPlan, type ArmInput, type ArmObject } from '@webarchi/editing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { startI18n } from '../src/i18n/index.ts';
import { ArmDialog } from '../src/views/ArmDialog.tsx';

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
    expect(dialog.textContent).toContain(
      "Select a relationship type if you wish to create new relationships between 'Client' and the following elements.",
    );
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
