import { describe, expect, it } from 'vitest';

import {
  compareRevisions,
  healthyDataBranch,
  parseDockerfileBaseImage,
  parseLsRemote,
  requestedHealthyDataBranch,
} from './healthydata.mjs';

const MAIN = 'e4bbfa1c0ffee0000000000000000000000000aa';
const OLDER = '6be9fed00000000000000000000000000000000bb';

describe('parseDockerfileBaseImage', () => {
  it('returns the image of the first FROM instruction', () => {
    expect(parseDockerfileBaseImage('FROM node:22-bookworm-slim\n\nWORKDIR /app\n')).toBe(
      'node:22-bookworm-slim',
    );
  });

  it('skips comments and platform flags', () => {
    expect(
      parseDockerfileBaseImage('# base\nFROM --platform=linux/amd64 node:24-alpine AS build\n'),
    ).toBe('node:24-alpine');
  });

  it('fails without a FROM instruction', () => {
    expect(() => parseDockerfileBaseImage('WORKDIR /app\n')).toThrow(/no FROM/);
  });
});

describe('parseLsRemote', () => {
  it('returns the commit of refs/heads/main', () => {
    const output = `${OLDER}\trefs/heads/feature\n${MAIN}\trefs/heads/main\n`;
    expect(parseLsRemote(output)).toBe(MAIN);
  });

  it('fails when main is missing', () => {
    expect(() => parseLsRemote(`${OLDER}\trefs/heads/feature\n`)).toThrow(/refs\/heads\/main/);
  });

  it('returns the commit of another branch when asked', () => {
    const output = `${OLDER}\trefs/heads/main\n${MAIN}\trefs/heads/feat/pki-phase-0\n`;
    expect(parseLsRemote(output, 'refs/heads/feat/pki-phase-0')).toBe(MAIN);
  });
});

describe('requestedHealthyDataBranch', () => {
  it('is main without WEBARCHI_HEALTHYDATA_REF, or when it is empty', () => {
    expect(requestedHealthyDataBranch({})).toBe('main');
    expect(requestedHealthyDataBranch({ WEBARCHI_HEALTHYDATA_REF: '  ' })).toBe('main');
  });

  it('takes a branch with or without origin/', () => {
    expect(requestedHealthyDataBranch({ WEBARCHI_HEALTHYDATA_REF: 'feat/pki-phase-0' })).toBe(
      'feat/pki-phase-0',
    );
    expect(requestedHealthyDataBranch({ WEBARCHI_HEALTHYDATA_REF: 'origin/main' })).toBe('main');
  });

  it('refuses what is not a branch name, before it reaches git', () => {
    for (const value of ['-x', 'a..b', 'a//b', 'feat/', 'x.lock', 'a b', 'refs/heads/$(x)']) {
      expect(() => requestedHealthyDataBranch({ WEBARCHI_HEALTHYDATA_REF: value })).toThrow(
        'is not a branch name',
      );
    }
  });
});

describe('healthyDataBranch', () => {
  const env = { WEBARCHI_HEALTHYDATA_REF: 'feat/pki-phase-0' };

  it('lets the smoke stack follow the requested branch', () => {
    expect(healthyDataBranch('test', env)).toBe('feat/pki-phase-0');
    expect(healthyDataBranch('test', {})).toBe('main');
  });

  it('keeps the preview on main', () => {
    expect(healthyDataBranch('preview', env)).toBe('main');
    expect(healthyDataBranch('production', env)).toBe('main');
  });
});

describe('compareRevisions', () => {
  it('accepts a stack that runs origin/main', () => {
    expect(compareRevisions({ stack: 'test', expected: MAIN, running: MAIN })).toMatchObject({
      ok: true,
      running: true,
    });
  });

  it('rejects a stack that runs an older commit', () => {
    const result = compareRevisions({ stack: 'preview', expected: MAIN, running: OLDER });
    expect(result).toMatchObject({ ok: false, running: true });
    expect(result.message).toContain('6be9fed');
    expect(result.message).toContain('e4bbfa1');
  });

  it('rejects an unlabelled image', () => {
    const result = compareRevisions({ stack: 'test', expected: MAIN, running: '' });
    expect(result).toMatchObject({ ok: false, running: true });
    expect(result.message).toContain('unlabelled');
  });

  it('names the branch the stack follows', () => {
    const accepted = compareRevisions({
      stack: 'test',
      expected: OLDER,
      running: OLDER,
      branch: 'feat/pki-phase-0',
    });
    expect(accepted.message).toContain('origin/feat/pki-phase-0');
    const refused = compareRevisions({
      stack: 'test',
      expected: MAIN,
      running: OLDER,
      branch: 'feat/pki-phase-0',
    });
    expect(refused.message).toContain('but origin/feat/pki-phase-0 is e4bbfa1');
  });

  it('reports a stack that is not running', () => {
    expect(compareRevisions({ stack: 'test', expected: MAIN, running: null })).toMatchObject({
      ok: false,
      running: false,
    });
  });
});
