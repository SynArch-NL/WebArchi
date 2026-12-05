// The actor of a signed-in request under a base IRI beyond ASCII (#327, ADR-0015): HealthyData's
// `x-on-behalf-of` takes the URI form of the user's IRI, as it does of the system actor's, so
// that what the configuration measures at start is what every call of the request sends. The
// provenance keeps the IRI as it is stored.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { userIri } from '@webarchi/core';
import { ON_BEHALF_OF_MAX_LENGTH, isOnBehalfOf } from '@webarchi/healthydata-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { setActor, withActorHolder } from '../src/access/actor-context.ts';
import { bootstrapAccess } from '../src/access/bootstrap.ts';
import { ConfigError, loadConfig } from '../src/config.ts';
import { onBehalfOfActor } from '../src/models/actor.ts';
import { operationsApp, type OperationsApp } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../packages/semantic-install/assets/generated/Archisurance.archimate',
  import.meta.url,
);
const BASE = 'https://example.org/dätä/';
const BASE_URI_FORM = 'https://example.org/d%C3%A4t%C3%A4/';
const ADMIN_PASSWORD = 'first admin password';
const ADMIN_EMAIL = 'admin@example.org';
const USER_ID = '0f8fad5b-d9cb-469f-a165-708677289501';
const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

describe('the actor of a signed-in request under a base IRI beyond ASCII (#327)', () => {
  let built: OperationsApp;
  let dir: string;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'webarchi-actor-'));
    writeFileSync(join(dir, 'admin-password'), `${ADMIN_PASSWORD}\n`);
    const config = loadConfig({ WEBARCHI_SEMANTIC_BASE_IRI: BASE });
    expect(config.systemActor).toBe(`${BASE_URI_FORM}actor/system`);
    built = await operationsApp(
      [['m1', loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model]],
      { baseIri: config.semanticBaseIri, access: {} },
    );
    if (built.access === undefined) {
      throw new Error('the app was built without its users');
    }
    await bootstrapAccess({
      store: built.access.store,
      grants: built.access.grants,
      systemActor: config.systemActor,
      passwordFile: join(dir, 'admin-password'),
      email: ADMIN_EMAIL,
      reset: false,
      mustChangePassword: false,
      log: silentLog,
    });
  }, 60_000);

  afterAll(async () => {
    await built.app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('reaches HealthyData with the URI form of the user, and names the stored IRI in the provenance', async () => {
    const { app, healthyData } = built;
    const signedIn = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD, bearer: true },
    });
    expect(signedIn.statusCode).toBe(200);
    const { token, user } = signedIn.json<{ token: string; user: { iri: string } }>();
    expect(user.iri).toMatch(new RegExp(`^${BASE}user/[0-9a-f-]{36}$`));
    const sent = `${BASE_URI_FORM}${user.iri.slice(BASE.length)}`;
    const headers = { authorization: `Bearer ${token}` };

    const before = healthyData.audit().length;
    const model = await app.inject({ method: 'GET', url: '/api/models/m1', headers });
    expect(model.statusCode).toBe(200);
    const edited = await app.inject({
      method: 'POST',
      url: '/api/models/m1/operations',
      headers,
      payload: {
        operation: {
          type: 'rename',
          target: { kind: 'model' },
          name: 'Renamed under a base beyond ASCII',
          expected: model.json<{ version: string }>().version,
        },
      },
    });
    expect(edited.statusCode).toBe(200);
    // The provenance names the IRI as it is stored; the header its URI form.
    expect(edited.json()).toMatchObject({ lastChange: { by: user.iri } });
    const lines = healthyData.audit().slice(before);
    expect(lines.filter((line) => line.route === 'POST /triples/transaction').at(-1)).toMatchObject(
      { status: 200, onBehalfOf: sent },
    );
    // Every call of the two requests named an actor that the header takes: the system actor
    // until the user is known, then the user.
    const actors = new Set(lines.map((line) => line.onBehalfOf));
    expect(actors).toContain(sent);
    for (const actor of actors) {
      expect([actor, isOnBehalfOf(actor ?? '')]).toEqual([actor, true]);
      expect([`${BASE_URI_FORM}actor/system`, sent]).toContain(actor);
    }
  }, 60_000);

  it('sends what the start check measured: the longest base that starts gives an actor that fits', () => {
    // Each "ä" is six characters in the URI form: 20 + 6 × 32 + 2 + 1 = 215 characters.
    const longest = `https://example.org/${'ä'.repeat(32)}xx/`;
    const { semanticBaseIri } = loadConfig({ WEBARCHI_SEMANTIC_BASE_IRI: longest });
    const actorOf = (base: string) =>
      withActorHolder(() => {
        setActor(userIri(base, USER_ID));
        return onBehalfOfActor(base);
      });
    const actor = actorOf(semanticBaseIri);
    expect(actor).toHaveLength(ON_BEHALF_OF_MAX_LENGTH);
    expect(isOnBehalfOf(actor)).toBe(true);
    // One character more is refused at start, and would not fit the header either.
    const tooLong = `https://example.org/${'ä'.repeat(32)}xxx/`;
    expect(() => loadConfig({ WEBARCHI_SEMANTIC_BASE_IRI: tooLong })).toThrow(ConfigError);
    expect(isOnBehalfOf(actorOf(tooLong))).toBe(false);
    // A delete character is beyond printable ASCII too.
    expect(actorOf('https://example.org/a\u007fb/')).toBe(
      `https://example.org/a%7Fb/user/${USER_ID}`,
    );
  });

  it('leaves the actor of an ASCII base IRI, such as the default, as it is stored', () => {
    const base = loadConfig({}).semanticBaseIri;
    const stored = userIri(base, USER_ID);
    expect(
      withActorHolder(() => {
        setActor(stored);
        return onBehalfOfActor(base);
      }),
    ).toBe(stored);
    expect(onBehalfOfActor(base)).toBe(loadConfig({}).systemActor);
  });
});
