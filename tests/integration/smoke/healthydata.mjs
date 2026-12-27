// Trilibre of the smoke stack: the revision that runs, and whom it and its database let in, by their
// certificates alone (ADR-0015). And the test scripts as a caller of it.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ClientCertificate } from '../../../packages/healthydata-client/src/index.ts';
import {
  checkAppApiScopes,
  checkApplies,
  checkCertificateRequired,
  checkServerCertificate,
  containerCaller,
  expectedEnforcement,
  healthyDataEnforcement,
  hostCaller,
} from '../../../scripts/lib/healthydata-access.mjs';
import {
  CLIENT_CERTIFICATE_MODE,
  checkCaPolicyRefusals,
  checkClientCertificates,
  makeForeignCertificate,
} from '../../../scripts/lib/healthydata-certificates.mjs';
import {
  BOOTSTRAP_ROLE,
  DATABASE_ROLE,
  HBA_RULES_QUERY,
  OWNER_ROLE,
  ROLE_PROBES,
  checkDatabaseConnections,
  checkDatabaseRoles,
  checkDatabaseTls,
  checkHbaRules,
  checkRolePrivileges,
  checkSchemaRun,
  queryPostgres,
  readDatabaseConnections,
  readDatabaseRoles,
  readSchemaRun,
  refusedTcpLogin,
  tryAsRole,
} from '../../../scripts/lib/healthydata-database.mjs';
import { OPENAPI_SNAPSHOT_PATH } from '../../../scripts/lib/healthydata-openapi.mjs';
import { REPO_ROOT, checkStack } from '../../../scripts/lib/healthydata.mjs';
import { assert, skip } from '../../../scripts/lib/smoke-runner.mjs';

/** @typedef {import('./clients.mjs').Client} Client */
/** @typedef {import('./context.mjs').SmokeContext} SmokeContext */

/**
 * The test scripts as a caller of Trilibre: a client that presents their certificate, and the
 * certificate itself, for a check that presents it beside something else. Without one, as when the
 * stack has not exported it, both say so.
 * @typedef {Client & { readonly certificate: ClientCertificate }} ScriptsClient
 */

/**
 * @param {object} options
 * @param {(who: string, credential: () => import('./clients.mjs').Credential) => Client} options.client
 *   makes a client that may take its credential to Trilibre
 * @param {ClientCertificate | undefined} options.certificate the test scripts' own, their only
 *   credential since W5d; it is taken again from the sidecar whenever it is due, also while the
 *   suite runs (`ScriptsCertificate`)
 * @param {string | undefined} options.problem why there is none
 * @returns {ScriptsClient}
 */
export function createScripts({ client, certificate, problem }) {
  const held = () => {
    if (certificate === undefined) {
      throw new Error(
        'the test scripts have no client certificate; pnpm stack:test:up exports it to ' +
          `.cache/pki/smoke/webarchi-smoke.crt and .key${problem === undefined ? '' : ` (${problem})`}`,
      );
    }
    return certificate;
  };
  return {
    ...client('the test scripts', () => ({ dispatcher: held().dispatcher() })),
    get certificate() {
      return held();
    },
  };
}

/**
 * What Trilibre must enforce, by what WebArchi relies on: credentials once the contract snapshot has
 * the bearer scheme, TLS once the URL is https (W4). Then a missing mode fails instead of skipping.
 * @param {string} url
 */
const expected = (url) =>
  expectedEnforcement({
    snapshot: JSON.parse(readFileSync(join(REPO_ROOT, OPENAPI_SNAPSHOT_PATH), 'utf8')),
    url,
  });

/**
 * Whether Trilibre must require client certificates in this stack: yes since W5d, which sets
 * TLS_CLIENT_CERT=required in both stacks and needs Trilibre's phase 1b.2 (its `main` since
 * 2026-10-24), which reports it in `/health`. Anything else fails the steps below.
 */
const CLIENT_CERTIFICATES_EXPECTED = true;

/**
 * Trilibre's phase 1b.2 (W5): every caller presents its sidecar's certificate, and nothing else
 * authenticates.
 * @param {SmokeContext['shared']} shared
 * @returns {true | string} `true`, or why the steps on it are skipped
 */
export function clientCertificatesApply(shared) {
  return checkApplies({
    reported: shared.need('enforcement').clientCertificates,
    enforcedValue: CLIENT_CERTIFICATE_MODE,
    expected: CLIENT_CERTIFICATES_EXPECTED,
    what: 'client certificates',
  });
}

/**
 * Whether Trilibre must present its client certificate to PostgreSQL in this stack: yes since
 * W5 switched pg_hba.conf to the certificate, which needs Trilibre's phase 1b.1; Trilibre has
 * no database password any more.
 */
const DATABASE_CERTIFICATE_EXPECTED = true;

/**
 * The steps of what runs and of whom Trilibre lets in.
 * @param {SmokeContext} context
 */
export async function healthyDataSteps({
  step,
  healthyDataUrl,
  caFile,
  rootTrusted,
  clientCertificatesApply,
  fetchWithOwnCredentials,
  clients: { anonymous, scripts },
  shared,
}) {
  await step('Trilibre runs origin/main', () => {
    const check = checkStack('test');
    assert(check.ok, check.message);
    return check.message;
  });

  await step('Trilibre is healthy', async () => {
    const enforcement = await healthyDataEnforcement(healthyDataUrl, { fetch: anonymous.fetch });
    shared.give('enforcement', enforcement);
    return (
      `authentication ${enforcement.authentication ?? 'not reported'}, ` +
      `TLS ${enforcement.tls ?? 'not reported'}` +
      (rootTrusted ? '' : '; the stack root is not exported, so not trusted')
    );
  });

  await step("Trilibre's certificate is the sidecar's, from the stack's CA", async () => {
    const applies = checkApplies({
      reported: shared.need('enforcement').tls,
      enforcedValue: 'required',
      expected: expected(healthyDataUrl).tls,
      what: 'TLS',
    });
    if (applies !== true) {
      return skip(applies);
    }
    const certificate = await checkServerCertificate({ url: healthyDataUrl, caFile });
    return `${certificate.subject} from ${certificate.issuer}, ${certificate.hoursLeft} hours left`;
  });

  await step("Trilibre takes nothing but a client certificate of the stack's CA", async () => {
    const authenticates = checkApplies({
      reported: shared.need('enforcement').authentication,
      enforcedValue: 'enforced',
      expected: expected(healthyDataUrl).credentials,
      what: 'client authentication',
    });
    if (authenticates !== true) {
      return skip(authenticates);
    }
    const applies = clientCertificatesApply();
    if (applies !== true) {
      return skip(applies);
    }
    const dispatcher = scripts.certificate.dispatcher();
    const foreign = makeForeignCertificate();
    const foreignCertificate = new ClientCertificate(foreign);
    try {
      shared.give('foreignCertificate', foreign.fingerprint);
      return await checkCertificateRequired({
        url: healthyDataUrl,
        dispatcher,
        foreign: foreignCertificate.dispatcher(),
        fetch: fetchWithOwnCredentials,
      });
    } finally {
      await foreignCertificate.close();
      foreign.remove();
    }
  });

  await step("the app-api's client can change no shapes and audit nothing", async () => {
    const applies = clientCertificatesApply();
    if (applies !== true) {
      return skip(applies);
    }
    // The app-api's certificate does not leave its host group: the calls are made from inside the
    // app-api's container, with its own configuration (containerCaller).
    return checkAppApiScopes({
      appApi: containerCaller('test', 'app-api'),
      scripts: hostCaller(healthyDataUrl, { fetch: scripts.fetch }),
    });
  });

  await step('Trilibre authenticates the test scripts by their client certificate', async () => {
    const applies = clientCertificatesApply();
    if (applies !== true) {
      return skip(applies);
    }
    return checkClientCertificates({
      url: healthyDataUrl,
      certificate: scripts.certificate,
      fetch: fetchWithOwnCredentials,
    });
  });

  // WebArchi's own CA, whatever Trilibre does: its policy lists exactly the stack's names.
  await step("the stack's CA issues no name outside its certificate policy", () =>
    checkCaPolicyRefusals('test'),
  );
}

/**
 * The steps of how Trilibre reaches PostgreSQL, and what its role may do there.
 * @param {SmokeContext} context
 */
export async function databaseSteps({ step, healthyDataUrl, clients: { scripts }, shared }) {
  // Trilibre's phase 1b.1 (W5): it verifies PostgreSQL's certificate and presents its own.
  await step('Trilibre verifies PostgreSQL and presents its client certificate', () => {
    const enforcement = shared.need('enforcement');
    const applies = checkApplies({
      reported: enforcement.database === undefined ? undefined : 'reported',
      enforcedValue: 'reported',
      expected: DATABASE_CERTIFICATE_EXPECTED,
      what: 'database TLS',
    });
    if (applies !== true) {
      return skip(applies);
    }
    return checkDatabaseTls({ ssl: enforcement.database });
  });

  await step("PostgreSQL sees Trilibre's connections over TLS only", async () => {
    // A read that needs the database, so that Trilibre's pool holds a connection (it closes idle
    // ones after DB_IDLE_TIMEOUT_MS, 10 minutes in the stacks).
    await scripts.getJson(`${healthyDataUrl}/triples?limit=1`);
    return checkDatabaseConnections({
      connections: readDatabaseConnections('test'),
      clientCertificate:
        DATABASE_CERTIFICATE_EXPECTED || shared.need('enforcement').database !== undefined,
      role: DATABASE_ROLE,
    });
  });

  await step('PostgreSQL takes TCP only over TLS with the client certificate', () => {
    const rules = checkHbaRules({ rules: JSON.parse(queryPostgres('test', HBA_RULES_QUERY)) });
    const plain = refusedTcpLogin('test', { role: DATABASE_ROLE, missing: 'tls' });
    const passwordOnly = refusedTcpLogin('test', { role: DATABASE_ROLE, missing: 'certificate' });
    const ownerPlain = refusedTcpLogin('test', { role: OWNER_ROLE, missing: 'tls' });
    const owner = refusedTcpLogin('test', { role: OWNER_ROLE, missing: 'certificate' });
    return (
      `${rules}; without TLS: ${plain}; TLS with the password only: ${passwordOnly}; ` +
      `as ${OWNER_ROLE} without TLS: ${ownerPlain}; with TLS and the password only: ${owner}`
    );
  });

  // Trilibre's phase 2 (W6): the roles onedb_api and onedb_owner, the bootstrap superuser only
  // over the local socket.
  await step('PostgreSQL takes its bootstrap superuser over the local socket only', () => {
    const refused = refusedTcpLogin('test', { role: BOOTSTRAP_ROLE, missing: 'line' });
    return `${BOOTSTRAP_ROLE} over TLS with its password: ${refused}`;
  });

  await step("Trilibre's database roles are onedb_api and onedb_owner, without a password", () =>
    checkDatabaseRoles(readDatabaseRoles('test')),
  );

  await step("Trilibre's role reads and writes rows, and changes no table", () => {
    /** @param {readonly string[]} statements */
    const outcomes = (statements) =>
      Object.fromEntries(
        statements.map((statement) => [statement, tryAsRole('test', DATABASE_ROLE, statement)]),
      );
    return checkRolePrivileges({
      role: DATABASE_ROLE,
      refused: outcomes(ROLE_PROBES.refused),
      allowed: outcomes(ROLE_PROBES.allowed),
    });
  });

  await step('the schema service applied the schema as onedb_owner with its certificate', () =>
    checkSchemaRun(readSchemaRun('test')),
  );
}
