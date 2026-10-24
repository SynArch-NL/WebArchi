import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import tls from 'node:tls';

import {
  FORBIDDEN_SHAPE,
  bearer,
  checkAppApiScopes,
  checkApplies,
  checkCredentialsEnforced,
  checkServerCertificate,
  expectedEnforcement,
  healthyDataAccess,
  healthyDataEndpoint,
  healthyDataEnforcement,
  trustStackRoot,
} from './healthydata-access.mjs';
import {
  APP_API_CLIENT_ID,
  SCRIPTS_CLIENT_ID,
  SMOKE_CLIENT_SECRETS,
  addPreviewSecret,
  previewClientSecrets,
  retireOldPreviewSecrets,
} from './healthydata-clients.mjs';

const SCRIPTS = bearer(SCRIPTS_CLIENT_ID, SMOKE_CLIENT_SECRETS[SCRIPTS_CLIENT_ID]);
const APP_API = bearer(APP_API_CLIENT_ID, SMOKE_CLIENT_SECRETS[APP_API_CLIENT_ID]);

let dir;

/** A CA and certificates for localhost, made with openssl as the CI runner and machines have it. */
function openssl(...args) {
  execFileSync('openssl', args, { cwd: dir, stdio: 'ignore' });
}

function issue(name, days, ca = 'ca') {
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
    '/CN=localhost',
  );
  writeFileSync(
    join(dir, `${name}.ext`),
    'subjectAltName=DNS:localhost\nbasicConstraints=CA:FALSE\n',
  );
  openssl(
    'x509',
    '-req',
    '-in',
    `${name}.csr`,
    '-CA',
    `${ca}.crt`,
    '-CAkey',
    `${ca}.key`,
    '-CAcreateserial',
    '-out',
    `${name}.crt`,
    '-days',
    String(days),
    '-extfile',
    `${name}.ext`,
  );
}

function makeCa(name) {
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

/** An HTTPS server with the given certificate, answering `{ "status": "ok" }`. */
async function serve(name) {
  const server = https.createServer(
    { key: readFileSync(join(dir, `${name}.key`)), cert: readFileSync(join(dir, `${name}.crt`)) },
    (_request, response) => {
      response.setHeader('content-type', 'application/json');
      response.end('{"status":"ok"}');
    },
  );
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return { server, url: `https://localhost:${port}` };
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-access-'));
  makeCa('ca');
  makeCa('other');
  issue('day', 1);
  issue('long', 2);
  issue('foreign', 1, 'other');
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('the access of the scripts to a stack', () => {
  it("is the smoke stack's by default: its port, its exported root, and the scripts' client", () => {
    const cacheDir = join(dir, 'cache');
    const access = healthyDataAccess('test', {}, cacheDir);
    expect(access).toMatchObject({
      url: 'https://localhost:3011',
      caFile: join(cacheDir, 'pki', 'smoke', 'root_ca.crt'),
    });
    expect(access.credential?.clientId).toBe('webarchi-smoke');
    expect(access.authorization()).toBe(SCRIPTS);
    expect(JSON.stringify(access)).not.toContain(SMOKE_CLIENT_SECRETS[SCRIPTS_CLIENT_ID]);
  });

  it('follows the WEBARCHI_SMOKE_ variables', () => {
    const access = healthyDataAccess(
      'test',
      {
        WEBARCHI_SMOKE_HEALTHYDATA_URL: 'https://127.0.0.1:3011/',
        WEBARCHI_SMOKE_CA_FILE: '/tmp/root.crt',
        WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_ID: 'other-client',
        WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_SECRET: 'other-secret',
      },
      dir,
    );
    expect(access).toMatchObject({ url: 'https://127.0.0.1:3011', caFile: '/tmp/root.crt' });
    expect(access.authorization()).toBe('Bearer other-client.other-secret');
    expect(() =>
      healthyDataAccess('test', { WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_ID: 'other-client' }, dir),
    ).toThrow(/WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_SECRET must be set for client other-client/);
  });

  it('never shows a client ID that holds the whole credential, with or without a secret', () => {
    const whole = 'webarchi-smoke.s3cret-of-the-scripts-not-to-be-shown';
    for (const env of [
      { WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_ID: whole },
      {
        WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_ID: whole,
        WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_SECRET: 'another-secret',
      },
    ]) {
      let message = '';
      try {
        healthyDataAccess('test', env, dir);
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toMatch(/WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_ID is unusable.*contains a "\."/);
      expect(message).not.toContain('s3cret');
      expect(message).not.toContain('webarchi-smoke.');
    }
    // A name of Object's prototype is no client with a smoke secret.
    expect(() =>
      healthyDataAccess('test', { WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_ID: 'constructor' }, dir),
    ).toThrow(/must be set for client constructor/);
  });

  it("reads the preview's secret of the scripts, and sends none before the preview made it", () => {
    const cacheDir = join(dir, 'preview-cache');
    mkdirSync(cacheDir, { recursive: true });
    const before = healthyDataAccess('preview', {}, cacheDir);
    expect(before).toMatchObject({
      url: 'https://localhost:3010',
      caFile: join(cacheDir, 'pki', 'preview', 'root_ca.crt'),
      credential: undefined,
    });
    expect(before.authorization()).toBeUndefined();
    // Reading made up no secret.
    expect(previewClientSecrets(cacheDir)).toBeUndefined();
    const secrets = previewClientSecrets(cacheDir, { create: true });
    expect(healthyDataAccess('preview', {}, cacheDir).authorization()).toBe(
      bearer('webarchi-smoke', secrets[SCRIPTS_CLIENT_ID]?.[0] ?? ''),
    );
  });

  it('keeps sending the secret HealthyData accepts while a rotation of the scripts is pending', () => {
    const cacheDir = join(dir, 'rotation-cache');
    const old = previewClientSecrets(cacheDir, { create: true })[SCRIPTS_CLIENT_ID]?.[0] ?? '';
    // The first step of rotate-client; the update that would give HealthyData the new hash fails.
    addPreviewSecret(cacheDir, SCRIPTS_CLIENT_ID);
    const pending = previewClientSecrets(cacheDir)?.[SCRIPTS_CLIENT_ID]?.[1] ?? '';
    expect(pending).not.toBe(old);
    expect(healthyDataAccess('preview', {}, cacheDir).authorization()).toBe(
      bearer('webarchi-smoke', old),
    );
    // The last step, after HealthyData accepted both: the new one from then on.
    retireOldPreviewSecrets(cacheDir, SCRIPTS_CLIENT_ID);
    expect(healthyDataAccess('preview', {}, cacheDir).authorization()).toBe(
      bearer('webarchi-smoke', pending),
    );
  });
});

describe("the scripts' client certificate (plan W5)", () => {
  it('is the one the stack exported, verified against its root, and none before', () => {
    const cacheDir = join(dir, 'certificate-cache');
    expect(healthyDataAccess('test', {}, cacheDir).clientCertificate).toBeUndefined();
    const pki = join(cacheDir, 'pki', 'smoke');
    mkdirSync(pki, { recursive: true });
    writeFileSync(join(pki, 'webarchi-smoke.crt'), 'certificate');
    expect(healthyDataAccess('test', {}, cacheDir).clientCertificate).toBeUndefined();
    writeFileSync(join(pki, 'webarchi-smoke.key'), 'key');
    expect(healthyDataAccess('test', {}, cacheDir).clientCertificate).toEqual({
      certFile: join(pki, 'webarchi-smoke.crt'),
      keyFile: join(pki, 'webarchi-smoke.key'),
      caFile: join(pki, 'root_ca.crt'),
    });
    // The exported certificate is webarchi-smoke's: beside another client's credential HealthyData
    // would refuse both, so that client gets none.
    expect(
      healthyDataAccess(
        'test',
        {
          WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_ID: 'webarchi-installer',
          WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_SECRET: 'installer-secret',
        },
        cacheDir,
      ).clientCertificate,
    ).toBeUndefined();
    const preview = join(cacheDir, 'pki', 'preview');
    mkdirSync(preview, { recursive: true });
    writeFileSync(join(preview, 'webarchi-smoke.crt'), 'certificate');
    writeFileSync(join(preview, 'webarchi-smoke.key'), 'key');
    expect(healthyDataAccess('preview', {}, cacheDir).clientCertificate).toEqual({
      certFile: join(preview, 'webarchi-smoke.crt'),
      keyFile: join(preview, 'webarchi-smoke.key'),
      caFile: join(preview, 'root_ca.crt'),
    });
  });

  it('follows WEBARCHI_SMOKE_CLIENT_CERT_FILE and _KEY_FILE for the smoke stack, both or neither', () => {
    expect(
      healthyDataAccess(
        'test',
        {
          WEBARCHI_SMOKE_CA_FILE: '/tmp/root.crt',
          WEBARCHI_SMOKE_CLIENT_CERT_FILE: ' /tmp/client.crt ',
          WEBARCHI_SMOKE_CLIENT_KEY_FILE: '/tmp/client.key',
        },
        dir,
      ).clientCertificate,
    ).toEqual({ certFile: '/tmp/client.crt', keyFile: '/tmp/client.key', caFile: '/tmp/root.crt' });
    expect(() =>
      healthyDataAccess('test', { WEBARCHI_SMOKE_CLIENT_CERT_FILE: '/tmp/client.crt' }, dir),
    ).toThrow(/must be set together/);
  });
});

describe('the endpoint of a stack, for what is public', () => {
  it('has the URL and the root, and no credential, which it does not build', () => {
    expect(
      healthyDataEndpoint('test', { WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_ID: 'unknown' }, dir),
    ).toEqual({
      url: 'https://localhost:3011',
      caFile: join(dir, 'pki', 'smoke', 'root_ca.crt'),
    });
    expect(healthyDataEndpoint('preview', {}, dir)).toEqual({
      url: 'https://localhost:3010',
      caFile: join(dir, 'pki', 'preview', 'root_ca.crt'),
    });
  });
});

describe("the trust in a stack's root", () => {
  it('is required over https and optional over http', () => {
    const missing = join(dir, 'missing.crt');
    expect(trustStackRoot({ url: 'http://localhost:3011', caFile: missing })).toBe(false);
    expect(() => trustStackRoot({ url: 'https://localhost:3011', caFile: missing })).toThrow(
      /pnpm stack:test:up exports it/,
    );
    writeFileSync(join(dir, 'empty.crt'), 'no certificate\n');
    expect(() =>
      trustStackRoot({ url: 'https://localhost:3011', caFile: join(dir, 'empty.crt') }),
    ).toThrow(/holds no certificate/);
  });

  it('says that WebArchi needs Node 24.5 when this one cannot trust a root at run time', () => {
    const original = tls.setDefaultCACertificates;
    // @ts-expect-error -- Node before 24.5 has no such function.
    tls.setDefaultCACertificates = undefined;
    try {
      const caFile = join(dir, 'ca.crt');
      let message = '';
      try {
        trustStackRoot({ url: 'https://localhost:3011', caFile });
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toMatch(/needs Node 24\.5 or later, which WebArchi requires/);
      // Starting with NODE_EXTRA_CA_CERTS does not get past this check, so it is not offered.
      expect(message).not.toMatch(/NODE_EXTRA_CA_CERTS/);
      expect(trustStackRoot({ url: 'http://localhost:3011', caFile })).toBe(false);
    } finally {
      tls.setDefaultCACertificates = original;
    }
  });

  it("lets fetch verify a server of the stack's CA", async () => {
    const { server, url } = await serve('day');
    try {
      await expect(fetch(`${url}/health`)).rejects.toThrow();
      expect(trustStackRoot({ url, caFile: join(dir, 'ca.crt') })).toBe(true);
      const response = await fetch(`${url}/health`);
      expect(await response.json()).toEqual({ status: 'ok' });
    } finally {
      server.close();
    }
  });
});

describe("the check of HealthyData's certificate", () => {
  it('passes a certificate of 24 hours from the root, for the host', async () => {
    const { server, url } = await serve('day');
    try {
      const result = await checkServerCertificate({ url, caFile: join(dir, 'ca.crt') });
      expect(result.subject).toBe('CN=localhost');
      expect(result.issuer).toBe('CN=ca');
      expect(result.hoursLeft).toBeGreaterThan(23);
      expect(result.hoursLeft).toBeLessThanOrEqual(24);
    } finally {
      server.close();
    }
  });

  it('refuses a certificate that lives longer than a sidecar issues one', async () => {
    const { server, url } = await serve('long');
    try {
      await expect(checkServerCertificate({ url, caFile: join(dir, 'ca.crt') })).rejects.toThrow(
        /lives 48 hours/,
      );
    } finally {
      server.close();
    }
  });

  it('refuses a certificate of another CA, and a name it does not carry', async () => {
    const { server, url } = await serve('foreign');
    try {
      await expect(checkServerCertificate({ url, caFile: join(dir, 'ca.crt') })).rejects.toThrow(
        /not trusted/,
      );
    } finally {
      server.close();
    }
    const day = await serve('day');
    try {
      await expect(
        checkServerCertificate({
          url: day.url.replace('localhost', '127.0.0.1'),
          caFile: join(dir, 'ca.crt'),
        }),
      ).rejects.toThrow(/not trusted/);
    } finally {
      day.server.close();
    }
  });
});

/**
 * A HealthyData in a few lines, as its phase 1 answers the calls of the checks; `enforced: false`
 * answers as HealthyData main does today, without authentication.
 */
function fakeHealthyData({ enforced = true, writesShapes = false } = {}) {
  const shapes = [];
  const json = (status, body, headers = {}) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', ...headers },
    });
  const unauthorized = () =>
    json(
      401,
      { statusCode: 401, message: 'Unauthorized', timestamp: new Date().toISOString() },
      { 'www-authenticate': 'Bearer' },
    );
  return async (input, init = {}) => {
    const url = new URL(String(input));
    const auth = new Headers(init.headers).get('authorization');
    const route = `${init.method ?? 'GET'} ${url.pathname}`;
    if (route === 'GET /health') {
      return json(200, {
        status: 'ok',
        ...(enforced
          ? {
              authentication: { mode: 'enforced' },
              tls: { mode: 'required', clientCertificates: 'off' },
            }
          : {}),
      });
    }
    const client = auth === SCRIPTS ? 'scripts' : auth === APP_API ? 'app-api' : undefined;
    if (enforced && client === undefined) {
      return unauthorized();
    }
    if (route === 'POST /triples/batch') {
      if (enforced && client === 'app-api' && !writesShapes) {
        return json(403, { statusCode: 403, message: 'shapes:write scope required' });
      }
      shapes.push(FORBIDDEN_SHAPE);
      return json(200, { succeeded: 1 });
    }
    if (route === 'POST /validation/dataset') {
      return enforced && client === 'app-api'
        ? json(403, { statusCode: 403, message: 'validation:audit scope required' })
        : json(200, { valid: true });
    }
    if (route === 'GET /triples') {
      const subject = url.searchParams.get('subjectValue');
      return json(200, { items: shapes.filter((stored) => stored === subject) });
    }
    return json(200, {});
  };
}

describe('what HealthyData must enforce', () => {
  const bearerScheme = {
    components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } },
  };

  it('is credentials once the contract snapshot has a bearer scheme, TLS once the URL is https', () => {
    expect(
      expectedEnforcement({ snapshot: { components: {} }, url: 'http://localhost:3011' }),
    ).toEqual({
      credentials: false,
      tls: false,
    });
    expect(expectedEnforcement({ snapshot: bearerScheme, url: 'https://localhost:3011' })).toEqual({
      credentials: true,
      tls: true,
    });
    expect(
      expectedEnforcement({
        snapshot: { components: { securitySchemes: { key: { type: 'apiKey', in: 'header' } } } },
        url: 'http://localhost:3011',
      }).credentials,
    ).toBe(false);
  });

  it('skips a check before it applies, and fails one that is expected but not reported', () => {
    const check = { enforcedValue: 'enforced', what: 'client credentials' };
    expect(checkApplies({ ...check, reported: 'enforced', expected: true })).toBe(true);
    expect(checkApplies({ ...check, reported: undefined, expected: false })).toBe(
      'client credentials: not reported by HealthyData, not expected yet',
    );
    expect(() => checkApplies({ ...check, reported: undefined, expected: true })).toThrow(
      'HealthyData must enforce client credentials here, but its /health reports no mode',
    );
    expect(() => checkApplies({ ...check, reported: 'disabled', expected: true })).toThrow(
      'its /health reports "disabled"',
    );
  });
});

describe('the checks of what HealthyData enforces', () => {
  it('read the modes from /health, and none from a HealthyData before its phase 1', async () => {
    await expect(
      healthyDataEnforcement('http://hd.test', { fetch: fakeHealthyData() }),
    ).resolves.toMatchObject({ authentication: 'enforced', tls: 'required' });
    await expect(
      healthyDataEnforcement('http://hd.test', { fetch: fakeHealthyData({ enforced: false }) }),
    ).resolves.toEqual({
      authentication: undefined,
      tls: undefined,
      clientCertificates: undefined,
      notAfter: undefined,
      database: undefined,
    });
  });

  it('pass against a HealthyData that enforces credentials and scopes', async () => {
    const fetch = fakeHealthyData();
    await expect(
      checkCredentialsEnforced({ url: 'http://hd.test', authorization: SCRIPTS, fetch }),
    ).resolves.toMatch(/401 without a credential/);
    await expect(
      checkAppApiScopes({
        url: 'http://hd.test',
        appApiAuthorization: APP_API,
        authorization: SCRIPTS,
        fetch,
      }),
    ).resolves.toMatch(/403 shapes:write/);
  });

  it('fail against a HealthyData that lets anyone in, or lets the app-api write shapes', async () => {
    await expect(
      checkCredentialsEnforced({
        url: 'http://hd.test',
        authorization: SCRIPTS,
        fetch: fakeHealthyData({ enforced: false }),
      }),
    ).rejects.toThrow('GET /triples without a credential answered HTTP 200, expected 401');
    await expect(
      checkAppApiScopes({
        url: 'http://hd.test',
        appApiAuthorization: APP_API,
        authorization: SCRIPTS,
        fetch: fakeHealthyData({ writesShapes: true }),
      }),
    ).rejects.toThrow(/a shape insert as webarchi-app-api answered HTTP 200, expected 403/);
  });
});
