// The rules of ARM. The first block translates testIsNestedConnectionTypeRelationship of Archi's
// DiagramModelUtilsNestedRelationsTests and hasDiagramModelArchimateConnection of
// DiagramModelUtilsTests (archi-master/tests/com.archimatetool.editor.tests/src/com/archimatetool/
// editor/model/); its testShouldBeHiddenConnection is translated in the notation package, which
// hides the connections of a scene. Archi has no tests of CreateNestedArchimateConnectionsWith-
// DialogCommand or its dialogs; the other cases follow their code.

import { describe, expect, it } from 'vitest';

import {
  ARM_FEATURES,
  ARM_RELATIONSHIP_ORDER,
  DEFAULT_ARM_SETTINGS,
  RELATIONSHIP_TYPES,
  armSettingsOf,
  canAddNewRelationship,
  hasRelationshipConnection,
  hidesNestedConnection,
  inArmOrder,
  isNestedConnectionTypeRelationship,
  isValidRelationship,
  missingNestedConnections,
  nestedRelationshipOptions,
  offersNewRelationship,
  withArmSettings,
  type ArmSettings,
} from '../src/index.ts';
import { TestModel } from './test-model.ts';

describe('DiagramModelUtils (Archi DiagramModelUtilsNestedRelationsTests, DiagramModelUtilsTests)', () => {
  it('isNestedConnectionTypeRelationship: every relationship type by default', () => {
    for (const type of RELATIONSHIP_TYPES) {
      expect(isNestedConnectionTypeRelationship(DEFAULT_ARM_SETTINGS, type)).toBe(true);
    }
  });

  it('hasDiagramModelArchimateConnection: the relationship and the direction count', () => {
    const connections = [
      { sourceId: 'dmo1', targetId: 'dmo2', relationshipId: 'relationship' },
      { sourceId: 'dmo3', targetId: 'dmo4', relationshipId: 'relationship' },
      { sourceId: 'dmo4', targetId: 'dmo1', relationshipId: 'relationship' },
    ];
    expect(hasRelationshipConnection(connections, 'dmo1', 'dmo2', 'relationship2')).toBe(false);
    expect(hasRelationshipConnection(connections, 'dmo1', 'dmo2', 'relationship')).toBe(true);
    expect(hasRelationshipConnection(connections, 'dmo3', 'dmo4', 'relationship')).toBe(true);
    expect(hasRelationshipConnection(connections, 'dmo4', 'dmo1', 'relationship')).toBe(true);
    expect(hasRelationshipConnection(connections, 'dmo2', 'dmo1', 'relationship')).toBe(false);
    expect(hasRelationshipConnection(connections, 'dmo4', 'dmo3', 'relationship')).toBe(false);
    expect(hasRelationshipConnection(connections, 'dmo1', 'dmo4', 'relationship')).toBe(false);
  });
});

describe('the ARM settings', () => {
  it('are Archi’s defaults, in ARM’s order', () => {
    expect(DEFAULT_ARM_SETTINGS.useNestedConnections).toBe(true);
    // NEW_RELATIONS_TYPES 994, NEW_REVERSE_RELATIONS_TYPES 0, HIDDEN_RELATIONS_TYPES 2047.
    expect(DEFAULT_ARM_SETTINGS.newRelationsTypes).toEqual([
      'CompositionRelationship',
      'AggregationRelationship',
      'AccessRelationship',
      'AssignmentRelationship',
      'RealizationRelationship',
      'SpecializationRelationship',
    ]);
    expect(DEFAULT_ARM_SETTINGS.newReverseRelationsTypes).toEqual([]);
    expect([...DEFAULT_ARM_SETTINGS.hiddenRelationsTypes].sort()).toEqual(
      [...RELATIONSHIP_TYPES].sort(),
    );
    expect(inArmOrder(['FlowRelationship', 'CompositionRelationship'])).toEqual([
      'CompositionRelationship',
      'FlowRelationship',
    ]);
    expect(ARM_RELATIONSHIP_ORDER).toHaveLength(11);
  });

  it('offer a new relationship only under the main switch', () => {
    expect(offersNewRelationship(DEFAULT_ARM_SETTINGS, 'newElement')).toBe(true);
    expect(offersNewRelationship(DEFAULT_ARM_SETTINGS, 'modelTreeElement')).toBe(true);
    expect(offersNewRelationship(DEFAULT_ARM_SETTINGS, 'movedElement')).toBe(true);
    const off: ArmSettings = { ...DEFAULT_ARM_SETTINGS, useNestedConnections: false };
    expect(offersNewRelationship(off, 'newElement')).toBe(false);
    expect(
      offersNewRelationship(
        { ...DEFAULT_ARM_SETTINGS, createRelationWhenMovingElement: false },
        'movedElement',
      ),
    ).toBe(false);
  });

  it('hide a nested connection by its type, a plain one always, nothing when off', () => {
    const settings: ArmSettings = {
      ...DEFAULT_ARM_SETTINGS,
      hiddenRelationsTypes: ['CompositionRelationship'],
    };
    expect(hidesNestedConnection(settings, 'CompositionRelationship')).toBe(true);
    expect(hidesNestedConnection(settings, 'AssociationRelationship')).toBe(false);
    expect(hidesNestedConnection(settings, undefined)).toBe(true);
    expect(
      hidesNestedConnection(
        { ...settings, useNestedConnections: false },
        'CompositionRelationship',
      ),
    ).toBe(false);
    expect(hidesNestedConnection({ ...settings, useNestedConnections: false }, undefined)).toBe(
      false,
    );
  });
});

describe('canAddNewRelationship (CreateNestedArchimateConnectionsWithDialogCommand)', () => {
  it('when an offered type is valid and none of them exists yet', () => {
    const model = new TestModel();
    const actor = model.concept('BusinessActor');
    const role = model.concept('BusinessRole');
    expect(canAddNewRelationship(model.graph, actor, role, DEFAULT_ARM_SETTINGS)).toBe(true);
    // A relationship of another type does not count.
    model.connect('ServingRelationship', actor, role);
    expect(canAddNewRelationship(model.graph, actor, role, DEFAULT_ARM_SETTINGS)).toBe(true);
    model.connect('AssignmentRelationship', actor, role);
    expect(canAddNewRelationship(model.graph, actor, role, DEFAULT_ARM_SETTINGS)).toBe(false);
  });

  it('not when the child specializes the parent', () => {
    const model = new TestModel();
    const parent = model.concept('BusinessActor');
    const child = model.concept('BusinessActor');
    model.connect('SpecializationRelationship', child, parent);
    expect(canAddNewRelationship(model.graph, parent, child, DEFAULT_ARM_SETTINGS)).toBe(false);
  });

  it('with reverse types: not when one exists from the child, and when one is valid', () => {
    const model = new TestModel();
    const parent = model.concept('BusinessActor');
    const child = model.concept('BusinessActor');
    const settings: ArmSettings = {
      ...DEFAULT_ARM_SETTINGS,
      newRelationsTypes: [],
      newReverseRelationsTypes: ['FlowRelationship'],
    };
    expect(canAddNewRelationship(model.graph, parent, child, settings)).toBe(true);
    model.connect('FlowRelationship', child, parent);
    expect(canAddNewRelationship(model.graph, parent, child, settings)).toBe(false);
  });

  it('not when no offered type is valid', () => {
    const model = new TestModel();
    const parent = model.concept('BusinessObject');
    const child = model.concept('BusinessActor');
    const settings: ArmSettings = {
      ...DEFAULT_ARM_SETTINGS,
      newRelationsTypes: ['AssignmentRelationship'],
    };
    expect(isValidRelationship(model.graph, parent, child, 'AssignmentRelationship')).toBe(false);
    expect(canAddNewRelationship(model.graph, parent, child, settings)).toBe(false);
  });
});

describe('nestedRelationshipOptions (NewNestedRelationDialog)', () => {
  it('offers the valid types in ARM’s order, a specialization from the child', () => {
    const model = new TestModel();
    const parent = model.concept('BusinessActor');
    const child = model.concept('BusinessActor');
    const options = nestedRelationshipOptions(model.graph, parent, child, DEFAULT_ARM_SETTINGS);
    expect(options.map((option) => option.type)).toEqual(
      inArmOrder(DEFAULT_ARM_SETTINGS.newRelationsTypes).filter((type) =>
        isValidRelationship(model.graph, parent, child, type),
      ),
    );
    const specialization = options.find((option) => option.type === 'SpecializationRelationship');
    expect(specialization).toEqual({
      type: 'SpecializationRelationship',
      source: child,
      target: parent,
      reverse: false,
    });
    const composition = options.find((option) => option.type === 'CompositionRelationship');
    expect(composition).toEqual({
      type: 'CompositionRelationship',
      source: parent,
      target: child,
      reverse: false,
    });
  });

  it('offers the reverse types after them, from the child to the parent', () => {
    const model = new TestModel();
    const parent = model.concept('BusinessCollaboration');
    const child = model.concept('BusinessActor');
    const settings: ArmSettings = {
      ...DEFAULT_ARM_SETTINGS,
      newRelationsTypes: ['AggregationRelationship'],
      newReverseRelationsTypes: ['ServingRelationship'],
    };
    expect(nestedRelationshipOptions(model.graph, parent, child, settings)).toEqual([
      { type: 'AggregationRelationship', source: parent, target: child, reverse: false },
      { type: 'ServingRelationship', source: child, target: parent, reverse: true },
    ]);
  });

  it('leaves out what the view does not allow', () => {
    const model = new TestModel();
    const parent = model.concept('BusinessActor');
    const child = model.concept('BusinessRole');
    const options = nestedRelationshipOptions(
      model.graph,
      parent,
      child,
      DEFAULT_ARM_SETTINGS,
      (type) => type === 'AssignmentRelationship',
    );
    expect(options.map((option) => option.type)).toEqual(['AssignmentRelationship']);
  });
});

describe('missingNestedConnections (createNewConnectionCommands)', () => {
  it('adds the connections of hidden relationships that the view lacks, both ways', () => {
    const model = new TestModel();
    const parent = model.concept('BusinessActor');
    const child = model.concept('BusinessRole');
    const assignment = model.connect('AssignmentRelationship', parent, child);
    const composition = model.connect('CompositionRelationship', parent, child);
    const flow = model.connect('FlowRelationship', child, parent);
    const missing = missingNestedConnections(
      model.graph,
      { objectId: 'p', concept: parent },
      [{ objectId: 'c', concept: child }],
      ['c'],
      [],
      DEFAULT_ARM_SETTINGS,
    );
    expect(missing).toEqual([
      { relationship: assignment, sourceId: 'p', targetId: 'c' },
      { relationship: composition, sourceId: 'p', targetId: 'c' },
      { relationship: flow, sourceId: 'c', targetId: 'p' },
    ]);
  });

  it('adds none in a direction that has one connection already', () => {
    const model = new TestModel();
    const parent = model.concept('BusinessActor');
    const child = model.concept('BusinessRole');
    const assignment = model.connect('AssignmentRelationship', parent, child);
    model.connect('CompositionRelationship', parent, child);
    const missing = missingNestedConnections(
      model.graph,
      { objectId: 'p', concept: parent },
      [{ objectId: 'c', concept: child }],
      ['c'],
      [{ id: 'x', sourceId: 'p', targetId: 'c', relationshipId: assignment.id }],
      DEFAULT_ARM_SETTINGS,
    );
    expect(missing).toEqual([]);
  });

  it('adds only the hidden types', () => {
    const model = new TestModel();
    const parent = model.concept('BusinessActor');
    const child = model.concept('BusinessRole');
    model.connect('AssignmentRelationship', parent, child);
    const missing = missingNestedConnections(
      model.graph,
      { objectId: 'p', concept: parent },
      [{ objectId: 'c', concept: child }],
      ['c'],
      [],
      { ...DEFAULT_ARM_SETTINGS, hiddenRelationsTypes: ['CompositionRelationship'] },
    );
    expect(missing).toEqual([]);
  });

  it('connects the parent with the connection of a relationship of its children, in its direction', () => {
    const model = new TestModel();
    const parent = model.concept('BusinessActor');
    const a = model.concept('BusinessRole');
    const b = model.concept('BusinessRole');
    const flow = model.connect('FlowRelationship', a, b);
    const toConnection = model.connect('AssociationRelationship', parent, flow);
    const fromConnection = model.connect('AssociationRelationship', flow, parent);
    const connections = [{ id: 'flow', sourceId: 'a', targetId: 'b', relationshipId: flow.id }];
    const missing = missingNestedConnections(
      model.graph,
      { objectId: 'p', concept: parent },
      [{ objectId: 'a', concept: a }],
      ['a'],
      connections,
      DEFAULT_ARM_SETTINGS,
    );
    expect(missing).toEqual([
      { relationship: toConnection, sourceId: 'p', targetId: 'flow' },
      { relationship: fromConnection, sourceId: 'flow', targetId: 'p' },
    ]);
    // Not once the view has them.
    expect(
      missingNestedConnections(
        model.graph,
        { objectId: 'p', concept: parent },
        [{ objectId: 'a', concept: a }],
        ['a'],
        [
          ...connections,
          { id: 'x', sourceId: 'p', targetId: 'flow', relationshipId: toConnection.id },
          { id: 'y', sourceId: 'flow', targetId: 'p', relationshipId: fromConnection.id },
        ],
        DEFAULT_ARM_SETTINGS,
      ),
    ).toEqual([]);
  });
});

describe('the ARM settings as features of the model', () => {
  const feature = (name: string, value: string) => ({ name, value });

  it('reads Archi’s defaults from a model without them', () => {
    expect(armSettingsOf([])).toEqual(DEFAULT_ARM_SETTINGS);
    expect(armSettingsOf([feature('other', 'x')])).toEqual(DEFAULT_ARM_SETTINGS);
  });

  it('stores only what differs from the defaults, and reads it back', () => {
    const settings: ArmSettings = {
      ...DEFAULT_ARM_SETTINGS,
      createRelationWhenMovingElement: false,
      newReverseRelationsTypes: ['FlowRelationship', 'ServingRelationship'],
      hiddenRelationsTypes: [],
    };
    const features = withArmSettings([feature('other', 'x')], settings, feature);
    expect(features).toEqual([
      feature('other', 'x'),
      feature(ARM_FEATURES.createRelationWhenMovingElement, 'false'),
      feature(ARM_FEATURES.newReverseRelationsTypes, 'ServingRelationship,FlowRelationship'),
      feature(ARM_FEATURES.hiddenRelationsTypes, ''),
    ]);
    expect(armSettingsOf(features)).toEqual({
      ...settings,
      newReverseRelationsTypes: ['ServingRelationship', 'FlowRelationship'],
    });
    // Back to the defaults: the features leave, the others stay.
    expect(withArmSettings(features, DEFAULT_ARM_SETTINGS, feature)).toEqual([
      feature('other', 'x'),
    ]);
  });

  it('replaces a stored setting in its place, once', () => {
    const stored = [
      feature(ARM_FEATURES.useNestedConnections, 'false'),
      feature('other', 'x'),
      feature(ARM_FEATURES.useNestedConnections, 'true'),
    ];
    expect(
      withArmSettings(stored, { ...DEFAULT_ARM_SETTINGS, useNestedConnections: false }, feature),
    ).toEqual([feature(ARM_FEATURES.useNestedConnections, 'false'), feature('other', 'x')]);
  });

  it('reads the default for a value that is not one', () => {
    expect(
      armSettingsOf([
        feature(ARM_FEATURES.useNestedConnections, 'yes'),
        feature(ARM_FEATURES.newRelationsTypes, 'CompositionRelationship,BusinessActor'),
      ]),
    ).toEqual(DEFAULT_ARM_SETTINGS);
  });
});
