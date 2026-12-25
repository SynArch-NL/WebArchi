// The user whom the tests of something else than the end users sign in (#316): one fixed user of the
// level `user`, who owns every model that the test stores. The app runs with its end users as the
// server runs it, and such a test needs no sign-in of its own: `signInOwner` sends the owner's
// token with every request that names no session itself.

import { randomUUID } from 'node:crypto';

import type { MemoryHealthyData } from '@webarchi/healthydata-client/testing';
import { ACC_TERMS, LEVEL_IRIS, RDF_TERMS, userIri } from '@webarchi/core';
import {
  XSD_BOOLEAN,
  XSD_DATE_TIME,
  XSD_STRING,
  iri,
  literal,
  modelIri,
  type RdfTriple,
} from '@webarchi/model-rdf';
import type { InjectOptions } from 'fastify';

import { grantTriples, newGrant } from '../src/access/grant-triples.ts';
import { issueToken, type SessionKeys } from '../src/access/session-token.ts';
import { XSD_INTEGER } from '../src/access/store.ts';
import type { AppInstance } from '../src/app-instance.ts';
import { systemActor } from '../src/models/actor.ts';

const OWNER_ID = '3f1c8a52-6d0e-4b7a-9c25-8e4d1f60b7a3';
const CREDENTIAL_VERSION = 1;
const CREATED_AT = '2026-01-01T00:00:00.000Z';

/** The owner's IRI, which the last change of a model names after an edit of a test. */
export const ownerIri = (baseIri: string): string => userIri(baseIri, OWNER_ID);

/** The owner's grant on a model, by the model's IRI, as the grant store keeps it. */
function ownerGrant(baseIri: string, model: string): RdfTriple[] {
  return grantTriples(
    newGrant({
      baseIri,
      id: randomUUID(),
      model,
      user: ownerIri(baseIri),
      role: 'owner',
      grantedBy: systemActor(baseIri),
      at: CREATED_AT,
    }),
  );
}

/**
 * The owner as the access store keeps a user, without a password, and the owner's grant on each of
 * the models, by the model's IRI. Stored with the test's models, so that no request of the test
 * makes them.
 */
export function ownerTriples(baseIri: string, models: readonly string[]): RdfTriple[] {
  const subject = ownerIri(baseIri);
  return [
    { subject, predicate: RDF_TERMS.type, object: iri(ACC_TERMS.userClass) },
    { subject, predicate: ACC_TERMS.displayName, object: literal('Olga Owner', XSD_STRING) },
    { subject, predicate: ACC_TERMS.email, object: literal('owner@example.org', XSD_STRING) },
    { subject, predicate: ACC_TERMS.emailVerifiedAt, object: literal(CREATED_AT, XSD_DATE_TIME) },
    { subject, predicate: ACC_TERMS.level, object: iri(LEVEL_IRIS.user) },
    { subject, predicate: ACC_TERMS.enabled, object: literal('true', XSD_BOOLEAN) },
    {
      subject,
      predicate: ACC_TERMS.credentialVersion,
      object: literal(String(CREDENTIAL_VERSION), XSD_INTEGER),
    },
    { subject, predicate: ACC_TERMS.createdAt, object: literal(CREATED_AT, XSD_DATE_TIME) },
    { subject, predicate: ACC_TERMS.createdBy, object: iri(systemActor(baseIri)) },
    ...models.flatMap((model) => ownerGrant(baseIri, model)),
  ];
}

/**
 * Gives the owner a grant on a model that is gone, as when the model was deleted while the grant
 * was given: its routes then find no model, where the authorization refuses an owner without a
 * grant (403) before they look.
 */
export function grantGone(
  healthyData: Pick<MemoryHealthyData, 'insert'>,
  baseIri: string,
  modelId: string,
): void {
  healthyData.insert(ownerGrant(baseIri, modelIri(baseIri, modelId)));
}

/** The headers of a request that is not signed in, where {@link signInOwner} signs the others in. */
export const ANONYMOUS = { authorization: '' };

/** Whether a request brings a session of its own, or is {@link ANONYMOUS}. */
function namesSession(headers: InjectOptions['headers']): boolean {
  return Object.keys(headers ?? {}).some((name) =>
    ['authorization', 'cookie'].includes(name.toLowerCase()),
  );
}

/**
 * Signs the owner in on the app of a test: `inject` sends the owner's token with every request that
 * names no session. Answers the token, for a request over the network.
 */
export function signInOwner(app: AppInstance, keys: SessionKeys, nowSeconds: number): string {
  const { token } = issueToken(
    keys,
    { userId: OWNER_ID, credentialVersion: CREDENTIAL_VERSION },
    nowSeconds,
  );
  const inject = app.inject.bind(app) as (options: InjectOptions) => unknown;
  const signedIn = (options: InjectOptions | string) => {
    const request = typeof options === 'string' ? { url: options } : options;
    return inject(
      namesSession(request.headers)
        ? request
        : { ...request, headers: { ...request.headers, authorization: `Bearer ${token}` } },
    );
  };
  app.inject = signedIn as AppInstance['inject'];
  return token;
}

/**
 * Has the app look the owner up, and the owner's role on the model, which it then keeps: the calls
 * to HealthyData that a test counts from here on are those of its own requests (ADR-0011), and a
 * storage that a test makes fail from here on fails in the route and not in the hooks before it.
 * A failed deletion of a model, or a failed write of users and grants, ends that for the rest of
 * the app's life: the app keeps no role for a while after one (`holdWhile` and `hold`,
 * lookup-cache.ts), and the harness's clocks stand still.
 */
export async function lookUpOwner(app: AppInstance, modelId = 'm1'): Promise<void> {
  const response = await app.inject({ url: `/api/models/${modelId}/versions?ids=none` });
  if (response.statusCode !== 200) {
    throw new Error(`The owner reads no model ${modelId}: ${response.body}`);
  }
}
