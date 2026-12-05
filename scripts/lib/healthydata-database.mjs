// How HealthyData reaches PostgreSQL in a stack (docs/healthydata-authentication-plan.md, W5 and
// W6): over TLS that verifies PostgreSQL's certificate, with a client certificate whose CN is the
// role it logs in as, onedb_api, which reads and writes rows and nothing else; the schema service
// logs in the same way as onedb_owner, the owner of the database (HealthyData's phase 2). The
// smoke suite checks it from both ends: what HealthyData reports in its `/health` (`database.ssl`,
// from its phase 1b.1), and what PostgreSQL sees of HealthyData's connections (`pg_stat_ssl`), read
// over PostgreSQL's local socket as on the database host; that PostgreSQL's `pg_hba.conf` lets
// nothing else in over TCP (`pg_hba_file_rules`, and logins it must refuse); what the roles are and
// may do; and as whom the schema service applied the schema. `scripts/stack.mjs` reads the roles
// before it updates a stack whose PostgreSQL runs, and the password of PostgreSQL's bootstrap
// superuser from here.

import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { CERTIFICATE_LIFETIME_MS } from './healthydata-access.mjs';
import { STACKS, serviceContainer } from './healthydata.mjs';
import {
  UNUSED_SECRET_PLACEHOLDER,
  generatedOnce,
  newSecretCommand,
  stackFile,
} from './secret-file.mjs';

const CLOCK_SKEW_MS = 5 * 60 * 1000;

/** The container of a stack's service ({@link serviceContainer}); throws without one. */
function requireContainer(stackName, service, { all = false } = {}) {
  const container = serviceContainer(stackName, service, { all });
  if (container === null) {
    throw new Error(
      `${STACKS[stackName].project} ${all ? 'has no container of' : 'runs no'} ${service}`,
    );
  }
  return container;
}

/**
 * PostgreSQL's bootstrap superuser (`POSTGRES_USER`): it runs the init scripts and `docker exec …
 * psql` over the local socket, and has no `pg_hba.conf` line over TCP and no certificate (W6).
 */
export const BOOTSTRAP_ROLE = 'onedb';

/**
 * The role HealthyData logs in as since its phase 2, and the CN of its client certificate (W6):
 * rows only, no DDL, no TRUNCATE, the datatype catalog read-only (HealthyData's
 * `sql/OneDB API Role.sql`). `onedb`, the bootstrap superuser, from W5 until then.
 */
export const DATABASE_ROLE = 'onedb_api';

/**
 * The owner of the database and of every OneDB object, the role the schema service logs in as
 * and the CN of its client certificate (W6; HealthyData's `sql/OneDB Owner Role.sql`). It cannot
 * create roles or databases.
 */
export const OWNER_ROLE = 'onedb_owner';

/** The roles of HealthyData's phase 2, the only ones PostgreSQL takes over TCP (W6). */
export const TCP_ROLES = [DATABASE_ROLE, OWNER_ROLE];

/**
 * HealthyData's role files (its phase 2, pull request #45), in the order its init script
 * `20-onedb-roles.sh` runs them from `/workspace/sql`.
 */
export const ROLE_FILES = ['OneDB Owner Role.sql', 'OneDB API Role.sql'];

/** The role files missing from HealthyData's `sql` folder (a HealthyData without its phase 2). */
export function missingRoleFiles(sqlDir) {
  return ROLE_FILES.filter((file) => !existsSync(join(sqlDir, file)));
}

/** The image of the schema service, which also reads a stopped PostgreSQL's pg_hba.conf. */
const POSTGRES_IMAGE = 'postgres:16-alpine';

/**
 * The password of PostgreSQL's bootstrap superuser in the smoke stack: fixed and not secret, like
 * the smoke CA's provisioner password. The image's initdb sets it; no connection uses it, since the
 * superuser has no `pg_hba.conf` line over TCP and the local socket trusts.
 */
export const SMOKE_POSTGRES_PASSWORD = 'webarchi-smoke-postgres-password-not-secret';

/**
 * The superuser password of the preview, the production stack or the demo, generated once by
 * scripts/stack.mjs into .cache/<stack>-postgres-password (W6; issues #137 and #286).
 */
export function postgresPasswordFile(cacheDir, stackName = 'preview') {
  return stackFile(cacheDir, stackName, 'postgres-password');
}

/**
 * What scripts/stack.mjs passes as the password of the preview, the production stack or the demo
 * for the actions that start nothing (`stop`, `down`, `destroy`, `certificate`), for which Compose
 * needs the variable but not its value, when the stack has neither a generated password nor a
 * volume yet.
 */
export const POSTGRES_PASSWORD_PLACEHOLDER = UNUSED_SECRET_PLACEHOLDER;

/**
 * The password of PostgreSQL's bootstrap superuser (`POSTGRES_PASSWORD`, W6): fixed for the smoke
 * stack; for the preview, the production stack and the demo generated once into
 * .cache/<stack>-postgres-password, at the stack's first start, and read back on every later call.
 * Only `generate` (the actions that start the stack) writes the file; the others get
 * {@link POSTGRES_PASSWORD_PLACEHOLDER} without it. On an existing volume it is not used: initdb
 * set the password once. So while OneDB's volume is there, a missing or empty file stops every
 * call (issue #321; `renew` and `volumePresence` as in scripts/lib/secret-file.mjs): a new file
 * would no longer say what the superuser's password is. An update with
 * `--new-secret postgres-password` writes a new one, which the volume gets by hand
 * (infra/docker/README.md, "A lost file of a stack").
 */
export function postgresPassword({
  cacheDir,
  stackName,
  generate = true,
  renew,
  volumePresence,
  pending,
}) {
  if (stackName === 'test') {
    return SMOKE_POSTGRES_PASSWORD;
  }
  return generatedOnce({
    cacheDir,
    stackName,
    name: 'postgres-password',
    volumeOf: postgresDataVolume,
    holds: "OneDB, with the superuser's password that initdb set",
    wayOut:
      'Restore it from a copy (mode 0600); or, when it is lost, ' +
      `${newSecretCommand(stackName, 'postgres-password')} writes a new one, which the volume ` +
      'gets by hand (infra/docker/README.md, "A lost file of a stack").',
    make: () => randomBytes(32).toString('hex'),
    generate,
    renew,
    volumePresence,
    pending,
  });
}

/** The TLS mode HealthyData must use towards PostgreSQL in WebArchi's stacks. */
export const DATABASE_SSL_MODE = 'verify-full';

/**
 * Hours until a `notAfter` that HealthyData reports, checked against the lifetime of a sidecar's
 * certificate; `undefined` when it reports none.
 */
function hoursLeft(what, value, now) {
  if (value === undefined || value === null) {
    return undefined;
  }
  const notAfter = Date.parse(String(value));
  if (Number.isNaN(notAfter)) {
    throw new Error(`HealthyData reports ${what} valid until ${JSON.stringify(value)}, not a time`);
  }
  if (notAfter <= now) {
    throw new Error(`HealthyData reports ${what} expired at ${new Date(notAfter).toISOString()}`);
  }
  if (notAfter - now > CERTIFICATE_LIFETIME_MS + CLOCK_SKEW_MS) {
    throw new Error(
      `HealthyData reports ${what} valid for ${Math.round((notAfter - now) / 3_600_000)} more ` +
        'hours, longer than the 24 of a sidecar certificate',
    );
  }
  return Math.round(((notAfter - now) / 3_600_000) * 10) / 10;
}

/**
 * Checks HealthyData's `/health` `database.ssl` (its phase 1b.1): mode `verify-full`, and the
 * certificates of both ends valid and no older than a sidecar issues them. The client
 * certificate must be reported, since the stacks configure one; PostgreSQL's may be missing
 * before HealthyData has connected.
 * @param {{ ssl: unknown, now?: number }} options
 * @returns {string} a summary for the smoke report
 */
export function checkDatabaseTls({ ssl, now = Date.now() }) {
  if (typeof ssl !== 'object' || ssl === null) {
    throw new Error(`HealthyData reports no database.ssl in its /health: ${JSON.stringify(ssl)}`);
  }
  const { mode, serverCertificateNotAfter, clientCertificateNotAfter } = /** @type {any} */ (ssl);
  if (mode !== DATABASE_SSL_MODE) {
    throw new Error(
      `HealthyData connects to PostgreSQL with ${JSON.stringify(mode)}, not ${DATABASE_SSL_MODE}`,
    );
  }
  const client = hoursLeft('its client certificate', clientCertificateNotAfter, now);
  if (client === undefined) {
    throw new Error('HealthyData reports no client certificate towards PostgreSQL');
  }
  const server = hoursLeft("PostgreSQL's certificate", serverCertificateNotAfter, now);
  return (
    `${mode}; client certificate ${client} hours left; ` +
    (server === undefined
      ? "PostgreSQL's certificate not reported yet"
      : `PostgreSQL's ${server} hours left`)
  );
}

/**
 * The TCP connections of client backends with their TLS state, as JSON, read over PostgreSQL's
 * local socket. HealthyData's are the only ones in a running stack: the schema service has
 * finished, and `docker exec … psql` uses the socket.
 */
export const CONNECTIONS_QUERY = `SELECT coalesce(json_agg(json_build_object(
  'user', a.usename, 'address', host(a.client_addr), 'ssl', s.ssl, 'version', s.version,
  'clientDn', s.client_dn) ORDER BY a.pid), '[]')
FROM pg_stat_activity a JOIN pg_stat_ssl s USING (pid)
WHERE a.backend_type = 'client backend' AND a.client_addr IS NOT NULL`;

/**
 * Runs one query in the stack's PostgreSQL over its local socket (`docker exec … psql`, the
 * equivalent of a shell on the database host) and returns its one value.
 */
export function queryPostgres(stackName, sql) {
  const container = requireContainer(stackName, 'healthydata-postgres');
  return execFileSync(
    'docker',
    [
      'exec',
      container,
      'psql',
      '-U',
      BOOTSTRAP_ROLE,
      '-d',
      'onedb',
      '-X',
      '-A',
      '-t',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      sql,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim();
}

/** Whether a distinguished name as PostgreSQL shows it (`/CN=onedb` or `CN=onedb`) has the CN. */
export function hasCommonName(dn, commonName) {
  return String(dn ?? '')
    .split(/[/,]/)
    .some((part) => part.trim() === `CN=${commonName}`);
}

/**
 * Checks what PostgreSQL sees of HealthyData: at least one TCP connection, every one of the role
 * over TLS, and with `clientCertificate` every one with a client certificate whose CN is the role.
 * @param {{ connections: Array<{ user: string, address: string, ssl: boolean,
 *   version: string | null, clientDn: string | null }>, clientCertificate: boolean,
 *   role?: string }} options
 * @returns {string} a summary for the smoke report
 */
export function checkDatabaseConnections({ connections, clientCertificate, role = DATABASE_ROLE }) {
  if (connections.length === 0) {
    throw new Error('PostgreSQL sees no TCP connection; HealthyData has none open');
  }
  for (const connection of connections) {
    const who = `the connection of ${connection.user} from ${connection.address}`;
    if (connection.user !== role) {
      throw new Error(`${who} is not of the role ${role}`);
    }
    if (connection.ssl !== true) {
      throw new Error(`${who} does not use TLS`);
    }
    if (clientCertificate && !hasCommonName(connection.clientDn, role)) {
      throw new Error(
        `${who} presents ${connection.clientDn ? `the certificate ${connection.clientDn}` : 'no client certificate'}, not CN=${role}`,
      );
    }
  }
  const versions = [...new Set(connections.map((connection) => connection.version))].join(', ');
  const addresses = [...new Set(connections.map((connection) => connection.address))].join(', ');
  const certificates = [...new Set(connections.map((connection) => connection.clientDn))];
  return (
    `${connections.length} of ${role} from ${addresses} over ${versions}, ` +
    (certificates.every((dn) => dn === null)
      ? 'without a client certificate'
      : `client certificate ${certificates.join(', ')}`)
  );
}

/** What PostgreSQL of a stack sees of the TCP connections (CONNECTIONS_QUERY). */
export function readDatabaseConnections(stackName) {
  return JSON.parse(queryPostgres(stackName, CONNECTIONS_QUERY));
}

/**
 * The lines of PostgreSQL's `pg_hba.conf` as PostgreSQL parses the file on disk (which is also how
 * a changed file is checked before `pg_reload_conf()`), as JSON.
 */
export const HBA_RULES_QUERY = `SELECT coalesce(json_agg(json_build_object(
  'line', line_number, 'type', type, 'database', database, 'user', user_name,
  'address', address, 'netmask', netmask, 'method', auth_method, 'error', error)
  ORDER BY line_number), '[]')
FROM pg_hba_file_rules`;

/** The role that a TCP line lets in with its client certificate over TLS only, or undefined. */
function certificateLineRole(rule) {
  return rule.type === 'hostssl' &&
    rule.method === 'cert' &&
    Array.isArray(rule.user) &&
    rule.user.length === 1
    ? rule.user[0]
    : undefined;
}

/** A TCP line that refuses every connection without TLS. */
function isPlainReject(rule) {
  return rule.type === 'hostnossl' && rule.method === 'reject';
}

/**
 * Checks `pg_hba.conf` as W5 and W6 write it with HealthyData's `pg-hba.sh`: PostgreSQL reads every
 * line; every TCP line either lets one of the roles in over TLS with its client certificate
 * (`hostssl … cert`) or refuses a connection without TLS (`hostnossl … reject`), for IPv4 and IPv6;
 * and every role has its line. No TCP line takes a password, and no other role gets in over TCP,
 * the bootstrap superuser included.
 * @param {{ rules: Array<{ line: number, type: string, database: string[] | null,
 *   user: string[] | null, address: string | null, netmask: string | null,
 *   method: string | null, error: string | null }>, roles?: string[] }} options
 * @returns {string} a summary for the smoke report
 */
export function checkHbaRules({ rules, roles = TCP_ROLES }) {
  const unreadable = rules.find((rule) => rule.error);
  if (unreadable !== undefined) {
    throw new Error(
      `PostgreSQL cannot read pg_hba.conf line ${unreadable.line}: ${unreadable.error}`,
    );
  }
  const tcp = rules.filter((rule) => rule.type !== 'local');
  for (const rule of tcp) {
    const role = certificateLineRole(rule);
    if (!(role !== undefined && roles.includes(role)) && !isPlainReject(rule)) {
      throw new Error(
        `pg_hba.conf line ${rule.line} (${rule.type} ${rule.database?.join(',')} ` +
          `${rule.user?.join(',')} ${rule.address ?? ''} ${rule.method}) lets a TCP connection in ` +
          `other than ${roles.join(' or ')} over TLS with its client certificate`,
      );
    }
  }
  const lines = roles.flatMap((role) => {
    const own = tcp.filter((rule) => certificateLineRole(rule) === role);
    if (own.length === 0) {
      throw new Error(`pg_hba.conf has no hostssl line for ${role} with cert`);
    }
    return own.map(
      (rule) => `hostssl ${rule.database?.join(',')} ${role} ${rule.address}/${rule.netmask} cert`,
    );
  });
  // From every address: the address and the netmask of 0.0.0.0/0 and ::/0 as PostgreSQL shows them.
  const rejected = new Set(
    tcp.filter(isPlainReject).map((rule) => `${rule.address}/${rule.netmask}`),
  );
  for (const everywhere of ['0.0.0.0/0.0.0.0', '::/::']) {
    if (!rejected.has(everywhere)) {
      throw new Error(`pg_hba.conf does not refuse TCP without TLS from ${everywhere}`);
    }
  }
  return `${lines.join(', ')}; hostnossl reject for IPv4 and IPv6`;
}

/**
 * PostgreSQL's refusals of a login over TCP without a client certificate, by what the login
 * lacks, with the `sslmode` that {@link refusedTcpLogin} tries it with: TLS (the `hostnossl …
 * reject` lines), the certificate that the `cert` line of its role asks for, or any line for its
 * role at all (the bootstrap superuser since W6).
 */
const REFUSALS = {
  tls: { sslmode: 'disable', pattern: /pg_hba\.conf rejects connection/ },
  certificate: {
    sslmode: 'verify-full',
    pattern: /requires a valid client certificate|certificate authentication failed/,
  },
  line: { sslmode: 'verify-full', pattern: /no pg_hba\.conf entry/ },
};

/**
 * PostgreSQL's refusal in psql's error output for a login that lacks `missing` (`tls`,
 * `certificate` or `line`), or undefined when the output is no such refusal (another refusal, or a
 * DNS or network error).
 */
export function refusal(missing, stderr) {
  const line = String(stderr)
    .split('\n')
    .find((text) => REFUSALS[missing]?.pattern.test(text));
  return line?.replace(/^.*?FATAL:\s*/, '').trim();
}

/**
 * Tries to log in as `role` over TCP, from PostgreSQL's own container (an address of `net-db`, as
 * HealthyData's and the schema service's) with the bootstrap superuser's password but without a
 * client certificate: without TLS when `missing` is `tls`, else with `sslmode=verify-full`.
 * Returns PostgreSQL's refusal for what the login lacks; throws when it lets the login in, or
 * fails otherwise.
 * @param {string} stackName
 * @param {{ role: string, missing: 'tls' | 'certificate' | 'line' }} login
 */
export function refusedTcpLogin(stackName, { role, missing }) {
  const container = requireContainer(stackName, 'healthydata-postgres');
  const { sslmode } = REFUSALS[missing];
  const host = `postgres.${STACKS[stackName].project}.test`;
  const conninfo =
    `host=${host} dbname=onedb user=${role} sslmode=${sslmode} ` +
    'sslrootcert=/certs/root_ca.crt connect_timeout=5';
  const result = spawnSync(
    'docker',
    [
      'exec',
      container,
      'sh',
      '-c',
      'PGPASSWORD="$POSTGRES_PASSWORD" exec psql "$1" -X -A -t -c "SELECT 1"',
      'psql',
      conninfo,
    ],
    { encoding: 'utf8' },
  );
  if (result.status === 0) {
    throw new Error(
      `PostgreSQL let ${role} in over TCP with sslmode=${sslmode} and the password, ` +
        'without a client certificate',
    );
  }
  const refused = refusal(missing, result.stderr);
  if (refused === undefined) {
    throw new Error(
      `the login of ${role} with sslmode=${sslmode} failed, but not by the refusal for its ` +
        `missing ${missing}: ${String(result.stderr || result.error).trim()}`,
    );
  }
  return refused;
}

/** The SQLSTATE of PostgreSQL's refusal for want of a privilege. */
export const INSUFFICIENT_PRIVILEGE = '42501';

/**
 * What HealthyData's role may not do (W6, HealthyData's `sql/OneDB API Role.sql`), each refused
 * with {@link INSUFFICIENT_PRIVILEGE}, and what it must do, so that a refusal for another reason
 * (a missing role or table) shows.
 */
export const ROLE_PROBES = {
  refused: [
    'CREATE TABLE webarchi_smoke_probe (id integer)',
    'TRUNCATE "Triples"',
    'DROP TABLE "Triples"',
    'DELETE FROM "dataTypes"',
  ],
  allowed: ['SELECT count(*) FROM "Triples"', 'DELETE FROM "Triples" WHERE false'],
};

/**
 * Tries a statement as `role` in the stack's PostgreSQL, over its local socket as the bootstrap
 * superuser with `SET ROLE` (privileges are then the role's), in a transaction that is never
 * committed. Returns `ok`, or the SQLSTATE of the error; throws when psql fails otherwise.
 */
export function tryAsRole(stackName, role, statement) {
  const container = requireContainer(stackName, 'healthydata-postgres');
  const script = [
    '\\set VERBOSITY sqlstate',
    `SET ROLE ${role};`,
    'BEGIN;',
    `${statement};`,
    'ROLLBACK;',
    '',
  ].join('\n');
  const result = spawnSync(
    'docker',
    [
      'exec',
      '-i',
      container,
      'psql',
      '-X',
      '-q',
      '-A',
      '-t',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      BOOTSTRAP_ROLE,
      '-d',
      'onedb',
    ],
    { input: script, encoding: 'utf8' },
  );
  if (result.status === 0) {
    return 'ok';
  }
  const sqlstate = /ERROR:\s+([0-9A-Z]{5})\b/.exec(String(result.stderr))?.[1];
  if (sqlstate === undefined) {
    throw new Error(
      `psql failed on "${statement}" as ${role}: ${String(result.stderr || result.error).trim()}`,
    );
  }
  return sqlstate;
}

/**
 * Checks what a role may do ({@link tryAsRole} on {@link ROLE_PROBES}): every refused statement
 * refused for want of a privilege, every allowed one done.
 * @param {{ role: string, refused: Record<string, string>, allowed: Record<string, string> }} outcomes
 *   per statement, `ok` or a SQLSTATE
 * @returns {string} a summary for the smoke report
 */
export function checkRolePrivileges({ role, refused, allowed }) {
  for (const [statement, outcome] of Object.entries(refused)) {
    if (outcome !== INSUFFICIENT_PRIVILEGE) {
      throw new Error(
        outcome === 'ok'
          ? `${role} may ${statement}`
          : `${role} fails on ${statement} with ${outcome}, not ${INSUFFICIENT_PRIVILEGE}`,
      );
    }
  }
  for (const [statement, outcome] of Object.entries(allowed)) {
    if (outcome !== 'ok') {
      throw new Error(`${role} fails on ${statement} with ${outcome}`);
    }
  }
  return (
    `${role}: ${Object.keys(refused).join(', ')} refused (${INSUFFICIENT_PRIVILEGE}); ` +
    `${Object.keys(allowed).join(', ')} done`
  );
}

/** The relation kinds whose owner the owner role file hands to onedb_owner. */
const OWNED_KINDS = `('r', 'p', 'v', 'm', 'f', 'S')`;

/**
 * The roles of W6 with their attributes, the database's owner, and the relations of the public
 * schema with the ones another role owns, as JSON.
 */
export const ROLES_QUERY = `SELECT json_build_object(
  'roles', (SELECT coalesce(json_agg(json_build_object('name', rolname, 'login', rolcanlogin,
    'superuser', rolsuper, 'createRole', rolcreaterole, 'createDb', rolcreatedb,
    'replication', rolreplication, 'bypassRls', rolbypassrls, 'password', rolpassword IS NOT NULL)
    ORDER BY rolname), '[]') FROM pg_authid
    WHERE rolname IN (${TCP_ROLES.map((role) => `'${role}'`).join(', ')})),
  'databaseOwner', (SELECT pg_get_userbyid(datdba) FROM pg_database
    WHERE datname = current_database()),
  'relations', (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ${OWNED_KINDS}),
  'otherOwners', (SELECT coalesce(json_agg(c.relname || ' (' || pg_get_userbyid(c.relowner) || ')'
    ORDER BY c.relname), '[]') FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ${OWNED_KINDS}
    AND pg_get_userbyid(c.relowner) <> '${OWNER_ROLE}'))`;

/** The roles of a stack's PostgreSQL (ROLES_QUERY), read over its local socket. */
export function readDatabaseRoles(stackName) {
  return JSON.parse(queryPostgres(stackName, ROLES_QUERY));
}

const ROLE_ATTRIBUTES = {
  superuser: 'is a superuser',
  createRole: 'may create roles',
  createDb: 'may create databases',
  replication: 'may replicate',
  bypassRls: 'bypasses row-level security',
  password: 'has a password',
};

/**
 * Checks the roles of HealthyData's phase 2 (W6) as its role files make them: both log in, with
 * no password (a client certificate is their only way in) and none of the attributes above; the
 * database and every relation of its public schema belong to onedb_owner, whoever applied the
 * schema.
 * @param {{ roles: Array<Record<string, string | boolean>>, databaseOwner: string,
 *   relations: number, otherOwners: string[] }} state ROLES_QUERY's answer
 * @returns {string} a summary for the smoke report
 */
export function checkDatabaseRoles({ roles, databaseOwner, relations, otherOwners }) {
  for (const name of TCP_ROLES) {
    const role = roles.find((candidate) => candidate.name === name);
    if (role === undefined) {
      throw new Error(`PostgreSQL has no role ${name}`);
    }
    if (role.login !== true) {
      throw new Error(`${name} cannot log in`);
    }
    for (const [attribute, meaning] of Object.entries(ROLE_ATTRIBUTES)) {
      if (role[attribute] !== false) {
        throw new Error(`${name} ${meaning}`);
      }
    }
  }
  if (databaseOwner !== OWNER_ROLE) {
    throw new Error(`the database belongs to ${databaseOwner}, not ${OWNER_ROLE}`);
  }
  if (!(relations > 0)) {
    throw new Error('the public schema has no relations; the schema was not applied');
  }
  if (otherOwners.length > 0) {
    throw new Error(`relations not owned by ${OWNER_ROLE}: ${otherOwners.join(', ')}`);
  }
  return (
    `${TCP_ROLES.join(' and ')} log in without a password, and neither is a superuser or may ` +
    `create roles or databases; the database and its ${relations} relations belong to ${OWNER_ROLE}`
  );
}

/**
 * What an existing volume lacks for the stack files of W6: the roles, the owner of the database and
 * of its relations, and the `pg_hba.conf` lines that let the roles in. An init script adds them to
 * a new volume only; an existing one gets them by a one-time step before the update
 * (infra/docker/README.md, "Moving an existing volume to the database roles"). Without `state`
 * (a stopped PostgreSQL), the lines alone. Empty when nothing is missing.
 * @param {{ state?: { roles: Array<{ name: string }>, databaseOwner: string,
 *   otherOwners: string[] }, rules: Array<object> }} options
 * @returns {string[]}
 */
export function missingForRoles({ state, rules }) {
  const missing = [];
  if (state !== undefined) {
    const names = new Set(state.roles.map((role) => role.name));
    missing.push(...TCP_ROLES.filter((role) => !names.has(role)).map((role) => `the role ${role}`));
    if (state.databaseOwner !== OWNER_ROLE) {
      missing.push(`${OWNER_ROLE} as the owner of the database`);
    }
    if (state.otherOwners.length > 0) {
      missing.push(`${OWNER_ROLE} as the owner of ${state.otherOwners.length} relation(s)`);
    }
  }
  missing.push(
    ...TCP_ROLES.filter(
      (role) => !rules.some((rule) => !rule.error && certificateLineRole(rule) === role),
    ).map((role) => `a pg_hba.conf line for ${role}`),
  );
  return missing;
}

/**
 * The lines of a `pg_hba.conf` file as text, in the fields that {@link missingForRoles} reads:
 * the type, the databases, the users and the method (the last field), comments left out.
 */
export function parseHbaFile(text) {
  return String(text)
    .split('\n')
    .map((line, index) => ({
      line: index + 1,
      fields: line.replace(/#.*$/, '').trim().split(/\s+/),
    }))
    .filter(({ fields }) => fields[0] !== '')
    .map(({ line, fields }) => ({
      line,
      type: fields[0],
      database: fields[1]?.split(',') ?? null,
      user: fields[2]?.split(',') ?? null,
      method: fields.at(-1) ?? null,
      error: null,
    }));
}

/**
 * The Docker volume of a stack's OneDB: the compose files' `healthydata_postgres_data`, which Compose
 * names after the project. The demo's reset removes it (issue #286).
 */
export function postgresDataVolume(stackName) {
  return `${STACKS[stackName].project}_healthydata_postgres_data`;
}

/**
 * What the PostgreSQL volume of a stack lacks for the stack files of W6 ({@link missingForRoles}),
 * or null for a stack without one (the init scripts give a new volume everything). A running
 * PostgreSQL is asked over its local socket; of a stopped one, only the `pg_hba.conf` in its volume
 * is read, by a throwaway container without network that mounts the volume read-only: the
 * one-time step writes the lines after the roles exist.
 */
export function readMissingForRoles(stackName) {
  if (serviceContainer(stackName, 'healthydata-postgres') !== null) {
    return missingForRoles({
      state: readDatabaseRoles(stackName),
      rules: JSON.parse(queryPostgres(stackName, HBA_RULES_QUERY)),
    });
  }
  const volume = postgresDataVolume(stackName);
  if (spawnSync('docker', ['volume', 'inspect', volume], { stdio: 'ignore' }).status !== 0) {
    return null;
  }
  const file = spawnSync(
    'docker',
    [
      'run',
      '--rm',
      '--network',
      'none',
      '--volume',
      `${volume}:/data:ro`,
      '--entrypoint',
      'cat',
      POSTGRES_IMAGE,
      '/data/pg_hba.conf',
    ],
    { encoding: 'utf8' },
  );
  if (file.status !== 0) {
    // A volume whose initialisation never finished; the image initialises it again.
    return null;
  }
  return missingForRoles({ rules: parseHbaFile(file.stdout) });
}

/** The line the schema service prints last when it has applied the schema (the compose files). */
const SCHEMA_APPLIED = /^schema applied as (\S+) with (.+)$/;

/**
 * The state and the log of the schema service's container, which has exited after its run (or
 * runs: Compose starts the same container again on every `up` while its definition is unchanged).
 * @returns {{ status: string, exitCode: number, log: string }}
 */
export function readSchemaRun(stackName) {
  const container = requireContainer(stackName, 'healthydata-schema', { all: true });
  const state = JSON.parse(
    execFileSync('docker', ['inspect', '--format', '{{json .State}}', container], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );
  const logs = spawnSync('docker', ['logs', container], { encoding: 'utf8' });
  return { status: state.Status, exitCode: state.ExitCode, log: `${logs.stdout}${logs.stderr}` };
}

/**
 * Checks that the schema service's last run applied the schema and exited 0, as the owner role
 * with the client certificate of that role (W6).
 * @param {{ status: string, exitCode: number, log: string, role?: string }} run
 * @returns {string} a summary for the smoke report
 */
export function checkSchemaRun({ status, exitCode, log, role = OWNER_ROLE }) {
  if (status !== 'exited' || exitCode !== 0) {
    throw new Error(`the schema service is ${status} with exit code ${exitCode}`);
  }
  const applied = String(log)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => SCHEMA_APPLIED.test(line))
    .at(-1);
  if (applied === undefined) {
    throw new Error('the schema service printed no "schema applied as" line');
  }
  const [, user, dn] = /** @type {RegExpExecArray} */ (SCHEMA_APPLIED.exec(applied));
  if (user !== role) {
    throw new Error(`the schema service applied the schema as ${user}, not ${role}`);
  }
  if (!hasCommonName(dn, role)) {
    throw new Error(`the schema service logged in as ${role} with ${dn}, not CN=${role}`);
  }
  return `exited 0; ${applied}`;
}
