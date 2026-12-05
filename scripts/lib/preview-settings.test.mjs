// The preview's own settings outside Git (scripts/lib/preview-settings.mjs): the DNS name and the
// proxies in front of its web, from .cache/preview-settings or the environment, with no default.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  NO_PREVIEW_WEB_NAME,
  parsePreviewSettings,
  previewSettings,
  previewSettingsFile,
} from './preview-settings.mjs';

describe("the preview's own settings", () => {
  /** @type {string} */
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'webarchi-preview-settings-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const write = (/** @type {string} */ text) => writeFileSync(previewSettingsFile(dir), text);
  const settings = (env = {}, required = true) => previewSettings({ cacheDir: dir, env, required });

  it('read the name and the proxies from the file, comments and quotes allowed', () => {
    write(
      '# the installation\nWEB_NAME=preview.example.org\nWEB_TRUSTED_PROXY="192.0.2.1, 10.0.0.0/8"\n',
    );
    expect(settings()).toEqual({
      webName: 'preview.example.org',
      trustedProxy: '192.0.2.1, 10.0.0.0/8',
    });
  });

  it('take the environment over the file', () => {
    write('WEB_NAME=preview.example.org\nWEB_TRUSTED_PROXY=192.0.2.1\n');
    expect(
      settings({
        WEBARCHI_PREVIEW_WEB_NAME: 'other.example.org',
        WEBARCHI_WEB_TRUSTED_PROXY: '192.0.2.9',
      }),
    ).toEqual({ webName: 'other.example.org', trustedProxy: '192.0.2.9' });
  });

  it('have no default name: refused to start without one, an invalid name for stop and down', () => {
    expect(() => settings()).toThrow(/DNS name is missing[\s\S]*WEB_NAME=/);
    expect(settings({}, false)).toEqual({ webName: NO_PREVIEW_WEB_NAME, trustedProxy: '' });
    expect(NO_PREVIEW_WEB_NAME).toMatch(/\.invalid$/);
  });

  it('refuse a name that is none, proxies with other characters, unknown keys, and a key twice', () => {
    expect(() => settings({ WEBARCHI_PREVIEW_WEB_NAME: '192.0.2.5' })).toThrow(/no DNS name/);
    write('WEB_NAME=preview.example.org\nWEB_TRUSTED_PROXY=caddy\n');
    expect(() => settings()).toThrow(/WEB_TRUSTED_PROXY/);
    expect(() => parsePreviewSettings('WEB_HOST=preview.example.org\n')).toThrow(/line 1/);
    expect(() => parsePreviewSettings('WEB_NAME=a.example.org\nWEB_NAME=b.example.org\n')).toThrow(
      /a second time/,
    );
  });

  it('check every proxy as the web does, before a rebuild (the review of #48)', () => {
    write('WEB_NAME=preview.example.org\nWEB_TRUSTED_PROXY=192.0.2.1 0\n');
    expect(() => settings()).toThrow(/no address or CIDR range/);
    for (const value of [
      '0.0.0.0/0',
      '10.0.0.0/7',
      '::/0',
      'fd00::/15',
      '192.0.2.0/33',
      '192.0.2.1/8/8',
    ]) {
      expect(() => settings({ WEBARCHI_WEB_TRUSTED_PROXY: value }), value).toThrow(
        /WEB_TRUSTED_PROXY/,
      );
    }
    expect(
      settings({ WEBARCHI_WEB_TRUSTED_PROXY: ' 192.0.2.1, 10.0.0.0/8, fd00:1234::/32 ' })
        .trustedProxy,
    ).toBe('192.0.2.1, 10.0.0.0/8, fd00:1234::/32');
  });

  it("let a set variable turn the file's proxies off, empty included", () => {
    write('WEB_NAME=preview.example.org\nWEB_TRUSTED_PROXY=192.0.2.1\n');
    expect(settings({ WEBARCHI_WEB_TRUSTED_PROXY: '' }).trustedProxy).toBe('');
    expect(settings({}).trustedProxy).toBe('192.0.2.1');
  });

  it('stay out of the way of stop and down when the file is broken', () => {
    write('WEB_NAME=Preview.Example.org\n');
    expect(() => settings()).toThrow(/no DNS name/);
    expect(settings({}, false)).toEqual({ webName: NO_PREVIEW_WEB_NAME, trustedProxy: '' });
  });
});
