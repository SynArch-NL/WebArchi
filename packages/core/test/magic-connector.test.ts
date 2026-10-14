// The menus of the Magic Connector (Archi's MagicConnectionCreationTool, which has no tests of its
// own): the cases follow the behaviour of its menu building and Archi's help view_magic_connector.

import { describe, expect, it } from 'vitest';

import {
  MAGIC_CONNECTOR_LAYERS,
  RELATIONSHIP_TYPES,
  getValidRelationships,
  isMagicConnectorTarget,
  isValidRelationship,
  magicConnectorElementsFirst,
  magicConnectorRelationshipsFirst,
  magicConnectorTargetMenu,
  type ConceptType,
} from '../src/index.ts';
import { TestModel } from './test-model.ts';

describe('the Magic Connector on an existing target', () => {
  it('offers the valid types forward, then the valid types in reverse', () => {
    const model = new TestModel();
    const actor = model.concept('BusinessActor');
    const process = model.concept('BusinessProcess');
    const menu = magicConnectorTargetMenu(model.graph, actor, process);
    expect(menu.forward).toEqual(getValidRelationships(model.graph, actor, process));
    expect(menu.reverse).toEqual(getValidRelationships(model.graph, process, actor));
    expect(menu.forward).toContain('AssignmentRelationship');
    expect(menu.reverse).not.toContain('AssignmentRelationship');
    // In Archi's order of the relationship classes.
    const order = (types: readonly string[]) =>
      types.map((type) => RELATIONSHIP_TYPES.indexOf(type as never));
    expect(order(menu.forward)).toEqual([...order(menu.forward)].sort((a, b) => a - b));
  });

  it('offers the same types both ways from an object to itself', () => {
    const model = new TestModel();
    const actor = model.concept('BusinessActor');
    const menu = magicConnectorTargetMenu(model.graph, actor, actor);
    expect(menu.forward).toEqual(menu.reverse);
    expect(menu.forward).toContain('SpecializationRelationship');
  });

  it('leaves out what the view does not allow', () => {
    const model = new TestModel();
    const actor = model.concept('BusinessActor');
    const role = model.concept('BusinessRole');
    const menu = magicConnectorTargetMenu(
      model.graph,
      actor,
      role,
      (type) => type !== 'AssignmentRelationship',
    );
    expect(menu.forward).not.toContain('AssignmentRelationship');
    expect(menu.forward).toContain('AssociationRelationship');
  });

  it('offers nothing between two relationships', () => {
    const model = new TestModel();
    const menu = magicConnectorTargetMenu(
      model.graph,
      model.concept('AssociationRelationship'),
      model.concept('FlowRelationship'),
    );
    expect(menu).toEqual({ forward: [], reverse: [] });
  });

  it('takes no relationship of the source as its target', () => {
    const model = new TestModel();
    const actor = model.concept('BusinessActor');
    const role = model.concept('BusinessRole');
    const other = model.concept('BusinessActor');
    const assignment = model.connect('AssignmentRelationship', actor, role);
    expect(isMagicConnectorTarget(model.graph, actor, assignment)).toBe(false);
    expect(isMagicConnectorTarget(model.graph, assignment, role)).toBe(false);
    expect(isMagicConnectorTarget(model.graph, other, assignment)).toBe(true);
    expect(isMagicConnectorTarget(model.graph, actor, role)).toBe(true);
  });
});

describe('the Magic Connector on empty space', () => {
  it('has the layers of Archi’s menus, with the connectors under Other, last', () => {
    expect(MAGIC_CONNECTOR_LAYERS.map((entry) => entry.layer)).toEqual([
      'strategy',
      'business',
      'application',
      'technology',
      'physical',
      'motivation',
      'implementationMigration',
      'other',
    ]);
    expect(MAGIC_CONNECTOR_LAYERS.at(-1)?.elementTypes).toEqual([
      'Location',
      'Grouping',
      'Junction',
    ]);
  });

  it('lists the relationships first, each with the element types it may go to', () => {
    const model = new TestModel();
    const actor = model.concept('BusinessActor');
    const menu = magicConnectorRelationshipsFirst(model.graph, actor);
    expect(menu.map((entry) => entry.relationshipType)).toEqual(
      RELATIONSHIP_TYPES.filter((type) => menu.some((entry) => entry.relationshipType === type)),
    );
    for (const { relationshipType, layers } of menu) {
      for (const { elementTypes } of layers) {
        expect(elementTypes.length).toBeGreaterThan(0);
        for (const elementType of elementTypes) {
          expect(
            isValidRelationship(
              model.graph,
              actor,
              { id: 'x', type: elementType },
              relationshipType,
            ),
          ).toBe(true);
        }
      }
    }
    // A specialization goes to an element of the same type, a grouping, or a junction.
    const specialization = menu.find(
      (entry) => entry.relationshipType === 'SpecializationRelationship',
    );
    expect(specialization?.layers).toEqual([
      { layer: 'business', elementTypes: ['BusinessActor'] },
      { layer: 'other', elementTypes: ['Grouping', 'Junction'] },
    ]);
  });

  it('lists the elements first, each with the relationships that may go to it', () => {
    const model = new TestModel();
    const actor = model.concept('BusinessActor');
    const menu = magicConnectorElementsFirst(model.graph, actor);
    const business = menu.find((entry) => entry.layer === 'business');
    const role = business?.elements.find((entry) => entry.elementType === 'BusinessRole');
    expect(role?.relationshipTypes).toEqual(
      getValidRelationships(model.graph, actor, { id: 'x', type: 'BusinessRole' }),
    );
    const other = menu.find((entry) => entry.layer === 'other');
    expect(other?.elements.map((entry) => entry.elementType)).toEqual([
      'Location',
      'Grouping',
      'Junction',
    ]);
  });

  it('starts only the type of its relationships at a junction', () => {
    const model = new TestModel();
    const actor = model.concept('BusinessActor');
    const junction = model.concept('Junction');
    model.connect('AssignmentRelationship', actor, junction);
    const menu = magicConnectorRelationshipsFirst(model.graph, junction);
    expect(menu.map((entry) => entry.relationshipType)).toEqual(['AssignmentRelationship']);
    // The junction's incoming actor decides the targets.
    const targets = menu[0]?.layers.flatMap((entry) => entry.elementTypes) ?? [];
    expect(targets).toContain('BusinessRole');
    expect(targets).not.toContain('BusinessObject');
  });

  it('leaves out what the view does not allow, and the layers left empty', () => {
    const model = new TestModel();
    const actor = model.concept('BusinessActor');
    const allowed = (type: ConceptType) =>
      type === 'AssociationRelationship' || type === 'BusinessRole' || type === 'Grouping';
    expect(magicConnectorRelationshipsFirst(model.graph, actor, allowed)).toEqual([
      {
        relationshipType: 'AssociationRelationship',
        layers: [
          { layer: 'business', elementTypes: ['BusinessRole'] },
          { layer: 'other', elementTypes: ['Grouping'] },
        ],
      },
    ]);
    expect(magicConnectorElementsFirst(model.graph, actor, allowed)).toEqual([
      {
        layer: 'business',
        elements: [{ elementType: 'BusinessRole', relationshipTypes: ['AssociationRelationship'] }],
      },
      {
        layer: 'other',
        elements: [{ elementType: 'Grouping', relationshipTypes: ['AssociationRelationship'] }],
      },
    ]);
  });

  it('offers no new element from a relationship but an association', () => {
    const model = new TestModel();
    const menu = magicConnectorRelationshipsFirst(
      model.graph,
      model.concept('AssociationRelationship'),
    );
    expect(menu.map((entry) => entry.relationshipType)).toEqual(['AssociationRelationship']);
    expect(menu[0]?.layers.flatMap((entry) => entry.elementTypes).includes('Junction')).toBe(false);
  });
});
