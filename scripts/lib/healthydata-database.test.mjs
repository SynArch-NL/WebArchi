import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { composeBlock, composeService, composeValue, unquote } from './compose-text.mjs';
import {
  BOOTSTRAP_ROLE,
  DATABASE_ROLE,
  DATABASE_SSL_MODE,
  INSUFFICIENT_PRIVILEGE,
  OWNER_ROLE,
  POSTGRES_PASSWORD_PLACEHOLDER,
  ROLE_FILES,
  ROLE_PROBES,
  SMOKE_POSTGRES_PASSWORD,
  TCP_ROLES,
  checkDatabaseConnections,
  checkDatabaseRoles,
  checkDatabaseTls,
  checkHbaRules,
  checkRolePrivileges,
  checkSchemaRun,
  hasCommonName,
  missingForRoles,
  missingRoleFiles,
  parseHbaFile,
  postgresDataVolume,
  postgresPassword,
  postgresPasswordFile,
  refusal,
} from './healthydata-database.mjs';
import { REPO_ROOT, STACKS } from './healthydata.mjs';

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

describe('the database roles (W6)', () => {
  it("are HealthyData's phase 2 roles, and the bootstrap superuser is neither", () => {
    expect(DATABASE_ROLE).toBe('onedb_api');
    expect(OWNER_ROLE).toBe('onedb_owner');
    expect(BOOTSTRAP_ROLE).toBe('onedb');
    expect(TCP_ROLES).toEqual(['onedb_api', 'onedb_owner']);
  });
});

describe("what PostgreSQL sees of HealthyData's connections (pg_stat_ssl)", () => {
  const connection = {
    user: 'onedb_api',
    address: '10.231.11.4',
    ssl: true,
    version: 'TLSv1.3',
    clientDn: '/CN=onedb_api',
  };

  it('finds the CN in both forms of a distinguished name, and no other', () => {
    expect(hasCommonName('/CN=onedb', 'onedb')).toBe(true);
    expect(hasCommonName('CN=onedb,O=WebArchi', 'onedb')).toBe(true);
    expect(hasCommonName('/O=WebArchi/CN=onedb', 'onedb')).toBe(true);
    expect(hasCommonName('/CN=onedb_api', 'onedb')).toBe(false);
    expect(hasCommonName('/CN=onedb', 'onedb_api')).toBe(false);
    expect(hasCommonName('/CN=onedb.webarchi-smoke.test', 'onedb')).toBe(false);
    expect(hasCommonName(null, 'onedb')).toBe(false);
  });

  it('passes TLS connections of the role, with the client certificate when one is expected', () => {
    expect(
      checkDatabaseConnections({
        connections: [connection, { ...connection, address: '10.231.11.4' }],
        clientCertificate: true,
      }),
    ).toBe('2 of onedb_api from 10.231.11.4 over TLSv1.3, client certificate /CN=onedb_api');
    expect(
      checkDatabaseConnections({
        connections: [{ ...connection, clientDn: null }],
        clientCertificate: false,
      }),
    ).toBe('1 of onedb_api from 10.231.11.4 over TLSv1.3, without a client certificate');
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
    // The bootstrap superuser, as HealthyData logged in until W6.
    expect(() =>
      checkDatabaseConnections({
        connections: [{ ...connection, user: 'onedb', clientDn: '/CN=onedb' }],
        clientCertificate: true,
      }),
    ).toThrow('the connection of onedb from 10.231.11.4 is not of the role onedb_api');
    expect(() =>
      checkDatabaseConnections({
        connections: [{ ...connection, clientDn: null }],
        clientCertificate: true,
      }),
    ).toThrow('presents no client certificate, not CN=onedb_api');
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
  "the %s stack's database connections (W5, W6)",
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
    const domain = `webarchi-${stack}.test`;

    it('let HealthyData verify PostgreSQL by the name of its certificate, against its own root', () => {
      expect(value(dbEnv, 'DB_SSL_MODE')).toBe('verify-full');
      expect(value(dbEnv, 'DB_HOST')).toBe(value(postgresCert, 'CERT_SUBJECT'));
      expect(value(postgresCert, 'CERT_SANS')?.split(',')).toContain(value(dbEnv, 'DB_HOST'));
      expect(value(dbEnv, 'DB_SSL_CA')).toBe('/certs/root_ca.crt');
      expect(value(dbEnv, 'DB_SSL_SERVERNAME')).toBeUndefined();
    });

    it('give HealthyData onedb_api and a client certificate in its own host group, with that CN', () => {
      expect(value(dbEnv, 'DB_USER')).toBe(DATABASE_ROLE);
      expect(dbCert).toContain('<<: *cert-sidecar');
      expect(value(dbCert, 'CERT_SUBJECT')).toBe(value(dbEnv, 'DB_USER'));
      expect(value(dbCert, 'CERT_SANS')).toBe(`onedb-api.${domain}`);
      expect(value(dbCert, 'CERT_NAME')).toBe('db-client');
      expect(value(dbEnv, 'DB_SSL_CERT')).toBe('/certs/db-client.crt');
      expect(value(dbEnv, 'DB_SSL_KEY')).toBe('/certs/db-client.key');
      // The volume of HealthyData's host group, which HealthyData reads and no one else mounts.
      expect(dbCert).toContain('- healthydata_api_certs:/certs\n');
      expect(healthyData).toContain('- healthydata_api_certs:/certs:ro\n');
      expect(compose.match(/- healthydata_api_certs:/g)).toHaveLength(3);
      expect(healthyData).toMatch(/healthydata-db-cert:\n\s+condition: service_healthy/);
    });

    it('let the schema service log in as onedb_owner with a client certificate of that CN', () => {
      expect(value(schema, 'PGUSER')).toBe(OWNER_ROLE);
      expect(value(schema, 'PGSSLMODE')).toBe('verify-full');
      expect(value(schema, 'PGSSLROOTCERT')).toBe('/certs/root_ca.crt');
      expect(value(schema, 'PGSSLCERT')).toBe('/certs/tls.crt');
      expect(value(schema, 'PGSSLKEY')).toBe('/certs/tls.key');
      expect(value(schemaCert, 'CERT_SUBJECT')).toBe(value(schema, 'PGUSER'));
      expect(value(schemaCert, 'CERT_SANS')).toBe(`onedb-owner.${domain}`);
      expect(value(schemaCert, 'CERT_NAME')).toBeUndefined();
      expect(schema).toContain('- healthydata_schema_certs:/certs:ro\n');
      expect(schemaCert).toContain('- healthydata_schema_certs:/certs\n');
      // HealthyData starts once the schema service has applied the schema.
      expect(healthyData).toMatch(
        /healthydata-schema:\n\s+condition: service_completed_successfully/,
      );
    });

    it('let the schema service apply the schema, say as whom, and analyze the public schema', () => {
      const lines = (composeBlock(schema ?? '', '      - >-') ?? '')
        .split('\n')
        .map((line) => line.trim());
      expect(schema).toContain('    command:\n      - sh\n      - -c\n      - >-\n');
      expect(lines.join(' ').trim()).toBe(
        "psql -v ON_ERROR_STOP=1 -q -A -t -f '/healthydata-sql/OneDB Postgres.sql' " +
          `-c "SELECT format('schema applied as %s with %s', current_user, coalesce(client_dn, ` +
          `'no client certificate')) FROM pg_stat_ssl WHERE pid = pg_backend_pid()" ` +
          '&& vacuumdb --analyze-only --schema=public --quiet',
      );
      expect(schema).toContain('- ../../.cache/healthydata/sql:/healthydata-sql:ro\n');
    });

    it('log HealthyData and the schema service in by certificate alone, without a password', () => {
      expect(value(dbEnv, 'DB_SSL')).toBeUndefined();
      expect(value(dbEnv, 'DB_PASSWORD')).toBeUndefined();
      expect(value(schema, 'PGPASSWORD')).toBeUndefined();
      expect(compose).not.toMatch(/\b(DB_PASSWORD|PGPASSWORD|DB_SSL):/);
    });

    it("take the bootstrap superuser's password from scripts/stack.mjs, and no other", () => {
      const action = stack === 'smoke' ? 'test:up' : 'preview:update';
      expect(value(postgres, 'POSTGRES_USER')).toBe(BOOTSTRAP_ROLE);
      expect(value(postgres, 'POSTGRES_PASSWORD')).toBe(
        `\${WEBARCHI_POSTGRES_PASSWORD:?start via pnpm stack:${action}}`,
      );
      // Every password of the file is a variable that scripts/stack.mjs sets, or a secret's file.
      const passwords = [...compose.matchAll(/^\s+([A-Z_]*PASSWORD[A-Z_]*): (.*)$/gm)];
      expect(passwords.length).toBeGreaterThan(0);
      for (const [, name, assigned] of passwords) {
        expect(assigned, name).toMatch(
          name.endsWith('_FILE') ? /^\/run\/secrets\// : /^\$\{WEBARCHI_[A-Z_]+:\?/,
        );
      }
    });

    it("give PostgreSQL HealthyData's SQL files for the init scripts of a new volume", () => {
      expect(postgres).toContain('- ../../.cache/healthydata/sql:/workspace/sql:ro\n');
      expect(value(postgres, 'POSTGRES_DB')).toBe('onedb');
    });

    it('call PostgreSQL healthy only once it listens on TCP, after the init scripts', () => {
      const healthcheck = composeBlock(postgres ?? '', '    healthcheck:') ?? '';
      expect(healthcheck).toContain(
        `'pg_isready -U onedb -d onedb && test -n "$$(psql -U onedb -d onedb -XAtc ''SHOW listen_addresses'')"'`,
      );
      expect(schema).toMatch(/healthydata-postgres:\n\s+condition: service_healthy/);
    });

    it("write pg_hba.conf from HealthyData's template for both roles, from net-db only", () => {
      const subnet = /- subnet: (\S+)/.exec(composeBlock(compose, '  net-db:') ?? '')?.[1];
      expect(subnet).toMatch(/^10\.231\.1[0-9]\.0\/24$/);
      expect(value(postgres, 'API_HOST_CIDR')).toBe(subnet);
      expect(value(postgres, 'PG_HBA_API_USER')).toBe(value(dbEnv, 'DB_USER'));
      expect(value(postgres, 'PG_HBA_API_METHOD')).toBe('cert');
      // The schema service connects from net-db too; the role in its certificate tells it apart.
      expect(value(postgres, 'ADMIN_HOST_CIDR')).toBe(subnet);
      expect(value(postgres, 'PG_HBA_OWNER_USER')).toBe(value(schema, 'PGUSER'));
      expect(value(postgres, 'PG_HBA_OWNER_METHOD')).toBe('cert');
      expect(value(postgres, 'PG_HBA_LOCAL_METHOD')).toBe('trust');
      // The template's default database is the one both connect to.
      expect(value(postgres, 'PG_HBA_DATABASE')).toBeUndefined();
      expect(value(dbEnv, 'DB_NAME')).toBe('onedb');
      expect(value(schema, 'PGDATABASE')).toBe('onedb');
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

describe("PostgreSQL's init scripts (W5, W6)", () => {
  const read = (file) => readFileSync(join(REPO_ROOT, file), 'utf8');

  it("are baked into PostgreSQL's image, executable, in HealthyData's order", () => {
    const dockerfile = read('infra/docker/postgres.Dockerfile');
    expect(dockerfile).toContain('COPY pg-hba.sh /pki/pg-hba.sh\n');
    const copies = [...dockerfile.matchAll(/^COPY --chmod=0755 (\S+) (\S+)$/gm)].map(
      ([, source, target]) => [source, target],
    );
    expect(copies).toEqual(
      ['10-onedb-schema.sh', '20-onedb-roles.sh', '30-pg-hba.sh'].map((name) => [
        name,
        `/docker-entrypoint-initdb.d/${name}`,
      ]),
    );
  });

  it("apply the schema, then HealthyData's role files, then write pg_hba.conf", () => {
    expect(read('infra/docker/pki/10-onedb-schema.sh')).toContain(
      '-f "/workspace/sql/OneDB Postgres.sql"',
    );
    const roles = read('infra/docker/pki/20-onedb-roles.sh');
    expect(roles).toMatch(
      /-f "\/workspace\/sql\/OneDB Owner Role\.sql" \\\n\s+-f "\/workspace\/sql\/OneDB API Role\.sql"/,
    );
    expect(read('infra/docker/pki/30-pg-hba.sh')).toContain(
      'sh /pki/pg-hba.sh > "$PGDATA/pg_hba.conf"',
    );
  });

  it('name the role files that scripts/stack.mjs requires of HealthyData, in their order', () => {
    const files = [
      ...read('infra/docker/pki/20-onedb-roles.sh').matchAll(/-f "\/workspace\/sql\/([^"]+)"/g),
    ];
    expect(files.map((match) => match[1])).toEqual(ROLE_FILES);
    const sql = mkdtempSync(join(tmpdir(), 'webarchi-sql-'));
    try {
      expect(missingRoleFiles(sql)).toEqual(ROLE_FILES);
      writeFileSync(join(sql, 'OneDB Owner Role.sql'), '');
      expect(missingRoleFiles(sql)).toEqual(['OneDB API Role.sql']);
      writeFileSync(join(sql, 'OneDB API Role.sql'), '');
      expect(missingRoleFiles(sql)).toEqual([]);
    } finally {
      rmSync(sql, { recursive: true, force: true });
    }
  });
});

describe("HealthyData's pool of connections to PostgreSQL (performance plan F7, #249)", () => {
  it.each(Object.entries(STACKS))(
    'keeps an idle connection for 10 minutes in the %s stack',
    (_stack, { composeFile }) => {
      const healthyData = composeService(readFileSync(composeFile, 'utf8'), 'healthydata-api');
      expect(unquote(composeValue(healthyData ?? '', 'DB_IDLE_TIMEOUT_MS'))).toBe('600000');
    },
  );
});

describe("PostgreSQL's pg_hba.conf (W5, W6)", () => {
  const read = (file) => readFileSync(join(REPO_ROOT, file), 'utf8');
  const shell = spawnSync('sh', ['-c', 'true']).status === 0;

  it.skipIf(!shell)(
    'takes each role only over TLS with its certificate, from the subnet, in both stacks',
    () => {
      for (const [stack, file] of Object.entries(STACK_FILES)) {
        const postgres = composeService(read(file), 'healthydata-postgres') ?? '';
        const env = Object.fromEntries(
          [
            'API_HOST_CIDR',
            'PG_HBA_API_USER',
            'PG_HBA_API_METHOD',
            'ADMIN_HOST_CIDR',
            'PG_HBA_OWNER_USER',
            'PG_HBA_OWNER_METHOD',
            'PG_HBA_LOCAL_METHOD',
          ].map((name) => [name, unquote(composeValue(postgres, name)) ?? '']),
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
          `hostssl onedb onedb_api ${env.API_HOST_CIDR} cert`,
          `hostssl onedb onedb_owner ${env.ADMIN_HOST_CIDR} cert`,
          'hostnossl all all 0.0.0.0/0 reject',
          'hostnossl all all ::/0 reject',
        ]);
      }
    },
  );

  // pg_hba_file_rules as PostgreSQL 16 shows the file that pg-hba.sh writes.
  const line = (number, type, user, address, netmask, method) => ({
    line: number,
    type,
    database: [type === 'hostssl' ? 'onedb' : 'all'],
    user: [user],
    address,
    netmask,
    method,
    error: null,
  });
  const written = [
    line(4, 'local', 'all', null, null, 'trust'),
    line(5, 'hostssl', 'onedb_api', '10.231.11.0', '255.255.255.0', 'cert'),
    line(6, 'hostssl', 'onedb_owner', '10.231.11.0', '255.255.255.0', 'cert'),
    line(7, 'hostnossl', 'all', '0.0.0.0', '0.0.0.0', 'reject'),
    line(8, 'hostnossl', 'all', '::', '::', 'reject'),
  ];
  const without = (number) => written.filter((rule) => rule.line !== number);
  const changed = (number, change) =>
    written.map((rule) => (rule.line === number ? { ...rule, ...change } : rule));

  it('passes the file that the template writes, as PostgreSQL reads it', () => {
    expect(checkHbaRules({ rules: written })).toBe(
      'hostssl onedb onedb_api 10.231.11.0/255.255.255.0 cert, ' +
        'hostssl onedb onedb_owner 10.231.11.0/255.255.255.0 cert; ' +
        'hostnossl reject for IPv4 and IPv6',
    );
  });

  it("refuses the image's default, a password line, another role, and an unreadable line", () => {
    const imageDefault = [
      { ...written[0], line: 1 },
      line(2, 'host', 'all', '127.0.0.1', '255.255.255.255', 'trust'),
      line(3, 'host', 'all', '0.0.0.0', '0.0.0.0', 'scram-sha-256'),
    ];
    expect(() => checkHbaRules({ rules: imageDefault })).toThrow(
      'pg_hba.conf line 2 (host all all 127.0.0.1 trust) lets a TCP connection in',
    );
    expect(() => checkHbaRules({ rules: changed(5, { method: 'scram-sha-256' }) })).toThrow(
      'line 5 (hostssl onedb onedb_api 10.231.11.0 scram-sha-256)',
    );
    expect(() => checkHbaRules({ rules: changed(6, { user: ['onedb_owner', 'onedb'] }) })).toThrow(
      'lets a TCP connection in other than onedb_api or onedb_owner',
    );
    expect(() =>
      checkHbaRules({
        rules: [...written, { ...written[1], line: 9, method: null, error: 'invalid method' }],
      }),
    ).toThrow('cannot read pg_hba.conf line 9: invalid method');
  });

  it("refuses W5's file, whose line is the bootstrap superuser's", () => {
    const w5 = [
      ...without(6).map((rule) => (rule.line === 5 ? { ...rule, user: ['onedb'] } : rule)),
    ];
    expect(() => checkHbaRules({ rules: w5 })).toThrow(
      'line 5 (hostssl onedb onedb 10.231.11.0 cert) lets a TCP connection in other than onedb_api',
    );
  });

  it('refuses a file without a role line or without a refusal for IPv6', () => {
    expect(() => checkHbaRules({ rules: without(5) })).toThrow(
      'no hostssl line for onedb_api with cert',
    );
    expect(() => checkHbaRules({ rules: without(6) })).toThrow(
      'no hostssl line for onedb_owner with cert',
    );
    expect(() => checkHbaRules({ rules: without(8) })).toThrow(
      'does not refuse TCP without TLS from ::/::',
    );
    // A refusal from part of the addresses only (a typo in the mask) is not one from everywhere.
    const narrow = changed(7, { netmask: '255.0.0.0' });
    expect(() => checkHbaRules({ rules: narrow })).toThrow(
      'does not refuse TCP without TLS from 0.0.0.0/0.0.0.0',
    );
  });

  it("recognises PostgreSQL's refusal for what a login lacks, and nothing else", () => {
    const failed =
      'psql: error: connection to server at "postgres.webarchi-smoke.test" (10.231.11.2), port 5432 failed: FATAL:  ';
    expect(
      refusal(
        'tls',
        `${failed}pg_hba.conf rejects connection for host "10.231.11.2", user "onedb_api", database "onedb", no encryption\n`,
      ),
    ).toBe(
      'pg_hba.conf rejects connection for host "10.231.11.2", user "onedb_api", database "onedb", no encryption',
    );
    expect(
      refusal('certificate', `${failed}connection requires a valid client certificate\n`),
    ).toBe('connection requires a valid client certificate');
    expect(
      refusal(
        'line',
        `${failed}no pg_hba.conf entry for host "10.231.11.2", user "onedb", database "onedb", SSL encryption\n`,
      ),
    ).toBe(
      'no pg_hba.conf entry for host "10.231.11.2", user "onedb", database "onedb", SSL encryption',
    );
    expect(
      refusal('tls', 'psql: error: could not translate host name "postgres.webarchi-smoke.test"'),
    ).toBeUndefined();
    // The superuser refused for a missing certificate would still have a line of its own.
    expect(
      refusal('line', `${failed}connection requires a valid client certificate`),
    ).toBeUndefined();
    expect(refusal('certificate', `${failed}no pg_hba.conf entry for host`)).toBeUndefined();
    expect(
      refusal('certificate', `${failed}pg_hba.conf rejects connection for host`),
    ).toBeUndefined();
  });
});

describe('what the roles are and may do (W6)', () => {
  const role = (name) => ({
    name,
    login: true,
    superuser: false,
    createRole: false,
    createDb: false,
    replication: false,
    bypassRls: false,
    password: false,
  });
  const state = {
    roles: [role('onedb_api'), role('onedb_owner')],
    databaseOwner: 'onedb_owner',
    relations: 41,
    otherOwners: [],
  };

  it("passes the roles as HealthyData's role files make them", () => {
    expect(checkDatabaseRoles(state)).toBe(
      'onedb_api and onedb_owner log in without a password, and neither is a superuser or may ' +
        'create roles or databases; the database and its 41 relations belong to onedb_owner',
    );
  });

  it('refuses a missing role, a password, an attribute, and objects of another owner', () => {
    expect(() => checkDatabaseRoles({ ...state, roles: [role('onedb_api')] })).toThrow(
      'PostgreSQL has no role onedb_owner',
    );
    expect(() =>
      checkDatabaseRoles({
        ...state,
        roles: [{ ...role('onedb_api'), password: true }, role('onedb_owner')],
      }),
    ).toThrow('onedb_api has a password');
    expect(() =>
      checkDatabaseRoles({
        ...state,
        roles: [role('onedb_api'), { ...role('onedb_owner'), createRole: true }],
      }),
    ).toThrow('onedb_owner may create roles');
    expect(() =>
      checkDatabaseRoles({
        ...state,
        roles: [{ ...role('onedb_api'), superuser: true }, role('onedb_owner')],
      }),
    ).toThrow('onedb_api is a superuser');
    expect(() =>
      checkDatabaseRoles({
        ...state,
        roles: [{ ...role('onedb_api'), login: false }, role('onedb_owner')],
      }),
    ).toThrow('onedb_api cannot log in');
    expect(() => checkDatabaseRoles({ ...state, databaseOwner: 'onedb' })).toThrow(
      'the database belongs to onedb, not onedb_owner',
    );
    expect(() => checkDatabaseRoles({ ...state, relations: 0 })).toThrow('no relations');
    expect(() => checkDatabaseRoles({ ...state, otherOwners: ['Triples (onedb)'] })).toThrow(
      'relations not owned by onedb_owner: Triples (onedb)',
    );
  });

  const outcomes = (statements, outcome) =>
    Object.fromEntries(statements.map((statement) => [statement, outcome]));

  it('tries DDL, TRUNCATE and the datatype catalog, and the rows HealthyData writes', () => {
    expect(ROLE_PROBES.refused).toEqual([
      'CREATE TABLE webarchi_smoke_probe (id integer)',
      'TRUNCATE "Triples"',
      'DROP TABLE "Triples"',
      'DELETE FROM "dataTypes"',
    ]);
    expect(INSUFFICIENT_PRIVILEGE).toBe('42501');
    expect(
      checkRolePrivileges({
        role: 'onedb_api',
        refused: outcomes(ROLE_PROBES.refused, '42501'),
        allowed: outcomes(ROLE_PROBES.allowed, 'ok'),
      }),
    ).toBe(
      'onedb_api: CREATE TABLE webarchi_smoke_probe (id integer), TRUNCATE "Triples", ' +
        'DROP TABLE "Triples", DELETE FROM "dataTypes" refused (42501); ' +
        'SELECT count(*) FROM "Triples", DELETE FROM "Triples" WHERE false done',
    );
  });

  it('fails on a statement allowed, refused for another reason, or a row write refused', () => {
    const allowed = outcomes(ROLE_PROBES.allowed, 'ok');
    expect(() =>
      checkRolePrivileges({
        role: 'onedb',
        refused: { ...outcomes(ROLE_PROBES.refused, '42501'), 'TRUNCATE "Triples"': 'ok' },
        allowed,
      }),
    ).toThrow('onedb may TRUNCATE "Triples"');
    // SET ROLE of a role that does not exist.
    expect(() =>
      checkRolePrivileges({
        role: 'onedb_api',
        refused: outcomes(ROLE_PROBES.refused, '22023'),
        allowed,
      }),
    ).toThrow(
      'onedb_api fails on CREATE TABLE webarchi_smoke_probe (id integer) with 22023, not 42501',
    );
    expect(() =>
      checkRolePrivileges({
        role: 'onedb_api',
        refused: outcomes(ROLE_PROBES.refused, '42501'),
        allowed: outcomes(ROLE_PROBES.allowed, '42501'),
      }),
    ).toThrow('onedb_api fails on SELECT count(*) FROM "Triples" with 42501');
  });

  it('names what a volume from before W6 lacks, and nothing once the one-time step ran', () => {
    expect(
      missingForRoles({
        state: {
          roles: [],
          databaseOwner: 'onedb',
          otherOwners: ['Triples (onedb)', 'dataTypes (onedb)'],
        },
        rules: [line(5, 'hostssl', 'onedb')],
      }),
    ).toEqual([
      'the role onedb_api',
      'the role onedb_owner',
      'onedb_owner as the owner of the database',
      'onedb_owner as the owner of 2 relation(s)',
      'a pg_hba.conf line for onedb_api',
      'a pg_hba.conf line for onedb_owner',
    ]);
    expect(
      missingForRoles({
        state,
        rules: [line(5, 'hostssl', 'onedb_api'), line(6, 'hostssl', 'onedb_owner')],
      }),
    ).toEqual([]);
    // Roles created, pg_hba.conf not yet written.
    expect(missingForRoles({ state, rules: [line(5, 'hostssl', 'onedb')] })).toEqual([
      'a pg_hba.conf line for onedb_api',
      'a pg_hba.conf line for onedb_owner',
    ]);
    // The owner role file did not hand everything over.
    expect(
      missingForRoles({
        state: { ...state, databaseOwner: 'onedb', otherOwners: ['Triples (onedb)'] },
        rules: [line(5, 'hostssl', 'onedb_api'), line(6, 'hostssl', 'onedb_owner')],
      }),
    ).toEqual([
      'onedb_owner as the owner of the database',
      'onedb_owner as the owner of 1 relation(s)',
    ]);
    // A stopped PostgreSQL: the lines of the file in its volume alone.
    expect(missingForRoles({ rules: [line(5, 'hostssl', 'onedb')] })).toEqual([
      'a pg_hba.conf line for onedb_api',
      'a pg_hba.conf line for onedb_owner',
    ]);
    // A line PostgreSQL cannot read lets nobody in.
    expect(
      missingForRoles({
        state,
        rules: [
          line(5, 'hostssl', 'onedb_api'),
          { ...line(6, 'hostssl', 'onedb_owner'), error: 'x' },
        ],
      }),
    ).toEqual(['a pg_hba.conf line for onedb_owner']);
  });

  it("reads the pg_hba.conf of a stopped PostgreSQL's volume as the template writes it", () => {
    const w6 = [
      '# Written by pg-hba.sh. Every TCP connection uses TLS; a connection without TLS is refused',
      '# TYPE    DATABASE        USER            ADDRESS                 METHOD',
      'local     all             all                                     trust',
      'hostssl   onedb           onedb_api       10.231.12.0/24          cert',
      'hostssl   onedb           onedb_owner     10.231.12.0/24          cert',
      'hostnossl all             all             0.0.0.0/0               reject',
      'hostnossl all             all             ::/0                    reject',
      '',
    ].join('\n');
    const rules = parseHbaFile(w6);
    expect(rules.map((rule) => [rule.line, rule.type, rule.user, rule.method])).toEqual([
      [3, 'local', ['all'], 'trust'],
      [4, 'hostssl', ['onedb_api'], 'cert'],
      [5, 'hostssl', ['onedb_owner'], 'cert'],
      [6, 'hostnossl', ['all'], 'reject'],
      [7, 'hostnossl', ['all'], 'reject'],
    ]);
    expect(missingForRoles({ rules })).toEqual([]);
    const w5 = w6.replace(/^hostssl.*onedb_owner.*\n/m, '').replace('onedb_api ', 'onedb     ');
    expect(missingForRoles({ rules: parseHbaFile(w5) })).toEqual([
      'a pg_hba.conf line for onedb_api',
      'a pg_hba.conf line for onedb_owner',
    ]);
  });

  function line(number, type, user) {
    return {
      line: number,
      type,
      database: ['onedb'],
      user: [user],
      address: '10.231.11.0',
      netmask: '255.255.255.0',
      method: 'cert',
      error: null,
    };
  }
});

describe("the schema service's run (W6)", () => {
  const log =
    'psql:/healthydata-sql/OneDB Postgres.sql:337: NOTICE:  relation "x" already exists, skipping\n' +
    'schema applied as onedb_owner with /CN=onedb_owner\n';

  it('passes an exit 0 whose last line names onedb_owner and its certificate', () => {
    expect(checkSchemaRun({ status: 'exited', exitCode: 0, log })).toBe(
      'exited 0; schema applied as onedb_owner with /CN=onedb_owner',
    );
    // Compose starts the same container again on every up: the last run counts.
    expect(() =>
      checkSchemaRun({
        status: 'exited',
        exitCode: 0,
        log: `${log}schema applied as onedb with /CN=onedb\n`,
      }),
    ).toThrow('applied the schema as onedb, not onedb_owner');
  });

  it('refuses a failed or running service, another role or certificate, and no line', () => {
    expect(() => checkSchemaRun({ status: 'exited', exitCode: 2, log })).toThrow(
      'the schema service is exited with exit code 2',
    );
    expect(() => checkSchemaRun({ status: 'running', exitCode: 0, log })).toThrow('is running');
    expect(() =>
      checkSchemaRun({
        status: 'exited',
        exitCode: 0,
        log: 'schema applied as onedb_owner with no client certificate\n',
      }),
    ).toThrow('logged in as onedb_owner with no client certificate, not CN=onedb_owner');
    expect(() => checkSchemaRun({ status: 'exited', exitCode: 0, log: '' })).toThrow(
      'printed no "schema applied as" line',
    );
  });
});

describe("the bootstrap superuser's password (W6)", () => {
  /** No stack of these tests has a volume, so that none of them asks Docker. */
  const absent = () => 'absent';

  it('is fixed and not secret in the smoke stack', () => {
    expect(postgresPassword({ cacheDir: '/nonexistent', stackName: 'test' })).toBe(
      SMOKE_POSTGRES_PASSWORD,
    );
  });

  it('is generated once for the preview, kept in .cache with mode 0600, and read back', () => {
    const cacheDir = mkdtempSync(join(tmpdir(), 'webarchi-postgres-'));
    try {
      const first = postgresPassword({ volumePresence: absent, cacheDir, stackName: 'preview' });
      expect(first).toMatch(/^[0-9a-f]{64}$/);
      expect(postgresPassword({ volumePresence: absent, cacheDir, stackName: 'preview' })).toBe(
        first,
      );
      const file = postgresPasswordFile(cacheDir);
      expect(file).toBe(join(cacheDir, 'preview-postgres-password'));
      if (process.platform !== 'win32') {
        expect(statSync(file).mode & 0o777).toBe(0o600);
      }
      writeFileSync(file, '\n');
      expect(() =>
        postgresPassword({ volumePresence: absent, cacheDir, stackName: 'preview' }),
      ).toThrow('is empty');
    } finally {
      rmSync(cacheDir, { recursive: true, force: true });
    }
  });

  it('is generated for the production stack into a file of its own (issue #137)', () => {
    const cacheDir = mkdtempSync(join(tmpdir(), 'webarchi-postgres-'));
    try {
      const preview = postgresPassword({ volumePresence: absent, cacheDir, stackName: 'preview' });
      const production = postgresPassword({
        volumePresence: absent,
        cacheDir,
        stackName: 'production',
      });
      expect(production).toMatch(/^[0-9a-f]{64}$/);
      expect(production).not.toBe(preview);
      expect(postgresPasswordFile(cacheDir, 'production')).toBe(
        join(cacheDir, 'production-postgres-password'),
      );
      // The demo's beside it (issue #286).
      expect(postgresPassword({ volumePresence: absent, cacheDir, stackName: 'demo' })).not.toBe(
        production,
      );
      expect(postgresPasswordFile(cacheDir, 'demo')).toBe(join(cacheDir, 'demo-postgres-password'));
      expect(() =>
        postgresPassword({ volumePresence: absent, cacheDir, stackName: 'staging' }),
      ).toThrow('keeps no generated postgres-password');
    } finally {
      rmSync(cacheDir, { recursive: true, force: true });
    }
  });

  it.each(['preview', 'production', 'demo'])(
    "is never generated anew for %s while OneDB's volume is there, whatever the action (#321)",
    (stackName) => {
      const cacheDir = mkdtempSync(join(tmpdir(), 'webarchi-postgres-'));
      try {
        const asked = [];
        const volumePresence = (volume) => {
          asked.push(volume);
          return 'present';
        };
        for (const generate of [true, false]) {
          expect(() => postgresPassword({ cacheDir, stackName, generate, volumePresence })).toThrow(
            new RegExp(
              `${stackName}-postgres-password is missing, while .*` +
                `webarchi-${stackName}_healthydata_postgres_data.*Restore it from a copy.*` +
                '--new-secret postgres-password',
            ),
          );
        }
        expect(asked).toEqual(Array(2).fill(postgresDataVolume(stackName)));
        expect(() => statSync(postgresPasswordFile(cacheDir, stackName))).toThrow();
        let message = '';
        try {
          postgresPassword({ cacheDir, stackName, volumePresence });
        } catch (error) {
          message = error.message;
        }
        expect(message).not.toMatch(/reset|destroy|volume rm/);
        // Asked for: written, and the volume keeps the earlier password until it is set by hand.
        const renewed = postgresPassword({ cacheDir, stackName, renew: true, volumePresence });
        expect(renewed).toMatch(/^[0-9a-f]{64}$/);
        expect(postgresPassword({ cacheDir, stackName, volumePresence })).toBe(renewed);
        expect(() =>
          postgresPassword({ cacheDir, stackName, renew: true, volumePresence }),
        ).toThrow('replaces a lost file only');
      } finally {
        rmSync(cacheDir, { recursive: true, force: true });
      }
    },
  );

  it('is not generated by an action that starts nothing', () => {
    const cacheDir = mkdtempSync(join(tmpdir(), 'webarchi-postgres-'));
    try {
      expect(
        postgresPassword({
          volumePresence: absent,
          cacheDir,
          stackName: 'preview',
          generate: false,
        }),
      ).toBe(POSTGRES_PASSWORD_PLACEHOLDER);
      expect(() => statSync(postgresPasswordFile(cacheDir))).toThrow();
      const generated = postgresPassword({
        volumePresence: absent,
        cacheDir,
        stackName: 'preview',
      });
      expect(
        postgresPassword({
          volumePresence: absent,
          cacheDir,
          stackName: 'preview',
          generate: false,
        }),
      ).toBe(generated);
    } finally {
      rmSync(cacheDir, { recursive: true, force: true });
    }
  });
});
