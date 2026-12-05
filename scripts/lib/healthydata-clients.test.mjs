import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { composeService, composeValue } from './compose-text.mjs';
import {
  ALL_SCOPES,
  APP_API_CLIENT_ID,
  CLIENTS,
  CLIENT_IDS,
  INSTALLER_CLIENT_ID,
  PRODUCTION_CLIENT_IDS,
  SCRIPTS_CLIENT_ID,
  authClients,
  formerPreviewSecretsFile,
} from './healthydata-clients.mjs';
import { REPO_ROOT } from './healthydata.mjs';

const smokeCompose = () =>
  readFileSync(join(REPO_ROOT, 'infra/docker/docker-compose.test.yml'), 'utf8');
const previewCompose = () =>
  readFileSync(join(REPO_ROOT, 'infra/docker/docker-compose.preview.yml'), 'utf8');
const productionCompose = () =>
  readFileSync(join(REPO_ROOT, 'infra/docker/docker-compose.production.yml'), 'utf8');
const demoCompose = () =>
  readFileSync(join(REPO_ROOT, 'infra/docker/docker-compose.demo.yml'), 'utf8');
const stacks = () => [
  ['smoke', smokeCompose()],
  ['preview', previewCompose()],
  ['production', productionCompose()],
  ['demo', demoCompose()],
];

describe("WebArchi's clients of HealthyData (decision 6.1)", () => {
  it('give the app-api neither shapes:write nor validation:audit, and the others every scope', () => {
    const scopes = Object.fromEntries(CLIENTS.map((client) => [client.id, [...client.scopes]]));
    expect(scopes).toEqual({
      [APP_API_CLIENT_ID]: [
        'triples:read',
        'triples:write',
        'triples:transaction',
        'validation:read',
      ],
      [INSTALLER_CLIENT_ID]: [...ALL_SCOPES],
      [SCRIPTS_CLIENT_ID]: [...ALL_SCOPES],
    });
  });

  it('have IDs that HealthyData accepts as client IDs and as DNS labels of their SANs', () => {
    for (const id of CLIENT_IDS) {
      expect(id).toMatch(/^[a-z0-9][a-z0-9-]{0,63}$/);
    }
  });

  it('give AUTH_CLIENTS every client with its scopes and its certificate subject, no secret', () => {
    expect(JSON.parse(authClients())).toEqual([
      {
        id: APP_API_CLIENT_ID,
        scopes: ['triples:read', 'triples:write', 'triples:transaction', 'validation:read'],
        certificateSubject: APP_API_CLIENT_ID,
      },
      { id: INSTALLER_CLIENT_ID, scopes: [...ALL_SCOPES], certificateSubject: INSTALLER_CLIENT_ID },
      { id: SCRIPTS_CLIENT_ID, scopes: [...ALL_SCOPES], certificateSubject: SCRIPTS_CLIENT_ID },
    ]);
  });

  it("name the preview's former secrets file in .cache/, which nothing reads any more", () => {
    expect(formerPreviewSecretsFile('/c')).toBe(join('/c', 'preview-healthydata-clients.json'));
  });
});

describe('every stack (W5d)', () => {
  it.each(stacks())('the %s stack hands HealthyData the fixed AUTH_CLIENTS', (name, compose) => {
    expect(JSON.parse(composeValue(compose, 'AUTH_CLIENTS') ?? '')).toEqual(
      JSON.parse(
        authClients(['production', 'demo'].includes(name) ? PRODUCTION_CLIENT_IDS : CLIENT_IDS),
      ),
    );
    expect(compose).not.toMatch(/secretHashes/);
  });

  it('gives the production stack the app-api and the installer only, no client for scripts (issue #137)', () => {
    expect([...PRODUCTION_CLIENT_IDS]).toEqual([APP_API_CLIENT_ID, INSTALLER_CLIENT_ID]);
    expect(
      JSON.parse(authClients(PRODUCTION_CLIENT_IDS)).map(
        (/** @type {{ id: string }} */ client) => client.id,
      ),
    ).toEqual([APP_API_CLIENT_ID, INSTALLER_CLIENT_ID]);
    expect(productionCompose()).not.toContain(SCRIPTS_CLIENT_ID);
    expect(demoCompose()).not.toContain(SCRIPTS_CLIENT_ID);
  });

  it.each(stacks())(
    'the %s stack gives no caller a client ID or secret, only its certificate files',
    (_name, compose) => {
      for (const name of [
        'HEALTHYDATA_CLIENT_ID',
        'HEALTHYDATA_CLIENT_SECRET',
        'HEALTHYDATA_INSTALL_CLIENT_ID',
        'HEALTHYDATA_INSTALL_CLIENT_SECRET',
        'WEBARCHI_AUTH_CLIENTS',
        'WEBARCHI_APP_API_CLIENT_SECRET',
        'WEBARCHI_INSTALLER_CLIENT_SECRET',
      ]) {
        expect(compose).not.toContain(name);
      }
      const appApi = composeService(compose, 'app-api') ?? '';
      expect(composeValue(appApi, 'HEALTHYDATA_CLIENT_CERT_FILE')).toBe('/certs/tls.crt');
      expect(composeValue(appApi, 'HEALTHYDATA_CLIENT_KEY_FILE')).toBe('/certs/tls.key');
      const installer = composeService(compose, 'semantic-install') ?? '';
      expect(composeValue(installer, 'HEALTHYDATA_INSTALL_CLIENT_CERT_FILE')).toBe(
        '/certs/tls.crt',
      );
      expect(composeValue(installer, 'HEALTHYDATA_INSTALL_CLIENT_KEY_FILE')).toBe('/certs/tls.key');
    },
  );

  it.each(stacks())('the %s stack serves HealthyData over TLS', (_name, compose) => {
    expect(composeValue(compose, 'TLS_MODE')).toBe('required');
  });

  it.each(stacks())(
    "the %s stack requires client certificates of the stack's CA",
    (_name, compose) => {
      expect(composeValue(compose, 'TLS_CLIENT_CERT')).toBe('required');
      expect(composeValue(compose, 'TLS_CLIENT_CA_FILE')).toBe('/certs/root_ca.crt');
    },
  );
});
