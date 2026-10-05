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
    expect(config.revision).toBe('dev');
  });

  it('reads values from the environment', () => {
    const config = loadConfig({
      HOST: '0.0.0.0',
      PORT: '3200',
      LOG_LEVEL: 'warn',
      HEALTHYDATA_API_BASE_URL: 'http://healthydata-api:3000',
      HEALTHYDATA_TIMEOUT_MS: '2500',
      WEBARCHI_REVISION: 'abc1234',
    });

    expect(config).toMatchObject({
      host: '0.0.0.0',
      port: 3200,
      logLevel: 'warn',
      healthyDataTimeoutMs: 2500,
      revision: 'abc1234',
    });
    expect(config.healthyDataBaseUrl.href).toBe('http://healthydata-api:3000/');
  });

  it('treats blank values as absent', () => {
    expect(loadConfig({ PORT: '  ', WEBARCHI_REVISION: '' })).toMatchObject({
      port: 3202,
      revision: 'dev',
    });
  });

  it.each([
    [{ PORT: '0' }, /PORT/],
    [{ PORT: '3.5' }, /PORT/],
    [{ LOG_LEVEL: 'verbose' }, /LOG_LEVEL/],
    [{ HEALTHYDATA_API_BASE_URL: 'not a url' }, /HEALTHYDATA_API_BASE_URL/],
    [{ HEALTHYDATA_API_BASE_URL: 'ftp://example.org' }, /http or https/],
    [{ HEALTHYDATA_TIMEOUT_MS: '10' }, /HEALTHYDATA_TIMEOUT_MS/],
  ])('rejects invalid configuration %j', (env, message) => {
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(message);
  });
});
