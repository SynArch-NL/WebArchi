import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { STACKS } from './healthydata.mjs';
import { UNUSED_SECRET_PLACEHOLDER } from './secret-file.mjs';

import {
  CA_ROOT_IN_VOLUME,
  CA_ROOT_PATH,
  CA_VOLUME_READER_IMAGE,
  SMOKE_CA_PROVISIONER_PASSWORD,
  caDataVolume,
  caPasswordFile,
  caProvisionerPassword,
  clientCertificateFiles,
  compareFingerprints,
  exportClientCertificate,
  exportRoot,
  fingerprintPinFile,
  forgetCa,
  keptPinProblem,
  lostPinProblem,
  normalizeFingerprint,
  pinFingerprint,
  pkiDir,
  readPinnedFingerprint,
  readRootFromVolume,
  rootFingerprint,
} from './pki.mjs';

/** No stack of these tests has a volume, so that none of them asks Docker. */
const absent = () => 'absent';
const present = () => 'present';

// A test root and a leaf it issued, made once with openssl (EC P-256, valid until 2126); only the
// certificates are kept. ROOT_FINGERPRINT is `openssl x509 -in root.crt -outform der | sha256sum`.
const ROOT_PEM = `-----BEGIN CERTIFICATE-----
MIIB1jCCAX2gAwIBAgIUdCnT/B4mMVdV1/rHoC32iZiaoG0wCgYIKoZIzj0EAwIw
ODEWMBQGA1UECgwNV2ViQXJjaGkgdGVzdDEeMBwGA1UEAwwVV2ViQXJjaGkgdGVz
dCByb290IENBMCAXDTI2MTAxOTA4MzIzMFoYDzIxMjYwOTI1MDgzMjMwWjA4MRYw
FAYDVQQKDA1XZWJBcmNoaSB0ZXN0MR4wHAYDVQQDDBVXZWJBcmNoaSB0ZXN0IHJv
b3QgQ0EwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAARHfAQpOfghIvQRNzEsdFUT
dP1XrGURNyz7S+O03o9UJsMQnn0BDYUYmP9RtELJHp4bz9vZC3xopKeKVJdVbRJ0
o2MwYTAdBgNVHQ4EFgQUP3MSO7+LBGBWkzDRL0r2FnmjlQ0wHwYDVR0jBBgwFoAU
P3MSO7+LBGBWkzDRL0r2FnmjlQ0wDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8BAf8E
BAMCAQYwCgYIKoZIzj0EAwIDRwAwRAIgDo1FDMTiBDoDobcpFgmEbmASXZfbloMi
7zDN43Mh+64CIADwkVEaA5e0LVdGff4YMRTbAfqDzxHAlJ4VTZBz8ZhF
-----END CERTIFICATE-----
`;
const ROOT_FINGERPRINT = '4c8d10db758f8a99a1ca4ccfc8967fff3c1009c3cb7eee51205f2d2f57548271';
const LEAF_PEM = `-----BEGIN CERTIFICATE-----
MIIBXTCCAQQCFDuZjOsJBMLmiyFKhSfysQyG/vTeMAoGCCqGSM49BAMCMDgxFjAU
BgNVBAoMDVdlYkFyY2hpIHRlc3QxHjAcBgNVBAMMFVdlYkFyY2hpIHRlc3Qgcm9v
dCBDQTAgFw0yNjEwMTkwODMyMzBaGA8yMTI2MDkyNTA4MzIzMFowKTEnMCUGA1UE
AwweaGVhbHRoeWRhdGEud2ViYXJjaGktdGVzdC50ZXN0MFkwEwYHKoZIzj0CAQYI
KoZIzj0DAQcDQgAE5iy0YmvUfXRAh/bhgL9+sA+HnVTOp/V3nMPHC/0WVB+p+1DO
dbIpcs0IJoobiIZpVGlWanfM46s+jQF1TqJHtDAKBggqhkjOPQQDAgNHADBEAiAy
naalLMB43xqGNxpjhQzAjxvDN/fB2P/SiP8ZaHJkeQIgWD92ZtkrNv0ws7Db55DK
2YR9sGy/25ZhMoAUNaP7cGo=
-----END CERTIFICATE-----
`;
const OTHER_FINGERPRINT = 'ab'.repeat(32);

let cacheDir;

beforeEach(() => {
  cacheDir = mkdtempSync(join(tmpdir(), 'webarchi-pki-'));
});

afterEach(() => {
  rmSync(cacheDir, { recursive: true, force: true });
});

describe('rootFingerprint', () => {
  it('is the SHA-256 of the DER form, as step and openssl print it', () => {
    expect(rootFingerprint(ROOT_PEM)).toBe(ROOT_FINGERPRINT);
  });

  it('accepts Windows line endings and surrounding text', () => {
    expect(rootFingerprint(`subject=...\r\n${ROOT_PEM.replaceAll('\n', '\r\n')}`)).toBe(
      ROOT_FINGERPRINT,
    );
  });

  it('refuses no certificate, two certificates, and a certificate that is not a root', () => {
    expect(() => rootFingerprint('')).toThrow('found 0');
    expect(() => rootFingerprint(`${ROOT_PEM}${LEAF_PEM}`)).toThrow('found 2');
    expect(() => rootFingerprint(LEAF_PEM)).toThrow('Not a self-signed root');
  });
});

describe('normalizeFingerprint', () => {
  it('lowercases and drops colons and whitespace', () => {
    const colons = ROOT_FINGERPRINT.toUpperCase().match(/../g).join(':');
    expect(normalizeFingerprint(` ${colons}\n`)).toBe(ROOT_FINGERPRINT);
  });

  it('refuses what is not a SHA-256 fingerprint', () => {
    expect(() => normalizeFingerprint('abc')).toThrow('not a SHA-256 fingerprint');
    expect(() => normalizeFingerprint('g'.repeat(64))).toThrow('not a SHA-256 fingerprint');
  });
});

describe('compareFingerprints', () => {
  it('pins the first fingerprint', () => {
    expect(
      compareFingerprints({ stack: 'preview', pinned: null, actual: ROOT_FINGERPRINT }),
    ).toMatchObject({ ok: true, pin: true });
  });

  it('accepts the pinned fingerprint', () => {
    expect(
      compareFingerprints({ stack: 'preview', pinned: ROOT_FINGERPRINT, actual: ROOT_FINGERPRINT }),
    ).toMatchObject({ ok: true, pin: false });
  });

  it('refuses another root and names both fingerprints and the way back', () => {
    const result = compareFingerprints({
      stack: 'preview',
      pinned: OTHER_FINGERPRINT,
      actual: ROOT_FINGERPRINT,
    });
    expect(result).toMatchObject({ ok: false, pin: false });
    expect(result.message).toContain(ROOT_FINGERPRINT);
    expect(result.message).toContain(OTHER_FINGERPRINT);
    expect(result.message).toContain('write that fingerprint into .cache/preview-ca-fingerprint');
  });

  it('refuses to pin anew over a CA whose volume was there before the start (#321)', () => {
    const result = compareFingerprints({
      stack: 'production',
      pinned: null,
      actual: ROOT_FINGERPRINT,
      established: true,
    });
    expect(result).toMatchObject({ ok: false, pin: false });
    expect(result.message).toContain('.cache/production-ca-fingerprint is missing');
    expect(result.message).toContain(ROOT_FINGERPRINT);
    expect(result.message).toContain('Restore the file from a copy');
    expect(result.message).not.toMatch(/reset|destroy/);
    // A first start, whose CA's volume this start made, pins.
    expect(
      compareFingerprints({
        stack: 'production',
        pinned: null,
        actual: ROOT_FINGERPRINT,
        established: false,
      }),
    ).toMatchObject({ ok: true, pin: true });
  });
});

describe('the pinned fingerprint', () => {
  it('is null until pinned, then read back normalised', () => {
    expect(readPinnedFingerprint(cacheDir)).toBeNull();
    pinFingerprint(cacheDir, ROOT_FINGERPRINT.toUpperCase());
    expect(readFileSync(fingerprintPinFile(cacheDir), 'utf8')).toBe(`${ROOT_FINGERPRINT}\n`);
    expect(readPinnedFingerprint(cacheDir)).toBe(ROOT_FINGERPRINT);
  });

  it('refuses a damaged pin rather than trusting any CA', () => {
    writeFileSync(fingerprintPinFile(cacheDir), 'not a fingerprint\n');
    expect(() => readPinnedFingerprint(cacheDir)).toThrow('not a SHA-256 fingerprint');
  });
});

describe('caProvisionerPassword', () => {
  it('is the fixed value for the smoke stack and writes nothing', () => {
    expect(caProvisionerPassword({ volumePresence: absent, cacheDir, stackName: 'test' })).toBe(
      SMOKE_CA_PROVISIONER_PASSWORD,
    );
    expect(existsSync(caPasswordFile(cacheDir))).toBe(false);
  });

  it('is generated once for the preview and then kept', () => {
    const first = caProvisionerPassword({ volumePresence: absent, cacheDir, stackName: 'preview' });
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(caProvisionerPassword({ volumePresence: absent, cacheDir, stackName: 'preview' })).toBe(
      first,
    );
    if (process.platform !== 'win32') {
      expect(statSync(caPasswordFile(cacheDir)).mode & 0o777).toBe(0o600);
    }
  });

  it('refuses an empty password file, which Compose would turn into no secret', () => {
    writeFileSync(caPasswordFile(cacheDir), '\n');
    expect(() =>
      caProvisionerPassword({ volumePresence: absent, cacheDir, stackName: 'preview' }),
    ).toThrow('is empty');
  });
});

describe("a provisioner password lost while the CA's volume is there (#321)", () => {
  it.each(['preview', 'production', 'demo'])(
    'is never generated anew for %s, by an action that starts the stack or by another',
    (stackName) => {
      const asked = [];
      const volumePresence = (volume) => {
        asked.push(volume);
        return 'present';
      };
      for (const generate of [true, false]) {
        expect(() =>
          caProvisionerPassword({ cacheDir, stackName, generate, volumePresence }),
        ).toThrow(
          new RegExp(
            `${stackName}-ca-password is missing, while .* webarchi-${stackName}_ca_data.*` +
              'Restore it from a copy \\(mode 0600\\), or take it again from the CA.s volume',
          ),
        );
      }
      // The CA's own volume decides, and nothing was written.
      expect(asked).toEqual(Array(2).fill(caDataVolume(stackName)));
      expect(existsSync(caPasswordFile(cacheDir, stackName))).toBe(false);
    },
  );

  it('is generated at a first start, without a volume, and by no action that starts nothing', () => {
    expect(
      caProvisionerPassword({
        cacheDir,
        stackName: 'preview',
        generate: false,
        volumePresence: absent,
      }),
    ).toBe(UNUSED_SECRET_PLACEHOLDER);
    expect(existsSync(caPasswordFile(cacheDir))).toBe(false);
    const first = caProvisionerPassword({ cacheDir, stackName: 'preview', volumePresence: absent });
    // The file is there: the volume is not asked for any more.
    const unasked = () => {
      throw new Error('asked');
    };
    expect(caProvisionerPassword({ cacheDir, stackName: 'preview', volumePresence: unasked })).toBe(
      first,
    );
  });

  it('stops when Docker cannot say whether the volume is there', () => {
    const failing = () => {
      throw new Error('docker volume inspect failed');
    };
    expect(() =>
      caProvisionerPassword({ cacheDir, stackName: 'preview', volumePresence: failing }),
    ).toThrow('docker volume inspect failed');
    expect(existsSync(caPasswordFile(cacheDir))).toBe(false);
  });

  it('names no reset or removal of data as the way out', () => {
    let message = '';
    try {
      caProvisionerPassword({ cacheDir, stackName: 'production', volumePresence: present });
    } catch (error) {
      message = error.message;
    }
    expect(message).toContain('infra/docker/README.md');
    expect(message).not.toMatch(/reset|destroy|volume rm|--new-secret/);
  });

  it("names each stack's CA volume as its compose file does", () => {
    for (const [stackName, file] of Object.entries({
      preview: 'docker-compose.preview.yml',
      production: 'docker-compose.production.yml',
      demo: 'docker-compose.demo.yml',
    })) {
      const compose = parse(
        readFileSync(new URL(`../../infra/docker/${file}`, import.meta.url), 'utf8'),
      );
      expect(compose.volumes).toHaveProperty('ca_data', null);
      expect(compose.services.ca.volumes).toContain('ca_data:/home/step');
      expect(caDataVolume(stackName)).toBe(`${STACKS[stackName].project}_ca_data`);
    }
  });
});

describe("a pin lost while the CA's volume is there, for an action that removes before it starts (#321)", () => {
  let cacheDir;
  beforeEach(() => {
    cacheDir = mkdtempSync(join(tmpdir(), 'webarchi-pki-'));
  });
  afterEach(() => {
    rmSync(cacheDir, { recursive: true, force: true });
  });

  it('is a problem that names the file, and no problem for a first start or a pin that is there', () => {
    const asked = [];
    const answer = (said) => (volume) => {
      asked.push(volume);
      return said;
    };
    // Lost: no pin, and the CA's volume is there.
    expect(
      lostPinProblem({ cacheDir, stackName: 'demo', volumePresence: answer('present') }),
    ).toMatch(
      /demo-ca-fingerprint is missing, while the stack has the Docker volume webarchi-demo_ca_data.*Restore the file from a copy.*The stack has not been changed\./,
    );
    // A first start: no pin, no volume.
    expect(
      lostPinProblem({ cacheDir, stackName: 'demo', volumePresence: answer('absent') }),
    ).toBeNull();
    expect(asked).toEqual(Array(2).fill(caDataVolume('demo')));
    // Pinned: Docker is not asked.
    pinFingerprint(cacheDir, ROOT_FINGERPRINT, 'demo');
    expect(
      lostPinProblem({
        cacheDir,
        stackName: 'demo',
        volumePresence: () => {
          throw new Error('asked');
        },
      }),
    ).toBeNull();
    // Nothing is written by the question.
    expect(readPinnedFingerprint(cacheDir, 'demo')).toBe(ROOT_FINGERPRINT);
  });

  it('stops when Docker cannot say whether the volume is there', () => {
    expect(() =>
      lostPinProblem({
        cacheDir,
        stackName: 'production',
        volumePresence: () => {
          throw new Error('docker volume inspect failed');
        },
      }),
    ).toThrow('docker volume inspect failed');
  });
});

describe("a pin of another root than the kept CA's, before the demo's reset removes anything (#374)", () => {
  const volume = caDataVolume('demo');
  /**
   * The questions to Docker, each answered by the given stand-in and noted.
   * @param {{ runs?: boolean, served?: string | Error, there?: 'present' | 'absent',
   *   inVolume?: string | Error }} [answers]
   */
  const docker = ({ runs = false, served = '', there = 'present', inVolume = '' } = {}) => {
    /** @type {string[]} */
    const asked = [];
    return {
      asked,
      options: {
        stackName: 'demo',
        caRuns: () => {
          asked.push('ps');
          return runs;
        },
        readServed: () => {
          asked.push('exec');
          if (served instanceof Error) {
            throw served;
          }
          return served;
        },
        volumePresence: (/** @type {string} */ name) => {
          asked.push(`inspect ${name}`);
          return there;
        },
        readVolume: (/** @type {string} */ stackName) => {
          asked.push(`run ${stackName}`);
          if (inVolume instanceof Error) {
            throw inVolume;
          }
          return inVolume;
        },
      },
    };
  };

  it('asks nothing without a pin: a lost one is lostPinProblem’s, a first start pins', () => {
    const { asked, options } = docker();
    expect(keptPinProblem({ ...options, pinned: null })).toBeNull();
    expect(asked).toEqual([]);
  });

  it('compares the pin with the root of a running CA, and does not read its volume', () => {
    const same = docker({ runs: true, served: ROOT_PEM });
    expect(keptPinProblem({ ...same.options, pinned: ROOT_FINGERPRINT })).toBeNull();
    expect(same.asked).toEqual(['ps', 'exec']);
    const other = docker({ runs: true, served: ROOT_PEM });
    expect(keptPinProblem({ ...other.options, pinned: OTHER_FINGERPRINT })).toBe(
      `demo: the CA's root has the fingerprint ${ROOT_FINGERPRINT}, but ` +
        `.cache/demo-ca-fingerprint pins ${OTHER_FINGERPRINT} (read from the running CA), so the ` +
        'start after this reset would stop. Restore the file from a copy; or, only when the CA ' +
        'was replaced deliberately, write that fingerprint into the file. The stack has not been ' +
        'changed.',
    );
  });

  it('reads the root from the volume of a CA that does not run, and compares the pin with it', () => {
    const same = docker({ inVolume: ROOT_PEM });
    expect(keptPinProblem({ ...same.options, pinned: ROOT_FINGERPRINT })).toBeNull();
    expect(same.asked).toEqual(['ps', `inspect ${volume}`, 'run demo']);
    const other = docker({ inVolume: ROOT_PEM });
    expect(keptPinProblem({ ...other.options, pinned: OTHER_FINGERPRINT })).toContain(
      `the CA's root has the fingerprint ${ROOT_FINGERPRINT}, but .cache/demo-ca-fingerprint ` +
        `pins ${OTHER_FINGERPRINT} (read from its volume ${volume}, as the CA does not run)`,
    );
  });

  it('refuses a pin over a stack without the CA’s volume, without running a container that would create it', () => {
    const { asked, options } = docker({ there: 'absent' });
    const problem = keptPinProblem({ ...options, pinned: OTHER_FINGERPRINT });
    expect(problem).toMatch(
      new RegExp(
        `^demo: \\.cache/demo-ca-fingerprint pins ${OTHER_FINGERPRINT}, but the stack has no ` +
          `Docker volume ${volume} for its CA, .*The stack has not been changed\\.$`,
      ),
    );
    expect(asked).toEqual(['ps', `inspect ${volume}`]);
  });

  it('refuses a root that cannot be read, from the running CA or from the volume, naming the pin', () => {
    for (const { stand, source } of [
      {
        stand: docker({ inVolume: new Error('cat: no such file') }),
        source: `its volume ${volume}`,
      },
      { stand: docker({ inVolume: LEAF_PEM }), source: `its volume ${volume}` },
      { stand: docker({ runs: true, served: new Error('exec failed') }), source: 'the running CA' },
    ]) {
      const problem = keptPinProblem({ ...stand.options, pinned: OTHER_FINGERPRINT });
      expect(problem).toContain(`demo: the CA's root could not be read (read from ${source}`);
      expect(problem).toContain(`.cache/demo-ca-fingerprint, which pins ${OTHER_FINGERPRINT}`);
      expect(problem).toMatch(/The stack has not been changed\.$/);
    }
  });

  it('stops when Docker cannot say whether the volume is there', () => {
    const { options } = docker();
    expect(() =>
      keptPinProblem({
        ...options,
        pinned: OTHER_FINGERPRINT,
        volumePresence: () => {
          throw new Error('docker volume inspect failed');
        },
      }),
    ).toThrow('docker volume inspect failed');
  });

  it('reads the root by a container without network that mounts the volume read-only', () => {
    /** @type {{ command: string, args: string[] }[]} */
    const spawned = [];
    /** @param {{ status: number | null, stdout: string, stderr: string, error?: Error }} answer */
    const spawn = (answer) =>
      /** @type {any} */ (
        (/** @type {string} */ command, /** @type {string[]} */ args) => {
          spawned.push({ command, args });
          return answer;
        }
      );
    expect(readRootFromVolume('demo', spawn({ status: 0, stdout: ROOT_PEM, stderr: '' }))).toBe(
      ROOT_PEM,
    );
    expect(spawned[0]).toEqual({
      command: 'docker',
      args: [
        'run',
        '--rm',
        '--network',
        'none',
        '--user',
        'root',
        '--volume',
        `${volume}:/ca:ro`,
        '--entrypoint',
        'cat',
        CA_VOLUME_READER_IMAGE,
        `/ca/${CA_ROOT_IN_VOLUME}`,
      ],
    });
    expect(() =>
      readRootFromVolume('demo', spawn({ status: 1, stdout: '', stderr: 'cat: no such file\n' })),
    ).toThrow(
      `reading certs/root_ca.crt from the volume ${volume} failed (exit code 1): cat: no such file`,
    );
    expect(() =>
      readRootFromVolume(
        'demo',
        spawn({ status: null, stdout: '', stderr: '', error: new Error('spawn docker ENOENT') }),
      ),
    ).toThrow('(spawn docker ENOENT)');
  });

  it("reads with the image and the path of each compose file's ca-fingerprint, which reads the same volume", () => {
    for (const file of [
      'docker-compose.preview.yml',
      'docker-compose.production.yml',
      'docker-compose.demo.yml',
      'docker-compose.test.yml',
    ]) {
      const compose = parse(
        readFileSync(new URL(`../../infra/docker/${file}`, import.meta.url), 'utf8'),
      );
      const reader = compose.services['ca-fingerprint'];
      expect(reader.image, file).toBe(CA_VOLUME_READER_IMAGE);
      expect(reader.volumes, file).toContain('ca_data:/ca:ro');
      expect(reader.command.join(' '), file).toContain(`/ca/${CA_ROOT_IN_VOLUME}`);
    }
    expect(CA_ROOT_PATH).toBe(`/home/step/${CA_ROOT_IN_VOLUME}`);
  });
});

describe('exportRoot and forgetCa', () => {
  it('writes the root and its fingerprint per stack', () => {
    const rootFile = exportRoot({
      cacheDir,
      stackName: 'test',
      pem: ROOT_PEM.trimEnd(),
      fingerprint: ROOT_FINGERPRINT,
    });
    expect(rootFile).toBe(join(cacheDir, 'pki', 'smoke', 'root_ca.crt'));
    expect(readFileSync(rootFile, 'utf8')).toBe(ROOT_PEM);
    expect(rootFingerprint(readFileSync(rootFile, 'utf8'))).toBe(ROOT_FINGERPRINT);
    expect(readFileSync(join(pkiDir(cacheDir, 'test'), 'root_ca.fingerprint'), 'utf8')).toBe(
      `${ROOT_FINGERPRINT}\n`,
    );
  });

  it('forgets the export and the preview pin, but keeps the password', () => {
    const password = caProvisionerPassword({
      volumePresence: absent,
      cacheDir,
      stackName: 'preview',
    });
    pinFingerprint(cacheDir, ROOT_FINGERPRINT);
    exportRoot({ cacheDir, stackName: 'preview', pem: ROOT_PEM, fingerprint: ROOT_FINGERPRINT });

    forgetCa({ cacheDir, stackName: 'preview' });

    expect(existsSync(pkiDir(cacheDir, 'preview'))).toBe(false);
    expect(readPinnedFingerprint(cacheDir)).toBeNull();
    expect(caProvisionerPassword({ volumePresence: absent, cacheDir, stackName: 'preview' })).toBe(
      password,
    );
  });

  it('leaves the preview pin alone when the smoke stack forgets its CA', () => {
    pinFingerprint(cacheDir, ROOT_FINGERPRINT);
    exportRoot({ cacheDir, stackName: 'test', pem: ROOT_PEM, fingerprint: ROOT_FINGERPRINT });

    forgetCa({ cacheDir, stackName: 'test' });

    expect(existsSync(pkiDir(cacheDir, 'test'))).toBe(false);
    expect(readPinnedFingerprint(cacheDir)).toBe(ROOT_FINGERPRINT);
  });

  it('refuses an unknown stack', () => {
    expect(() => pkiDir(cacheDir, 'staging')).toThrow('Unknown stack');
  });

  it("never forgets the production stack's CA (issue #137)", () => {
    pinFingerprint(cacheDir, ROOT_FINGERPRINT, 'production');
    exportRoot({ cacheDir, stackName: 'production', pem: ROOT_PEM, fingerprint: ROOT_FINGERPRINT });

    expect(() => forgetCa({ cacheDir, stackName: 'production' })).toThrow('never forgotten');

    expect(existsSync(join(pkiDir(cacheDir, 'production'), 'root_ca.crt'))).toBe(true);
    expect(readPinnedFingerprint(cacheDir, 'production')).toBe(ROOT_FINGERPRINT);
  });

  it("never forgets the demo's CA either, which its reset keeps (issue #286)", () => {
    pinFingerprint(cacheDir, ROOT_FINGERPRINT, 'demo');
    exportRoot({ cacheDir, stackName: 'demo', pem: ROOT_PEM, fingerprint: ROOT_FINGERPRINT });

    expect(() => forgetCa({ cacheDir, stackName: 'demo' })).toThrow(
      'The CA of the demo stack is never forgotten',
    );

    expect(existsSync(join(pkiDir(cacheDir, 'demo'), 'root_ca.crt'))).toBe(true);
    expect(readPinnedFingerprint(cacheDir, 'demo')).toBe(ROOT_FINGERPRINT);
  });
});

describe('the demo stack (issue #286)', () => {
  it("keeps its CA's files beside production's, under the prefix demo-", () => {
    const production = caProvisionerPassword({
      volumePresence: absent,
      cacheDir,
      stackName: 'production',
    });
    const demo = caProvisionerPassword({ volumePresence: absent, cacheDir, stackName: 'demo' });
    expect(demo).toMatch(/^[0-9a-f]{64}$/);
    expect(demo).not.toBe(production);
    expect(caPasswordFile(cacheDir, 'demo')).toBe(join(cacheDir, 'demo-ca-password'));
    expect(fingerprintPinFile(cacheDir, 'demo')).toBe(join(cacheDir, 'demo-ca-fingerprint'));
    pinFingerprint(cacheDir, ROOT_FINGERPRINT, 'demo');
    expect(readPinnedFingerprint(cacheDir, 'production')).toBeNull();
  });

  it('exports its root to .cache/pki/demo, for the reverse proxy on its host', () => {
    expect(
      exportRoot({ cacheDir, stackName: 'demo', pem: ROOT_PEM, fingerprint: ROOT_FINGERPRINT }),
    ).toBe(join(cacheDir, 'pki', 'demo', 'root_ca.crt'));
  });
});

describe('the production stack (issue #137)', () => {
  it('generates its own provisioner password and pins its own fingerprint, beside the preview', () => {
    const preview = caProvisionerPassword({
      volumePresence: absent,
      cacheDir,
      stackName: 'preview',
    });
    const production = caProvisionerPassword({
      volumePresence: absent,
      cacheDir,
      stackName: 'production',
    });
    expect(production).toMatch(/^[0-9a-f]{64}$/);
    expect(production).not.toBe(preview);
    expect(production).not.toBe(SMOKE_CA_PROVISIONER_PASSWORD);
    expect(caPasswordFile(cacheDir, 'production')).toBe(join(cacheDir, 'production-ca-password'));
    if (process.platform !== 'win32') {
      expect(statSync(caPasswordFile(cacheDir, 'production')).mode & 0o777).toBe(0o600);
    }
    pinFingerprint(cacheDir, ROOT_FINGERPRINT, 'production');
    expect(fingerprintPinFile(cacheDir, 'production')).toBe(
      join(cacheDir, 'production-ca-fingerprint'),
    );
    expect(readPinnedFingerprint(cacheDir, 'production')).toBe(ROOT_FINGERPRINT);
    expect(readPinnedFingerprint(cacheDir)).toBeNull();
  });

  it('exports its root to .cache/pki/production, for the reverse proxy on its host', () => {
    expect(
      exportRoot({
        cacheDir,
        stackName: 'production',
        pem: ROOT_PEM,
        fingerprint: ROOT_FINGERPRINT,
      }),
    ).toBe(join(cacheDir, 'pki', 'production', 'root_ca.crt'));
  });

  it("names the production stack's pin in a refusal", () => {
    const result = compareFingerprints({
      stack: 'production',
      pinned: ROOT_FINGERPRINT,
      actual: 'a'.repeat(64),
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain(
      'write that fingerprint into .cache/production-ca-fingerprint',
    );
    expect(result.message).not.toMatch(/remove/);
  });

  it('refuses a stack that keeps no generated password', () => {
    expect(() =>
      caProvisionerPassword({ volumePresence: absent, cacheDir, stackName: 'staging' }),
    ).toThrow('keeps no generated ca-password');
  });
});

describe('exportClientCertificate (plan W5)', () => {
  /** A self-signed certificate and its key, made with openssl as the CI runner and machines have it. */
  function makeCertificate(name, subject) {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:P-256',
        '-nodes',
        '-keyout',
        `${name}.key`,
        '-out',
        `${name}.crt`,
        '-days',
        '1',
        '-subj',
        `/CN=${subject}`,
      ],
      { cwd: cacheDir, stdio: 'ignore' },
    );
    return {
      certificatePem: readFileSync(join(cacheDir, `${name}.crt`), 'utf8'),
      keyPem: readFileSync(join(cacheDir, `${name}.key`), 'utf8'),
    };
  }

  it("writes the scripts' certificate and its key per stack, the key for its owner only", () => {
    const { certificatePem, keyPem } = makeCertificate('scripts', 'webarchi-smoke');

    const files = exportClientCertificate({ cacheDir, stackName: 'test', certificatePem, keyPem });

    expect(files).toMatchObject(clientCertificateFiles(cacheDir, 'test'));
    expect(files.certFile).toBe(join(cacheDir, 'pki', 'smoke', 'webarchi-smoke.crt'));
    expect(files.caFile).toBe(join(cacheDir, 'pki', 'smoke', 'root_ca.crt'));
    expect(readFileSync(files.certFile, 'utf8')).toBe(certificatePem);
    expect(readFileSync(files.keyFile, 'utf8')).toBe(keyPem);
    expect(statSync(files.keyFile).mode & 0o777).toBe(0o600);
    expect(Date.parse(files.validTo)).toBeGreaterThan(Date.now());

    forgetCa({ cacheDir, stackName: 'test' });
    expect(existsSync(files.certFile)).toBe(false);
    expect(existsSync(files.keyFile)).toBe(false);
  });

  it('refuses a certificate of another subject, and a key that is not its own, never showing it', () => {
    const scripts = makeCertificate('scripts', 'webarchi-smoke');
    const other = makeCertificate('other', 'webarchi-app-api');

    expect(() => exportClientCertificate({ cacheDir, stackName: 'test', ...other })).toThrow(
      'has the subject CN=webarchi-app-api',
    );
    let message = '';
    try {
      exportClientCertificate({
        cacheDir,
        stackName: 'test',
        certificatePem: scripts.certificatePem,
        keyPem: other.keyPem,
      });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toMatch(/does not belong to it/);
    expect(message).not.toContain('PRIVATE KEY');
    expect(() =>
      exportClientCertificate({
        cacheDir,
        stackName: 'test',
        certificatePem: scripts.certificatePem,
        keyPem: 'no key',
      }),
    ).toThrow('is no private key');
    expect(existsSync(clientCertificateFiles(cacheDir, 'test').keyFile)).toBe(false);
  });
});
