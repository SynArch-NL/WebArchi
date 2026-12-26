import { describe, expect, it } from 'vitest';

import { userIri } from '@webarchi/core';
import { ON_BEHALF_OF_MAX_LENGTH } from '@webarchi/healthydata-client';

import { ConfigError, loadConfig, startSummary } from '../src/config.ts';

describe('loadConfig', () => {
  it('uses development defaults that point at the smoke-stack Trilibre', () => {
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
    for (const value of ['nginx', '10.231.17.0/33', '10.231.17.0/24/8', '::1/129', '192.0.2.0/x']) {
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

  describe('the Trilibre client certificate (plan W5)', () => {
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

  describe("the length of an actor's IRI under the base IRI (#327)", () => {
    const USER_ID = '0f8fad5b-d9cb-469f-a165-708677289501';
    const baseOf = (length: number) => {
      const base = `https://example.org/${'x'.repeat(length - 21)}/`;
      expect(base).toHaveLength(length);
      return base;
    };

    it("takes the longest base IRI whose user's IRI still fits x-on-behalf-of, and no longer one", () => {
      const longest = loadConfig({ WEBARCHI_SEMANTIC_BASE_IRI: baseOf(215) });
      expect(userIri(longest.semanticBaseIri, USER_ID)).toHaveLength(ON_BEHALF_OF_MAX_LENGTH);
      // 216 to 244 characters fit the system actor's IRI and not a user's: every HealthyData call
      // of a signed-in request would fail, so the app-api does not start.
      for (const length of [216, 230, 244]) {
        const load = () => loadConfig({ WEBARCHI_SEMANTIC_BASE_IRI: baseOf(length) });
        expect(load, String(length)).toThrow(ConfigError);
        expect(load, String(length)).toThrow(
          new RegExp(
            `^WEBARCHI_SEMANTIC_BASE_IRI gives a user's actor IRI of ${String(length + 41)} characters, ` +
              "more than the 256 of Trilibre's x-on-behalf-of: the base IRI is at most 215 " +
              'characters, in its URI form$',
          ),
        );
      }
    });

    it('measures the URI form, which is what is sent', () => {
      // Each "ä" is six characters in the URI form: 20 + 6 × 33 + 1 = 219 characters.
      const load = () =>
        loadConfig({ WEBARCHI_SEMANTIC_BASE_IRI: `https://example.org/${'ä'.repeat(33)}/` });
      expect(load).toThrow(/WEBARCHI_SEMANTIC_BASE_IRI gives a user's actor IRI of 260 characters/);
      expect(
        loadConfig({ WEBARCHI_SEMANTIC_BASE_IRI: `https://example.org/${'ä'.repeat(32)}/` })
          .systemActor,
      ).toHaveLength(20 + 6 * 32 + 1 + 'actor/system'.length);
    });
  });

  describe("the mail transport and the first admin's address (ADR-0017)", () => {
    /** The SMTP transport of a configuration, which the test expects. */
    const smtpOf = (config: ReturnType<typeof loadConfig>) => {
      if (config.mail?.transport !== 'smtp') {
        throw new Error('expected the SMTP transport');
      }
      return config.mail;
    };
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
      const smtp = smtpOf(config);
      expect(smtp.smtpUrl.href).toBe('smtp://mailpit:1025');
      expect(smtp.allowPlaintext).toBe(false);
      expect(smtp.user).toBe('relay');
      expect(smtp.passwordFile).toBe('/run/secrets/smtp_password');
      expect(smtp.from).toBe('WebArchi <webarchi@example.org>');
      expect(smtp.publicWebUrl.href).toBe('https://web.example:5274/');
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
        smtpOf(loadConfig({ ...mail, WEBARCHI_SMTP_ALLOW_PLAINTEXT: 'true' })).allowPlaintext,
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
        smtpOf(loadConfig({ ...mail, WEBARCHI_SMTP_PASSWORD_FILE: '/run/secrets/smtp_password' }))
          .user,
      ).toBeUndefined();
      expect(refused({ WEBARCHI_BOOTSTRAP_ADMIN_EMAIL: 'admin' })).toThrow(ConfigError);
    });

    const graph = {
      WEBARCHI_MAIL_GRAPH_TENANT_ID: '72f988bf-86f1-41af-91ab-2d7cd011db47',
      WEBARCHI_MAIL_GRAPH_CLIENT_ID: '0b2b1d6e-3c4f-4a5b-9c8d-7e6f5a4b3c2d',
      WEBARCHI_MAIL_GRAPH_CLIENT_SECRET_FILE: '/run/secrets/mail_graph_client_secret',
      WEBARCHI_MAIL_FROM: 'WebArchi <WebArchi@Example.org>',
      WEBARCHI_PUBLIC_WEB_URL: 'https://web.example:5273',
    };

    it('reads Microsoft Graph as the transport, with the sender as the mailbox (decision 9.8)', () => {
      const config = loadConfig(graph);
      expect(config.mail).toEqual({
        transport: 'graph',
        tenantId: graph.WEBARCHI_MAIL_GRAPH_TENANT_ID,
        clientId: graph.WEBARCHI_MAIL_GRAPH_CLIENT_ID,
        clientSecretFile: '/run/secrets/mail_graph_client_secret',
        from: 'webarchi@example.org',
        publicWebUrl: new URL('https://web.example:5273'),
      });
      expect(
        loadConfig({ ...graph, WEBARCHI_MAIL_GRAPH_TENANT_ID: 'tenant.example.org' }).mail,
      ).toMatchObject({ transport: 'graph', tenantId: 'tenant.example.org' });
    });

    it('refuses Microsoft Graph incomplete, malformed, or beside SMTP', () => {
      const refused = (env: Record<string, string>) => () => loadConfig(env);
      expect(refused({ ...graph, WEBARCHI_MAIL_GRAPH_CLIENT_ID: '' })).toThrow(
        /WEBARCHI_MAIL_GRAPH_CLIENT_ID/,
      );
      expect(refused({ ...graph, WEBARCHI_MAIL_GRAPH_CLIENT_ID: 'not-a-guid' })).toThrow(
        /WEBARCHI_MAIL_GRAPH_CLIENT_ID/,
      );
      expect(refused({ ...graph, WEBARCHI_MAIL_GRAPH_TENANT_ID: 'not a tenant' })).toThrow(
        /WEBARCHI_MAIL_GRAPH_TENANT_ID/,
      );
      expect(refused({ ...graph, WEBARCHI_MAIL_GRAPH_CLIENT_SECRET_FILE: '' })).toThrow(
        /WEBARCHI_MAIL_GRAPH_CLIENT_SECRET_FILE/,
      );
      expect(refused({ ...graph, WEBARCHI_MAIL_FROM: '' })).toThrow(/WEBARCHI_MAIL_FROM/);
      expect(refused({ ...graph, WEBARCHI_PUBLIC_WEB_URL: '' })).toThrow(/WEBARCHI_PUBLIC_WEB_URL/);
      expect(refused({ ...graph, WEBARCHI_SMTP_URL: 'smtp://relay.example:587' })).toThrow(
        /two transports/,
      );
      // Half-migrated settings of the other transport are refused too, a malformed one included.
      expect(refused({ ...graph, WEBARCHI_SMTP_USER: 'relay' })).toThrow(/two transports/);
      expect(refused({ ...graph, WEBARCHI_SMTP_ALLOW_PLAINTEXT: 'true' })).toThrow(
        /two transports/,
      );
      expect(refused({ ...graph, WEBARCHI_SMTP_ALLOW_PLAINTEXT: 'yes-please' })).toThrow(
        /WEBARCHI_SMTP_ALLOW_PLAINTEXT/,
      );
      expect(
        refused({ WEBARCHI_MAIL_GRAPH_CLIENT_ID: graph.WEBARCHI_MAIL_GRAPH_CLIENT_ID }),
      ).toThrow(/needs WEBARCHI_MAIL_GRAPH_TENANT_ID/);
      // A stack's secret file alone is harmless.
      expect(
        loadConfig({ WEBARCHI_MAIL_GRAPH_CLIENT_SECRET_FILE: '/run/secrets/x' }).mail,
      ).toBeUndefined();
    });
  });
});

describe('single sign-on (iteration 20b)', () => {
  const sso = {
    WEBARCHI_OIDC_ISSUER: 'https://login.example/tenant/v2.0',
    WEBARCHI_OIDC_CLIENT_ID: 'webarchi-client',
    WEBARCHI_OIDC_CLIENT_SECRET_FILE: '/run/secrets/oidc_client_secret',
    WEBARCHI_PUBLIC_WEB_URL: 'https://web.example:5273',
  };

  it('refuses a web address over plain http with a provider, unless the allowance says so', () => {
    expect(() =>
      loadConfig({ ...sso, WEBARCHI_PUBLIC_WEB_URL: 'http://web.example:5272' }),
    ).toThrow(/WEBARCHI_PUBLIC_WEB_URL must be https/);
    expect(
      loadConfig({
        ...sso,
        WEBARCHI_PUBLIC_WEB_URL: 'http://web.example:5272',
        WEBARCHI_OIDC_ALLOW_HTTP: 'true',
      }).oidc?.publicWebUrl.href,
    ).toBe('http://web.example:5272/');
  });

  it('has no provider and the local login on by default', () => {
    const config = loadConfig({});
    expect(config.oidc).toBeUndefined();
    expect(config.localLogin).toBe(true);
  });

  it("reads the provider with the issuer's well-known document, no provisioning, and a name", () => {
    const config = loadConfig(sso);
    expect(config.oidc).toEqual({
      issuer: 'https://login.example/tenant/v2.0',
      discoveryUrl: new URL('https://login.example/tenant/v2.0/.well-known/openid-configuration'),
      clientId: 'webarchi-client',
      publicWebUrl: new URL('https://web.example:5273'),
      clientSecretFile: '/run/secrets/oidc_client_secret',
      name: 'Single sign-on',
      provision: 'none',
      allowHttp: false,
    });
    expect(
      loadConfig({
        ...sso,
        WEBARCHI_OIDC_DISCOVERY_URL: 'https://discovery.example/openid-configuration',
        WEBARCHI_OIDC_NAME: 'Microsoft',
        WEBARCHI_OIDC_PROVISION: 'user',
        WEBARCHI_LOCAL_LOGIN: 'false',
        WEBARCHI_BOOTSTRAP_ADMIN_EMAIL: 'admin@example.org',
      }),
    ).toMatchObject({
      oidc: {
        discoveryUrl: new URL('https://discovery.example/openid-configuration'),
        name: 'Microsoft',
        provision: 'user',
      },
      localLogin: false,
    });
  });

  it("takes plain HTTP for the smoke stack's mock provider only when allowed", () => {
    const refused = (env: Record<string, string>) => () => loadConfig(env);
    expect(refused({ ...sso, WEBARCHI_OIDC_ISSUER: 'http://127.0.0.1:3012' })).toThrow(
      /WEBARCHI_OIDC_ISSUER must be https/,
    );
    expect(
      loadConfig({
        ...sso,
        WEBARCHI_OIDC_ISSUER: 'http://127.0.0.1:3012',
        WEBARCHI_OIDC_DISCOVERY_URL: 'http://oidc-mock:3012/.well-known/openid-configuration',
        WEBARCHI_OIDC_ALLOW_HTTP: 'true',
      }).oidc,
    ).toMatchObject({
      issuer: 'http://127.0.0.1:3012',
      discoveryUrl: new URL('http://oidc-mock:3012/.well-known/openid-configuration'),
      allowHttp: true,
    });
  });

  it('refuses a provider that is incomplete or malformed, and settings without a provider', () => {
    const refused = (env: Record<string, string>) => () => loadConfig(env);
    expect(refused({ ...sso, WEBARCHI_OIDC_CLIENT_ID: '' })).toThrow(/WEBARCHI_OIDC_CLIENT_ID/);
    expect(refused({ ...sso, WEBARCHI_OIDC_CLIENT_SECRET_FILE: '' })).toThrow(
      /WEBARCHI_OIDC_CLIENT_SECRET_FILE/,
    );
    // The callback and the return are under the web's address.
    expect(refused({ ...sso, WEBARCHI_PUBLIC_WEB_URL: '' })).toThrow(/WEBARCHI_PUBLIC_WEB_URL/);
    expect(refused({ ...sso, WEBARCHI_OIDC_ISSUER: 'not a url' })).toThrow(/must be a URL/);
    expect(refused({ ...sso, WEBARCHI_OIDC_ISSUER: 'https://login.example/?x=1' })).toThrow(
      /no query or fragment/,
    );
    expect(refused({ ...sso, WEBARCHI_OIDC_PROVISION: 'everyone' })).toThrow(
      /WEBARCHI_OIDC_PROVISION/,
    );
    expect(refused({ ...sso, WEBARCHI_OIDC_DISCOVERY_URL: 'ftp://x' })).toThrow(
      /WEBARCHI_OIDC_DISCOVERY_URL/,
    );
    expect(refused({ WEBARCHI_OIDC_CLIENT_ID: 'x' })).toThrow(/needs WEBARCHI_OIDC_ISSUER/);
    expect(refused({ WEBARCHI_OIDC_NAME: 'x', WEBARCHI_OIDC_PROVISION: 'none' })).toThrow(
      /need WEBARCHI_OIDC_ISSUER/,
    );
    // A stack's secret file alone is harmless.
    expect(loadConfig({ WEBARCHI_OIDC_CLIENT_SECRET_FILE: '/run/secrets/x' }).oidc).toBeUndefined();
    // Without a provider nobody but the first admin could sign in, and without the first admin's
    // address there is no break-glass.
    expect(refused({ WEBARCHI_LOCAL_LOGIN: 'false' })).toThrow(/needs WEBARCHI_OIDC_ISSUER/);
    expect(refused({ ...sso, WEBARCHI_LOCAL_LOGIN: 'false' })).toThrow(
      /needs WEBARCHI_BOOTSTRAP_ADMIN_EMAIL/,
    );
    expect(
      loadConfig({
        ...sso,
        WEBARCHI_LOCAL_LOGIN: 'false',
        WEBARCHI_BOOTSTRAP_ADMIN_EMAIL: 'admin@example.org',
      }).localLogin,
    ).toBe(false);
    expect(refused({ ...sso, WEBARCHI_LOCAL_LOGIN: 'maybe' })).toThrow(/WEBARCHI_LOCAL_LOGIN/);
  });
});

describe('what the log says of the configuration at start', () => {
  it('names the files and the addresses, and nothing without them', () => {
    expect(startSummary(loadConfig({}))).toEqual({
      healthyData: 'https://localhost:3011/',
      healthyDataClientCertificate: null,
      sessionKeyFile: null,
      sessionCookie: 'webarchi_session_dev',
      sessionCookieSecure: true,
      mail: null,
      bootstrapAdminEmail: null,
    });
    expect(
      startSummary(
        loadConfig({
          HEALTHYDATA_CLIENT_CERT_FILE: '/pki/app-api.crt',
          HEALTHYDATA_CLIENT_KEY_FILE: '/pki/app-api.key',
          WEBARCHI_SESSION_KEY_FILE: '/run/secrets/session_key',
          WEBARCHI_BOOTSTRAP_ADMIN_EMAIL: 'admin@example.org',
          WEBARCHI_SMTP_URL: 'smtps://mail.example.org:465',
          WEBARCHI_SMTP_USER: 'sender',
          WEBARCHI_SMTP_PASSWORD_FILE: '/run/secrets/smtp_password',
          WEBARCHI_MAIL_FROM: 'WebArchi <webarchi@example.org>',
          WEBARCHI_PUBLIC_WEB_URL: 'https://web.example.org',
        }),
      ),
    ).toMatchObject({
      healthyDataClientCertificate: '/pki/app-api.crt',
      sessionKeyFile: '/run/secrets/session_key',
      mail: 'smtps://mail.example.org:465',
      bootstrapAdminEmail: 'admin@example.org',
    });
  });

  it('names Microsoft Graph by the mailbox that sends', () => {
    expect(
      startSummary(
        loadConfig({
          WEBARCHI_MAIL_GRAPH_TENANT_ID: 'tenant.example.org',
          WEBARCHI_MAIL_GRAPH_CLIENT_ID: '11111111-2222-4333-8444-555555555555',
          WEBARCHI_MAIL_GRAPH_CLIENT_SECRET_FILE: '/run/secrets/mail_graph_client_secret',
          WEBARCHI_MAIL_FROM: 'webarchi@example.org',
          WEBARCHI_PUBLIC_WEB_URL: 'https://web.example.org',
        }),
      ).mail,
    ).toBe('microsoft-graph as webarchi@example.org');
  });
});
