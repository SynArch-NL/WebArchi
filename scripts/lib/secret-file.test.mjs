import { describe, expect, it } from 'vitest';

import { refuseOpenSecretFile, refuseRepeatedKey } from './secret-file.mjs';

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
