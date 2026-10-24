import { describe, expect, it } from 'vitest';

import { ConfigError, loadConfig } from '../src/config.ts';

describe('loadConfig', () => {
  it('uses development defaults that point at the smoke-stack HealthyData', () => {
    const config = loadConfig({});

    expect(config.host).toBe('127.0.0.1');
    expect(config.port).toBe(3202);
    expect(config.logLevel).toBe('info');
    expect(config.healthyDataBaseUrl.href).toBe('https://localhost:3011/');
    expect(config.healthyDataTimeoutMs).toBe(5000);
    expect(config.healthyDataWriteTimeoutMs).toBe(120_000);
    expect(config.healthyDataBodyLimitBytes).toBe(8 * 1024 * 1024);
    expect(config.semanticBaseIri).toBe('https://synarch.nl/id/');
    expect(config.importMaxBytes).toBe(32 * 1024 * 1024);
    expect(config.datasetTripleBudget).toBe(200_000);
    expect(config.revision).toBe('dev');
    expect(config.healthyDataCredential).toBeUndefined();
    expect(config.healthyDataClientCertificate).toBeUndefined();
    expect(config.healthyDataOnBehalfOf).toBe('https://synarch.nl/id/actor/local');
  });

  it('reads values from the environment', () => {
    const config = loadConfig({
      WEBARCHI_APP_API_HOST: '0.0.0.0',
      WEBARCHI_APP_API_PORT: '3200',
      WEBARCHI_APP_API_LOG_LEVEL: 'warn',
      HEALTHYDATA_API_BASE_URL: 'http://healthydata-api:3000',
      HEALTHYDATA_TIMEOUT_MS: '2500',
      HEALTHYDATA_WRITE_TIMEOUT_MS: '300000',
      HEALTHYDATA_BODY_LIMIT_BYTES: '67108864',
      WEBARCHI_SEMANTIC_BASE_IRI: 'https://example.org/data/',
      WEBARCHI_IMPORT_MAX_BYTES: '1048576',
      WEBARCHI_DATASET_TRIPLE_BUDGET: '150000',
      WEBARCHI_REVISION: 'abc1234',
      // HealthyData removed its mutation token; a leftover variable reaches nothing.
      HEALTHYDATA_MUTATION_TOKEN: 'a-token',
    });

    expect(config).toMatchObject({
      host: '0.0.0.0',
      port: 3200,
      logLevel: 'warn',
      healthyDataTimeoutMs: 2500,
      healthyDataWriteTimeoutMs: 300_000,
      healthyDataBodyLimitBytes: 67_108_864,
      semanticBaseIri: 'https://example.org/data/',
      importMaxBytes: 1_048_576,
      datasetTripleBudget: 150_000,
      revision: 'abc1234',
    });
    expect(JSON.stringify(config)).not.toContain('a-token');
    expect(config.healthyDataBaseUrl.href).toBe('http://healthydata-api:3000/');
  });

  // Regression: a dev runner set PORT=5272 for the Vite server; `pnpm --parallel` passed it
  // on and the app-api bound to the web port instead of its own.
  it('ignores generic HOST, PORT and LOG_LEVEL set for other processes', () => {
    const config = loadConfig({ HOST: '0.0.0.0', PORT: '5272', LOG_LEVEL: 'verbose' });

    expect(config).toMatchObject({ host: '127.0.0.1', port: 3202, logLevel: 'info' });
  });

  it('treats blank values as absent', () => {
    expect(loadConfig({ WEBARCHI_APP_API_PORT: '  ', WEBARCHI_REVISION: '' })).toMatchObject({
      port: 3202,
      revision: 'dev',
    });
  });

  it.each([
    [{ WEBARCHI_APP_API_PORT: '0' }, /WEBARCHI_APP_API_PORT/],
    [{ WEBARCHI_APP_API_PORT: '3.5' }, /WEBARCHI_APP_API_PORT/],
    [{ WEBARCHI_APP_API_LOG_LEVEL: 'verbose' }, /WEBARCHI_APP_API_LOG_LEVEL/],
    [{ HEALTHYDATA_API_BASE_URL: 'not a url' }, /HEALTHYDATA_API_BASE_URL/],
    [{ HEALTHYDATA_API_BASE_URL: 'ftp://example.org' }, /http or https/],
    [{ HEALTHYDATA_TIMEOUT_MS: '10' }, /HEALTHYDATA_TIMEOUT_MS/],
    [{ HEALTHYDATA_WRITE_TIMEOUT_MS: '700000' }, /HEALTHYDATA_WRITE_TIMEOUT_MS/],
    [{ HEALTHYDATA_BODY_LIMIT_BYTES: '67108865' }, /HEALTHYDATA_BODY_LIMIT_BYTES/],
    [{ WEBARCHI_SEMANTIC_BASE_IRI: 'https://example.org/data' }, /WEBARCHI_SEMANTIC_BASE_IRI/],
    [{ WEBARCHI_SEMANTIC_BASE_IRI: 'data/' }, /WEBARCHI_SEMANTIC_BASE_IRI/],
    [{ WEBARCHI_IMPORT_MAX_BYTES: '10' }, /WEBARCHI_IMPORT_MAX_BYTES/],
    [{ WEBARCHI_DATASET_TRIPLE_BUDGET: '10' }, /WEBARCHI_DATASET_TRIPLE_BUDGET/],
    [{ HEALTHYDATA_CLIENT_ID: 'webarchi-app-api' }, /must be set together/],
    [{ HEALTHYDATA_CLIENT_SECRET: 'a-secret' }, /must be set together/],
    [
      { HEALTHYDATA_CLIENT_CERT_FILE: '/certs/tls.crt' },
      /CERT_FILE and .*KEY_FILE must be set together/,
    ],
    [
      { HEALTHYDATA_CLIENT_KEY_FILE: '/certs/tls.key' },
      /CERT_FILE and .*KEY_FILE must be set together/,
    ],
    [
      { HEALTHYDATA_CLIENT_ID: 'WebArchi', HEALTHYDATA_CLIENT_SECRET: 'a-secret' },
      /HEALTHYDATA_CLIENT_ID.*does not match/,
    ],
    [
      { HEALTHYDATA_CLIENT_ID: 'webarchi-app-api.a-secret', HEALTHYDATA_CLIENT_SECRET: 'a-secret' },
      /HEALTHYDATA_CLIENT_ID.*contains a "\."/,
    ],
    [{ WEBARCHI_SEMANTIC_BASE_IRI: `https://example.org/${'x'.repeat(240)}/` }, /x-on-behalf-of/],
  ])('rejects invalid configuration %j', (env, message) => {
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(message);
  });

  describe('the HealthyData client certificate (plan W5)', () => {
    it('is read from HEALTHYDATA_CLIENT_CERT_FILE and HEALTHYDATA_CLIENT_KEY_FILE', () => {
      const config = loadConfig({
        HEALTHYDATA_CLIENT_CERT_FILE: ' /certs/tls.crt ',
        HEALTHYDATA_CLIENT_KEY_FILE: '/certs/tls.key',
      });

      expect(config.healthyDataClientCertificate).toEqual({
        certFile: '/certs/tls.crt',
        keyFile: '/certs/tls.key',
      });
    });
  });

  describe('the HealthyData client credential (ADR-0015)', () => {
    it('is read from HEALTHYDATA_CLIENT_ID and HEALTHYDATA_CLIENT_SECRET', () => {
      const config = loadConfig({
        HEALTHYDATA_CLIENT_ID: 'webarchi-app-api',
        HEALTHYDATA_CLIENT_SECRET: ' Zm9vYmFyLXNlY3JldA ',
        WEBARCHI_SEMANTIC_BASE_IRI: 'https://example.org/data/',
      });
      expect(config.healthyDataCredential?.clientId).toBe('webarchi-app-api');
      expect(config.healthyDataCredential?.authorization()).toBe(
        'Bearer webarchi-app-api.Zm9vYmFyLXNlY3JldA',
      );
      expect(config.healthyDataOnBehalfOf).toBe('https://example.org/data/actor/local');
    });

    it('sends an actor IRI beyond ASCII in its URI form', () => {
      expect(
        loadConfig({ WEBARCHI_SEMANTIC_BASE_IRI: 'https://example.org/dätä/' })
          .healthyDataOnBehalfOf,
      ).toBe('https://example.org/d%C3%A4t%C3%A4/actor/local');
    });

    it('never shows the secret: not in an error, not in the configuration as JSON', () => {
      const secret = 'a secret with spaces';
      let message = '';
      try {
        loadConfig({
          HEALTHYDATA_CLIENT_ID: 'webarchi-app-api',
          HEALTHYDATA_CLIENT_SECRET: secret,
        });
      } catch (error: unknown) {
        message = (error as Error).message;
      }
      expect(message).toMatch(/HEALTHYDATA_CLIENT_SECRET/);
      expect(message).not.toContain(secret);

      // The whole header value given as the ID shows neither.
      let idMessage = '';
      try {
        loadConfig({
          HEALTHYDATA_CLIENT_ID: 'webarchi-app-api.s3cret-value',
          HEALTHYDATA_CLIENT_SECRET: 's3cret-value',
        });
      } catch (error: unknown) {
        idMessage = (error as Error).message;
      }
      expect(idMessage).toMatch(/HEALTHYDATA_CLIENT_ID/);
      expect(idMessage).not.toContain('s3cret-value');

      const config = loadConfig({
        HEALTHYDATA_CLIENT_ID: 'webarchi-app-api',
        HEALTHYDATA_CLIENT_SECRET: 'Zm9vYmFyLXNlY3JldA',
      });
      expect(JSON.stringify(config)).toContain('webarchi-app-api');
      expect(JSON.stringify(config)).not.toContain('Zm9vYmFyLXNlY3JldA');
    });
  });
});
