import { X509Certificate } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { clientCertificateFiles } from './pki.mjs';
import {
  CHECK_INTERVAL_MS,
  RENEWAL_POINT,
  ScriptsCertificate,
  copyState,
  exportScriptsCertificate,
  refreshScriptsCertificate,
} from './scripts-certificate.mjs';

let dir;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-scripts-certificate-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A certificate of one day for `subject` and its key, made with openssl, as a sidecar holds them. */
function makeCertificate(name, subject = 'webarchi-smoke') {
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
    { cwd: dir, stdio: 'ignore' },
  );
  const cert = readFileSync(join(dir, `${name}.crt`), 'utf8');
  const certificate = new X509Certificate(cert);
  return {
    files: {
      '/certs/tls.crt': cert,
      '/certs/tls.key': readFileSync(join(dir, `${name}.key`), 'utf8'),
    },
    validFrom: Date.parse(certificate.validFrom),
    validTo: Date.parse(certificate.validTo),
  };
}

/** A sidecar that holds the given files and counts what is read from it. */
function sidecar(files) {
  const reads = [];
  return {
    reads,
    read: (stackName, path) => {
      reads.push([stackName, path]);
      const content = files[path];
      if (content === undefined) {
        throw new Error(`no ${path}`);
      }
      return content;
    },
  };
}

describe('the copy of the scripts certificate (plan W5d)', () => {
  it('is copied out of the sidecar, the certificate first, and checked', () => {
    const issued = makeCertificate('issued');
    const { read, reads } = sidecar(issued.files);
    const cacheDir = join(dir, 'cache');

    const files = exportScriptsCertificate({ cacheDir, stackName: 'test', read });

    expect(reads).toEqual([
      ['test', '/certs/tls.crt'],
      ['test', '/certs/tls.key'],
    ]);
    expect(files.certFile).toBe(clientCertificateFiles(cacheDir, 'test').certFile);
    expect(readFileSync(files.certFile, 'utf8')).toBe(issued.files['/certs/tls.crt']);
    const other = makeCertificate('other', 'webarchi-app-api');
    expect(() =>
      exportScriptsCertificate({ cacheDir, stackName: 'test', read: sidecar(other.files).read }),
    ).toThrow('has the subject CN=webarchi-app-api');
  });

  it('is current until the point where the sidecar renews it, then due, then expired', () => {
    const issued = makeCertificate('issued');
    const cacheDir = join(dir, 'cache');
    expect(copyState({ cacheDir, stackName: 'test' })).toEqual({ state: 'missing' });
    exportScriptsCertificate({ cacheDir, stackName: 'test', read: sidecar(issued.files).read });
    const renewalAt = issued.validFrom + (issued.validTo - issued.validFrom) * RENEWAL_POINT;

    const at = (now) => copyState({ cacheDir, stackName: 'test', now }).state;
    expect(at(issued.validFrom)).toBe('current');
    expect(at(renewalAt - 1)).toBe('current');
    expect(at(renewalAt)).toBe('renewal-due');
    expect(at(issued.validTo - 1)).toBe('renewal-due');
    expect(at(issued.validTo)).toBe('expired');
    expect(copyState({ cacheDir, stackName: 'test', now: renewalAt })).toMatchObject({
      validTo: new Date(issued.validTo).toISOString(),
      renewalAt: new Date(renewalAt).toISOString(),
    });
  });

  it('is taken again when missing or due, and left alone while current', () => {
    const issued = makeCertificate('issued');
    const renewed = makeCertificate('renewed');
    const cacheDir = join(dir, 'cache');
    const first = sidecar(issued.files);

    expect(refreshScriptsCertificate({ cacheDir, stackName: 'test', read: first.read })).toEqual({
      refreshed: true,
      state: 'current',
      validTo: new Date(issued.validTo).toISOString(),
    });
    expect(
      refreshScriptsCertificate({ cacheDir, stackName: 'test', read: first.read }),
    ).toMatchObject({ refreshed: false, state: 'current' });
    expect(first.reads).toHaveLength(2);

    const due = issued.validFrom + (issued.validTo - issued.validFrom) * 0.9;
    const second = sidecar(renewed.files);
    expect(
      refreshScriptsCertificate({ cacheDir, stackName: 'test', now: due, read: second.read }),
    ).toMatchObject({ refreshed: true });
    const { certFile } = clientCertificateFiles(cacheDir, 'test');
    expect(readFileSync(certFile, 'utf8')).toBe(renewed.files['/certs/tls.crt']);
  });

  it('keeps the copy and says why when the sidecar cannot be read', () => {
    const issued = makeCertificate('issued');
    const cacheDir = join(dir, 'cache');
    const down = () => {
      throw new Error('the stack runs no smoke-cert\nmore');
    };
    expect(refreshScriptsCertificate({ cacheDir, stackName: 'test', read: down })).toEqual({
      refreshed: false,
      state: 'missing',
      problem:
        "the copy of webarchi-smoke's certificate is missing and could not be taken again from " +
        'smoke-cert: the stack runs no smoke-cert',
    });
    exportScriptsCertificate({ cacheDir, stackName: 'test', read: sidecar(issued.files).read });
    expect(
      refreshScriptsCertificate({ cacheDir, stackName: 'test', now: issued.validTo, read: down }),
    ).toMatchObject({
      refreshed: false,
      state: 'expired',
      validTo: new Date(issued.validTo).toISOString(),
      problem: expect.stringMatching(/is expired and could not be taken again/),
    });
  });
});

describe('ScriptsCertificate', () => {
  it('takes the copy again at most once a minute before presenting it, and reports a problem', async () => {
    const issued = makeCertificate('issued');
    const cacheDir = join(dir, 'cache');
    const files = exportScriptsCertificate({
      cacheDir,
      stackName: 'test',
      read: sidecar(issued.files).read,
    });
    let now = issued.validFrom + 1000;
    const refreshes = [];
    const problems = [];
    // Without the root (no stack here): the process's trust, as for a caller without caFile.
    const certificate = new ScriptsCertificate(
      { certFile: files.certFile, keyFile: files.keyFile },
      {
        cacheDir,
        stackName: 'test',
        now: () => now,
        refresh: (options) => {
          refreshes.push(options);
          return refreshes.length === 2
            ? { refreshed: false, state: 'renewal-due', problem: 'the sidecar is down' }
            : { refreshed: false, state: 'current' };
        },
        onProblem: (problem) => problems.push(problem),
      },
    );
    try {
      const first = certificate.dispatcher();
      expect(certificate.dispatcher()).toBe(first);
      expect(refreshes).toEqual([{ cacheDir, stackName: 'test', now: issued.validFrom + 1000 }]);
      now += CHECK_INTERVAL_MS;
      certificate.dispatcher();
      expect(refreshes).toHaveLength(2);
      expect(problems).toEqual(['the sidecar is down']);
      expect(certificate.subject).toBe('webarchi-smoke');
    } finally {
      await certificate.close();
    }
  });
});
