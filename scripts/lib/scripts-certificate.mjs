// The test scripts' client certificate on this machine (plan W5d). The sidecar `smoke-cert` of each
// stack issues `webarchi-smoke` into its own volume and renews it at two thirds of its lifetime;
// the scripts on the host cannot read that volume, so they use a copy in
// .cache/pki/<smoke|preview>/webarchi-smoke.crt and .key (`exportClientCertificate`), as an
// operator copies a certificate out of its host group. Since HealthyData requires certificates, a
// copy that outlived its certificate locks the scripts out, and a copy taken just before the
// sidecar's renewal lives only a third of the lifetime (8 of 24 hours). So the copy is taken again
// from the running sidecar whenever it is past the point where the sidecar renews it: the sidecar
// then holds a newer certificate, with at least a third of its lifetime left. `scripts/stack.mjs`
// takes it after every start (and `pnpm stack:<test|preview>:certificate` on demand); every script
// that calls HealthyData takes it again when due, before it starts and while it runs
// ({@link ScriptsCertificate}), and `ClientCertificate` presents a replaced copy on new connections.

import { X509Certificate } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

import { ClientCertificate } from '../../packages/healthydata-client/src/index.ts';
import { SCRIPTS_CLIENT_ID } from './healthydata-clients.mjs';
import { serviceContainer } from './healthydata.mjs';
import { clientCertificateFiles, exportClientCertificate, pemCertificates } from './pki.mjs';

/** The sidecar that issues the test scripts' certificate in each stack. */
export const SCRIPTS_SIDECAR = 'smoke-cert';

/** Where the sidecar keeps the certificate and key (its volume `smoke_certs`). */
const SIDECAR_FILES = { cert: '/certs/tls.crt', key: '/certs/tls.key' };

/** The fraction of a certificate's lifetime after which the sidecar renews it. */
export const RENEWAL_POINT = 2 / 3;

/** How often a running script looks at its copy at most, in milliseconds. */
export const CHECK_INTERVAL_MS = 60_000;

/**
 * Reads a file of a stack's `smoke-cert` with `docker exec … cat`.
 * @param {string} stackName
 * @param {string} path
 * @returns {string}
 */
export function readFromSidecar(stackName, path) {
  const container = serviceContainer(stackName, SCRIPTS_SIDECAR);
  if (container === null) {
    throw new Error(`the stack runs no ${SCRIPTS_SIDECAR}`);
  }
  return execFileSync('docker', ['exec', container, 'cat', path], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/**
 * Copies the test scripts' certificate and key out of the running sidecar of a stack to
 * .cache/pki/<smoke|preview>/, checked by {@link exportClientCertificate} (its CN, the key its
 * own; the key with mode 0600).
 * @param {{ cacheDir: string, stackName: string, read?: (stackName: string, path: string) => string }} options
 * @returns {{ certFile: string, keyFile: string, caFile: string, validTo: string }}
 */
export function exportScriptsCertificate({ cacheDir, stackName, read = readFromSidecar }) {
  // The certificate first, then the key: the sidecar moves the key into place first, so a pair read
  // in this order during a renewal can still mismatch, which the export refuses and a retry solves.
  const certificatePem = read(stackName, SIDECAR_FILES.cert);
  const keyPem = read(stackName, SIDECAR_FILES.key);
  return exportClientCertificate({
    cacheDir,
    stackName,
    subject: SCRIPTS_CLIENT_ID,
    certificatePem,
    keyPem,
  });
}

/**
 * The state of a stack's copy of the scripts' certificate: `missing`; `current` before the
 * sidecar's renewal point; `renewal-due` from it (the sidecar holds a newer one); `expired`.
 * @param {{ cacheDir: string, stackName: string, now?: number }} options
 * @returns {{ state: 'missing' } | { state: 'current' | 'renewal-due' | 'expired',
 *   validFrom: string, validTo: string, renewalAt: string }}
 */
export function copyState({ cacheDir, stackName, now = Date.now() }) {
  const { certFile, keyFile } = clientCertificateFiles(cacheDir, stackName);
  if (!existsSync(certFile) || !existsSync(keyFile)) {
    return { state: 'missing' };
  }
  const [leaf] = pemCertificates(readFileSync(certFile, 'utf8'));
  if (leaf === undefined) {
    return { state: 'missing' };
  }
  const certificate = new X509Certificate(leaf);
  const validFrom = Date.parse(certificate.validFrom);
  const validTo = Date.parse(certificate.validTo);
  const renewalAt = validFrom + (validTo - validFrom) * RENEWAL_POINT;
  const state = now >= validTo ? 'expired' : now >= renewalAt ? 'renewal-due' : 'current';
  return {
    state,
    validFrom: new Date(validFrom).toISOString(),
    validTo: new Date(validTo).toISOString(),
    renewalAt: new Date(renewalAt).toISOString(),
  };
}

/**
 * Takes the copy again from the running sidecar when it is missing, past the renewal point or
 * expired; leaves a current one alone. When the sidecar cannot be read (the stack is down, Docker is
 * not reachable from this shell, the pair is mid-renewal), it keeps the copy and says why, so that
 * the caller can go on with a copy that is still valid, or name the problem when it is not.
 * @param {{ cacheDir: string, stackName: string, now?: number,
 *   read?: (stackName: string, path: string) => string }} options
 * @returns {{ refreshed: boolean, state: string, validTo?: string, problem?: string }}
 */
export function refreshScriptsCertificate({
  cacheDir,
  stackName,
  now = Date.now(),
  read = readFromSidecar,
}) {
  const before = copyState({ cacheDir, stackName, now });
  if (before.state === 'current') {
    return { refreshed: false, state: before.state, validTo: before.validTo };
  }
  try {
    const exported = exportScriptsCertificate({ cacheDir, stackName, read });
    const after = copyState({ cacheDir, stackName, now });
    return { refreshed: true, state: after.state, validTo: exported.validTo };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return {
      refreshed: false,
      state: before.state,
      ...(before.state === 'missing' ? {} : { validTo: before.validTo }),
      problem: `the copy of ${SCRIPTS_CLIENT_ID}'s certificate is ${before.state} and could not be taken again from ${SCRIPTS_SIDECAR}: ${reason.split('\n')[0]}`,
    };
  }
}

/**
 * The scripts' client certificate as a running script uses it: a `ClientCertificate` over the
 * copy, which first takes the copy again when it is due ({@link refreshScriptsCertificate}), at
 * most once per {@link CHECK_INTERVAL_MS}. A replaced copy reaches new connections through
 * `ClientCertificate`'s own check of the files. Only for the exported copy: files given by
 * `WEBARCHI_SMOKE_CLIENT_CERT_FILE` are the caller's to keep current.
 */
export class ScriptsCertificate extends ClientCertificate {
  #refresh;
  #now;
  #checkedAt = Number.NEGATIVE_INFINITY;
  #onProblem;

  /**
   * @param {{ certFile: string, keyFile: string, caFile?: string }} files
   * @param {{ cacheDir: string, stackName: string, now?: () => number,
   *   refresh?: typeof refreshScriptsCertificate, onProblem?: (problem: string) => void,
   *   checkIntervalMs?: number }} options
   */
  constructor(files, { cacheDir, stackName, now = Date.now, refresh, onProblem, ...options }) {
    super(files, { now, ...options });
    this.#now = now;
    this.#onProblem = onProblem ?? ((problem) => console.warn(`warning: ${problem}`));
    this.#refresh = () =>
      (refresh ?? refreshScriptsCertificate)({ cacheDir, stackName, now: this.#now() });
  }

  /** @override */
  dispatcher() {
    const now = this.#now();
    if (now - this.#checkedAt >= CHECK_INTERVAL_MS) {
      this.#checkedAt = now;
      const result = this.#refresh();
      if (result.problem !== undefined) {
        this.#onProblem(result.problem);
      }
    }
    return super.dispatcher();
  }
}
