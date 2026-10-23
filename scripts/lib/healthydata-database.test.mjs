import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { composeBlock, composeService, composeValue, unquote } from './compose-text.mjs';
import {
  DATABASE_ROLE,
  DATABASE_SSL_MODE,
  checkDatabaseConnections,
  checkDatabaseTls,
  checkHbaRules,
  hasCommonName,
  refusal,
} from './healthydata-database.mjs';
import { REPO_ROOT } from './healthydata.mjs';

const NOW = Date.parse('2026-10-23T12:00:00Z');
const inHours = (hours) => new Date(NOW + hours * 3_600_000).toISOString();

describe("HealthyData's report of its database connection (/health database.ssl)", () => {
  const ssl = {
    mode: 'verify-full',
    serverCertificateNotAfter: inHours(20),
    clientCertificateNotAfter: inHours(23.5),
  };

  it('passes verify-full with both certificates as a sidecar issues them', () => {
    expect(checkDatabaseTls({ ssl, now: NOW })).toBe(
      "verify-full; client certificate 23.5 hours left; PostgreSQL's 20 hours left",
    );
    expect(checkDatabaseTls({ ssl: { ...ssl, serverCertificateNotAfter: null }, now: NOW })).toBe(
      "verify-full; client certificate 23.5 hours left; PostgreSQL's certificate not reported yet",
    );
  });

  it('refuses another mode, a missing report, and a missing client certificate', () => {
    for (const mode of ['require', 'disable', undefined]) {
      expect(() => checkDatabaseTls({ ssl: { ...ssl, mode }, now: NOW })).toThrow(
        `not ${DATABASE_SSL_MODE}`,
      );
    }
    expect(() => checkDatabaseTls({ ssl: undefined, now: NOW })).toThrow('no database.ssl');
    expect(() =>
      checkDatabaseTls({ ssl: { ...ssl, clientCertificateNotAfter: null }, now: NOW }),
    ).toThrow('no client certificate');
  });

  it('refuses a certificate that has expired, lives longer than a day, or has no time', () => {
    expect(() =>
      checkDatabaseTls({ ssl: { ...ssl, clientCertificateNotAfter: inHours(-1) }, now: NOW }),
    ).toThrow('its client certificate expired');
    expect(() =>
      checkDatabaseTls({ ssl: { ...ssl, serverCertificateNotAfter: inHours(24 * 365) }, now: NOW }),
    ).toThrow('longer than the 24 of a sidecar certificate');
    expect(() =>
      checkDatabaseTls({ ssl: { ...ssl, clientCertificateNotAfter: 'tomorrow' }, now: NOW }),
    ).toThrow('not a time');
  });
});

describe("what PostgreSQL sees of HealthyData's connections (pg_stat_ssl)", () => {
  const connection = {
    user: 'onedb',
    address: '10.231.11.4',
    ssl: true,
    version: 'TLSv1.3',
    clientDn: '/CN=onedb',
  };

  it('finds the CN in both forms of a distinguished name, and no other', () => {
    expect(hasCommonName('/CN=onedb', 'onedb')).toBe(true);
    expect(hasCommonName('CN=onedb,O=WebArchi', 'onedb')).toBe(true);
    expect(hasCommonName('/O=WebArchi/CN=onedb', 'onedb')).toBe(true);
    expect(hasCommonName('/CN=onedb_api', 'onedb')).toBe(false);
    expect(hasCommonName('/CN=onedb.webarchi-smoke.test', 'onedb')).toBe(false);
    expect(hasCommonName(null, 'onedb')).toBe(false);
  });

  it('passes TLS connections of the role, with the client certificate when one is expected', () => {
    expect(
      checkDatabaseConnections({
        connections: [connection, { ...connection, address: '10.231.11.4' }],
        clientCertificate: true,
      }),
    ).toBe('2 of onedb from 10.231.11.4 over TLSv1.3, client certificate /CN=onedb');
    expect(
      checkDatabaseConnections({
        connections: [{ ...connection, clientDn: null }],
        clientCertificate: false,
      }),
    ).toBe('1 of onedb from 10.231.11.4 over TLSv1.3, without a client certificate');
  });

  it('refuses no connection, one without TLS, another role, and a missing certificate', () => {
    expect(() => checkDatabaseConnections({ connections: [], clientCertificate: false })).toThrow(
      'no TCP connection',
    );
    expect(() =>
      checkDatabaseConnections({
        connections: [connection, { ...connection, ssl: false, version: null }],
        clientCertificate: false,
      }),
    ).toThrow('does not use TLS');
    expect(() =>
      checkDatabaseConnections({
        connections: [{ ...connection, user: 'postgres' }],
        clientCertificate: false,
      }),
    ).toThrow(`not of the role ${DATABASE_ROLE}`);
    expect(() =>
      checkDatabaseConnections({
        connections: [{ ...connection, clientDn: null }],
        clientCertificate: true,
      }),
    ).toThrow('presents no client certificate, not CN=onedb');
    expect(() =>
      checkDatabaseConnections({
        connections: [{ ...connection, clientDn: '/CN=webarchi-app-api' }],
        clientCertificate: true,
      }),
    ).toThrow('presents the certificate /CN=webarchi-app-api');
  });
});

const STACK_FILES = {
  smoke: 'infra/docker/docker-compose.test.yml',
  preview: 'infra/docker/docker-compose.preview.yml',
};

describe.each(Object.entries(STACK_FILES))(
  "the %s stack's database connections (W5)",
  (stack, file) => {
    const compose = readFileSync(join(REPO_ROOT, file), 'utf8');
    const value = (block, name) => unquote(composeValue(block ?? '', name));
    const dbEnv = composeBlock(compose, 'x-healthydata-db-env: &healthydata-db-env');
    const healthyData = composeService(compose, 'healthydata-api');
    const dbCert = composeService(compose, 'healthydata-db-cert');
    const schema = composeService(compose, 'healthydata-schema');
    const schemaCert = composeService(compose, 'healthydata-schema-cert');
    const postgresCert = composeService(compose, 'healthydata-postgres-cert');
    const postgres = composeService(compose, 'healthydata-postgres');
    const clientSan = `onedb.webarchi-${stack}.test`;

    it('let HealthyData verify PostgreSQL by the name of its certificate, against its own root', () => {
      expect(value(dbEnv, 'DB_SSL_MODE')).toBe('verify-full');
      expect(value(dbEnv, 'DB_HOST')).toBe(value(postgresCert, 'CERT_SUBJECT'));
      expect(value(postgresCert, 'CERT_SANS')?.split(',')).toContain(value(dbEnv, 'DB_HOST'));
      expect(value(dbEnv, 'DB_SSL_CA')).toBe('/certs/root_ca.crt');
      expect(value(dbEnv, 'DB_SSL_SERVERNAME')).toBeUndefined();
    });

    it("give HealthyData a client certificate in its own host group, with the role's CN", () => {
      expect(dbCert).toContain('<<: *cert-sidecar');
      expect(value(dbCert, 'CERT_SUBJECT')).toBe(value(dbEnv, 'DB_USER'));
      expect(value(dbCert, 'CERT_SUBJECT')).toBe(DATABASE_ROLE);
      expect(value(dbCert, 'CERT_SANS')).toBe(clientSan);
      expect(value(dbCert, 'CERT_NAME')).toBe('db-client');
      expect(value(dbEnv, 'DB_SSL_CERT')).toBe('/certs/db-client.crt');
      expect(value(dbEnv, 'DB_SSL_KEY')).toBe('/certs/db-client.key');
      // The volume of HealthyData's host group, which HealthyData reads and no one else mounts.
      expect(dbCert).toContain('- healthydata_api_certs:/certs\n');
      expect(healthyData).toContain('- healthydata_api_certs:/certs:ro\n');
      expect(compose.match(/- healthydata_api_certs:/g)).toHaveLength(3);
      expect(healthyData).toMatch(/healthydata-db-cert:\n\s+condition: service_healthy/);
    });

    it("give the schema service a client certificate with its role's CN, next to its root", () => {
      expect(value(schema, 'PGSSLMODE')).toBe('verify-full');
      expect(value(schema, 'PGSSLROOTCERT')).toBe('/certs/root_ca.crt');
      expect(value(schema, 'PGSSLCERT')).toBe('/certs/tls.crt');
      expect(value(schema, 'PGSSLKEY')).toBe('/certs/tls.key');
      expect(value(schemaCert, 'CERT_SUBJECT')).toBe(value(schema, 'PGUSER'));
      expect(value(schemaCert, 'CERT_SANS')).toBe(clientSan);
      expect(value(schemaCert, 'CERT_NAME')).toBeUndefined();
      expect(schema).toContain('- healthydata_schema_certs:/certs:ro\n');
      expect(schemaCert).toContain('- healthydata_schema_certs:/certs\n');
    });

    it('log HealthyData and the schema service in by certificate alone, without a password', () => {
      expect(value(dbEnv, 'DB_SSL')).toBeUndefined();
      expect(value(dbEnv, 'DB_PASSWORD')).toBeUndefined();
      expect(value(schema, 'PGPASSWORD')).toBeUndefined();
      expect(compose).not.toMatch(/\b(DB_PASSWORD|PGPASSWORD|DB_SSL):/);
    });

    it("write pg_hba.conf from HealthyData's template for the role, from net-db only", () => {
      const subnet = /- subnet: (\S+)/.exec(composeBlock(compose, '  net-db:') ?? '')?.[1];
      expect(subnet).toMatch(/^10\.231\.1[0-9]\.0\/24$/);
      expect(value(postgres, 'API_HOST_CIDR')).toBe(subnet);
      expect(value(postgres, 'PG_HBA_API_USER')).toBe(value(dbEnv, 'DB_USER'));
      expect(value(postgres, 'PG_HBA_API_USER')).toBe(value(schema, 'PGUSER'));
      expect(value(postgres, 'PG_HBA_API_METHOD')).toBe('cert');
      expect(value(postgres, 'PG_HBA_LOCAL_METHOD')).toBe('trust');
      // The template's default database is the one both connect to.
      expect(value(postgres, 'PG_HBA_DATABASE')).toBeUndefined();
      expect(value(dbEnv, 'DB_NAME')).toBe('onedb');
      expect(value(schema, 'PGDATABASE')).toBe('onedb');
      // The owner line of HealthyData's phase 2 is not there yet (W6).
      expect(value(postgres, 'ADMIN_HOST_CIDR')).toBeUndefined();
    });
  },
);

describe('the lifetime of the database client certificate', () => {
  it('can be shortened for that sidecar alone in the smoke stack, and not in the preview', () => {
    const smoke = readFileSync(join(REPO_ROOT, STACK_FILES.smoke), 'utf8');
    const preview = readFileSync(join(REPO_ROOT, STACK_FILES.preview), 'utf8');
    expect(composeValue(composeService(smoke, 'healthydata-db-cert') ?? '', 'CERT_DURATION')).toBe(
      '${WEBARCHI_DB_CERT_DURATION:-${WEBARCHI_CERT_DURATION:-}}',
    );
    expect(preview).not.toContain('CERT_DURATION');
  });
});

describe("PostgreSQL's pg_hba.conf (W5)", () => {
  const read = (file) => readFileSync(join(REPO_ROOT, file), 'utf8');

  it("is baked into PostgreSQL's image: HealthyData's template and its init script", () => {
    const dockerfile = read('infra/docker/postgres.Dockerfile');
    expect(dockerfile).toContain('COPY pg-hba.sh /pki/pg-hba.sh\n');
    expect(dockerfile).toContain(
      'COPY --chmod=0755 30-pg-hba.sh /docker-entrypoint-initdb.d/30-pg-hba.sh\n',
    );
    expect(read('infra/docker/pki/30-pg-hba.sh')).toContain(
      'sh /pki/pg-hba.sh > "$PGDATA/pg_hba.conf"',
    );
  });

  const shell = spawnSync('sh', ['-c', 'true']).status === 0;

  it.skipIf(!shell)(
    'takes the role only over TLS with its certificate, from the subnet, in both stacks',
    () => {
      for (const [stack, file] of Object.entries(STACK_FILES)) {
        const postgres = composeService(read(file), 'healthydata-postgres') ?? '';
        const env = Object.fromEntries(
          ['API_HOST_CIDR', 'PG_HBA_API_USER', 'PG_HBA_API_METHOD', 'PG_HBA_LOCAL_METHOD'].map(
            (name) => [name, unquote(composeValue(postgres, name)) ?? ''],
          ),
        );
        const result = spawnSync('sh', [join(REPO_ROOT, 'infra/docker/pki/pg-hba.sh')], {
          encoding: 'utf8',
          env: { PATH: process.env.PATH, ...env },
        });
        expect(result.status, result.stderr).toBe(0);
        const rules = result.stdout
          .split('\n')
          .filter((line) => line.trim() !== '' && !line.startsWith('#'))
          .map((line) => line.trim().split(/\s+/).join(' '));
        expect(rules, stack).toEqual([
          'local all all trust',
          `hostssl onedb onedb ${env.API_HOST_CIDR} cert`,
          'hostnossl all all 0.0.0.0/0 reject',
          'hostnossl all all ::/0 reject',
        ]);
      }
    },
  );

  // pg_hba_file_rules as PostgreSQL 16 shows the file that pg-hba.sh writes.
  const written = [
    {
      line: 4,
      type: 'local',
      database: ['all'],
      user: ['all'],
      address: null,
      netmask: null,
      method: 'trust',
      error: null,
    },
    {
      line: 5,
      type: 'hostssl',
      database: ['onedb'],
      user: ['onedb'],
      address: '10.231.11.0',
      netmask: '255.255.255.0',
      method: 'cert',
      error: null,
    },
    {
      line: 6,
      type: 'hostnossl',
      database: ['all'],
      user: ['all'],
      address: '0.0.0.0',
      netmask: '0.0.0.0',
      method: 'reject',
      error: null,
    },
    {
      line: 7,
      type: 'hostnossl',
      database: ['all'],
      user: ['all'],
      address: '::',
      netmask: '::',
      method: 'reject',
      error: null,
    },
  ];

  it('passes the file that the template writes, as PostgreSQL reads it', () => {
    expect(checkHbaRules({ rules: written })).toBe(
      'hostssl onedb onedb 10.231.11.0/255.255.255.0 cert; hostnossl reject for IPv4 and IPv6',
    );
  });

  it("refuses the image's default, a password line, another role, and an unreadable line", () => {
    const imageDefault = [
      { ...written[0], line: 1 },
      {
        line: 2,
        type: 'host',
        database: ['all'],
        user: ['all'],
        address: '127.0.0.1',
        netmask: '255.255.255.255',
        method: 'trust',
        error: null,
      },
      {
        line: 3,
        type: 'host',
        database: ['all'],
        user: ['all'],
        address: '0.0.0.0',
        netmask: '0.0.0.0',
        method: 'scram-sha-256',
        error: null,
      },
    ];
    expect(() => checkHbaRules({ rules: imageDefault })).toThrow(
      'pg_hba.conf line 2 (host all all 127.0.0.1 trust) lets a TCP connection in',
    );
    expect(() =>
      checkHbaRules({
        rules: written.map((rule) =>
          rule.line === 5 ? { ...rule, method: 'scram-sha-256' } : rule,
        ),
      }),
    ).toThrow('line 5 (hostssl onedb onedb 10.231.11.0 scram-sha-256)');
    expect(() =>
      checkHbaRules({
        rules: written.map((rule) =>
          rule.line === 5 ? { ...rule, user: ['onedb', 'postgres'] } : rule,
        ),
      }),
    ).toThrow('lets a TCP connection in other than onedb');
    expect(() =>
      checkHbaRules({
        rules: [
          ...written,
          { ...written[1], line: 8, method: null, error: 'invalid authentication method "certs"' },
        ],
      }),
    ).toThrow('cannot read pg_hba.conf line 8: invalid authentication method');
  });

  it('refuses a file without the certificate line or without a refusal for IPv6', () => {
    expect(() => checkHbaRules({ rules: written.filter((rule) => rule.line !== 5) })).toThrow(
      'no hostssl line for onedb with cert',
    );
    expect(() => checkHbaRules({ rules: written.filter((rule) => rule.line !== 7) })).toThrow(
      'does not refuse TCP without TLS from ::/::',
    );
    // A refusal from part of the addresses only (a typo in the mask) is not one from everywhere.
    const narrow = written.map((rule) =>
      rule.line === 6
        ? { ...rule, netmask: '255.0.0.0' }
        : rule.line === 7
          ? { ...rule, netmask: 'ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff' }
          : rule,
    );
    expect(() => checkHbaRules({ rules: narrow })).toThrow(
      'does not refuse TCP without TLS from 0.0.0.0/0.0.0.0',
    );
  });

  it("recognises PostgreSQL's refusals, and nothing else, in psql's output", () => {
    expect(
      refusal(
        'disable',
        'psql: error: connection to server at "postgres.webarchi-smoke.test" (10.231.11.2), port 5432 failed: FATAL:  pg_hba.conf rejects connection for host "10.231.11.2", user "onedb", database "onedb", no encryption\n',
      ),
    ).toBe(
      'pg_hba.conf rejects connection for host "10.231.11.2", user "onedb", database "onedb", no encryption',
    );
    expect(
      refusal(
        'verify-full',
        'psql: error: connection to server at "postgres.webarchi-smoke.test" (10.231.11.2), port 5432 failed: FATAL:  connection requires a valid client certificate\n',
      ),
    ).toBe('connection requires a valid client certificate');
    expect(
      refusal(
        'disable',
        'psql: error: could not translate host name "postgres.webarchi-smoke.test" to address',
      ),
    ).toBeUndefined();
    expect(
      refusal('verify-full', 'FATAL:  pg_hba.conf rejects connection for host'),
    ).toBeUndefined();
  });
});
