import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  PREVIEW_WEB_VARIABLES,
  dnsCredentialsFile,
  parseDnsCredentials,
  previewWebEnv,
  previewWebName,
} from './preview-web.mjs';

let cacheDir;

/** The credentials file as the user keeps it: mode 0600. */
function writeCredentials(text) {
  writeFileSync(dnsCredentialsFile(cacheDir), text);
  chmodSync(dnsCredentialsFile(cacheDir), 0o600);
}

/** An environment that names the preview, as its settings or the variable would. */
const NAMED = { WEBARCHI_PREVIEW_WEB_NAME: 'preview.example.org' };

describe('previewWebName', () => {
  it("has no default: the name is the installation's own, outside Git", () => {
    const empty = mkdtempSync(join(tmpdir(), 'webarchi-preview-web-name-'));
    try {
      expect(() => previewWebName({ cacheDir: empty, env: {}, required: true })).toThrow(
        /DNS name is missing[\s\S]*WEB_NAME=/,
      );
      expect(previewWebName({ cacheDir: empty, env: {}, required: false })).toBe('preview.invalid');
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  it('takes a DNS name from the variable, and refuses what is none', () => {
    const empty = mkdtempSync(join(tmpdir(), 'webarchi-preview-web-name-'));
    const name = (value) =>
      previewWebName({
        cacheDir: empty,
        env: { WEBARCHI_PREVIEW_WEB_NAME: value },
        required: true,
      });
    try {
      expect(name(' preview.example.org ')).toBe('preview.example.org');
      expect(() => name('localhost')).toThrow(/no DNS name/);
      expect(() => name('192.0.2.5')).toThrow();
      expect(() => name('a b.example.org')).toThrow();
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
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
  beforeEach(() => {
    cacheDir = mkdtempSync(join(tmpdir(), 'webarchi-preview-web-'));
  });
  afterEach(() => {
    rmSync(cacheDir, { recursive: true, force: true });
  });

  it('fills the compose variables from the file', () => {
    writeCredentials('DESEC_TOKEN=tok\nACME_EMAIL=me@example.org\n');
    expect(previewWebEnv({ cacheDir, env: NAMED, required: true })).toEqual({
      [PREVIEW_WEB_VARIABLES.name]: 'preview.example.org',
      [PREVIEW_WEB_VARIABLES.email]: 'me@example.org',
      [PREVIEW_WEB_VARIABLES.token]: 'tok',
      [PREVIEW_WEB_VARIABLES.server]: '',
    });
  });

  it('refuses to start without the file, naming what to create and not the token', () => {
    expect(() => previewWebEnv({ cacheDir, env: NAMED, required: true })).toThrow(
      /preview-dns-credentials is missing[\s\S]*DESEC_TOKEN=[\s\S]*ACME_EMAIL=/,
    );
  });

  it('gives empty variables without the file when the action does not start the stack', () => {
    const env = previewWebEnv({ cacheDir, env: NAMED, required: false });
    expect(env[PREVIEW_WEB_VARIABLES.name]).toBe('preview.example.org');
    expect(env[PREVIEW_WEB_VARIABLES.token]).toBe('');
    expect(env[PREVIEW_WEB_VARIABLES.email]).toBe('');
  });

  it('refuses a file without a token, without an e-mail, or with a strange server', () => {
    writeCredentials('ACME_EMAIL=me@example.org\n');
    expect(() => previewWebEnv({ cacheDir, env: NAMED, required: true })).toThrow(/no DESEC_TOKEN/);
    writeCredentials('DESEC_TOKEN=tok\nACME_EMAIL=nobody\n');
    expect(() => previewWebEnv({ cacheDir, env: NAMED, required: true })).toThrow(/ACME_EMAIL/);
    writeCredentials('DESEC_TOKEN=tok\nACME_EMAIL=me@example.org\nACME_SERVER=http://plain\n');
    expect(() => previewWebEnv({ cacheDir, env: NAMED, required: true })).toThrow(/ACME_SERVER/);
  });

  it('tolerates a malformed file when the action does not start the stack, and names the file otherwise', () => {
    writeCredentials('DESEC_TOKN=typo\n');
    const env = previewWebEnv({ cacheDir, env: NAMED, required: false });
    expect(env[PREVIEW_WEB_VARIABLES.token]).toBe('');
    expect(env[PREVIEW_WEB_VARIABLES.name]).toBe('preview.example.org');
    expect(() => previewWebEnv({ cacheDir, env: NAMED, required: true })).toThrow(
      /preview-dns-credentials: line 1/,
    );
  });

  it('passes the staging server through for a rehearsal', () => {
    writeCredentials('DESEC_TOKEN=tok\nACME_EMAIL=me@example.org\nACME_SERVER=staging\n');
    expect(
      previewWebEnv({ cacheDir, env: NAMED, required: true })[PREVIEW_WEB_VARIABLES.server],
    ).toBe('staging');
  });

  it('refuses a credentials file that others may read, and a key given twice (the review of #48)', () => {
    writeCredentials('DESEC_TOKEN=tok\nACME_EMAIL=me@example.org\n');
    chmodSync(dnsCredentialsFile(cacheDir), 0o644);
    expect(() => previewWebEnv({ cacheDir, env: NAMED, required: true })).toThrow(/mode 0644/);
    writeCredentials('DESEC_TOKEN=tok\nACME_EMAIL=me@example.org\nDESEC_TOKEN=<placeholder>\n');
    expect(() => previewWebEnv({ cacheDir, env: NAMED, required: true })).toThrow(
      /line 3 .* DESEC_TOKEN a second time/,
    );
  });
});
