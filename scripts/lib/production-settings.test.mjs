import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  NO_PRODUCTION_WEB_NAME,
  parseProductionSettings,
  productionSettings,
  productionSettingsFile,
} from './production-settings.mjs';

describe("the production stack's own settings (issue #137)", () => {
  let cacheDir;
  beforeEach(() => {
    cacheDir = mkdtempSync(join(tmpdir(), 'webarchi-production-settings-'));
  });
  afterEach(() => {
    rmSync(cacheDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });
  const write = (text) => writeFileSync(productionSettingsFile(cacheDir), text);

  it('lives in .cache/production-settings', () => {
    expect(productionSettingsFile(cacheDir)).toBe(join(cacheDir, 'production-settings'));
  });

  it('refuses to start without the public name, and says where it goes', () => {
    expect(() => productionSettings({ cacheDir, required: true })).toThrow(
      /production-settings with the line WEB_NAME=<the public name>.*Nothing has been changed/,
    );
    write('# no name yet\n');
    expect(() => productionSettings({ cacheDir, required: true })).toThrow(/WEB_NAME=/);
  });

  it('gives an action that starts nothing a name that resolves nowhere', () => {
    expect(productionSettings({ cacheDir, required: false })).toEqual({
      webName: NO_PRODUCTION_WEB_NAME,
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    write('WEB_NAME=not a name\n');
    expect(productionSettings({ cacheDir, required: false })).toEqual({
      webName: 'production.invalid',
    });
  });

  it('takes the public name, quoted or not', () => {
    write('# the public name\nWEB_NAME="webarchi.example.org"\n');
    expect(productionSettings({ cacheDir, required: true })).toEqual({
      webName: 'webarchi.example.org',
    });
  });

  it('refuses a name that is no DNS name, an address included', () => {
    for (const name of ['localhost', '192.0.2.1', 'Web.Example.org', 'web_archi.example.org']) {
      write(`WEB_NAME=${name}\n`);
      expect(() => productionSettings({ cacheDir, required: true }), name).toThrow(
        'is no DNS name',
      );
    }
  });

  it('refuses an unknown key, the preview proxy setting included, and a key given twice', () => {
    expect(() => parseProductionSettings('WEB_TRUSTED_PROXY=10.231.23.1\n')).toThrow(
      'line 1 of the production settings is no KEY=VALUE of WEB_NAME',
    );
    expect(() =>
      parseProductionSettings('WEB_NAME=a.example.org\nWEB_NAME=b.example.org\n'),
    ).toThrow('gives WEB_NAME a second time');
  });
});
