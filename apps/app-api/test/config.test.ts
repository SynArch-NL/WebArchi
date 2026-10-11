import { describe, expect, it } from 'vitest';

import { ConfigError, loadConfig } from '../src/config.ts';

describe('loadConfig', () => {
  it('uses development defaults that point at the smoke-stack HealthyData', () => {
    const config = loadConfig({});

    expect(config.host).toBe('127.0.0.1');
    expect(config.port).toBe(3202);
    expect(config.logLevel).toBe('info');
    expect(config.healthyDataBaseUrl.href).toBe('http://localhost:3011/');
    expect(config.healthyDataTimeoutMs).toBe(5000);
    expect(config.healthyDataWriteTimeoutMs).toBe(120_000);
    expect(config.healthyDataBodyLimitBytes).toBe(8 * 1024 * 1024);
    expect(config.semanticBaseIri).toBe('https://synarch.nl/id/');
    expect(config.importMaxBytes).toBe(32 * 1024 * 1024);
    expect(config.datasetTripleBudget).toBe(200_000);
    expect(config.revision).toBe('dev');
    expect(config.healthyDataMutationToken).toBeUndefined();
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
      healthyDataMutationToken: 'a-token',
    });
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
  ])('rejects invalid configuration %j', (env, message) => {
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(message);
  });
});
