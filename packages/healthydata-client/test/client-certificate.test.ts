import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TLSSocket } from 'node:tls';

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  ClientCertificate,
  HealthyDataError,
  createHealthyDataApi,
  send,
  type ClientCertificateOptions,
  healthControllerGetHealth,
} from '../src/index.ts';

// A test CA made with openssl, as the CI runner and the machines have it: a server certificate for
// localhost, two client certificates of the CA (an issued and a renewed one), and a root of
// another CA. The server stands for HealthyData under TLS_CLIENT_CERT=optional: it asks for a
// certificate and answers with the CN of the one that verified against the root.

let dir: string;
let server: Server;
let baseUrl: string;

function openssl(...args: string[]): void {
  execFileSync('openssl', args, { cwd: dir, stdio: 'ignore' });
}

function makeCa(name: string): void {
  openssl(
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
    '2',
    '-subj',
    `/CN=${name}`,
    '-addext',
    'basicConstraints=critical,CA:TRUE',
    '-addext',
    'keyUsage=critical,keyCertSign',
  );
}

function issue(name: string, subject: string, extensions: string): void {
  openssl(
    'req',
    '-new',
    '-newkey',
    'ec',
    '-pkeyopt',
    'ec_paramgen_curve:P-256',
    '-nodes',
    '-keyout',
    `${name}.key`,
    '-out',
    `${name}.csr`,
    '-subj',
    `/CN=${subject}`,
  );
  writeFileSync(join(dir, `${name}.ext`), `basicConstraints=CA:FALSE\n${extensions}\n`);
  openssl(
    'x509',
    '-req',
    '-in',
    `${name}.csr`,
    '-CA',
    'root.crt',
    '-CAkey',
    'root.key',
    '-CAcreateserial',
    '-out',
    `${name}.crt`,
    '-days',
    '1',
    '-extfile',
    `${name}.ext`,
  );
}

const path = (name: string) => join(dir, name);

/** Puts a certificate and key in place as the sidecar does: written aside, then moved, key first. */
function place(name: string, target: string): void {
  copyFileSync(path(`${name}.key`), path(`${target}.key.tmp`));
  copyFileSync(path(`${name}.crt`), path(`${target}.crt.tmp`));
  renameSync(path(`${target}.key.tmp`), path(`${target}.key`));
  renameSync(path(`${target}.crt.tmp`), path(`${target}.crt`));
}

interface Seen {
  readonly authorized: boolean;
  readonly subject: string | null;
}

/** One call to the server's `/health` through the typed API; resolves to what the server saw. */
function seen(api: ReturnType<typeof createHealthyDataApi>): Promise<Seen> {
  return send<Seen>(
    'GET /health',
    (signal) => healthControllerGetHealth({ client: api, signal }),
    5000,
  );
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-client-certificate-'));
  makeCa('root');
  makeCa('other-root');
  issue('server', 'localhost', 'subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth');
  issue(
    'issued',
    'webarchi-smoke',
    'subjectAltName=DNS:webarchi-smoke.webarchi-smoke.test\nextendedKeyUsage=clientAuth',
  );
  issue(
    'renewed',
    'webarchi-renewed',
    'subjectAltName=DNS:webarchi-renewed.webarchi-smoke.test\nextendedKeyUsage=clientAuth',
  );
  server = createServer(
    {
      key: readFileSync(path('server.key')),
      cert: readFileSync(path('server.crt')),
      ca: readFileSync(path('root.crt')),
      requestCert: true,
      rejectUnauthorized: false,
    },
    (request, response) => {
      const socket = request.socket;
      if (!(socket instanceof TLSSocket)) {
        throw new Error('The test server answers over TLS only.');
      }
      const peer = socket.getPeerCertificate();
      const subject = socket.authorized && 'subject' in peer ? peer.subject.CN : null;
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ authorized: socket.authorized, subject }));
    },
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `https://localhost:${String((server.address() as AddressInfo).port)}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  rmSync(dir, { recursive: true, force: true });
});

const certificates: ClientCertificate[] = [];

/**
 * A client certificate of the files `client.crt` and `client.key`, closed after the test. It checks
 * its files before every call unless options say otherwise.
 */
function clientCertificate(
  caFile = path('root.crt'),
  options: ClientCertificateOptions = { checkIntervalMs: 0 },
): ClientCertificate {
  const certificate = new ClientCertificate(
    { certFile: path('client.crt'), keyFile: path('client.key'), caFile },
    options,
  );
  certificates.push(certificate);
  return certificate;
}

afterEach(async () => {
  await Promise.all(certificates.splice(0).map((certificate) => certificate.close()));
});

describe('a client certificate for HealthyData', () => {
  it("is presented through Node's fetch, and HealthyData's certificate verified against the root", async () => {
    place('issued', 'client');
    const certificate = clientCertificate();
    const api = createHealthyDataApi({ baseUrl, clientCertificate: certificate });

    expect(await seen(api)).toEqual({ authorized: true, subject: 'webarchi-smoke' });
    expect(certificate.subject).toBe('webarchi-smoke');
    expect(Date.parse(certificate.validTo ?? '')).toBeGreaterThan(Date.now());
  });

  it('is given as files as well, and read when the first call is made', async () => {
    place('issued', 'client');
    const api = createHealthyDataApi({
      baseUrl,
      clientCertificate: {
        certFile: path('client.crt'),
        keyFile: path('client.key'),
        caFile: path('root.crt'),
      },
    });

    expect(await seen(api)).toEqual({ authorized: true, subject: 'webarchi-smoke' });
  });

  it("refuses HealthyData's certificate when it does not chain to the root given", async () => {
    place('issued', 'client');
    const api = createHealthyDataApi({
      baseUrl,
      clientCertificate: clientCertificate(path('other-root.crt')),
    });

    const error = await seen(api).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(HealthyDataError);
    expect((error as HealthyDataError).status).toBeUndefined();
  });

  it('keeps one Agent while the files stay as they are', () => {
    place('issued', 'client');
    const certificate = clientCertificate();

    expect(certificate.dispatcher()).toBe(certificate.dispatcher());
  });

  it('is read again after the sidecar replaced the files, for the next connection', async () => {
    place('issued', 'client');
    const certificate = clientCertificate();
    const api = createHealthyDataApi({ baseUrl, clientCertificate: certificate });
    expect((await seen(api)).subject).toBe('webarchi-smoke');
    const before = certificate.dispatcher();

    place('renewed', 'client');

    expect(await seen(api)).toEqual({ authorized: true, subject: 'webarchi-renewed' });
    expect(certificate.dispatcher()).not.toBe(before);
    expect(certificate.subject).toBe('webarchi-renewed');
  });

  it('keeps the previous certificate while the new key and certificate do not match yet, and says so once', async () => {
    place('issued', 'client');
    const failures: Error[] = [];
    const certificate = clientCertificate(path('root.crt'), {
      checkIntervalMs: 0,
      onReloadFailure: (error) => failures.push(error),
    });
    const api = createHealthyDataApi({ baseUrl, clientCertificate: certificate });
    expect((await seen(api)).subject).toBe('webarchi-smoke');

    // The sidecar moves the key into place first; the certificate follows a moment later.
    copyFileSync(path('renewed.key'), path('client.key'));
    expect((await seen(api)).subject).toBe('webarchi-smoke');
    expect((await seen(api)).subject).toBe('webarchi-smoke');
    expect(failures).toHaveLength(1);
    expect(failures[0]?.message).toMatch(
      /client\.crt with key .*client\.key cannot be used: .*is kept/,
    );

    copyFileSync(path('renewed.crt'), path('client.crt'));
    expect((await seen(api)).subject).toBe('webarchi-renewed');
    expect(failures).toHaveLength(1);
  });

  it('checks its files at most once in the interval, by default once a second', () => {
    place('issued', 'client');
    let now = 1_000_000;
    const certificate = clientCertificate(path('root.crt'), { now: () => now });
    const first = certificate.dispatcher();

    place('renewed', 'client');
    now += 999;
    expect(certificate.dispatcher()).toBe(first);
    expect(certificate.subject).toBe('webarchi-smoke');

    now += 1;
    expect(certificate.dispatcher()).not.toBe(first);
    expect(certificate.subject).toBe('webarchi-renewed');
  });

  it('names the files when it cannot be loaded at the first call', () => {
    copyFileSync(path('issued.crt'), path('mismatch.crt'));
    copyFileSync(path('renewed.key'), path('mismatch.key'));
    const mismatch = new ClientCertificate({
      certFile: path('mismatch.crt'),
      keyFile: path('mismatch.key'),
    });
    const missing = new ClientCertificate({
      certFile: path('missing.crt'),
      keyFile: path('missing.key'),
    });

    expect(() => mismatch.dispatcher()).toThrow(/mismatch\.crt with key .*mismatch\.key/);
    expect(() => missing.dispatcher()).toThrow(/missing\.crt/);
  });

  it("is passed to a caller's fetch as the dispatcher of every call", async () => {
    place('issued', 'client');
    const certificate = clientCertificate();
    const fetchStub = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response('{"status":"ok"}', { status: 200 })),
    );
    const api = createHealthyDataApi({
      baseUrl: 'https://healthydata.test:3000',
      fetch: fetchStub,
      clientCertificate: certificate,
    });

    await send('GET /health', (signal) => healthControllerGetHealth({ client: api, signal }), 1000);

    expect(fetchStub.mock.calls[0]?.[1]).toEqual({ dispatcher: certificate.dispatcher() });
  });

  it('sends no Authorization header beside the certificate, which alone authenticates (W5d)', async () => {
    place('issued', 'client');
    const fetchStub = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response('{"status":"ok"}', { status: 200 })),
    );
    const api = createHealthyDataApi({
      baseUrl: 'https://healthydata.test:3000',
      fetch: fetchStub,
      clientCertificate: clientCertificate(),
    });

    await send('GET /health', (signal) => healthControllerGetHealth({ client: api, signal }), 1000);

    const request = fetchStub.mock.calls[0]?.[0] as Request;
    expect(request.headers.get('authorization')).toBeNull();
  });
});
