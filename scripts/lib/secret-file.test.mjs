import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  NEW_SECRET_FLAG,
  RENEWABLE_SECRETS,
  UNUSED_SECRET_PLACEHOLDER,
  generatedOnce,
  newSecretCommand,
  newSecretFlags,
  refuseOpenSecretFile,
  refuseRepeatedKey,
} from './secret-file.mjs';

describe("the user's secret files under .cache/", () => {
  const statOf = (mode) => () => ({ mode: 0o100000 | mode });

  it('take a file that its owner alone may read and write, and refuse one open to others', () => {
    expect(() =>
      refuseOpenSecretFile('/x', { platform: 'linux', stat: statOf(0o600) }),
    ).not.toThrow();
    expect(() =>
      refuseOpenSecretFile('/x', { platform: 'linux', stat: statOf(0o400) }),
    ).not.toThrow();
    expect(() => refuseOpenSecretFile('/x', { platform: 'linux', stat: statOf(0o640) })).toThrow(
      /mode 0640.*chmod 600 \/x/,
    );
    expect(() => refuseOpenSecretFile('/x', { platform: 'linux', stat: statOf(0o602) })).toThrow(
      /mode 0602/,
    );
  });

  it('leave a file on Windows alone, which has no such modes', () => {
    expect(() =>
      refuseOpenSecretFile('C:\\x', { platform: 'win32', stat: statOf(0o666) }),
    ).not.toThrow();
  });

  it('refuse a key that the file gave before', () => {
    expect(() => refuseRepeatedKey({}, 'A', 1, 'credentials')).not.toThrow();
    expect(() => refuseRepeatedKey({ A: 'one' }, 'A', 3, 'credentials')).toThrow(
      /line 3 of the credentials gives A a second time/,
    );
  });
});

describe('a generated secret of a stack (#321)', () => {
  let cacheDir;
  beforeEach(() => {
    cacheDir = mkdtempSync(join(tmpdir(), 'webarchi-generated-'));
  });
  afterEach(() => {
    rmSync(cacheDir, { recursive: true, force: true });
  });

  let made = 0;
  const secret = (options) =>
    generatedOnce({
      cacheDir,
      stackName: 'preview',
      name: 'session-key',
      volumeOf: (stackName) => `${stackName}-volume`,
      holds: 'the data',
      wayOut: 'Restore it.',
      make: () => `value-${++made}`,
      ...options,
    });
  const file = () => join(cacheDir, 'preview-session-key');

  it('is written at a first start and read back afterwards, without a question to Docker', () => {
    const asked = [];
    const first = secret({
      volumePresence: (volume) => {
        asked.push(volume);
        return 'absent';
      },
    });
    expect(asked).toEqual(['preview-volume']);
    expect(readFileSync(file(), 'utf8')).toBe(`${first}\n`);
    const unasked = () => {
      throw new Error('asked');
    };
    expect(secret({ volumePresence: unasked })).toBe(first);
    expect(secret({ volumePresence: unasked, generate: false })).toBe(first);
  });

  it('is never written anew while its volume is there, missing or empty, whatever the action', () => {
    const present = () => 'present';
    for (const generate of [true, false]) {
      expect(() => secret({ volumePresence: present, generate })).toThrow(
        /preview-session-key is missing, while the stack has the Docker volume preview-volume, which holds the data: .* Restore it\. The stack has not been changed\./,
      );
      expect(existsSync(file())).toBe(false);
    }
    writeFileSync(file(), '  \n');
    expect(() => secret({ volumePresence: present })).toThrow(
      /preview-session-key is empty, while/,
    );
    expect(readFileSync(file(), 'utf8')).toBe('  \n');
  });

  it('is not written by an action that starts nothing, nor over an empty file of a stack that is not there', () => {
    const absent = () => 'absent';
    expect(secret({ volumePresence: absent, generate: false })).toBe(UNUSED_SECRET_PLACEHOLDER);
    expect(existsSync(file())).toBe(false);
    writeFileSync(file(), '\n');
    expect(() => secret({ volumePresence: absent })).toThrow(
      'is empty. Remove it, or restore it from a copy (mode 0600).',
    );
  });

  it('stops when Docker cannot say whether the volume is there', () => {
    expect(() =>
      secret({
        volumePresence: () => {
          throw new Error('docker volume inspect failed');
        },
      }),
    ).toThrow('docker volume inspect failed');
    expect(existsSync(file())).toBe(false);
  });

  it('is written anew when asked, over a lost file only', () => {
    const unasked = () => {
      throw new Error('asked');
    };
    const value = secret({ renew: true, volumePresence: unasked });
    expect(() => secret({ renew: true, volumePresence: unasked })).toThrow(
      /is there, and --new-secret session-key replaces a lost file only/,
    );
    expect(secret({ volumePresence: unasked })).toBe(value);
  });

  it('keeps a secret written anew at mode 0600 over an empty file that others may read', () => {
    // A `touch` or a failed redirect under the usual umask.
    writeFileSync(file(), '');
    chmodSync(file(), 0o644);
    const value = secret({ renew: true });
    expect(readFileSync(file(), 'utf8')).toBe(`${value}\n`);
    expect(statSync(file()).mode & 0o777).toBe(0o600);
  });

  it('is read only from a file that its owner alone may read and write', () => {
    const unasked = () => {
      throw new Error('asked');
    };
    writeFileSync(file(), 'restored\n');
    for (const mode of [0o644, 0o640, 0o606]) {
      chmodSync(file(), mode);
      for (const options of [{}, { generate: false }, { renew: true }]) {
        expect(() => secret({ volumePresence: unasked, ...options })).toThrow(
          new RegExp(`preview-session-key has mode 0${mode.toString(8)}: .*chmod 600 `),
        );
      }
    }
    // The script corrects nothing: the file is as the user left it.
    expect(statSync(file()).mode & 0o777).toBe(0o606);
    expect(readFileSync(file(), 'utf8')).toBe('restored\n');
    chmodSync(file(), 0o600);
    expect(secret({ volumePresence: unasked })).toBe('restored');
    chmodSync(file(), 0o400);
    expect(secret({ volumePresence: unasked })).toBe('restored');
  });

  it('hands its write to the caller that asks for it, and writes nothing until that runs', () => {
    const absent = () => 'absent';
    const pending = [];
    const first = secret({ volumePresence: absent, pending });
    expect(existsSync(file())).toBe(false);
    expect(pending).toHaveLength(1);
    pending[0]();
    expect(readFileSync(file(), 'utf8')).toBe(`${first}\n`);
    expect(statSync(file()).mode & 0o777).toBe(0o600);
    // A file that is there, a refusal, and an action that starts nothing leave no write behind.
    const none = [];
    expect(secret({ volumePresence: absent, pending: none })).toBe(first);
    rmSync(file());
    expect(() => secret({ volumePresence: () => 'present', pending: none })).toThrow('is missing');
    expect(secret({ volumePresence: absent, generate: false, pending: none })).toBe(
      UNUSED_SECRET_PLACEHOLDER,
    );
    expect(none).toEqual([]);
    // A secret asked anew is written by the caller too.
    const renewed = secret({ renew: true, pending: none });
    expect(existsSync(file())).toBe(false);
    none[0]();
    expect(readFileSync(file(), 'utf8')).toBe(`${renewed}\n`);
  });

  it('reads the names of --new-secret, and refuses any other', () => {
    expect(newSecretFlags(['--profile', 'demo'])).toEqual([]);
    expect(newSecretFlags([NEW_SECRET_FLAG, 'session-key', '--new-secret=admin-password'])).toEqual(
      ['session-key', 'admin-password'],
    );
    expect(
      newSecretFlags([NEW_SECRET_FLAG, 'session-key', NEW_SECRET_FLAG, 'session-key']),
    ).toEqual(['session-key']);
    expect(() => newSecretFlags([NEW_SECRET_FLAG])).toThrow('needs a name');
    expect(() => newSecretFlags([NEW_SECRET_FLAG, '--confirm'])).toThrow('needs a name');
    // The CA's password is never written anew: its volume keeps the one that opens its keys.
    expect(RENEWABLE_SECRETS).not.toContain('ca-password');
    expect(() => newSecretFlags([NEW_SECRET_FLAG, 'ca-password'])).toThrow(
      'no generated secret of that name is written anew',
    );
  });

  it('names the update of each stack that writes a lost secret anew', () => {
    expect(newSecretCommand('preview', 'session-key')).toBe(
      'pnpm stack:session pnpm stack:preview:update -- --new-secret session-key',
    );
    expect(newSecretCommand('production', 'admin-password')).toBe(
      'pnpm stack:prod:update -- --new-secret admin-password',
    );
    expect(newSecretCommand('demo', 'postgres-password')).toBe(
      'pnpm stack:demo:update -- --new-secret postgres-password',
    );
  });
});
