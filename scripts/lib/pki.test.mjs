import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  SMOKE_CA_PROVISIONER_PASSWORD,
  caPasswordFile,
  caProvisionerPassword,
  compareFingerprints,
  exportRoot,
  fingerprintPinFile,
  forgetCa,
  normalizeFingerprint,
  pinFingerprint,
  pkiDir,
  readPinnedFingerprint,
  rootFingerprint,
} from './pki.mjs';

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
    expect(result.message).toContain('remove .cache/preview-ca-fingerprint');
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
    expect(caProvisionerPassword({ cacheDir, stackName: 'test' })).toBe(
      SMOKE_CA_PROVISIONER_PASSWORD,
    );
    expect(existsSync(caPasswordFile(cacheDir))).toBe(false);
  });

  it('is generated once for the preview and then kept', () => {
    const first = caProvisionerPassword({ cacheDir, stackName: 'preview' });
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(caProvisionerPassword({ cacheDir, stackName: 'preview' })).toBe(first);
    if (process.platform !== 'win32') {
      expect(statSync(caPasswordFile(cacheDir)).mode & 0o777).toBe(0o600);
    }
  });

  it('refuses an empty password file, which Compose would turn into no secret', () => {
    writeFileSync(caPasswordFile(cacheDir), '\n');
    expect(() => caProvisionerPassword({ cacheDir, stackName: 'preview' })).toThrow('is empty');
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
    const password = caProvisionerPassword({ cacheDir, stackName: 'preview' });
    pinFingerprint(cacheDir, ROOT_FINGERPRINT);
    exportRoot({ cacheDir, stackName: 'preview', pem: ROOT_PEM, fingerprint: ROOT_FINGERPRINT });

    forgetCa({ cacheDir, stackName: 'preview' });

    expect(existsSync(pkiDir(cacheDir, 'preview'))).toBe(false);
    expect(readPinnedFingerprint(cacheDir)).toBeNull();
    expect(caProvisionerPassword({ cacheDir, stackName: 'preview' })).toBe(password);
  });

  it('leaves the preview pin alone when the smoke stack forgets its CA', () => {
    pinFingerprint(cacheDir, ROOT_FINGERPRINT);
    exportRoot({ cacheDir, stackName: 'test', pem: ROOT_PEM, fingerprint: ROOT_FINGERPRINT });

    forgetCa({ cacheDir, stackName: 'test' });

    expect(existsSync(pkiDir(cacheDir, 'test'))).toBe(false);
    expect(readPinnedFingerprint(cacheDir)).toBe(ROOT_FINGERPRINT);
  });

  it('refuses an unknown stack', () => {
    expect(() => pkiDir(cacheDir, 'production')).toThrow('Unknown stack');
  });
});
