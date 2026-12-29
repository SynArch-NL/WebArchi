// The preview's own settings outside Git (scripts/lib/preview-settings.mjs): the DNS name and the
// proxies in front of its web, from .cache/preview-settings or the environment, with no default; and
// the two of its web's edge, which web-edge-settings.test.mjs tests by their values.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DEFAULT_CONTAINER_LIMITS } from './container-limits.mjs';
import {
  NO_PREVIEW_WEB_NAME,
  parsePreviewSettings,
  previewSettings,
  previewSettingsFile,
} from './preview-settings.mjs';

/**
 * The settings of the web's edge and the limits of the containers when none is given: no site frames
 * the web, its own rate, and the compose file's defaults.
 */
const NO_EDGE = { frameAncestors: '', sessionRate: '', limits: DEFAULT_CONTAINER_LIMITS };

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
      ...NO_EDGE,
    });
  });

  it('take the environment over the file', () => {
    write('WEB_NAME=preview.example.org\nWEB_TRUSTED_PROXY=192.0.2.1\n');
    expect(
      settings({
        WEBARCHI_PREVIEW_WEB_NAME: 'other.example.org',
        WEBARCHI_WEB_TRUSTED_PROXY: '192.0.2.9',
      }),
    ).toEqual({ webName: 'other.example.org', trustedProxy: '192.0.2.9', ...NO_EDGE });
  });

  it('have no default name: refused to start without one, an invalid name for stop and down', () => {
    expect(() => settings()).toThrow(/DNS name is missing[\s\S]*WEB_NAME=/);
    expect(settings({}, false)).toEqual({
      webName: NO_PREVIEW_WEB_NAME,
      trustedProxy: '',
      ...NO_EDGE,
    });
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
    // Handed on without the white space around an entry, also what the web's shell does not know as
    // such, a no-break space (#303).
    expect(
      settings({ WEBARCHI_WEB_TRUSTED_PROXY: '192.0.2.1,\u00a010.0.0.0/8,' }).trustedProxy,
    ).toBe('192.0.2.1, 10.0.0.0/8');
  });

  it("let a set variable turn the file's proxies off, empty included", () => {
    write('WEB_NAME=preview.example.org\nWEB_TRUSTED_PROXY=192.0.2.1\n');
    expect(settings({ WEBARCHI_WEB_TRUSTED_PROXY: '' }).trustedProxy).toBe('');
    expect(settings({}).trustedProxy).toBe('192.0.2.1');
  });

  it('name the sites that may frame the web and the rate of its session routes, from the file or the environment (#303)', () => {
    write(
      'WEB_NAME=preview.example.org\nWEB_FRAME_ANCESTORS=https://portal.example.org\nWEB_SESSION_RATE=50\n',
    );
    expect(settings()).toMatchObject({
      frameAncestors: 'https://portal.example.org',
      sessionRate: '50',
    });
    // A set variable wins, empty included, as the proxies' does.
    expect(
      settings({
        WEBARCHI_WEB_FRAME_ANCESTORS: '',
        WEBARCHI_WEB_SESSION_RATE: '5',
      }),
    ).toMatchObject({ frameAncestors: '', sessionRate: '5' });
    expect(() => settings({ WEBARCHI_WEB_FRAME_ANCESTORS: '*' })).toThrow(
      'The WEB_FRAME_ANCESTORS of the preview holds an entry that is no origin',
    );
    expect(() => settings({ WEBARCHI_WEB_SESSION_RATE: '0' })).toThrow(
      'The WEB_SESSION_RATE of the preview is no whole number',
    );
  });

  it('give the limits of the containers from the file, and refuse one that is none (#319)', () => {
    write('WEB_NAME=preview.example.org\nMEMORY_APP_API=6g\nMAX_PROCESSES=1000\n');
    expect(settings().limits).toEqual({
      ...DEFAULT_CONTAINER_LIMITS,
      WEBARCHI_MEMORY_APP_API: '6g',
      WEBARCHI_HEAP_APP_API: '3584',
      WEBARCHI_MAX_PROCESSES: '1000',
    });
    write('WEB_NAME=preview.example.org\nMEMORY_APP_API=0\n');
    expect(() => settings()).toThrow('The MEMORY_APP_API of the preview cannot be 0');
    expect(settings({}, false).limits).toEqual(DEFAULT_CONTAINER_LIMITS);
  });

  it('stay out of the way of stop and down when the file is broken', () => {
    write('WEB_NAME=Preview.Example.org\n');
    expect(() => settings()).toThrow(/no DNS name/);
    expect(settings({}, false)).toEqual({
      webName: NO_PREVIEW_WEB_NAME,
      trustedProxy: '',
      ...NO_EDGE,
    });
  });
});
