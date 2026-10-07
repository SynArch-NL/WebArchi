// The SHACL Core shapes on ArchiMate model data, validated as HealthyData does (test/shacl.ts).

import { describe, expect, it } from 'vitest';

import { validate } from './shacl.ts';

const AM = 'https://synarch.nl/ns/archimate#';
const SHAPES = 'https://synarch.nl/ns/shapes#';
const C = 'https://synarch.nl/id/model/m1/concept/';

/** A small, valid model with every concept attribute that has a shape. */
const VALID_MODEL = `
model:model a mdl:Model .

c:actor a am:BusinessActor ; mdl:model model:model ; mdl:archiId "actor" ;
    rdfs:label "Customer" ; dcterms:description "A customer of the insurer." .
c:role a am:BusinessRole ; mdl:model model:model ; mdl:archiId "role" .
c:object a am:BusinessObject ; mdl:model model:model ; mdl:archiId "object" .
c:junction a am:Junction ; mdl:model model:model ; mdl:archiId "junction" ;
    am:junctionType am:JunctionType-or .

c:assignment a am:AssignmentRelationship ; mdl:model model:model ; mdl:archiId "assignment" ;
    am:source c:actor ; am:target c:role .
c:access a am:AccessRelationship ; mdl:model model:model ; mdl:archiId "access" ;
    am:source c:role ; am:target c:object ; am:accessType am:AccessType-read .
c:association a am:AssociationRelationship ; mdl:model model:model ; mdl:archiId "association" ;
    am:source c:object ; am:target c:assignment ; am:directed true .
c:influence a am:InfluenceRelationship ; mdl:model model:model ; mdl:archiId "influence" ;
    am:source c:junction ; am:target c:role ; am:strength "++" .
`;

async function violationsOf(extra: string) {
  return (await validate(VALID_MODEL + extra)).map(
    ({ focusNode, path, constraint, sourceShape }) => ({
      focusNode: focusNode.replace(C, 'c:'),
      path: path?.replace(AM, 'am:'),
      constraint,
      sourceShape: sourceShape.replace(SHAPES, 'shape:'),
    }),
  );
}

describe('shapes of model data', () => {
  it('accept the assets on their own', async () => {
    expect(await validate('')).toEqual([]);
  });

  it('accept a valid model', async () => {
    expect(await validate(VALID_MODEL)).toEqual([]);
  });

  it('require one model and one non-empty Archi ID per concept', async () => {
    expect(
      await violationsOf(`
        c:orphan a am:Node ; mdl:archiId "orphan" .
        c:twice a am:Node ; mdl:model model:model ; mdl:archiId "a", "b" .
        c:blank a am:Node ; mdl:model model:model ; mdl:archiId "" .
        c:wrongModel a am:Node ; mdl:model c:actor ; mdl:archiId "wrongModel" .
      `),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          focusNode: 'c:orphan',
          constraint: 'MinCount',
          sourceShape: 'shape:Concept-model',
        }),
        expect.objectContaining({
          focusNode: 'c:twice',
          constraint: 'MaxCount',
          sourceShape: 'shape:Concept-archiId',
        }),
        expect.objectContaining({
          focusNode: 'c:blank',
          constraint: 'MinLength',
          sourceShape: 'shape:Concept-archiId',
        }),
        expect.objectContaining({
          focusNode: 'c:wrongModel',
          constraint: 'Class',
          sourceShape: 'shape:Concept-model',
        }),
      ]),
    );
  });

  it('allow at most one name and one documentation, as strings', async () => {
    const violations = await violationsOf(`
      c:named a am:Node ; mdl:model model:model ; mdl:archiId "named" ;
          rdfs:label "One", "Two" ; dcterms:description 42 .
    `);
    expect(violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          focusNode: 'c:named',
          constraint: 'MaxCount',
          sourceShape: 'shape:Concept-label',
        }),
        expect.objectContaining({
          focusNode: 'c:named',
          constraint: 'Datatype',
          sourceShape: 'shape:Concept-description',
        }),
      ]),
    );
    expect(violations).toHaveLength(2);
  });

  it('require exactly one source and one target concept per relationship', async () => {
    const violations = await violationsOf(`
      c:dangling a am:ServingRelationship ; mdl:model model:model ; mdl:archiId "dangling" ;
          am:source c:actor .
      c:forked a am:ServingRelationship ; mdl:model model:model ; mdl:archiId "forked" ;
          am:source c:actor, c:role ; am:target c:object .
      c:untyped a am:ServingRelationship ; mdl:model model:model ; mdl:archiId "untyped" ;
          am:source c:actor ; am:target model:model .
    `);
    expect(violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          focusNode: 'c:dangling',
          constraint: 'MinCount',
          sourceShape: 'shape:Relationship-target',
        }),
        expect.objectContaining({
          focusNode: 'c:forked',
          constraint: 'MaxCount',
          sourceShape: 'shape:Relationship-source',
        }),
        expect.objectContaining({
          focusNode: 'c:untyped',
          constraint: 'Class',
          sourceShape: 'shape:Relationship-target',
        }),
      ]),
    );
    expect(violations).toHaveLength(3);
  });

  it('limit the attributes of junctions and relationships to their values', async () => {
    const violations = await violationsOf(`
      c:badAccess a am:AccessRelationship ; mdl:model model:model ; mdl:archiId "badAccess" ;
          am:source c:role ; am:target c:object ; am:accessType am:JunctionType-or .
      c:badJunction a am:Junction ; mdl:model model:model ; mdl:archiId "badJunction" ;
          am:junctionType "or" .
      c:badAssociation a am:AssociationRelationship ; mdl:model model:model ;
          mdl:archiId "badAssociation" ; am:source c:actor ; am:target c:role ; am:directed "yes" .
      c:badInfluence a am:InfluenceRelationship ; mdl:model model:model ; mdl:archiId "badInfluence" ;
          am:source c:actor ; am:target c:role ; am:strength "+", "-" .
    `);
    expect(violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          focusNode: 'c:badAccess',
          constraint: 'In',
          sourceShape: 'shape:AccessRelationship-accessType',
        }),
        expect.objectContaining({
          focusNode: 'c:badJunction',
          constraint: 'In',
          sourceShape: 'shape:Junction-junctionType',
        }),
        expect.objectContaining({
          focusNode: 'c:badAssociation',
          constraint: 'Datatype',
          sourceShape: 'shape:AssociationRelationship-directed',
        }),
        expect.objectContaining({
          focusNode: 'c:badInfluence',
          constraint: 'MaxCount',
          sourceShape: 'shape:InfluenceRelationship-strength',
        }),
      ]),
    );
    expect(violations).toHaveLength(4);
  });
});
