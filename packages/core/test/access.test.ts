import { describe, expect, it } from 'vitest';

import {
  ACC_NAMESPACE,
  ACC_TERMS,
  LEVEL_IRIS,
  LEVELS,
  ROLE_IRIS,
  ROLES,
  accIri,
  credentialIri,
  externalIdentityIri,
  grantIdOf,
  grantIri,
  identityIndexOf,
  installationActorIri,
  isAccessId,
  levelOf,
  registryIri,
  roleOf,
  systemActorIri,
  userIdOf,
  userIri,
} from '../src/access.ts';
import { DEFAULT_SEMANTIC_BASE_IRI, VOCABULARY_BASE } from '../src/namespaces.ts';

const BASE = DEFAULT_SEMANTIC_BASE_IRI;
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

describe('the access vocabulary', () => {
  it('lives under the vocabulary base, next to am: and mdl:', () => {
    expect(ACC_NAMESPACE).toBe(`${VOCABULARY_BASE}access#`);
    expect(accIri('User')).toBe('https://synarch.nl/ns/access#User');
    expect(ACC_TERMS.userClass).toBe(accIri('User'));
    expect(ACC_TERMS.lastChangedBy).toBe(accIri('lastChangedBy'));
  });

  it('names the three levels and the three roles, each with an IRI and back', () => {
    expect(LEVELS).toEqual(['admin', 'model-admin', 'user']);
    expect(ROLES).toEqual(['owner', 'editor', 'reader']);
    expect(LEVEL_IRIS['model-admin']).toBe(accIri('Level-modelAdmin'));
    expect(ROLE_IRIS.owner).toBe(accIri('Role-owner'));
    for (const level of LEVELS) {
      expect(levelOf(LEVEL_IRIS[level])).toBe(level);
    }
    for (const role of ROLES) {
      expect(roleOf(ROLE_IRIS[role])).toBe(role);
    }
    expect(levelOf(accIri('Role-owner'))).toBeUndefined();
    expect(roleOf(accIri('Level-admin'))).toBeUndefined();
    expect(levelOf(accIri('user'))).toBeUndefined();
  });
});

describe('the IRIs of the access data', () => {
  it('put users under user/, grants and the registry under access/, the system actor under actor/', () => {
    expect(userIri(BASE, ID)).toBe(`https://synarch.nl/id/user/${ID}`);
    expect(credentialIri(userIri(BASE, ID))).toBe(`https://synarch.nl/id/user/${ID}/credential`);
    expect(externalIdentityIri(userIri(BASE, ID), 0)).toBe(
      `https://synarch.nl/id/user/${ID}/identity/0`,
    );
    expect(grantIri(BASE, ID)).toBe(`https://synarch.nl/id/access/grant/${ID}`);
    expect(registryIri(BASE)).toBe('https://synarch.nl/id/access/registry');
    expect(systemActorIri(BASE)).toBe('https://synarch.nl/id/actor/system');
  });

  it('read a user ID back from its IRI, and nothing from another IRI', () => {
    expect(userIdOf(BASE, userIri(BASE, ID))).toBe(ID);
    expect(userIdOf(BASE, `${BASE}user/not-a-uuid`)).toBeUndefined();
    expect(userIdOf(BASE, `${BASE}model/${ID}`)).toBeUndefined();
    expect(userIdOf('https://other.example/', userIri(BASE, ID))).toBeUndefined();
  });

  it('takes a UUID as an ID and nothing else', () => {
    expect(isAccessId(ID)).toBe(true);
    expect(isAccessId(ID.toUpperCase())).toBe(false);
    expect(isAccessId('admin')).toBe(false);
    expect(isAccessId(`${ID}/x`)).toBe(false);
  });
});

describe('the IDs in the IRIs of the access data', () => {
  it('read a grant ID back from its IRI, and nothing from another IRI', () => {
    expect(grantIdOf(BASE, grantIri(BASE, ID))).toBe(ID);
    expect(grantIdOf(BASE, registryIri(BASE))).toBeUndefined();
    expect(grantIdOf(BASE, userIri(BASE, ID))).toBeUndefined();
    expect(grantIdOf('https://other.example/', grantIri(BASE, ID))).toBeUndefined();
  });

  it("read the number of a user's identity back from its IRI, without a sign or leading zero", () => {
    const user = userIri(BASE, ID);
    expect(identityIndexOf(user, externalIdentityIri(user, 0))).toBe(0);
    expect(identityIndexOf(user, externalIdentityIri(user, 12))).toBe(12);
    for (const iri of [
      `${user}/identity/01`,
      `${user}/identity/-1`,
      `${user}/identity/`,
      `${user}/identity/1/x`,
      credentialIri(user),
      externalIdentityIri(userIri(BASE, '1f8fad5b-d9cb-469f-a165-70867728950e'), 0),
    ]) {
      expect(identityIndexOf(user, iri), iri).toBeUndefined();
    }
  });

  it('put the actor of the installation under actor/, beside the system actor', () => {
    expect(installationActorIri(BASE)).toBe('https://synarch.nl/id/actor/installation');
  });
});
