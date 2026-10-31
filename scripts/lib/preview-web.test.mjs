import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_PREVIEW_WEB_NAME,
  PREVIEW_WEB_VARIABLES,
  dnsCredentialsFile,
  parseDnsCredentials,
  previewWebEnv,
  previewWebName,
} from './preview-web.mjs';

describe('previewWebName', () => {
  it('defaults to the name the user decided on', () => {
    expect(previewWebName({})).toBe(DEFAULT_PREVIEW_WEB_NAME);
    expect(DEFAULT_PREVIEW_WEB_NAME).toBe('webarchi-preview.synarch.nl');
  });

  it('takes another DNS name from the variable, and refuses what is none', () => {
    expect(previewWebName({ WEBARCHI_PREVIEW_WEB_NAME: ' preview.example.org ' })).toBe(
      'preview.example.org',
    );
    expect(() => previewWebName({ WEBARCHI_PREVIEW_WEB_NAME: 'localhost' })).toThrow(/no DNS name/);
    expect(() => previewWebName({ WEBARCHI_PREVIEW_WEB_NAME: '192.168.178.205' })).toThrow();
    expect(() => previewWebName({ WEBARCHI_PREVIEW_WEB_NAME: 'a b.example.org' })).toThrow();
  });
});

describe('parseDnsCredentials', () => {
  it('reads KEY=VALUE lines, quotes, comments and blank lines', () => {
    expect(
      parseDnsCredentials(
        '# the deSEC token\nDESEC_TOKEN="abc.def"\n\nACME_EMAIL=\'me@example.org\'\nACME_SERVER=staging\n',
      ),
    ).toEqual({ DESEC_TOKEN: 'abc.def', ACME_EMAIL: 'me@example.org', ACME_SERVER: 'staging' });
  });

  it('refuses an unknown key and a line that is no assignment', () => {
    expect(() => parseDnsCredentials('DESEC_TOKN=abc\n')).toThrow(/line 1/);
    expect(() => parseDnsCredentials('DESEC_TOKEN=abc\njust text\n')).toThrow(/line 2/);
  });
});

describe('previewWebEnv', () => {
  let cacheDir;
  beforeEach(() => {
    cacheDir = mkdtempSync(join(tmpdir(), 'webarchi-preview-web-'));
  });
  afterEach(() => {
    rmSync(cacheDir, { recursive: true, force: true });
  });

  it('fills the compose variables from the file', () => {
    writeFileSync(dnsCredentialsFile(cacheDir), 'DESEC_TOKEN=tok\nACME_EMAIL=me@example.org\n');
    expect(previewWebEnv({ cacheDir, env: {}, required: true })).toEqual({
      [PREVIEW_WEB_VARIABLES.name]: DEFAULT_PREVIEW_WEB_NAME,
      [PREVIEW_WEB_VARIABLES.email]: 'me@example.org',
      [PREVIEW_WEB_VARIABLES.token]: 'tok',
      [PREVIEW_WEB_VARIABLES.server]: '',
    });
  });

  it('refuses to start without the file, naming what to create and not the token', () => {
    expect(() => previewWebEnv({ cacheDir, env: {}, required: true })).toThrow(
      /preview-dns-credentials is missing[\s\S]*DESEC_TOKEN=[\s\S]*ACME_EMAIL=/,
    );
  });

  it('gives empty variables without the file when the action does not start the stack', () => {
    const env = previewWebEnv({ cacheDir, env: {}, required: false });
    expect(env[PREVIEW_WEB_VARIABLES.name]).toBe(DEFAULT_PREVIEW_WEB_NAME);
    expect(env[PREVIEW_WEB_VARIABLES.token]).toBe('');
    expect(env[PREVIEW_WEB_VARIABLES.email]).toBe('');
  });

  it('refuses a file without a token, without an e-mail, or with a strange server', () => {
    writeFileSync(dnsCredentialsFile(cacheDir), 'ACME_EMAIL=me@example.org\n');
    expect(() => previewWebEnv({ cacheDir, env: {}, required: true })).toThrow(/no DESEC_TOKEN/);
    writeFileSync(dnsCredentialsFile(cacheDir), 'DESEC_TOKEN=tok\nACME_EMAIL=nobody\n');
    expect(() => previewWebEnv({ cacheDir, env: {}, required: true })).toThrow(/ACME_EMAIL/);
    writeFileSync(
      dnsCredentialsFile(cacheDir),
      'DESEC_TOKEN=tok\nACME_EMAIL=me@example.org\nACME_SERVER=http://plain\n',
    );
    expect(() => previewWebEnv({ cacheDir, env: {}, required: true })).toThrow(/ACME_SERVER/);
  });

  it('tolerates a malformed file when the action does not start the stack, and names the file otherwise', () => {
    writeFileSync(dnsCredentialsFile(cacheDir), 'DESEC_TOKN=typo\n');
    const env = previewWebEnv({ cacheDir, env: {}, required: false });
    expect(env[PREVIEW_WEB_VARIABLES.token]).toBe('');
    expect(env[PREVIEW_WEB_VARIABLES.name]).toBe(DEFAULT_PREVIEW_WEB_NAME);
    expect(() => previewWebEnv({ cacheDir, env: {}, required: true })).toThrow(
      /preview-dns-credentials: line 1/,
    );
  });

  it('passes the staging server through for a rehearsal', () => {
    writeFileSync(
      dnsCredentialsFile(cacheDir),
      'DESEC_TOKEN=tok\nACME_EMAIL=me@example.org\nACME_SERVER=staging\n',
    );
    expect(previewWebEnv({ cacheDir, env: {}, required: true })[PREVIEW_WEB_VARIABLES.server]).toBe(
      'staging',
    );
  });
});
