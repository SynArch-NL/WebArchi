import { describe, expect, it } from 'vitest';

import { compareRevisions, parseDockerfileBaseImage, parseLsRemote } from './healthydata.mjs';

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

  it('reports a stack that is not running', () => {
    expect(compareRevisions({ stack: 'test', expected: MAIN, running: null })).toMatchObject({
      ok: false,
      running: false,
    });
  });
});
