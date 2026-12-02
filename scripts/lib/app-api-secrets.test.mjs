import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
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

describe("the app-api's secrets per stack", () => {
  let cacheDir;
  beforeEach(() => {
    cacheDir = mkdtempSync(join(tmpdir(), 'webarchi-app-api-secrets-'));
  });
  afterEach(() => {
    rmSync(cacheDir, { recursive: true, force: true });
  });

  it('gives the smoke stack its fixed, marked key and its fixed admin password', () => {
    expect(sessionKey({ cacheDir, stackName: 'test' })).toBe(SMOKE_SESSION_KEY);
    expect(SMOKE_SESSION_KEY).toMatch(/^not-secret:[A-Za-z0-9_-]{43,}$/);
    expect(
      Buffer.from(SMOKE_SESSION_KEY.slice('not-secret:'.length), 'base64url').length,
    ).toBeGreaterThanOrEqual(32);
    expect(bootstrapAdminPassword({ cacheDir, stackName: 'test' })).toBe(SMOKE_ADMIN_PASSWORD);
    expect(SMOKE_ADMIN_PASSWORD.length).toBeGreaterThanOrEqual(12);
  });

  it("generates the preview's key and password once, mode 0600, and reads them back", () => {
    const key = sessionKey({ cacheDir, stackName: 'preview' });
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(key).not.toContain('not-secret');
    expect(statSync(sessionKeyFile(cacheDir)).mode & 0o777).toBe(0o600);
    expect(sessionKey({ cacheDir, stackName: 'preview' })).toBe(key);
    const password = bootstrapAdminPassword({ cacheDir, stackName: 'preview' });
    expect(password.length).toBeGreaterThanOrEqual(12);
    expect(readFileSync(adminPasswordFile(cacheDir), 'utf8')).toBe(`${password}\n`);
    expect(bootstrapAdminPassword({ cacheDir, stackName: 'preview' })).toBe(password);
  });

  it("generates the production stack's own key and password beside the preview's (issue #137)", () => {
    const previewKey = sessionKey({ cacheDir, stackName: 'preview' });
    const key = sessionKey({ cacheDir, stackName: 'production' });
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(key).not.toBe(previewKey);
    expect(sessionKeyFile(cacheDir, 'production')).toBe(join(cacheDir, 'production-session-key'));
    expect(statSync(sessionKeyFile(cacheDir, 'production')).mode & 0o777).toBe(0o600);
    const password = bootstrapAdminPassword({ cacheDir, stackName: 'production' });
    expect(password).not.toBe(SMOKE_ADMIN_PASSWORD);
    expect(readFileSync(adminPasswordFile(cacheDir, 'production'), 'utf8')).toBe(`${password}\n`);
    expect(statSync(adminPasswordFile(cacheDir, 'production')).mode & 0o777).toBe(0o600);
  });

  it("generates the demo's own key and password beside production's (issue #286)", () => {
    const productionKey = sessionKey({ cacheDir, stackName: 'production' });
    expect(sessionKey({ cacheDir, stackName: 'demo' })).not.toBe(productionKey);
    expect(sessionKeyFile(cacheDir, 'demo')).toBe(join(cacheDir, 'demo-session-key'));
    const password = bootstrapAdminPassword({ cacheDir, stackName: 'demo' });
    expect(password).not.toBe(bootstrapAdminPassword({ cacheDir, stackName: 'production' }));
    expect(adminPasswordFile(cacheDir, 'demo')).toBe(join(cacheDir, 'demo-admin-password'));
    expect(readFileSync(adminPasswordFile(cacheDir, 'demo'), 'utf8')).toBe(`${password}\n`);
    expect(statSync(adminPasswordFile(cacheDir, 'demo')).mode & 0o777).toBe(0o600);
  });

  it('refuses a stack that is neither the smoke stack nor one with generated secrets', () => {
    expect(() => sessionKey({ cacheDir, stackName: 'staging' })).toThrow(
      'keeps no generated session-key',
    );
    expect(() => bootstrapAdminPassword({ cacheDir, stackName: 'staging' })).toThrow(
      'keeps no generated admin-password',
    );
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
    expect(() => sessionKey({ cacheDir, stackName: 'preview' })).toThrow(/empty/);
  });
});
