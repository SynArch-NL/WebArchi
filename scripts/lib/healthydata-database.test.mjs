import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { composeBlock, composeService, composeValue, unquote } from './compose-text.mjs';
import {
  DATABASE_ROLE,
  DATABASE_SSL_MODE,
  checkDatabaseConnections,
  checkDatabaseTls,
  hasCommonName,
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

    it('keep the password and DB_SSL while HealthyData main still needs them', () => {
      expect(value(dbEnv, 'DB_SSL')).toBe('true');
      expect(value(dbEnv, 'DB_PASSWORD')).toBe(`webarchi-${stack}`);
      expect(value(schema, 'PGPASSWORD')).toBe(`webarchi-${stack}`);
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
