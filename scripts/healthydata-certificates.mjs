// Checks HealthyData's precondition for `TLS_CLIENT_CERT=required` in a running stack (plan W5d;
// scripts/lib/certificate-switch.mjs): every caller has run through a renewal of its client
// certificate and past the expiry of the one it had before, and since then authenticates with the
// current one, without a `certificate-ignored` warning or a refusal of its certificate. Reads only:
// the sidecars' logs and certificates, HealthyData's log and `/health`, the installer's last run,
// and one read of the test scripts with their (refreshed) certificate alone.
//
//   pnpm healthydata:certificates -- preview      (or test; default preview)
//
// Exits with 0 when every caller is ready, 1 when one is not, and 2 on a usage error.

import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { ClientCertificate } from '../packages/healthydata-client/src/index.ts';
import {
  CALLERS,
  certificateValidity,
  chainProblem,
  judgeCaller,
  parseSidecarEvents,
} from './lib/certificate-switch.mjs';
import {
  callHealthyData,
  healthyDataAccess,
  healthyDataEnforcement,
  trustStackRoot,
} from './lib/healthydata-access.mjs';
import { parseAuditLines, readHealthyDataLog } from './lib/healthydata-certificates.mjs';
import { STACKS, serviceContainer } from './lib/healthydata.mjs';

const [stackName = 'preview', ...rest] = process.argv.slice(2).filter((arg) => arg !== '--');
// The production stack and the demo have no client for the scripts on their host (#137, #286).
if (!['preview', 'test'].includes(stackName) || rest.length > 0) {
  console.error('Usage: node scripts/healthydata-certificates.mjs [preview|test]');
  process.exit(2);
}

function docker(args) {
  return execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function container(service) {
  const id = serviceContainer(stackName, service);
  if (id === null) {
    throw new Error(`${STACKS[stackName].project} runs no ${service}`);
  }
  return id;
}

/** The last run of a one-shot service, from `docker inspect`, or undefined without a container. */
function lastRun(service) {
  const ids = docker([
    'ps',
    '--all',
    '--quiet',
    '--filter',
    `label=com.docker.compose.project=${STACKS[stackName].project}`,
    '--filter',
    `label=com.docker.compose.service=${service}`,
  ])
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (ids.length === 0) {
    return undefined;
  }
  const state = JSON.parse(docker(['inspect', '--format', '{{json .State}}', ids[0]]));
  return {
    startedAt: Date.parse(state.StartedAt),
    exitCode: state.ExitCode,
    running: state.Running === true,
  };
}

try {
  const access = healthyDataAccess(stackName);
  trustStackRoot(access);
  if (access.problem !== undefined) {
    console.warn(`warning: ${access.problem}`);
  }
  const enforcement = await healthyDataEnforcement(access.url);
  console.log(
    `${STACKS[stackName].project}: HealthyData takes client certificates ` +
      `${enforcement.clientCertificates ?? '(not reported)'}`,
  );
  if (!['optional', 'required'].includes(enforcement.clientCertificates)) {
    throw new Error('HealthyData does not take client certificates here; nothing to check');
  }
  const audit = parseAuditLines(readHealthyDataLog(stackName));

  let probe;
  if (access.clientCertificate !== undefined) {
    const certificate = new ClientCertificate(access.clientCertificate);
    try {
      const result = await callHealthyData(fetch, `${access.url}/triples?limit=1`, {
        dispatcher: certificate.dispatcher(),
      });
      probe = { status: result.status };
    } finally {
      await certificate.close();
    }
  }

  const now = Date.now();
  const rootPem = readFileSync(access.caFile, 'utf8');
  let ready = true;
  for (const caller of CALLERS) {
    const sidecar = container(caller.sidecar);
    const log = readContainerLog(sidecar);
    const pem = docker(['exec', sidecar, 'cat', '/certs/tls.crt']);
    const chain = chainProblem({ pem, rootPem, subject: caller.client, now });
    const verdict = judgeCaller({
      caller,
      now,
      events: parseSidecarEvents(log),
      validity: certificateValidity(pem),
      ...(chain === undefined ? {} : { chain }),
      audit,
      ...(caller.service === undefined ? {} : { run: lastRun(caller.service) }),
      ...(caller.evidence === 'probe' && probe !== undefined ? { probe } : {}),
    });
    ready &&= verdict.ready;
    console.log(`${verdict.ready ? 'READY  ' : 'NOT YET'} ${verdict.client}`);
    for (const detail of verdict.details) {
      console.log(`        ${detail}`);
    }
  }
  console.log(
    ready
      ? `Every caller of ${STACKS[stackName].project} authenticates with its renewed certificate.`
      : `Not every caller of ${STACKS[stackName].project} has shown it yet; do not switch to required.`,
  );
  process.exitCode = ready ? 0 : 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}

/** A container's log, stdout and stderr together (a sidecar logs to stderr). */
function readContainerLog(id) {
  const result = spawnSync('docker', ['logs', id], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new Error(`docker logs ${id} failed: ${result.stderr.trim()}`);
  }
  return `${result.stdout}\n${result.stderr}`;
}
