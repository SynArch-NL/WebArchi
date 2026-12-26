// The two settings of the web's edge (scripts/lib/web-edge-settings.mjs, #303) by their values. What
// the check hands on of a value that it takes is given to infra/docker/web-config.sh, which checks
// it again at the start of the web, so that what a start of a stack lets through never stops its
// web; a value that it refuses is refused there too.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  WEB_EDGE_SETTINGS_KEYS,
  checkFrameAncestors,
  checkSessionRate,
  webEdgeEnv,
  webEdgeSettings,
} from './web-edge-settings.mjs';

const SCRIPT = fileURLToPath(new URL('../../infra/docker/web-config.sh', import.meta.url));

describe("the settings of the web's edge", () => {
  /** @type {string} */
  let dir;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'webarchi-web-edge-'));
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  /** What the web's start says of the settings: its exit status and its message. */
  const web = (/** @type {Record<string, string>} */ env) => {
    const { status, stderr } = spawnSync('sh', [SCRIPT, dir], {
      env: { PATH: process.env.PATH, ...env },
      encoding: 'utf8',
    });
    return { status, stderr };
  };

  it.each([
    ['', ''],
    [' , ', ''],
    ['https://portal.example.org', 'https://portal.example.org'],
    ['https://portal.example.org:8443', 'https://portal.example.org:8443'],
    [
      ' https://portal.example.org , https://a-b.example.org:65535,',
      'https://portal.example.org, https://a-b.example.org:65535',
    ],
    // White space that the shell does not know as such, as a list copied from a document has it: a
    // no-break space and an ideographic one, around an entry and at the ends.
    [
      '\u00a0https://portal.example.org,\u00a0https://a.example.org\u3000,https://b.example.org\ufeff',
      'https://portal.example.org, https://a.example.org, https://b.example.org',
    ],
    // The one site of a smoke stack, and a name without a dot in a network of its own.
    ['https://localhost:9443', 'https://localhost:9443'],
    ['https://intranet', 'https://intranet'],
    ['https://xn--bcher-kva.example.org', 'https://xn--bcher-kva.example.org'],
  ])('takes a list of origins, or none: %j', (value, taken) => {
    const handedOn = checkFrameAncestors(value, 'the preview');
    expect(handedOn).toBe(taken);
    expect(web({ WEBARCHI_WEB_FRAME_ANCESTORS: handedOn })).toEqual({ status: 0, stderr: '' });
  });

  it.each([
    // What would open it to every site, or to many.
    '*',
    'https://*',
    'https://*.example.org',
    'https:',
    'https://',
    // The policy's own words, which the web writes itself.
    "'self'",
    "'none'",
    // An address that is no origin, or of another scheme.
    'portal.example.org',
    'http://portal.example.org',
    'https://portal.example.org/',
    'https://portal.example.org/start',
    'https://user@portal.example.org',
    'https://portal.example.org?x',
    'https://Portal.example.org',
    'https://portal..example.org',
    'https://.example.org',
    'https://portal.example.org.',
    'https://-portal.example.org',
    'https://portal-.example.org',
    'https://portal_1.example.org',
    'https://[::1]',
    // A port that is none.
    'https://portal.example.org:',
    'https://portal.example.org:*',
    'https://portal.example.org:0',
    'https://portal.example.org:65536',
    'https://portal.example.org:100000',
    'https://portal.example.org:443:443',
    // What would end the directive, the header, or the file's text.
    'https://portal.example.org; script-src https://portal.example.org',
    'https://portal.example.org https://intranet.example.org',
    'https://portal.example.org\nhttps://intranet.example.org',
    'https://portal.example.org"',
    'https://portal.example.org$host',
    // One such entry among origins.
    'https://portal.example.org,*',
  ])('refuses what is no origin: "%s"', (value) => {
    expect(() => checkFrameAncestors(value, 'the preview')).toThrow(
      'The WEB_FRAME_ANCESTORS of the preview holds an entry that is no origin',
    );
    const answer = web({ WEBARCHI_WEB_FRAME_ANCESTORS: value });
    expect(answer.status).toBe(2);
    expect(answer.stderr).toContain('WEBARCHI_WEB_FRAME_ANCESTORS holds no origin');
  });

  it.each(['', '1', '9', '10', '99', '100', '999', '1000'])(
    'takes a rate from 1 to 1000, or none: "%s"',
    (value) => {
      expect(checkSessionRate(value, 'the demo')).toBe(value);
      expect(web({ WEBARCHI_WEB_SESSION_RATE: value })).toEqual({ status: 0, stderr: '' });
    },
  );

  it.each(['0', '01', '1001', '10000', '-1', '1.5', '1e2', '10r/s', 'off', '10; deny all'])(
    'refuses a rate that is none: "%s"',
    (value) => {
      expect(() => checkSessionRate(value, 'the demo')).toThrow(
        'The WEB_SESSION_RATE of the demo is no whole number of calls per second from 1 to 1000',
      );
      const answer = web({ WEBARCHI_WEB_SESSION_RATE: value });
      expect(answer.status).toBe(2);
      expect(answer.stderr).toContain('WEBARCHI_WEB_SESSION_RATE is no whole number');
    },
  );

  it('reaches the web by the variables that its compose files hand on', () => {
    expect(WEB_EDGE_SETTINGS_KEYS).toEqual(['WEB_FRAME_ANCESTORS', 'WEB_SESSION_RATE']);
    expect(
      webEdgeEnv(
        webEdgeSettings(
          { WEB_FRAME_ANCESTORS: 'https://portal.example.org', WEB_SESSION_RATE: ' 20 ' },
          'the demo',
        ),
      ),
    ).toEqual({
      WEBARCHI_WEB_FRAME_ANCESTORS: 'https://portal.example.org',
      WEBARCHI_WEB_SESSION_RATE: '20',
    });
    expect(webEdgeEnv(webEdgeSettings({}, 'the demo'))).toEqual({
      WEBARCHI_WEB_FRAME_ANCESTORS: '',
      WEBARCHI_WEB_SESSION_RATE: '',
    });
  });
});
