import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { credentialProblem } from '../../packages/healthydata-client/src/index.ts';
import {
  ALL_SCOPES,
  APP_API_CLIENT_ID,
  CLIENTS,
  CLIENT_IDS,
  INSTALLER_CLIENT_ID,
  MAX_SECRETS,
  SCRIPTS_CLIENT_ID,
  SMOKE_CLIENT_SECRETS,
  addPreviewSecret,
  authClients,
  acceptedSecret,
  currentSecret,
  generateSecret,
  hashSecret,
  previewClientSecrets,
  previewClientsFile,
  retireOldPreviewSecrets,
} from './healthydata-clients.mjs';
import { REPO_ROOT } from './healthydata.mjs';

let cacheDir;

beforeEach(() => {
  cacheDir = mkdtempSync(join(tmpdir(), 'webarchi-clients-'));
});

afterEach(() => {
  rmSync(cacheDir, { recursive: true, force: true });
});

/** The value of a scalar or folded (`>-`) variable of a compose file, as Compose reads it. */
function composeValue(compose, name) {
  const lines = compose.split('\n');
  const index = lines.findIndex((line) => line.trimStart().startsWith(`${name}:`));
  if (index < 0) {
    return undefined;
  }
  const line = lines[index];
  const value = line.slice(line.indexOf(':') + 1).trim();
  if (value !== '>-') {
    return value;
  }
  const indent = line.length - line.trimStart().length;
  const folded = [];
  for (const next of lines.slice(index + 1)) {
    if (next.trim() === '' || next.length - next.trimStart().length <= indent) {
      break;
    }
    folded.push(next.trim());
  }
  return folded.join(' ');
}

const smokeCompose = () =>
  readFileSync(join(REPO_ROOT, 'infra/docker/docker-compose.test.yml'), 'utf8');
const previewCompose = () =>
  readFileSync(join(REPO_ROOT, 'infra/docker/docker-compose.preview.yml'), 'utf8');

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

  it('have IDs and smoke secrets that HealthyData and the client package accept', () => {
    for (const id of CLIENT_IDS) {
      expect(credentialProblem(id, SMOKE_CLIENT_SECRETS[id])).toBeUndefined();
    }
  });
});

describe('secrets and their hashes', () => {
  it("hash as HealthyData does: lowercase hex SHA-256 of the secret's UTF-8 bytes", () => {
    // The SHA-256 test vector of FIPS 180-2 and `printf %s abc | sha256sum`.
    expect(hashSecret('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    // UTF-8, not Latin-1: `printf '\xc3\xa9' | sha256sum`.
    expect(hashSecret('é')).toBe(
      '4a99557e4033c3539de2eb65472017cad5f9557f7a0625a09f1c3f6e2ba69c4c',
    );
  });

  it('are generated as 32 random bytes in base64url, 43 characters, different every time', () => {
    const secrets = new Set(Array.from({ length: 20 }, generateSecret));
    expect(secrets.size).toBe(20);
    for (const secret of secrets) {
      expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Buffer.from(secret, 'base64url')).toHaveLength(32);
      expect(credentialProblem(APP_API_CLIENT_ID, secret)).toBeUndefined();
    }
  });

  it('give AUTH_CLIENTS every client with its scopes and the hash of each of its secrets', () => {
    const clients = JSON.parse(
      authClients({
        [APP_API_CLIENT_ID]: ['old', 'new'],
        [INSTALLER_CLIENT_ID]: ['installer'],
        [SCRIPTS_CLIENT_ID]: ['scripts'],
      }),
    );
    expect(clients).toEqual([
      {
        id: APP_API_CLIENT_ID,
        scopes: ['triples:read', 'triples:write', 'triples:transaction', 'validation:read'],
        secretHashes: [hashSecret('old'), hashSecret('new')],
      },
      { id: INSTALLER_CLIENT_ID, scopes: [...ALL_SCOPES], secretHashes: [hashSecret('installer')] },
      { id: SCRIPTS_CLIENT_ID, scopes: [...ALL_SCOPES], secretHashes: [hashSecret('scripts')] },
    ]);
    expect(JSON.stringify(clients)).not.toMatch(/"(old|new|installer|scripts)"/);
    expect(currentSecret(['old', 'new'])).toBe('new');
    expect(acceptedSecret(['old', 'new'])).toBe('old');
    expect(() => acceptedSecret([])).toThrow(/no secret/);
  });

  it('refuse a client without a secret or with more than HealthyData takes', () => {
    const base = { [INSTALLER_CLIENT_ID]: ['a'], [SCRIPTS_CLIENT_ID]: ['b'] };
    expect(() => authClients(base)).toThrow(`Client ${APP_API_CLIENT_ID} needs 1 to 4 secrets`);
    expect(() => authClients({ ...base, [APP_API_CLIENT_ID]: ['1', '2', '3', '4', '5'] })).toThrow(
      /has 5/,
    );
  });
});

describe('the smoke stack', () => {
  it('hands HealthyData the hashes of the fixed secrets, and the app-api and installer their own', () => {
    const compose = smokeCompose();
    expect(JSON.parse(composeValue(compose, 'AUTH_CLIENTS') ?? '')).toEqual(
      JSON.parse(
        authClients(Object.fromEntries(CLIENT_IDS.map((id) => [id, [SMOKE_CLIENT_SECRETS[id]]]))),
      ),
    );
    expect(composeValue(compose, 'HEALTHYDATA_CLIENT_ID')).toBe(APP_API_CLIENT_ID);
    expect(composeValue(compose, 'HEALTHYDATA_CLIENT_SECRET')).toBe(
      SMOKE_CLIENT_SECRETS[APP_API_CLIENT_ID],
    );
    expect(composeValue(compose, 'HEALTHYDATA_INSTALL_CLIENT_ID')).toBe(INSTALLER_CLIENT_ID);
    expect(composeValue(compose, 'HEALTHYDATA_INSTALL_CLIENT_SECRET')).toBe(
      SMOKE_CLIENT_SECRETS[INSTALLER_CLIENT_ID],
    );
    // The test scripts' secret is not needed inside the stack.
    expect(compose).not.toContain(SMOKE_CLIENT_SECRETS[SCRIPTS_CLIENT_ID]);
  });

  it('serves HealthyData over TLS once it can, in both stacks', () => {
    expect(composeValue(smokeCompose(), 'TLS_MODE')).toBe('required');
    expect(composeValue(previewCompose(), 'TLS_MODE')).toBe('required');
  });
});

describe('the preview', () => {
  it('takes its clients and secrets from the variables that scripts/stack.mjs sets', () => {
    const compose = previewCompose();
    expect(composeValue(compose, 'AUTH_CLIENTS')).toBe(
      '${WEBARCHI_AUTH_CLIENTS:?start via pnpm stack:preview:update}',
    );
    expect(composeValue(compose, 'HEALTHYDATA_CLIENT_SECRET')).toBe(
      '${WEBARCHI_APP_API_CLIENT_SECRET:?start via pnpm stack:preview:update}',
    );
    expect(composeValue(compose, 'HEALTHYDATA_INSTALL_CLIENT_SECRET')).toBe(
      '${WEBARCHI_INSTALLER_CLIENT_SECRET:?start via pnpm stack:preview:update}',
    );
    for (const secret of Object.values(SMOKE_CLIENT_SECRETS)) {
      expect(compose).not.toContain(secret);
    }
  });

  it('generates a secret per client once, into a file only its owner reads', () => {
    expect(previewClientSecrets(cacheDir)).toBeUndefined();
    const first = previewClientSecrets(cacheDir, { create: true });
    expect(Object.keys(first).sort()).toEqual([...CLIENT_IDS].sort());
    for (const id of CLIENT_IDS) {
      expect(first[id]).toHaveLength(1);
      expect(first[id]?.[0]).toMatch(/^[A-Za-z0-9_-]{43}$/);
    }
    expect(statSync(previewClientsFile(cacheDir)).mode & 0o777).toBe(0o600);
    expect(previewClientSecrets(cacheDir, { create: true })).toEqual(first);
    expect(previewClientSecrets(cacheDir)).toEqual(first);
  });

  it('adds a secret for a client that a later WebArchi introduces, keeping the others', () => {
    const first = previewClientSecrets(cacheDir, { create: true });
    const older = { ...first };
    delete older[SCRIPTS_CLIENT_ID];
    writeFileSync(previewClientsFile(cacheDir), JSON.stringify({ clients: older }));
    const completed = previewClientSecrets(cacheDir, { create: true });
    expect(completed[APP_API_CLIENT_ID]).toEqual(first[APP_API_CLIENT_ID]);
    expect(completed[SCRIPTS_CLIENT_ID]).toHaveLength(1);
    expect(completed[SCRIPTS_CLIENT_ID]).not.toEqual(first[SCRIPTS_CLIENT_ID]);
  });

  it('rotates a secret: the new one next to the old, then only the new one', () => {
    const before = previewClientSecrets(cacheDir, { create: true });
    addPreviewSecret(cacheDir, APP_API_CLIENT_ID);
    const during = previewClientSecrets(cacheDir);
    expect(during?.[APP_API_CLIENT_ID]?.[0]).toBe(before[APP_API_CLIENT_ID]?.[0]);
    expect(during?.[APP_API_CLIENT_ID]).toHaveLength(2);
    expect(during?.[INSTALLER_CLIENT_ID]).toEqual(before[INSTALLER_CLIENT_ID]);
    const hashes = JSON.parse(authClients(during ?? {}))[0].secretHashes;
    expect(hashes).toHaveLength(2);

    retireOldPreviewSecrets(cacheDir, APP_API_CLIENT_ID);
    const after = previewClientSecrets(cacheDir);
    expect(after?.[APP_API_CLIENT_ID]).toEqual([during?.[APP_API_CLIENT_ID]?.[1]]);
  });

  it('refuses an unknown client and a fifth secret', () => {
    expect(() => addPreviewSecret(cacheDir, 'webarchi-web')).toThrow(/Unknown client/);
    for (let index = 1; index < MAX_SECRETS; index++) {
      addPreviewSecret(cacheDir, INSTALLER_CLIENT_ID);
    }
    expect(() => addPreviewSecret(cacheDir, INSTALLER_CLIENT_ID)).toThrow(/has 4 secrets already/);
  });

  it('refuses a damaged file without showing its content', () => {
    const file = previewClientsFile(cacheDir);
    for (const content of [
      'not json with a-secret-value',
      JSON.stringify({ clients: [] }),
      JSON.stringify({ clients: { [APP_API_CLIENT_ID]: ['short-secret-value'] } }),
      JSON.stringify({ clients: { [APP_API_CLIENT_ID]: [] } }),
    ]) {
      writeFileSync(file, content);
      let message = '';
      try {
        previewClientSecrets(cacheDir, { create: true });
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toMatch(/is damaged/);
      expect(message).not.toMatch(/secret-value/);
    }
  });
});
