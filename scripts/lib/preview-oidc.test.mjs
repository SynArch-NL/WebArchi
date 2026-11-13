import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { composeBlock, composeService, composeValue } from './compose-text.mjs';
import {
  PREVIEW_OIDC_VARIABLES,
  oidcCredentialsFile,
  parseOidcCredentials,
  previewOidcEnv,
} from './preview-oidc.mjs';

const COMPLETE = [
  '# the registration',
  'OIDC_ISSUER=https://login.example/11111111-2222-3333-4444-555555555555/v2.0',
  'OIDC_CLIENT_ID=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  "OIDC_CLIENT_SECRET='the~secret value'",
  'OIDC_NAME=Microsoft',
  '',
].join('\n');

describe("the preview's single sign-on credentials (iteration 20b, decision 10.11)", () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'webarchi-oidc-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const write = (text) => {
    writeFileSync(oidcCredentialsFile(dir), text);
    chmodSync(oidcCredentialsFile(dir), 0o600);
  };
  const env = (required = true) => previewOidcEnv({ cacheDir: dir, required });
  const empty = Object.fromEntries(Object.values(PREVIEW_OIDC_VARIABLES).map((name) => [name, '']));

  it('runs the preview without single sign-on when the file is absent: every variable empty', () => {
    expect(env()).toEqual(empty);
    expect(env(false)).toEqual(empty);
  });

  it('takes the registration, the secret as a secret and the name for the button', () => {
    write(COMPLETE);
    expect(env()).toEqual({
      WEBARCHI_OIDC_ISSUER: 'https://login.example/11111111-2222-3333-4444-555555555555/v2.0',
      WEBARCHI_OIDC_CLIENT_ID: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      WEBARCHI_OIDC_CLIENT_SECRET: 'the~secret value',
      WEBARCHI_OIDC_NAME: 'Microsoft',
    });
    // The name is optional: the app-api's default then names the button.
    write(COMPLETE.replace('OIDC_NAME=Microsoft\n', ''));
    expect(env().WEBARCHI_OIDC_NAME).toBe('');
  });

  it('refuses an issuer that is not https or carries a query, a missing client ID or secret, and unknown or repeated keys', () => {
    write(COMPLETE.replace('https://login.example', 'http://login.example'));
    expect(() => env()).toThrow(/OIDC_ISSUER/);
    write(COMPLETE.replace('/v2.0', '/v2.0?x=1'));
    expect(() => env()).toThrow(/OIDC_ISSUER/);
    write(COMPLETE.replace(/OIDC_CLIENT_ID=.*\n/, ''));
    expect(() => env()).toThrow(/OIDC_CLIENT_ID/);
    write(COMPLETE.replace(/OIDC_CLIENT_SECRET=.*\n/, ''));
    expect(() => env()).toThrow(/OIDC_CLIENT_SECRET/);
    expect(() => parseOidcCredentials('OIDC_TENANT=x')).toThrow(/line 1/);
    expect(() => parseOidcCredentials('OIDC_NAME=a\nOIDC_NAME=b')).toThrow(
      /twice|repeated|line 2/i,
    );
  });

  it('keeps the variables empty for an action that does not start the stack, whatever the file holds', () => {
    write('nonsense');
    expect(env(false)).toEqual(empty);
  });

  it('refuses a file that others may read', () => {
    writeFileSync(oidcCredentialsFile(dir), COMPLETE);
    chmodSync(oidcCredentialsFile(dir), 0o644);
    expect(() => env()).toThrow(/mode|readable|0600/i);
  });

  it("hands every variable to the preview's app-api: the secret as a file, the rest as values", () => {
    const compose = readFileSync(
      new URL('../../infra/docker/docker-compose.preview.yml', import.meta.url),
      'utf8',
    );
    const appApi = composeService(compose, 'app-api') ?? '';
    const secrets = composeBlock(compose, 'secrets:') ?? '';
    for (const name of Object.values(PREVIEW_OIDC_VARIABLES)) {
      if (name === PREVIEW_OIDC_VARIABLES.clientSecret) {
        expect(composeValue(appApi, 'WEBARCHI_OIDC_CLIENT_SECRET_FILE')).toBe(
          '/run/secrets/oidc_client_secret',
        );
        expect(appApi).toContain('      - oidc_client_secret\n');
        expect(
          composeValue(composeBlock(secrets, '  oidc_client_secret:') ?? '', 'environment'),
        ).toBe(name);
      } else {
        expect(composeValue(appApi, name), name).toBe(`\${${name}:-}`);
      }
    }
    // Neither the provisioning nor the local login is in the compose file: the app-api's defaults,
    // none and on, are the user's choices; and no allowance for plain http.
    for (const absent of [
      'WEBARCHI_OIDC_PROVISION',
      'WEBARCHI_LOCAL_LOGIN',
      'WEBARCHI_OIDC_ALLOW_HTTP',
    ]) {
      expect(composeValue(appApi, absent), absent).toBeUndefined();
    }
  });
});
