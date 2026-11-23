// What the touch shell's `⊕` offers (#172): the targets that the rules allow from a source, and
// the relationships to each, forward first, under the Magic Connector's rules of `core`.

import {
  createRelationshipGraph,
  relationshipsMatrix,
  type ConceptRef,
  type ConceptType,
} from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import { connectTargets } from '../src/touch/connectTargets.ts';

const actor: ConceptRef = { id: 'actor', type: 'BusinessActor' };
const role: ConceptRef = { id: 'role', type: 'BusinessRole' };
const everything = () => true;

describe("the touch shell's ⊕", () => {
  it('offers an existing element the relationships forward, then in reverse', () => {
    const targets = connectTargets(
      createRelationshipGraph([]),
      actor,
      everything,
      relationshipsMatrix,
    );
    const options = targets.optionsTo(role);
    expect(options).toContainEqual({ type: 'AssignmentRelationship', reverse: false });
    expect(options).toContainEqual({ type: 'AssociationRelationship', reverse: true });
    const firstReverse = options.findIndex((option) => option.reverse);
    expect(options.slice(firstReverse).every((option) => option.reverse)).toBe(true);
    expect(options).not.toContainEqual({ type: 'AssignmentRelationship', reverse: true });
  });

  it('offers nothing to the source itself, nor to a relationship of the source', () => {
    const relationship: ConceptRef = { id: 'assigned', type: 'AssignmentRelationship' };
    const graph = createRelationshipGraph([
      { id: 'assigned', type: 'AssignmentRelationship', source: actor, target: role },
    ]);
    const targets = connectTargets(graph, actor, everything, relationshipsMatrix);
    expect(targets.optionsTo(actor)).toEqual([]);
    expect(targets.optionsTo(relationship)).toEqual([]);
  });

  it('offers the new element types that a relationship from the source reaches, forward only', () => {
    const targets = connectTargets(
      createRelationshipGraph([]),
      actor,
      everything,
      relationshipsMatrix,
    );
    expect(targets.newTypes.has('BusinessRole')).toBe(true);
    expect(targets.optionsToNew('BusinessRole')).toContainEqual({
      type: 'AssignmentRelationship',
      reverse: false,
    });
    expect(targets.optionsToNew('BusinessRole').every((option) => !option.reverse)).toBe(true);
    expect(targets.optionsToNew('NoSuchType')).toEqual([]);
  });

  it("keeps to the view's viewpoint", () => {
    const business = (type: ConceptType) =>
      type.startsWith('Business') || type.endsWith('Relationship');
    const targets = connectTargets(
      createRelationshipGraph([]),
      actor,
      business,
      relationshipsMatrix,
    );
    expect(targets.newTypes.has('ApplicationComponent')).toBe(false);
    expect(targets.newTypes.has('BusinessRole')).toBe(true);
  });
});
