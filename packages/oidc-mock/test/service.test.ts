import { describe, expect, it } from 'vitest';

import { DEFAULT_PORT, settingsFromEnv, startService } from '../src/service.ts';

const ENV = {
  OIDC_MOCK_ISSUER: 'http://127.0.0.1:3012',
  OIDC_MOCK_BACKEND_BASE: 'http://oidc-mock:3012',
  OIDC_MOCK_CLIENT_ID: 'webarchi-smoke-sso',
  OIDC_MOCK_CLIENT_SECRET: 'webarchi-smoke-sso-not-secret',
};

describe('the settings of the mock provider as a service', () => {
  it('takes the issuer, the backend, the client, and the defaults from the environment', () => {
    expect(settingsFromEnv(ENV)).toEqual({
      issuer: 'http://127.0.0.1:3012',
      backendBase: 'http://oidc-mock:3012',
      host: '0.0.0.0',
      port: DEFAULT_PORT,
      clients: { 'webarchi-smoke-sso': 'webarchi-smoke-sso-not-secret' },
    });
    expect(
      settingsFromEnv({ ...ENV, OIDC_MOCK_HOST: '127.0.0.1', OIDC_MOCK_PORT: ' 3999 ' }),
    ).toMatchObject({ host: '127.0.0.1', port: 3999 });
  });

  it('takes an address with a trailing slash, and a backend equal to the issuer as none', () => {
    expect(
      settingsFromEnv({
        ...ENV,
        OIDC_MOCK_ISSUER: 'http://127.0.0.1:3012/',
        OIDC_MOCK_BACKEND_BASE: 'http://127.0.0.1:3012',
      }),
    ).toMatchObject({ issuer: 'http://127.0.0.1:3012', backendBase: undefined });
    expect(settingsFromEnv({ ...ENV, OIDC_MOCK_BACKEND_BASE: '' }).backendBase).toBeUndefined();
  });

  it('refuses a missing setting, an address with a path or over https, and a port that is none', () => {
    for (const name of Object.keys(ENV).filter((each) => each !== 'OIDC_MOCK_BACKEND_BASE')) {
      expect(() => settingsFromEnv({ ...ENV, [name]: undefined }), name).toThrow(
        `${name} is required`,
      );
    }
    expect(() => settingsFromEnv({ ...ENV, OIDC_MOCK_ISSUER: 'not a url' })).toThrow(
      'OIDC_MOCK_ISSUER must be a URL',
    );
    expect(() =>
      settingsFromEnv({ ...ENV, OIDC_MOCK_BACKEND_BASE: 'http://oidc-mock:3012/base' }),
    ).toThrow('OIDC_MOCK_BACKEND_BASE must be http://host[:port] without a path');
    // Plain HTTP only: an https address would be advertised and served by nothing.
    for (const issuer of ['https://127.0.0.1:3012', 'ftp://127.0.0.1:3012']) {
      expect(() => settingsFromEnv({ ...ENV, OIDC_MOCK_ISSUER: issuer }), issuer).toThrow(
        'OIDC_MOCK_ISSUER must be http://host[:port]',
      );
    }
    expect(() =>
      settingsFromEnv({ ...ENV, OIDC_MOCK_BACKEND_BASE: 'https://oidc-mock:3012' }),
    ).toThrow('OIDC_MOCK_BACKEND_BASE must be http://host[:port]');
    for (const port of ['0', '65536', 'many', '3012.5']) {
      expect(() => settingsFromEnv({ ...ENV, OIDC_MOCK_PORT: port }), port).toThrow(
        'OIDC_MOCK_PORT must be a port number',
      );
    }
  });
});

describe('the mock provider as a service', () => {
  it('listens where it is told and names the issuer and the backend in its discovery document', async () => {
    const lines: string[] = [];
    const started = await startService(
      { ...settingsFromEnv(ENV), host: '127.0.0.1', port: 0 },
      (line) => lines.push(line),
    );
    try {
      const response = await fetch(`${started.url}/.well-known/openid-configuration`);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        issuer: 'http://127.0.0.1:3012',
        authorization_endpoint: 'http://127.0.0.1:3012/authorize',
        token_endpoint: 'http://oidc-mock:3012/token',
        jwks_uri: 'http://oidc-mock:3012/jwks',
      });
      expect(lines).toEqual([
        `oidc-mock: listening on ${started.url}; issuer http://127.0.0.1:3012; token endpoint ` +
          'and keys under http://oidc-mock:3012; clients webarchi-smoke-sso',
      ]);
    } finally {
      await started.close();
    }
  });
});
