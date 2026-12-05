import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { composeService, composeValue } from './compose-text.mjs';
import {
  SMOKE_ADMIN_EMAIL,
  SMOKE_ADMIN_PASSWORD,
  SMOKE_OIDC_CLIENT_ID,
  SMOKE_OIDC_CLIENT_SECRET,
  SMOKE_OIDC_ISSUER,
  SMOKE_OIDC_NAME,
  SMOKE_SESSION_KEY,
  adminPasswordFile,
  bootstrapAdminPassword,
  sessionKey,
  sessionKeyFile,
} from './app-api-secrets.mjs';
import { postgresDataVolume } from './healthydata-database.mjs';
import { UNUSED_SECRET_PLACEHOLDER } from './secret-file.mjs';

/** No stack of these tests has a volume, so that none of them asks Docker. */
const absent = () => 'absent';
const present = () => 'present';

describe("the app-api's secrets per stack", () => {
  let cacheDir;
  beforeEach(() => {
    cacheDir = mkdtempSync(join(tmpdir(), 'webarchi-app-api-secrets-'));
  });
  afterEach(() => {
    rmSync(cacheDir, { recursive: true, force: true });
  });

  it('gives the smoke stack its fixed, marked key and its fixed admin password', () => {
    expect(sessionKey({ volumePresence: absent, cacheDir, stackName: 'test' })).toBe(
      SMOKE_SESSION_KEY,
    );
    expect(SMOKE_SESSION_KEY).toMatch(/^not-secret:[A-Za-z0-9_-]{43,}$/);
    expect(
      Buffer.from(SMOKE_SESSION_KEY.slice('not-secret:'.length), 'base64url').length,
    ).toBeGreaterThanOrEqual(32);
    expect(bootstrapAdminPassword({ volumePresence: absent, cacheDir, stackName: 'test' })).toBe(
      SMOKE_ADMIN_PASSWORD,
    );
    expect(SMOKE_ADMIN_PASSWORD.length).toBeGreaterThanOrEqual(12);
  });

  it("generates the preview's key and password once, mode 0600, and reads them back", () => {
    const key = sessionKey({ volumePresence: absent, cacheDir, stackName: 'preview' });
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(key).not.toContain('not-secret');
    expect(statSync(sessionKeyFile(cacheDir)).mode & 0o777).toBe(0o600);
    expect(sessionKey({ volumePresence: absent, cacheDir, stackName: 'preview' })).toBe(key);
    const password = bootstrapAdminPassword({
      volumePresence: absent,
      cacheDir,
      stackName: 'preview',
    });
    expect(password.length).toBeGreaterThanOrEqual(12);
    expect(readFileSync(adminPasswordFile(cacheDir), 'utf8')).toBe(`${password}\n`);
    expect(bootstrapAdminPassword({ volumePresence: absent, cacheDir, stackName: 'preview' })).toBe(
      password,
    );
  });

  it("generates the production stack's own key and password beside the preview's (issue #137)", () => {
    const previewKey = sessionKey({ volumePresence: absent, cacheDir, stackName: 'preview' });
    const key = sessionKey({ volumePresence: absent, cacheDir, stackName: 'production' });
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(key).not.toBe(previewKey);
    expect(sessionKeyFile(cacheDir, 'production')).toBe(join(cacheDir, 'production-session-key'));
    expect(statSync(sessionKeyFile(cacheDir, 'production')).mode & 0o777).toBe(0o600);
    const password = bootstrapAdminPassword({
      volumePresence: absent,
      cacheDir,
      stackName: 'production',
    });
    expect(password).not.toBe(SMOKE_ADMIN_PASSWORD);
    expect(readFileSync(adminPasswordFile(cacheDir, 'production'), 'utf8')).toBe(`${password}\n`);
    expect(statSync(adminPasswordFile(cacheDir, 'production')).mode & 0o777).toBe(0o600);
  });

  it("generates the demo's own key and password beside production's (issue #286)", () => {
    const productionKey = sessionKey({ volumePresence: absent, cacheDir, stackName: 'production' });
    expect(sessionKey({ volumePresence: absent, cacheDir, stackName: 'demo' })).not.toBe(
      productionKey,
    );
    expect(sessionKeyFile(cacheDir, 'demo')).toBe(join(cacheDir, 'demo-session-key'));
    const password = bootstrapAdminPassword({
      volumePresence: absent,
      cacheDir,
      stackName: 'demo',
    });
    expect(password).not.toBe(
      bootstrapAdminPassword({ volumePresence: absent, cacheDir, stackName: 'production' }),
    );
    expect(adminPasswordFile(cacheDir, 'demo')).toBe(join(cacheDir, 'demo-admin-password'));
    expect(readFileSync(adminPasswordFile(cacheDir, 'demo'), 'utf8')).toBe(`${password}\n`);
    expect(statSync(adminPasswordFile(cacheDir, 'demo')).mode & 0o777).toBe(0o600);
  });

  it('refuses a stack that is neither the smoke stack nor one with generated secrets', () => {
    expect(() => sessionKey({ volumePresence: absent, cacheDir, stackName: 'staging' })).toThrow(
      'keeps no generated session-key',
    );
    expect(() =>
      bootstrapAdminPassword({ volumePresence: absent, cacheDir, stackName: 'staging' }),
    ).toThrow('keeps no generated admin-password');
  });

  it("names the GUI tests' admin the same (tests/gui/auth.ts)", () => {
    const auth = readFileSync(new URL('../../tests/gui/auth.ts', import.meta.url), 'utf8');
    expect(auth).toContain(`email: '${SMOKE_ADMIN_EMAIL}'`);
    expect(auth).toContain(`password: '${SMOKE_ADMIN_PASSWORD}'`);
  });

  it("names the smoke stack's first admin's address the same in its compose file (ADR-0017)", () => {
    const compose = readFileSync(
      new URL('../../infra/docker/docker-compose.test.yml', import.meta.url),
      'utf8',
    );
    const appApi = composeService(compose, 'app-api') ?? '';
    expect(composeValue(appApi, 'WEBARCHI_BOOTSTRAP_ADMIN_EMAIL')).toBe(SMOKE_ADMIN_EMAIL);
    expect(composeValue(appApi, 'WEBARCHI_SMTP_URL')).toBe('smtp://mailpit:1025');
  });

  it("names the smoke stack's mock provider the same in its compose file (iteration 20b)", () => {
    const compose = readFileSync(
      new URL('../../infra/docker/docker-compose.test.yml', import.meta.url),
      'utf8',
    );
    const appApi = composeService(compose, 'app-api') ?? '';
    expect(composeValue(appApi, 'WEBARCHI_OIDC_ISSUER')).toBe(SMOKE_OIDC_ISSUER);
    expect(composeValue(appApi, 'WEBARCHI_OIDC_CLIENT_ID')).toBe(SMOKE_OIDC_CLIENT_ID);
    expect(composeValue(appApi, 'WEBARCHI_OIDC_NAME')).toBe(SMOKE_OIDC_NAME);
    expect(composeValue(appApi, 'WEBARCHI_OIDC_PROVISION')).toBe('none');
    expect(composeValue(appApi, 'WEBARCHI_OIDC_CLIENT_SECRET_FILE')).toBe(
      '/run/secrets/oidc_client_secret',
    );
    const mock = composeService(compose, 'oidc-mock') ?? '';
    expect(composeValue(mock, 'OIDC_MOCK_ISSUER')).toBe(SMOKE_OIDC_ISSUER);
    expect(composeValue(mock, 'OIDC_MOCK_CLIENT_ID')).toBe(SMOKE_OIDC_CLIENT_ID);
    expect(composeValue(mock, 'OIDC_MOCK_CLIENT_SECRET')).toBe(SMOKE_OIDC_CLIENT_SECRET);
    // The browser and the suites reach the mock at the issuer: its published port is the issuer's.
    const port = new URL(SMOKE_OIDC_ISSUER).port;
    expect(mock).toContain(`'127.0.0.1:${port}:${port}'`);
    expect(composeValue(appApi, 'WEBARCHI_OIDC_DISCOVERY_URL')).toBe(
      `http://oidc-mock:${port}/.well-known/openid-configuration`,
    );
    expect(composeValue(mock, 'OIDC_MOCK_BACKEND_BASE')).toBe(`http://oidc-mock:${port}`);
    expect(SMOKE_OIDC_CLIENT_SECRET).toContain('not-secret');
  });

  it('refuses an empty file instead of passing an empty secret on', () => {
    writeFileSync(sessionKeyFile(cacheDir), '\n');
    expect(() => sessionKey({ volumePresence: absent, cacheDir, stackName: 'preview' })).toThrow(
      /empty/,
    );
  });

  describe("lost while OneDB's volume is there (#321)", () => {
    const cases = [
      ['session-key', sessionKey, sessionKeyFile, /signs every user out/],
      ['admin-password', bootstrapAdminPassword, adminPasswordFile, /break-glass/],
    ];

    it.each(
      cases.flatMap((entry) => ['preview', 'production', 'demo'].map((stack) => [stack, ...entry])),
    )(
      'the %s stack never gets a new %s, whatever the action',
      (stackName, name, secret, fileOf, consequence) => {
        const asked = [];
        const volumePresence = (volume) => {
          asked.push(volume);
          return 'present';
        };
        for (const generate of [true, false]) {
          expect(() => secret({ cacheDir, stackName, generate, volumePresence })).toThrow(
            new RegExp(
              `${stackName}-${name} is missing, while .*` +
                `webarchi-${stackName}_healthydata_postgres_data.*Restore it from a copy.*` +
                `--new-secret ${name}`,
            ),
          );
        }
        expect(() => secret({ cacheDir, stackName, volumePresence })).toThrow(consequence);
        expect(asked).toEqual(Array(3).fill(postgresDataVolume(stackName)));
        expect(existsSync(fileOf(cacheDir, stackName))).toBe(false);
      },
    );

    it.each(cases)(
      'a new %s is written when the action asks for it, and only over a lost one',
      (name, secret, fileOf) => {
        const value = secret({
          cacheDir,
          stackName: 'production',
          renew: true,
          volumePresence: present,
        });
        expect(value).not.toBe('');
        expect(readFileSync(fileOf(cacheDir, 'production'), 'utf8')).toBe(`${value}\n`);
        // Asked for again while the file is there: refused, and the file stays.
        expect(() =>
          secret({ cacheDir, stackName: 'production', renew: true, volumePresence: present }),
        ).toThrow(`replaces a lost file only`);
        expect(secret({ cacheDir, stackName: 'production', volumePresence: present })).toBe(value);
        // An empty file is a lost one.
        writeFileSync(fileOf(cacheDir, 'production'), '\n');
        expect(() =>
          secret({ cacheDir, stackName: 'production', volumePresence: present }),
        ).toThrow(`--new-secret ${name}`);
        const renewed = secret({
          cacheDir,
          stackName: 'production',
          renew: true,
          volumePresence: present,
        });
        expect(renewed).not.toBe(value);
        if (process.platform !== 'win32') {
          expect(statSync(fileOf(cacheDir, 'production')).mode & 0o777).toBe(0o600);
        }
      },
    );

    it.each(cases)(
      'a %s is generated at a first start, and by no action that starts nothing',
      (_name, secret, fileOf) => {
        expect(
          secret({ cacheDir, stackName: 'demo', generate: false, volumePresence: absent }),
        ).toBe(UNUSED_SECRET_PLACEHOLDER);
        expect(existsSync(fileOf(cacheDir, 'demo'))).toBe(false);
        const first = secret({ cacheDir, stackName: 'demo', volumePresence: absent });
        const unasked = () => {
          throw new Error('asked');
        };
        expect(
          secret({ cacheDir, stackName: 'demo', generate: false, volumePresence: unasked }),
        ).toBe(first);
      },
    );

    it.each(cases)('the way out of a lost %s is no reset or removal of data', (_name, secret) => {
      let message = '';
      try {
        secret({ cacheDir, stackName: 'preview', volumePresence: present });
      } catch (error) {
        message = error.message;
      }
      expect(message).toContain('pnpm stack:session pnpm stack:preview:update -- --new-secret');
      expect(message).not.toMatch(/reset|destroy|volume rm/);
    });
  });
});
