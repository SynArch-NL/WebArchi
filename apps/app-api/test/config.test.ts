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
    expect(config.healthyDataClientCertificate).toBeUndefined();
    expect(config.systemActor).toBe('https://synarch.nl/id/actor/system');
    expect(config.corsOrigins).toEqual([]);
    expect(config.trustProxy).toEqual([]);
  });

  it('reads the proxies to trust as addresses and CIDR ranges, each once', () => {
    expect(
      loadConfig({ WEBARCHI_APP_API_TRUST_PROXY: ' 10.231.17.0/24, 127.0.0.1,::1 ,10.231.17.0/24' })
        .trustProxy,
    ).toEqual(['10.231.17.0/24', '127.0.0.1', '::1']);
    for (const value of ['nginx', '10.231.17.0/33', '10.231.17.0/24/8', '::1/129', '10.0.0.0/x']) {
      expect(() => loadConfig({ WEBARCHI_APP_API_TRUST_PROXY: value }), value).toThrow(ConfigError);
    }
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
    [
      { HEALTHYDATA_CLIENT_CERT_FILE: '/certs/tls.crt' },
      /CERT_FILE and .*KEY_FILE must be set together/,
    ],
    [
      { HEALTHYDATA_CLIENT_KEY_FILE: '/certs/tls.key' },
      /CERT_FILE and .*KEY_FILE must be set together/,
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

  describe('the removed client credential (W5d)', () => {
    it.each(['HEALTHYDATA_CLIENT_ID', 'HEALTHYDATA_CLIENT_SECRET'])(
      'refuses %s as removed, naming the certificate variables and never its value',
      (name) => {
        const value = 'webarchi-app-api-s3cret-value';
        let message = '';
        try {
          loadConfig({
            [name]: value,
            HEALTHYDATA_CLIENT_CERT_FILE: '/certs/tls.crt',
            HEALTHYDATA_CLIENT_KEY_FILE: '/certs/tls.key',
          });
        } catch (error: unknown) {
          expect(error).toBeInstanceOf(ConfigError);
          message = (error as Error).message;
        }
        expect(message).toMatch(new RegExp(`^${name} is set, but was removed in W5d`));
        expect(message).toMatch(/HEALTHYDATA_CLIENT_CERT_FILE and HEALTHYDATA_CLIENT_KEY_FILE/);
        expect(message).not.toContain(value);
      },
    );

    it('ignores an empty one, as an unset variable', () => {
      expect(
        loadConfig({ HEALTHYDATA_CLIENT_ID: ' ', HEALTHYDATA_CLIENT_SECRET: '' })
          .healthyDataClientCertificate,
      ).toBeUndefined();
    });
  });

  describe('the origins of other shells (WEBARCHI_APP_API_CORS_ORIGINS)', () => {
    it('reads a comma-separated list of origins, each once, and none from an empty variable', () => {
      expect(
        loadConfig({
          WEBARCHI_APP_API_CORS_ORIGINS:
            ' https://shell.example, http://localhost:5173 ,,https://shell.example',
        }).corsOrigins,
      ).toEqual(['https://shell.example', 'http://localhost:5173']);
      expect(loadConfig({ WEBARCHI_APP_API_CORS_ORIGINS: ' , ' }).corsOrigins).toEqual([]);
    });

    it('takes an origin in the form a browser sends it: a lower-case host, no default port', () => {
      expect(
        loadConfig({
          WEBARCHI_APP_API_CORS_ORIGINS:
            'https://Shell.Example,https://shell.example:443/,http://localhost:80,http://LOCALHOST:5173',
        }).corsOrigins,
      ).toEqual(['https://shell.example', 'http://localhost', 'http://localhost:5173']);
    });

    it.each([
      'shell.example',
      'https://shell.example/api',
      'https://shell.example/?x=1',
      'https://shell.example/#top',
      'https://user:secret@shell.example',
      'ftp://shell.example',
      '*',
    ])('refuses what is not an origin: %s', (value) => {
      expect(() => loadConfig({ WEBARCHI_APP_API_CORS_ORIGINS: value })).toThrow(ConfigError);
    });
  });

  describe('the system actor (ADR-0015, ADR-0016)', () => {
    it('is sent as x-on-behalf-of outside a request, under the semantic base IRI', () => {
      expect(
        loadConfig({ WEBARCHI_SEMANTIC_BASE_IRI: 'https://example.org/data/' }).systemActor,
      ).toBe('https://example.org/data/actor/system');
    });

    it('sends an actor IRI beyond ASCII in its URI form', () => {
      expect(
        loadConfig({ WEBARCHI_SEMANTIC_BASE_IRI: 'https://example.org/dätä/' }).systemActor,
      ).toBe('https://example.org/d%C3%A4t%C3%A4/actor/system');
    });
  });

  describe("the mail transport and the first admin's address (ADR-0017)", () => {
    const mail = {
      WEBARCHI_SMTP_URL: 'smtp://mailpit:1025',
      WEBARCHI_MAIL_FROM: 'WebArchi <webarchi@example.org>',
      WEBARCHI_PUBLIC_WEB_URL: 'https://web.example:5274',
    };

    it('has no transport and no address by default', () => {
      const config = loadConfig({});
      expect(config.mail).toBeUndefined();
      expect(config.bootstrapAdminEmail).toBeUndefined();
    });

    it('reads the transport with its sender, the web, and the credentials as a pair', () => {
      const config = loadConfig({
        ...mail,
        WEBARCHI_SMTP_USER: 'relay',
        WEBARCHI_SMTP_PASSWORD_FILE: '/run/secrets/smtp_password',
        WEBARCHI_BOOTSTRAP_ADMIN_EMAIL: 'Admin@Example.org',
      });
      expect(config.mail?.smtpUrl.href).toBe('smtp://mailpit:1025');
      expect(config.mail?.allowPlaintext).toBe(false);
      expect(config.mail?.user).toBe('relay');
      expect(config.mail?.passwordFile).toBe('/run/secrets/smtp_password');
      expect(config.mail?.from).toBe('WebArchi <webarchi@example.org>');
      expect(config.mail?.publicWebUrl.href).toBe('https://web.example:5274/');
      expect(config.bootstrapAdminEmail).toBe('admin@example.org');
    });

    it('refuses a transport that is incomplete, insecure in form, or not SMTP', () => {
      const refused = (env: Record<string, string>) => () => loadConfig(env);
      expect(refused({ ...mail, WEBARCHI_SMTP_URL: 'https://mail.example' })).toThrow(ConfigError);
      expect(refused({ ...mail, WEBARCHI_SMTP_URL: 'smtp://user:secret@mail.example' })).toThrow(
        /must not carry credentials/,
      );
      expect(refused({ ...mail, WEBARCHI_SMTP_USER: 'relay' })).toThrow(
        /needs WEBARCHI_SMTP_PASSWORD_FILE/,
      );
      expect(
        refused({
          ...mail,
          WEBARCHI_SMTP_ALLOW_PLAINTEXT: 'true',
          WEBARCHI_SMTP_USER: 'relay',
          WEBARCHI_SMTP_PASSWORD_FILE: '/x',
        }),
      ).toThrow(/WEBARCHI_SMTP_ALLOW_PLAINTEXT/);
      expect(
        loadConfig({ ...mail, WEBARCHI_SMTP_ALLOW_PLAINTEXT: 'true' }).mail?.allowPlaintext,
      ).toBe(true);
      expect(refused({ ...mail, WEBARCHI_MAIL_FROM: '' })).toThrow(/WEBARCHI_MAIL_FROM/);
      expect(refused({ ...mail, WEBARCHI_MAIL_FROM: 'not an address' })).toThrow(ConfigError);
      expect(refused({ ...mail, WEBARCHI_PUBLIC_WEB_URL: '' })).toThrow(/WEBARCHI_PUBLIC_WEB_URL/);
      expect(refused({ WEBARCHI_SMTP_USER: 'relay', WEBARCHI_SMTP_PASSWORD_FILE: '/x' })).toThrow(
        /needs WEBARCHI_SMTP_URL/,
      );
      // A stack's secret file alone, without a transport or a user, is harmless.
      expect(
        loadConfig({ WEBARCHI_SMTP_PASSWORD_FILE: '/run/secrets/smtp_password' }).mail,
      ).toBeUndefined();
      expect(
        loadConfig({ ...mail, WEBARCHI_SMTP_PASSWORD_FILE: '/run/secrets/smtp_password' }).mail
          ?.user,
      ).toBeUndefined();
      expect(refused({ WEBARCHI_BOOTSTRAP_ADMIN_EMAIL: 'admin' })).toThrow(ConfigError);
    });
  });
});
