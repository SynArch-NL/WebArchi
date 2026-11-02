import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { composeService, composeValue } from './compose-text.mjs';
import {
  SMOKE_ADMIN_EMAIL,
  SMOKE_ADMIN_PASSWORD,
  SMOKE_ADMIN_USERNAME,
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

  it("names the GUI tests' admin the same (tests/gui/auth.ts)", () => {
    const auth = readFileSync(new URL('../../tests/gui/auth.ts', import.meta.url), 'utf8');
    expect(auth).toContain(`username: '${SMOKE_ADMIN_USERNAME}'`);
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

  it('refuses an empty file instead of passing an empty secret on', () => {
    writeFileSync(sessionKeyFile(cacheDir), '\n');
    expect(() => sessionKey({ cacheDir, stackName: 'preview' })).toThrow(/empty/);
  });
});
