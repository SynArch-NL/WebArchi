// How HealthyData reaches PostgreSQL in a stack (docs/healthydata-authentication-plan.md, W5): over
// TLS that verifies PostgreSQL's certificate, with a client certificate whose CN is the role it
// logs in as. The smoke suite checks it from both ends: what HealthyData reports in its `/health`
// (`database.ssl`, from its phase 1b.1), and what PostgreSQL sees of HealthyData's connections
// (`pg_stat_ssl`), read over PostgreSQL's local socket as on the database host.

import { execFileSync } from 'node:child_process';

import { CERTIFICATE_LIFETIME_MS } from './healthydata-access.mjs';
import { STACKS, serviceContainer } from './healthydata.mjs';

const CLOCK_SKEW_MS = 5 * 60 * 1000;

/** The role HealthyData logs in as, and the CN of its client certificate, until its phase 2. */
export const DATABASE_ROLE = 'onedb';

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
  const container = serviceContainer(stackName, 'healthydata-postgres');
  if (container === null) {
    throw new Error(`${STACKS[stackName].project} runs no healthydata-postgres`);
  }
  return execFileSync(
    'docker',
    [
      'exec',
      container,
      'psql',
      '-U',
      DATABASE_ROLE,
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
