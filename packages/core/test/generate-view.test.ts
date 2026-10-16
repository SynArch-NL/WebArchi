// Generate View: the elements and connections of a generated view, and its dialog's viewpoints and
// name. Archi has no tests of GenerateViewCommand or GenerateViewDialog; these follow their code
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/tools/).

import { describe, expect, it } from 'vitest';

import {
  generatedViewContent,
  generatedViewName,
  generateViewViewpoints,
  getAllViewpoints,
  getViewpoint,
  NONE_VIEWPOINT,
  type ConceptRef,
  type ConceptType,
  type RelationshipRef,
  type RelationshipType,
} from '../src/index.ts';

const concept = (id: string, type: ConceptType): ConceptRef => ({ id, type });
const relationship = (
  id: string,
  type: RelationshipType,
  source: ConceptRef,
  target: ConceptRef,
): RelationshipRef => ({ id, type, source, target });

const actor = concept('actor', 'BusinessActor');
const role = concept('role', 'BusinessRole');
const service = concept('service', 'BusinessService');
const application = concept('application', 'ApplicationComponent');
const node = concept('node', 'Node');
const far = concept('far', 'BusinessActor');

const assignment = relationship('assignment', 'AssignmentRelationship', actor, role);
const serving = relationship('serving', 'ServingRelationship', service, actor);
const realization = relationship('realization', 'RealizationRelationship', role, service);
const roleToFar = relationship('role-far', 'AssociationRelationship', role, far);
const RELATIONSHIPS = [assignment, serving, realization, roleToFar];

const ids = (items: readonly { readonly id: string }[]) => items.map((item) => item.id);

describe('the elements of a generated view (getElementsToAdd, addElement)', () => {
  it('adds the targets of outgoing and the sources of incoming relationships, one level', () => {
    const content = generatedViewContent([actor], RELATIONSHIPS, NONE_VIEWPOINT, false);

    expect(ids(content.selected)).toEqual(['actor']);
    expect(ids(content.related)).toEqual(['role', 'service']);
  });

  it('leaves out the related elements that the viewpoint does not allow, not the selected ones', () => {
    const toNode = relationship('to-node', 'AssociationRelationship', actor, node);
    const organization = getViewpoint('organization');
    const content = generatedViewContent(
      [actor, application],
      [...RELATIONSHIPS, toNode],
      organization,
      false,
    );

    expect(ids(content.selected)).toEqual(['actor', 'application']);
    expect(ids(content.related)).toEqual(['role']);
  });

  it('adds the ends of a related relationship that are elements', () => {
    const toAssignment = relationship(
      'to-assignment',
      'AssociationRelationship',
      application,
      assignment,
    );
    const content = generatedViewContent(
      [application],
      [...RELATIONSHIPS, toAssignment],
      NONE_VIEWPOINT,
      false,
    );

    expect(ids(content.related)).toEqual(['actor', 'role']);
  });

  it('takes each element once and nothing but elements from the selection', () => {
    const content = generatedViewContent(
      [actor, actor, assignment, role],
      RELATIONSHIPS,
      NONE_VIEWPOINT,
      false,
    );

    expect(ids(content.selected)).toEqual(['actor', 'role']);
    expect(ids(content.related)).toEqual(['service', 'far']);
  });
});

describe('the connections of a generated view', () => {
  it('connects only the relationships of a selected element, unless all are asked for', () => {
    const some = generatedViewContent([actor], RELATIONSHIPS, NONE_VIEWPOINT, false);
    const all = generatedViewContent([actor], RELATIONSHIPS, NONE_VIEWPOINT, true);

    expect(ids(some.connections)).toEqual(['assignment', 'serving']);
    expect(ids(all.connections)).toEqual(['assignment', 'realization', 'serving']);
  });

  it('connects an element to itself', () => {
    const toItself = relationship('itself', 'AssociationRelationship', actor, actor);
    const content = generatedViewContent([actor], [toItself], NONE_VIEWPOINT, false);

    expect(ids(content.connections)).toEqual(['itself']);
  });

  it('adds connections to connections whatever the option says, along their chains', () => {
    const toAssignment = relationship(
      'to-assignment',
      'AssociationRelationship',
      service,
      assignment,
    );
    const toAssociation = relationship(
      'to-association',
      'AssociationRelationship',
      toAssignment,
      role,
    );
    const content = generatedViewContent(
      [actor],
      [...RELATIONSHIPS, toAssignment, toAssociation],
      NONE_VIEWPOINT,
      false,
    );

    expect(ids(content.connections)).toEqual([
      'assignment',
      'serving',
      'to-assignment',
      'to-association',
    ]);
  });

  it('does not connect a relationship whose other end is not on the view', () => {
    const toFar = generatedViewContent([role], RELATIONSHIPS, getViewpoint('organization'), true);

    // The service is not allowed by the viewpoint, so neither is the realization drawn.
    expect(ids(toFar.related)).toEqual(['far', 'actor']);
    expect(ids(toFar.connections)).toEqual(['role-far', 'assignment']);
  });
});

describe('the dialog of Generate View (GenerateViewDialog)', () => {
  it('offers "None" first and the viewpoints that allow every selected element, by name', () => {
    const offered = generateViewViewpoints(['BusinessActor', 'ApplicationComponent']);
    const names = offered.map((viewpoint) => viewpoint.name);

    expect(offered[0]).toBe(NONE_VIEWPOINT);
    expect(names.slice(1)).toEqual([...names.slice(1)].sort());
    expect(ids(offered)).toContain('business_process_cooperation');
    expect(ids(offered)).not.toContain('organization');
    expect(offered.length).toBeLessThan(getAllViewpoints().length);
  });

  it('offers every viewpoint for a grouping or a junction, which every viewpoint allows', () => {
    expect(generateViewViewpoints(['Grouping', 'Junction'])).toEqual(getAllViewpoints());
  });

  it('proposes the name "Generated View for" the first element', () => {
    expect(generatedViewName('Customer')).toBe('Generated View for Customer');
  });
});
