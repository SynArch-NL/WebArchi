// The SHACL Core shapes on the access data (ADR-0016; packages/semantic-install/assets/access.ttl
// and access-shapes.ttl), validated as HealthyData does (test/shacl.ts): a complete set of a user,
// a credential, an identity, a grant, and the registry passes, and one thing broken at a time is a
// violation of the shape that guards it. The vocabulary is checked against the terms of
// packages/core, so that the app-api's constants and the installed assets name the same IRIs.

import { ACC_NAMESPACE, ACC_TERMS, LEVEL_IRIS, ROLE_IRIS } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import { parseAsset } from '../src/index.ts';
import { VALID_MODEL } from './model-data.ts';
import { assetQuads, violationsOf as validateData } from '../testing/shacl.ts';

const SH = 'http://www.w3.org/ns/shacl#';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const RDFS_RANGE = 'http://www.w3.org/2000/01/rdf-schema#range';
const SKOS = 'http://www.w3.org/2004/02/skos/core#';

const ACC_PREFIX = `
@prefix acc: <https://synarch.nl/ns/access#> .
@prefix users: <https://synarch.nl/id/user/> .
@prefix access: <https://synarch.nl/id/access/> .
`;

const USER = 'https://synarch.nl/id/user/0f8fad5b-d9cb-469f-a165-70867728950e';
const ADMIN = 'https://synarch.nl/id/user/7c9e6679-7425-40de-944b-e07fc1f90ae7';
const GRANT = 'https://synarch.nl/id/access/grant/16fd2706-8baf-433b-82eb-8c7fada847da';

/** A complete and valid set of access data next to the model `models:m1`. */
const VALID_ACCESS = `
<${ADMIN}> a acc:User ; acc:username "admin" ; acc:displayName "Administrator" ;
    acc:level acc:Level-admin ; acc:enabled true ; acc:credentialVersion 3 ;
    acc:createdAt "2026-10-30T12:00:00Z"^^xsd:dateTime ; acc:createdBy <https://synarch.nl/id/actor/system> .
<${ADMIN}/credential> a acc:LocalCredential ; acc:user <${ADMIN}> ;
    acc:passwordHash "scrypt$131072$8$1$c2FsdA$aGFzaA" ; acc:mustChangePassword false ;
    acc:passwordChangedAt "2026-10-30T12:05:00Z"^^xsd:dateTime .
<${USER}> a acc:User ; acc:username "kim" ; acc:displayName "Kim" ; acc:email "kim@example.org" ;
    acc:emailVerifiedAt "2026-11-02T08:00:00Z"^^xsd:dateTime ; acc:level acc:Level-user ; acc:enabled true ; acc:credentialVersion 0 ;
    acc:createdAt "2026-10-30T12:10:00Z"^^xsd:dateTime ; acc:createdBy <${ADMIN}> .
<${USER}/identity/0> a acc:ExternalIdentity ; acc:user <${USER}> ;
    acc:issuer "https://login.example.org/" ; acc:subject "sub-123" ;
    acc:linkedAt "2026-10-30T12:11:00Z"^^xsd:dateTime ; acc:linkedBy <${ADMIN}> .
<${GRANT}> a acc:Grant ; acc:model models:m1 ; acc:user <${USER}> ; acc:role acc:Role-editor ;
    acc:grantedBy <${ADMIN}> ; acc:grantedAt "2026-10-30T12:12:00Z"^^xsd:dateTime .
access:registry a acc:Registry ; acc:lastChangedAt "2026-10-30T12:12:00Z"^^xsd:dateTime ;
    acc:lastChangedBy <${ADMIN}> .
`;

async function violationsOf(extra: string) {
  return validateData(ACC_PREFIX + VALID_MODEL + VALID_ACCESS + extra);
}

function violation(focusNode: string, constraint: string, sourceShape: string): unknown {
  return expect.objectContaining({ focusNode, constraint, sourceShape });
}

describe('shapes of the access data', () => {
  it('accept a complete set of a user, a credential, an identity, a grant, and the registry', async () => {
    expect(await violationsOf('')).toEqual([]);
  });

  it('require a level from the list, one display name as a literal, enabled, and a version', async () => {
    const violations = await violationsOf(`
      users:noLevel a acc:User ; acc:displayName "No level" ; acc:enabled true ; acc:credentialVersion 0 ;
          acc:createdAt "2026-10-30T12:00:00Z"^^xsd:dateTime ; acc:createdBy <${ADMIN}> .
      users:wrongLevel a acc:User ; acc:displayName "Wrong level" ; acc:level acc:Role-owner ; acc:enabled true ;
          acc:credentialVersion 0 ; acc:createdAt "2026-10-30T12:00:00Z"^^xsd:dateTime ; acc:createdBy <${ADMIN}> .
      users:twoNames a acc:User ; acc:displayName "One", "Two" ; acc:level acc:Level-user ; acc:enabled true ;
          acc:credentialVersion 0 ; acc:createdAt "2026-10-30T12:00:00Z"^^xsd:dateTime ; acc:createdBy <${ADMIN}> .
      users:iriName a acc:User ; acc:displayName <${ADMIN}> ; acc:level acc:Level-user ; acc:enabled "yes" ;
          acc:credentialVersion "three" ; acc:createdAt "2026-10-30T12:00:00Z"^^xsd:dateTime ; acc:createdBy <${ADMIN}> .
      users:negative a acc:User ; acc:displayName "Negative" ; acc:level acc:Level-user ; acc:enabled false ;
          acc:credentialVersion -1 ; acc:createdAt "2026-10-30T12:00:00Z"^^xsd:dateTime ; acc:createdBy <${ADMIN}> .
      users:blankName a acc:User ; acc:username "" ; acc:displayName "Blank" ; acc:level acc:Level-user ; acc:enabled true ;
          acc:credentialVersion 0 ; acc:createdAt "2026-10-30T12:00:00Z"^^xsd:dateTime ; acc:createdBy <${ADMIN}> .
    `);
    expect(violations).toEqual(
      expect.arrayContaining([
        violation('https://synarch.nl/id/user/noLevel', 'MinCount', 'shape:User-level'),
        violation('https://synarch.nl/id/user/wrongLevel', 'In', 'shape:User-level'),
        violation('https://synarch.nl/id/user/twoNames', 'MaxCount', 'shape:User-displayName'),
        violation('https://synarch.nl/id/user/iriName', 'NodeKind', 'shape:User-displayName'),
        violation('https://synarch.nl/id/user/iriName', 'Datatype', 'shape:User-enabled'),
        violation('https://synarch.nl/id/user/iriName', 'Datatype', 'shape:User-credentialVersion'),
        violation(
          'https://synarch.nl/id/user/negative',
          'MinInclusive',
          'shape:User-credentialVersion',
        ),
        violation('https://synarch.nl/id/user/blankName', 'MinLength', 'shape:User-username'),
      ]),
    );
  });

  it('require at most one address of the right form, and at most one time of its verification', async () => {
    const user = (name: string, extra: string) => `
      users:${name} a acc:User ; acc:displayName "${name}" ; acc:level acc:Level-user ; acc:enabled true ;
          acc:credentialVersion 0 ; acc:createdAt "2026-11-02T08:00:00Z"^^xsd:dateTime ; acc:createdBy <${ADMIN}> ;
          ${extra} .`;
    const violations = await violationsOf(
      user('twoAddresses', 'acc:email "a@example.org", "b@example.org"') +
        user('noAt', 'acc:email "not-an-address"') +
        user('space', 'acc:email "with space@example.org"') +
        user('long', `acc:email "${'a'.repeat(310)}@example.org"`) +
        user('iriAddress', `acc:email <mailto:a@example.org>`) +
        user('wrongTime', 'acc:email "c@example.org" ; acc:emailVerifiedAt "yesterday"') +
        user(
          'twoTimes',
          'acc:email "d@example.org" ; acc:emailVerifiedAt "2026-11-02T08:00:00Z"^^xsd:dateTime, "2026-11-02T09:00:00Z"^^xsd:dateTime',
        ),
    );
    expect(violations).toEqual(
      expect.arrayContaining([
        violation('https://synarch.nl/id/user/twoAddresses', 'MaxCount', 'shape:User-email'),
        violation('https://synarch.nl/id/user/noAt', 'Pattern', 'shape:User-email'),
        violation('https://synarch.nl/id/user/space', 'Pattern', 'shape:User-email'),
        violation('https://synarch.nl/id/user/long', 'MaxLength', 'shape:User-email'),
        violation('https://synarch.nl/id/user/iriAddress', 'NodeKind', 'shape:User-email'),
        violation('https://synarch.nl/id/user/wrongTime', 'Datatype', 'shape:User-emailVerifiedAt'),
        violation('https://synarch.nl/id/user/twoTimes', 'MaxCount', 'shape:User-emailVerifiedAt'),
      ]),
    );
    // A user without an address stays valid: the users of before iteration 20c (ADR-0017).
    expect(await violationsOf(user('withoutAddress', 'acc:enabled true'))).toEqual([]);
  });

  it('allow a user without a username and a deleted user with its names', async () => {
    expect(
      await violationsOf(`
        users:external a acc:User ; acc:displayName "External" ; acc:level acc:Level-user ; acc:enabled true ;
            acc:credentialVersion 0 ; acc:createdAt "2026-10-30T12:00:00Z"^^xsd:dateTime ; acc:createdBy <${ADMIN}> .
        users:gone a acc:User ; acc:username "gone" ; acc:displayName "Gone" ; acc:level acc:Level-user ; acc:enabled false ;
            acc:credentialVersion 4 ; acc:createdAt "2026-10-30T12:00:00Z"^^xsd:dateTime ; acc:createdBy <${ADMIN}> ;
            acc:deletedAt "2026-10-31T09:00:00Z"^^xsd:dateTime .
      `),
    ).toEqual([]);
  });

  it('require a credential to have its hash, its flag, its date, and one user that is a user', async () => {
    const violations = await violationsOf(`
      <https://synarch.nl/id/user/bare/credential> a acc:LocalCredential ; acc:user users:bare .
      users:bare a acc:Grant .
      <${USER}/credential> a acc:LocalCredential ; acc:user <${USER}>, <${ADMIN}> ;
          acc:passwordHash "" ; acc:mustChangePassword false ;
          acc:passwordChangedAt "2026-10-30T12:05:00Z"^^xsd:dateTime .
    `);
    expect(violations).toEqual(
      expect.arrayContaining([
        violation(
          'https://synarch.nl/id/user/bare/credential',
          'MinCount',
          'shape:LocalCredential-passwordHash',
        ),
        violation(
          'https://synarch.nl/id/user/bare/credential',
          'MinCount',
          'shape:LocalCredential-mustChangePassword',
        ),
        violation(
          'https://synarch.nl/id/user/bare/credential',
          'MinCount',
          'shape:LocalCredential-passwordChangedAt',
        ),
        violation(
          'https://synarch.nl/id/user/bare/credential',
          'Class',
          'shape:LocalCredential-user',
        ),
        violation(`${USER}/credential`, 'MaxCount', 'shape:LocalCredential-user'),
        violation(`${USER}/credential`, 'MinLength', 'shape:LocalCredential-passwordHash'),
      ]),
    );
  });

  it('require a grant to have one model, one user, a role from the list, who gave it and when', async () => {
    const violations = await violationsOf(`
      <https://synarch.nl/id/access/grant/empty> a acc:Grant .
      <https://synarch.nl/id/access/grant/wrongRole> a acc:Grant ; acc:model models:m1 ; acc:user <${USER}> ; acc:role acc:Level-admin ;
          acc:grantedBy <${ADMIN}> ; acc:grantedAt "2026-10-30T12:12:00Z"^^xsd:dateTime .
      <https://synarch.nl/id/access/grant/twoModels> a acc:Grant ; acc:model models:m1, models:m2 ; acc:user <${USER}> ; acc:role acc:Role-reader ;
          acc:grantedBy <${ADMIN}> ; acc:grantedAt "now" .
    `);
    expect(violations).toEqual(
      expect.arrayContaining([
        violation('https://synarch.nl/id/access/grant/empty', 'MinCount', 'shape:Grant-model'),
        violation('https://synarch.nl/id/access/grant/empty', 'MinCount', 'shape:Grant-user'),
        violation('https://synarch.nl/id/access/grant/empty', 'MinCount', 'shape:Grant-role'),
        violation('https://synarch.nl/id/access/grant/empty', 'MinCount', 'shape:Grant-grantedBy'),
        violation('https://synarch.nl/id/access/grant/empty', 'MinCount', 'shape:Grant-grantedAt'),
        violation('https://synarch.nl/id/access/grant/wrongRole', 'In', 'shape:Grant-role'),
        violation('https://synarch.nl/id/access/grant/twoModels', 'MaxCount', 'shape:Grant-model'),
        violation(
          'https://synarch.nl/id/access/grant/twoModels',
          'Datatype',
          'shape:Grant-grantedAt',
        ),
      ]),
    );
  });

  it('do not demand that the ends of a grant exist: an orphan is the app-api to ignore', async () => {
    expect(
      await violationsOf(`
        <https://synarch.nl/id/access/grant/orphan> a acc:Grant ; acc:model <https://synarch.nl/id/model/gone> ;
            acc:user <https://synarch.nl/id/user/gone> ; acc:role acc:Role-reader ;
            acc:grantedBy <${ADMIN}> ; acc:grantedAt "2026-10-30T12:12:00Z"^^xsd:dateTime .
      `),
    ).toEqual([]);
  });

  it('require the registry to carry its last change', async () => {
    const violations = await violationsOf(`
      access:registry2 a acc:Registry ; acc:lastChangedAt "2026-10-30T12:12:00Z"^^xsd:dateTime,
          "2026-10-30T12:13:00Z"^^xsd:dateTime .
    `);
    expect(violations).toEqual(
      expect.arrayContaining([
        violation(
          'https://synarch.nl/id/access/registry2',
          'MaxCount',
          'shape:Registry-lastChangedAt',
        ),
        violation(
          'https://synarch.nl/id/access/registry2',
          'MinCount',
          'shape:Registry-lastChangedBy',
        ),
      ]),
    );
  });
});

describe('the acc: vocabulary', () => {
  const vocabulary = parseAsset('access.ttl');
  const shapes = parseAsset('access-shapes.ttl');
  const objects = (quads: typeof vocabulary, subject: string, predicate: string) =>
    quads
      .filter((quad) => quad.subject.value === subject && quad.predicate.value === predicate)
      .map((quad) => quad.object.value);

  it('declares every predicate the shapes guard, with a range', () => {
    const paths = new Set(
      shapes
        .filter((quad) => quad.predicate.value === `${SH}path`)
        .map((quad) => quad.object.value),
    );
    expect(paths.size).toBeGreaterThan(20);
    for (const path of paths) {
      expect(path.startsWith(ACC_NAMESPACE), path).toBe(true);
      expect(objects(vocabulary, path, RDF_TYPE), path).toHaveLength(1);
      expect(objects(vocabulary, path, RDFS_RANGE), path).toHaveLength(1);
    }
  });

  it('names the same classes and predicates as packages/core', () => {
    const declared = new Set(
      vocabulary
        .filter((quad) => quad.predicate.value === RDF_TYPE)
        .map((quad) => quad.subject.value),
    );
    for (const iri of Object.values(ACC_TERMS)) {
      expect(declared.has(iri), iri).toBe(true);
    }
  });

  it('lists the levels and the roles of packages/core as the concepts of their schemes', () => {
    for (const [scheme, iris] of [
      ['Level', Object.values(LEVEL_IRIS)],
      ['Role', Object.values(ROLE_IRIS)],
    ] as const) {
      const concepts = vocabulary
        .filter(
          (quad) =>
            quad.predicate.value === `${SKOS}inScheme` &&
            quad.object.value === `${ACC_NAMESPACE}${scheme}`,
        )
        .map((quad) => quad.subject.value)
        .sort();
      expect(concepts).toEqual([...iris].sort());
    }
    // The shapes' value lists are those concepts and nothing else.
    const listed = (shape: string) => {
      const [list] = objects(shapes, shape, `${SH}in`);
      const members: string[] = [];
      let node = list;
      while (node !== undefined && node !== 'http://www.w3.org/1999/02/22-rdf-syntax-ns#nil') {
        members.push(...objects(shapes, node, 'http://www.w3.org/1999/02/22-rdf-syntax-ns#first'));
        [node] = objects(shapes, node, 'http://www.w3.org/1999/02/22-rdf-syntax-ns#rest');
      }
      return members.sort();
    };
    expect(listed('https://synarch.nl/ns/shapes#User-level')).toEqual(
      [...Object.values(LEVEL_IRIS)].sort(),
    );
    expect(listed('https://synarch.nl/ns/shapes#Grant-role')).toEqual(
      [...Object.values(ROLE_IRIS)].sort(),
    );
  });

  it('is part of the assets that every installation gets', () => {
    expect(assetQuads.some((quad) => quad.subject.value === `${ACC_NAMESPACE}User`)).toBe(true);
    expect(
      assetQuads.some((quad) => quad.subject.value === 'https://synarch.nl/ns/shapes#Grant'),
    ).toBe(true);
  });
});
