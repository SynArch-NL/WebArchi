// The SHACL Core shapes on the ArchiMate concepts of model data (ADR-0006), validated as
// HealthyData does (test/shacl.ts).

import { describe, expect, it } from 'vitest';

import { IN_FOLDER, VALID_MODEL } from './model-data.ts';
import { validate, violationsOf as validateData } from '../testing/shacl.ts';

async function violationsOf(extra: string) {
  return validateData(VALID_MODEL + extra);
}

describe('shapes of concepts', () => {
  it('accept the assets on their own', async () => {
    expect(await validate('')).toEqual([]);
  });

  it('accept a valid model', async () => {
    expect(await validate(VALID_MODEL)).toEqual([]);
  });

  it('require one model and one non-empty Archi ID per concept', async () => {
    expect(
      await violationsOf(`
        c:orphan a am:Node ; mdl:archiId "orphan" ; ${IN_FOLDER} .
        c:twice a am:Node ; mdl:model models:m1 ; mdl:archiId "a", "b" ; ${IN_FOLDER} .
        c:blank a am:Node ; mdl:model models:m1 ; mdl:archiId "" ; ${IN_FOLDER} .
        c:wrongModel a am:Node ; mdl:model c:actor ; mdl:archiId "wrongModel" ; ${IN_FOLDER} .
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

  it('allow at most one name and one documentation, as literals', async () => {
    const violations = await violationsOf(`
      c:named a am:Node ; mdl:model models:m1 ; mdl:archiId "named" ; ${IN_FOLDER} ;
          rdfs:label "One", "Two" ; dcterms:description c:actor .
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
          constraint: 'NodeKind',
          sourceShape: 'shape:Concept-description',
        }),
      ]),
    );
    expect(violations).toHaveLength(2);
  });

  it('accept text with characters outside the Basic Multilingual Plane', async () => {
    // rdf-validation 0.1.1 refuses them as xsd:string, so the shapes do not check that datatype.
    const astral = String.fromCodePoint(0x1f600, 0x1d11e);
    expect(
      await violationsOf(`
        c:emoji a am:Node ; mdl:model models:m1 ; mdl:archiId "emoji-${astral}" ; ${IN_FOLDER} ;
            rdfs:label "Coffee ${astral}" ; dcterms:description "${astral}" .
        c:strong a am:InfluenceRelationship ; mdl:model models:m1 ; mdl:archiId "strong" ;
            ${IN_FOLDER} ; am:source c:actor ; am:target c:role ; am:strength "${astral}" .
      `),
    ).toEqual([]);
  });

  it('require exactly one source and one target concept per relationship', async () => {
    const violations = await violationsOf(`
      c:dangling a am:ServingRelationship ; mdl:model models:m1 ; ${IN_FOLDER} ; mdl:archiId "dangling" ;
          am:source c:actor .
      c:forked a am:ServingRelationship ; mdl:model models:m1 ; ${IN_FOLDER} ; mdl:archiId "forked" ;
          am:source c:actor, c:role ; am:target c:object .
      c:untyped a am:ServingRelationship ; mdl:model models:m1 ; ${IN_FOLDER} ; mdl:archiId "untyped" ;
          am:source c:actor ; am:target models:m1 .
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
      c:badAccess a am:AccessRelationship ; mdl:model models:m1 ; ${IN_FOLDER} ; mdl:archiId "badAccess" ;
          am:source c:role ; am:target c:object ; am:accessType am:JunctionType-or .
      c:badJunction a am:Junction ; mdl:model models:m1 ; ${IN_FOLDER} ; mdl:archiId "badJunction" ;
          am:junctionType "or" .
      c:badAssociation a am:AssociationRelationship ; mdl:model models:m1 ; ${IN_FOLDER} ;
          mdl:archiId "badAssociation" ; am:source c:actor ; am:target c:role ; am:directed "yes" .
      c:badInfluence a am:InfluenceRelationship ; mdl:model models:m1 ; ${IN_FOLDER} ; mdl:archiId "badInfluence" ;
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
