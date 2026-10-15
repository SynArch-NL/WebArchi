// Translates Archi's ArchimateDiagramConnectionPolicyTests
// (archi-master/tests/com.archimatetool.editor.tests/src/com/archimatetool/editor/diagram/policies/
// ArchimateDiagramConnectionPolicyTests.java) and the existing relationships of
// CreateDiagramArchimateConnectionWithDialogCommandTests (…/diagram/commands/). Archi's tests of
// the start and complete commands check which command the policy gives; here that is whether the
// start and the end are valid. Its reconnect tests are TODO stubs in Archi.

import { describe, expect, it } from 'vitest';

import {
  PLAIN_CONNECTION,
  RELATIONSHIP_TYPES,
  connectionEndOf,
  existingRelationshipsOfType,
  isValidConnection,
  isValidConnectionSource,
  isValidPlainConnection,
  type ConceptRef,
  type ConnectionEnd,
} from '../src/index.ts';
import { TestModel } from './test-model.ts';

const object = (concept: ConceptRef): ConnectionEnd =>
  connectionEndOf('DiagramModelArchimateObject', concept);
const connection = (concept: ConceptRef): ConnectionEnd =>
  connectionEndOf('DiagramModelArchimateConnection', concept);
const NOTE = connectionEndOf('DiagramModelNote');
const GROUP = connectionEndOf('DiagramModelGroup');
const REFERENCE = connectionEndOf('DiagramModelReference');

describe('ArchimateDiagramConnectionPolicy (Archi ArchimateDiagramConnectionPolicyTests)', () => {
  it('getConnectionCreateCommand: a plain connection and a relationship start at an actor', () => {
    const model = new TestModel();
    const actor = object(model.concept('BusinessActor'));
    expect(isValidConnectionSource(model.graph, actor, PLAIN_CONNECTION)).toBe(true);
    expect(isValidConnectionSource(model.graph, actor, 'AssignmentRelationship')).toBe(true);
  });

  it('getConnectionCreateCommand: no specialization starts at an access relationship', () => {
    const model = new TestModel();
    const access = connection(model.concept('AccessRelationship'));
    expect(isValidConnectionSource(model.graph, access, 'SpecializationRelationship')).toBe(false);
  });

  it('getConnectionCompleteCommand: an assignment from an actor to a role', () => {
    const model = new TestModel();
    const actor = object(model.concept('BusinessActor'));
    const role = object(model.concept('BusinessRole'));
    expect(isValidConnection(model.graph, actor, role, 'AssignmentRelationship')).toBe(true);
  });

  it('isValidConnectionSource', () => {
    const model = new TestModel();
    const actor = object(model.concept('BusinessActor'));
    for (const type of RELATIONSHIP_TYPES) {
      expect(isValidConnectionSource(model.graph, actor, type)).toBe(true);
    }
    // Bogus one.
    const assignment = connection(model.concept('AssignmentRelationship'));
    expect(isValidConnectionSource(model.graph, assignment, 'SpecializationRelationship')).toBe(
      false,
    );
    // Any concept is a source for the Magic Connector.
    expect(isValidConnectionSource(model.graph, assignment, undefined)).toBe(true);
  });

  it('isValidConnection with a plain connection (DiagramModelConnection)', () => {
    const model = new TestModel();
    const dmao1 = object(model.concept('BusinessActor'));
    const dmao2 = object(model.concept('BusinessActor'));
    const valid = (source: ConnectionEnd, target: ConnectionEnd) =>
      isValidConnection(model.graph, source, target, PLAIN_CONNECTION);
    // Source == target.
    expect(valid(NOTE, NOTE)).toBe(true);
    expect(valid(GROUP, GROUP)).toBe(true);
    expect(valid(REFERENCE, REFERENCE)).toBe(true);
    // Both ArchiMate types.
    expect(valid(dmao1, dmao2)).toBe(false);
    expect(valid(GROUP, dmao2)).toBe(true);
    expect(valid(dmao2, GROUP)).toBe(true);
    expect(valid(REFERENCE, dmao2)).toBe(true);
    expect(valid(dmao2, REFERENCE)).toBe(true);
    expect(valid(NOTE, dmao1)).toBe(true);
    expect(valid(dmao1, NOTE)).toBe(true);
    expect(valid(NOTE, GROUP)).toBe(true);
    expect(valid(GROUP, NOTE)).toBe(true);
  });

  it('isValidConnection with an ArchiMate connection', () => {
    const model = new TestModel();
    const dmao1 = object(model.concept('BusinessActor'));
    const dmao2 = object(model.concept('BusinessActor'));
    expect(isValidConnection(model.graph, dmao1, dmao2, 'AssociationRelationship')).toBe(true);
    // Any pair of concepts for the Magic Connector.
    expect(isValidConnection(model.graph, dmao1, dmao2, undefined)).toBe(true);
    expect(isValidConnection(model.graph, GROUP, dmao2, 'AssociationRelationship')).toBe(false);
    expect(isValidConnection(model.graph, NOTE, dmao2, 'AssociationRelationship')).toBe(false);
  });

  it('isValidConnection with an ArchiMate connection to another', () => {
    const model = new TestModel();
    const dmao1 = object(model.concept('BusinessActor'));
    const conn1 = connection(model.concept('AssociationRelationship'));
    const conn2 = connection(model.concept('AssociationRelationship'));
    // From an object to a connection, and back.
    expect(isValidConnection(model.graph, dmao1, conn1, 'AssociationRelationship')).toBe(true);
    expect(isValidConnection(model.graph, conn1, dmao1, 'AssociationRelationship')).toBe(true);
    expect(isValidConnection(model.graph, dmao1, conn1, undefined)).toBe(true);
    // Never from a connection to a connection.
    expect(isValidConnection(model.graph, conn1, conn2, 'AssociationRelationship')).toBe(false);
    expect(isValidConnection(model.graph, conn2, conn1, 'AssociationRelationship')).toBe(false);
  });
});

describe('The connection rules beyond Archi’s tests', () => {
  it('never connects a plain connection, an image, or an object without its concept', () => {
    const model = new TestModel();
    const actor = object(model.concept('BusinessActor'));
    const plain = connectionEndOf(PLAIN_CONNECTION);
    const image = connectionEndOf('DiagramModelImage');
    const empty = connectionEndOf('DiagramModelArchimateObject');
    for (const end of [plain, image, empty]) {
      expect(isValidConnectionSource(model.graph, end, PLAIN_CONNECTION)).toBe(false);
      expect(isValidConnection(model.graph, NOTE, end, PLAIN_CONNECTION)).toBe(false);
      expect(isValidConnection(model.graph, end, actor, undefined)).toBe(false);
    }
  });

  it('starts no relationship and no Magic Connector at a note, a group, or a reference', () => {
    const model = new TestModel();
    for (const end of [NOTE, GROUP, REFERENCE]) {
      expect(isValidConnectionSource(model.graph, end, 'AssociationRelationship')).toBe(false);
      expect(isValidConnectionSource(model.graph, end, undefined)).toBe(false);
      expect(isValidConnectionSource(model.graph, end, PLAIN_CONNECTION)).toBe(true);
    }
  });

  it('follows the junction rules and the relationships of the graph', () => {
    const model = new TestModel();
    const actor = model.concept('BusinessActor');
    const role = model.concept('BusinessRole');
    const junction = model.concept('Junction');
    model.connect('AssignmentRelationship', actor, junction);
    // A junction takes one type of relationship.
    expect(isValidConnectionSource(model.graph, object(junction), 'AssignmentRelationship')).toBe(
      true,
    );
    expect(isValidConnectionSource(model.graph, object(junction), 'ServingRelationship')).toBe(
      false,
    );
    expect(
      isValidConnection(model.graph, object(junction), object(role), 'AssignmentRelationship'),
    ).toBe(true);
    // A relationship is not connected to one of its own ends.
    const assignment = model.connect('AssignmentRelationship', actor, role);
    expect(
      isValidConnection(
        model.graph,
        object(actor),
        connection(assignment),
        'AssociationRelationship',
      ),
    ).toBe(false);
  });

  it('allows a circular relationship when the matrix does', () => {
    const model = new TestModel();
    const actor = object(model.concept('BusinessActor'));
    expect(isValidConnection(model.graph, actor, actor, 'AssociationRelationship')).toBe(true);
    expect(isValidConnection(model.graph, actor, actor, 'TriggeringRelationship')).toBe(true);
  });
});

describe('getExistingRelationshipsOfType (Archi CreateDiagramArchimateConnectionWithDialogCommandTests)', () => {
  it('finds the relationships of exactly the type from the source to the target', () => {
    const model = new TestModel();
    const source = model.concept('BusinessActor');
    const target = model.concept('BusinessActor');
    expect(
      existingRelationshipsOfType(model.graph, source, target, 'AssignmentRelationship'),
    ).toEqual([]);
    const relation1 = model.connect('AssignmentRelationship', source, target);
    const relation2 = model.connect('FlowRelationship', source, target);
    expect(
      existingRelationshipsOfType(model.graph, source, target, 'AssignmentRelationship')[0],
    ).toEqual(relation1);
    expect(existingRelationshipsOfType(model.graph, source, target, 'FlowRelationship')[0]).toEqual(
      relation2,
    );
    // Not the other way round.
    expect(existingRelationshipsOfType(model.graph, target, source, 'FlowRelationship')).toEqual(
      [],
    );
  });
});

describe('isValidPlainConnection', () => {
  it('agrees with isValidConnection for a plain connection, for every pair of classes', () => {
    const model = new TestModel();
    const classes = [
      'DiagramModelArchimateObject',
      'DiagramModelArchimateConnection',
      'DiagramModelNote',
      'DiagramModelGroup',
      'DiagramModelReference',
      'DiagramModelConnection',
      'DiagramModelImage',
    ];
    const endOf = (eClass: string) =>
      connectionEndOf(
        eClass,
        eClass === 'DiagramModelArchimateConnection'
          ? model.concept('AssociationRelationship')
          : model.concept('BusinessActor'),
      );
    for (const source of classes) {
      for (const target of classes) {
        expect(isValidPlainConnection(source, target), `${source} ${target}`).toBe(
          isValidConnection(model.graph, endOf(source), endOf(target), PLAIN_CONNECTION),
        );
      }
    }
  });
});
