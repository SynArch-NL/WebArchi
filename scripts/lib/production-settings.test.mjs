import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_CONTAINER_LIMITS } from './container-limits.mjs';
import {
  NO_PRODUCTION_WEB_NAME,
  noWebName,
  parseProductionSettings,
  productionSettings,
  productionSettingsFile,
} from './production-settings.mjs';

/**
 * The settings of the web's edge and the limits of the containers when none is given: no site frames
 * the web, its own rate, and the compose file's defaults.
 */
const NO_EDGE = { frameAncestors: '', sessionRate: '', limits: DEFAULT_CONTAINER_LIMITS };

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
      ...NO_EDGE,
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    write('WEB_NAME=not a name\n');
    expect(productionSettings({ cacheDir, required: false })).toEqual({
      webName: 'production.invalid',
      ...NO_EDGE,
    });
  });

  it('takes the public name, quoted or not', () => {
    write('# the public name\nWEB_NAME="webarchi.example.org"\n');
    expect(productionSettings({ cacheDir, required: true })).toEqual({
      webName: 'webarchi.example.org',
      ...NO_EDGE,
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

  it('takes the sites that may frame the web and the rate of its session routes (#303)', () => {
    write(
      'WEB_NAME=webarchi.example.org\nWEB_FRAME_ANCESTORS="https://portal.example.org, https://intranet.example.org:8443"\nWEB_SESSION_RATE=25\n',
    );
    expect(productionSettings({ cacheDir, required: true })).toEqual({
      webName: 'webarchi.example.org',
      frameAncestors: 'https://portal.example.org, https://intranet.example.org:8443',
      sessionRate: '25',
      limits: DEFAULT_CONTAINER_LIMITS,
    });
    write('WEB_NAME=webarchi.example.org\nWEB_FRAME_ANCESTORS=*\n');
    expect(() => productionSettings({ cacheDir, required: true })).toThrow(
      'The WEB_FRAME_ANCESTORS of the production stack holds an entry that is no origin',
    );
    write('WEB_NAME=webarchi.example.org\nWEB_SESSION_RATE=fast\n');
    expect(() => productionSettings({ cacheDir, required: true })).toThrow(
      'The WEB_SESSION_RATE of the production stack is no whole number',
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(productionSettings({ cacheDir, required: false })).toEqual({
      webName: 'production.invalid',
      ...NO_EDGE,
    });
  });

  it('takes the limits of its containers, and refuses one that is none (#319)', () => {
    write('WEB_NAME=webarchi.example.org\nMEMORY_HEALTHYDATA_POSTGRES=4g\nLOG_MAX_SIZE=50m\n');
    expect(productionSettings({ cacheDir, required: true }).limits).toEqual({
      ...DEFAULT_CONTAINER_LIMITS,
      WEBARCHI_MEMORY_HEALTHYDATA_POSTGRES: '4g',
      WEBARCHI_LOG_MAX_SIZE: '50m',
    });
    write('WEB_NAME=webarchi.example.org\nMAX_PROCESSES=-1\n');
    expect(() => productionSettings({ cacheDir, required: true })).toThrow(
      'The MAX_PROCESSES of the production stack cannot be -1',
    );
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

describe("the demo stack's own settings (issue #286)", () => {
  let cacheDir;
  beforeEach(() => {
    cacheDir = mkdtempSync(join(tmpdir(), 'webarchi-demo-settings-'));
  });
  afterEach(() => {
    rmSync(cacheDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });
  const settings = (required) => productionSettings({ cacheDir, required, stackName: 'demo' });

  it("lives in .cache/demo-settings, and production's file does not count for it", () => {
    expect(productionSettingsFile(cacheDir, 'demo')).toBe(join(cacheDir, 'demo-settings'));
    writeFileSync(productionSettingsFile(cacheDir), 'WEB_NAME=webarchi.example.org\n');
    expect(() => settings(true)).toThrow(
      /The public name of the demo stack is missing: .*demo-settings with the line WEB_NAME=<the public name> \(docs\/testing.md, "Demo stack"\)/,
    );
    expect(settings(false)).toEqual({ webName: 'demo.invalid', ...NO_EDGE });
    expect(noWebName('demo')).toBe('demo.invalid');
  });

  it('takes its own public name, and names the demo in a refusal', () => {
    writeFileSync(productionSettingsFile(cacheDir, 'demo'), 'WEB_NAME=demo.webarchi.example.org\n');
    expect(settings(true)).toEqual({ webName: 'demo.webarchi.example.org', ...NO_EDGE });
    expect(() => parseProductionSettings('WEB_PROXY=x\n', 'demo')).toThrow(
      'line 1 of the demo settings is no KEY=VALUE of WEB_NAME',
    );
    writeFileSync(productionSettingsFile(cacheDir, 'demo'), 'WEB_NAME=localhost\n');
    expect(() => settings(true)).toThrow('The WEB_NAME of the demo stack is no DNS name');
  });

  it('refuses a stack that is not behind the reverse proxy on a host', () => {
    for (const stackName of ['preview', 'test']) {
      expect(() => productionSettingsFile(cacheDir, stackName)).toThrow(
        'no stack behind the reverse proxy',
      );
    }
  });
});
