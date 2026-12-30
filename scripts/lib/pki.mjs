// The certificate authority of each stack, seen from the host (infra/docker/README.md, "PKI"):
// the provisioner password, the root fingerprint that the preview, the production stack and the
// demo pin, and the root certificate exported for the scripts on this machine (and, of the
// production stack and the demo, for the reverse proxy on their host, which verifies the web by it;
// issues #137 and #286). Nothing here is ever written to the repository: the files live in .cache/,
// which Git ignores.

import { spawnSync } from 'node:child_process';
import { X509Certificate, createPrivateKey, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { SCRIPTS_CLIENT_ID } from './healthydata-clients.mjs';
import { STACKS } from './healthydata.mjs';
import { hostedStack, isHostedStack } from './hosted-stacks.mjs';
import { inspectVolume } from './demo-reset.mjs';
import { generatedOnce, stackFile } from './secret-file.mjs';

/** The root certificate inside the CA container (STEPPATH of the step-ca image). */
export const CA_ROOT_PATH = '/home/step/certs/root_ca.crt';

/**
 * The provisioner password of the smoke stack's CA: fixed and not secret, like the smoke stack's
 * client secrets. The smoke CA is disposable and issues for that stack only.
 */
export const SMOKE_CA_PROVISIONER_PASSWORD = 'webarchi-smoke-ca-password-not-secret';

/** The folder under .cache/pki per stack, as the test scripts name the stacks. */
const PKI_FOLDERS = { preview: 'preview', test: 'smoke', production: 'production', demo: 'demo' };

/** The folder that holds the exported root of a stack: `.cache/pki/<preview|smoke|production|demo>`. */
export function pkiDir(cacheDir, stackName) {
  const folder = PKI_FOLDERS[stackName];
  if (folder === undefined) {
    throw new Error(`Unknown stack "${stackName}"`);
  }
  return join(cacheDir, 'pki', folder);
}

/** The provisioner password of the preview, the production stack or the demo, generated once by scripts/stack.mjs. */
export function caPasswordFile(cacheDir, stackName = 'preview') {
  return stackFile(cacheDir, stackName, 'ca-password');
}

/** The pinned root fingerprint of the preview, the production stack or the demo, written at its CA's first start. */
export function fingerprintPinFile(cacheDir, stackName = 'preview') {
  return stackFile(cacheDir, stackName, 'ca-fingerprint');
}

/**
 * The Docker volume of a stack's CA: the compose files' `ca_data`, which Compose names after the
 * project. It holds the CA's keys, encrypted under the provisioner password it was initialised
 * with, and that password itself (`secrets/password`, where the step-ca image keeps it).
 */
export function caDataVolume(stackName) {
  return `${STACKS[stackName].project}_ca_data`;
}

/**
 * The provisioner password of a stack's CA: fixed for the smoke stack; for the preview, the
 * production stack and the demo generated once into .cache/<stack>-ca-password, at the CA's first
 * start, and read back on every later call. While the CA's volume is there, a missing or empty
 * file stops every call (issue #321; `generate` and `volumePresence` as in
 * scripts/lib/secret-file.mjs): the sidecars would get no certificate with a new password, in the
 * middle of an update. No flag writes it anew; the way out is the CA's volume, which keeps the
 * password. The password is never empty: Compose silently gives a secret from an empty variable
 * no file.
 */
export function caProvisionerPassword({ cacheDir, stackName, generate, volumePresence, pending }) {
  if (stackName === 'test') {
    return SMOKE_CA_PROVISIONER_PASSWORD;
  }
  return generatedOnce({
    cacheDir,
    stackName,
    name: 'ca-password',
    volumeOf: caDataVolume,
    holds: "the CA's keys under the password it was initialised with",
    wayOut:
      "Restore it from a copy (mode 0600), or take it again from the CA's volume, which keeps it " +
      '(infra/docker/README.md, "A lost file of a stack"); with another password the certificate ' +
      "sidecars get no certificates from the stack's CA.",
    make: () => randomBytes(32).toString('hex'),
    generate,
    volumePresence,
    pending,
  });
}

/** The certificates of a PEM text, in their order, or none. */
export function pemCertificates(text) {
  return String(text).match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? [];
}

/** A fingerprint as `step certificate fingerprint` prints it: 64 lowercase hex digits. */
export function normalizeFingerprint(value) {
  const normalized = String(value).replace(/[\s:]/g, '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalized)) {
    throw new Error(`"${value}" is not a SHA-256 fingerprint`);
  }
  return normalized;
}

/**
 * The fingerprint of a root certificate in PEM form: the SHA-256 of its DER form, which the
 * sidecars check with `step ca bootstrap --fingerprint`. Refuses anything but exactly one
 * self-signed CA certificate.
 */
export function rootFingerprint(pem) {
  const blocks = pemCertificates(pem);
  if (blocks.length !== 1) {
    throw new Error(`Expected one root certificate, found ${blocks.length}`);
  }
  const certificate = new X509Certificate(blocks[0]);
  if (
    !certificate.ca ||
    certificate.subject !== certificate.issuer ||
    !certificate.verify(certificate.publicKey)
  ) {
    throw new Error(`Not a self-signed root certificate: ${certificate.subject}`);
  }
  return normalizeFingerprint(certificate.fingerprint256);
}

/** The pinned fingerprint of the preview, the production stack or the demo, or null before its CA's first start. */
export function readPinnedFingerprint(cacheDir, stackName = 'preview') {
  const file = fingerprintPinFile(cacheDir, stackName);
  if (!existsSync(file)) {
    return null;
  }
  return normalizeFingerprint(readFileSync(file, 'utf8'));
}

export function pinFingerprint(cacheDir, fingerprint, stackName = 'preview') {
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(fingerprintPinFile(cacheDir, stackName), `${normalizeFingerprint(fingerprint)}\n`);
}

/**
 * Why a stack whose CA is kept cannot be started again, as far as the pin says: the pin is missing
 * while the CA's volume is there, which a start refuses once its CA runs
 * ({@link compareFingerprints}, `established`). For an action that removes something first and
 * starts afterwards, the demo's reset, so that it refuses before the removal (issue #321). Docker
 * is asked only when the pin is missing; `volumePresence` throws when Docker cannot say.
 * @param {{ cacheDir: string, stackName: string,
 *   volumePresence?: (volume: string) => 'present' | 'absent' }} options
 * @returns {string | null}
 */
export function lostPinProblem({ cacheDir, stackName, volumePresence = inspectVolume }) {
  if (readPinnedFingerprint(cacheDir, stackName) !== null) {
    return null;
  }
  const volume = caDataVolume(stackName);
  if (volumePresence(volume) !== 'present') {
    return null;
  }
  return (
    `${fingerprintPinFile(cacheDir, stackName)} is missing, while the stack has the Docker ` +
    `volume ${volume}, which holds the CA whose root it pins: the root is pinned at the CA's ` +
    'first start and never anew over a CA that is there, so the start after this action would ' +
    "stop. Restore the file from a copy; or run the stack's update, which stops once the CA " +
    'alone runs and names the fingerprint that it serves, compare that with the root that the ' +
    'installation trusts (infra/docker/README.md, "A lost file of a stack"), and write it into ' +
    'the file. The stack has not been changed.'
  );
}

/**
 * Compares the fingerprint of the root that a stack's CA serves with the pinned one. `established`:
 * the CA's volume was there before this start, so a missing pin is a lost one and not that of a
 * first start; pinning whatever answers then would void the pin (issue #321).
 * @returns {{ ok: boolean, pin: boolean, message: string }} `pin` when nothing is pinned yet.
 */
export function compareFingerprints({ stack, pinned, actual, established = false }) {
  if (pinned === null && established) {
    return {
      ok: false,
      pin: false,
      message:
        `${stack}: .cache/${stack}-ca-fingerprint is missing, while the CA's volume was there ` +
        "before this start: the root is pinned at the CA's first start and never anew over a CA " +
        `that is there. The CA serves the root with the fingerprint ${actual}; nothing else was ` +
        'started. Restore the file from a copy; or, once that fingerprint is checked against the ' +
        'root that the installation trusts (infra/docker/README.md, "A lost file of a stack"), ' +
        'write it into the file and run the action again.',
    };
  }
  if (pinned === null) {
    return {
      ok: true,
      pin: true,
      message: `${stack}: pinning the fingerprint of the CA's root, ${actual}`,
    };
  }
  if (pinned === actual) {
    return {
      ok: true,
      pin: false,
      message: `${stack}: the CA's root matches the pinned fingerprint ${actual.slice(0, 16)}…`,
    };
  }
  return {
    ok: false,
    pin: false,
    message:
      `${stack}: the CA's root has the fingerprint ${actual}, but ` +
      `.cache/${stack}-ca-fingerprint pins ${pinned}. The CA was re-initialised (its volume ` +
      'replaced) or another CA answers; nothing else was started. Only when the CA was replaced ' +
      `deliberately: write that fingerprint into .cache/${stack}-ca-fingerprint and run the ` +
      'update again, which issues every certificate anew.',
  };
}

/**
 * The image that reads the root out of a CA's volume while the CA does not run: that of the compose
 * files' `ca-fingerprint`, which reads the same file from the same volume, so that the host has it
 * already (a unit test keeps the two in step).
 */
export const CA_VOLUME_READER_IMAGE =
  'smallstep/step-cli:0.31.0@sha256:107e8497646c0e7c06cc5b6fd6fa13b5d2001909df6d7da3706b8541ed42bddf';

/** The root certificate in the CA's volume, which the CA mounts at /home/step ({@link CA_ROOT_PATH}). */
export const CA_ROOT_IN_VOLUME = 'certs/root_ca.crt';

/**
 * Reads the root certificate out of a stack's CA volume, for a CA that does not run, whose root
 * cannot be asked for: by a throwaway container without network that mounts the volume read-only,
 * as `ca-fingerprint` does. Nothing of the stack is started and nothing is written. Throws with
 * Docker's message when the root cannot be read.
 * @param {string} stackName
 * @param {typeof spawnSync} [spawn]
 * @returns {string} the root in PEM form
 */
export function readRootFromVolume(stackName, spawn = spawnSync) {
  const volume = caDataVolume(stackName);
  const result = spawn(
    'docker',
    [
      'run',
      '--rm',
      '--network',
      'none',
      '--user',
      'root',
      '--volume',
      `${volume}:/ca:ro`,
      '--entrypoint',
      'cat',
      CA_VOLUME_READER_IMAGE,
      `/ca/${CA_ROOT_IN_VOLUME}`,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' },
  );
  if (result.status !== 0) {
    const said = String(result.stderr ?? '').trim();
    throw new Error(
      `reading ${CA_ROOT_IN_VOLUME} from the volume ${volume} failed ` +
        `(${result.error?.message ?? `exit code ${result.status}`})${said === '' ? '' : `: ${said}`}`,
    );
  }
  return String(result.stdout);
}

/**
 * Why the start after the demo's reset, which keeps the CA's volume and removes OneDB's first,
 * would stop at the pin of the CA's root, or null (issues #321 and #374), so that the reset refuses
 * before it removes anything. The root is read from the running CA, or, when the CA does not run,
 * from its volume ({@link readRootFromVolume}). A pin over a stack without that volume names no
 * root that the start could find, as the start would make a new CA; a root that cannot be read is
 * refused as well. No pin is no problem here: a lost one is {@link lostPinProblem}'s, and a first
 * start pins its CA's root. `volumePresence` throws when Docker cannot say.
 * @param {{
 *   stackName: string,
 *   pinned: string | null,
 *   caRuns: () => boolean,
 *   readServed: () => string,
 *   volumePresence?: (volume: string) => 'present' | 'absent',
 *   readVolume?: (stackName: string) => string,
 * }} options
 * @returns {string | null}
 */
export function keptPinProblem({
  stackName,
  pinned,
  caRuns,
  readServed,
  volumePresence = inspectVolume,
  readVolume = readRootFromVolume,
}) {
  if (pinned === null) {
    return null;
  }
  const pin = `.cache/${stackName}-ca-fingerprint`;
  const unchanged = 'The stack has not been changed.';
  let read;
  let source;
  if (caRuns()) {
    read = readServed;
    source = 'read from the running CA';
  } else {
    const volume = caDataVolume(stackName);
    if (volumePresence(volume) !== 'present') {
      return (
        `${stackName}: ${pin} pins ${pinned}, but the stack has no Docker volume ${volume} for ` +
        'its CA, so the start after this reset would make a new CA, whose root the pin does not ' +
        "name, and stop. Restore the volume; or, only when the CA was removed deliberately, run the stack's " +
        'update, which stops once the new CA alone runs and names the fingerprint that it serves, ' +
        `and write that into the file once the reverse proxy trusts the new root. ${unchanged}`
      );
    }
    read = () => readVolume(stackName);
    source = `read from its volume ${volume}, as the CA does not run`;
  }
  let actual;
  try {
    actual = rootFingerprint(read());
  } catch (error) {
    return (
      `${stackName}: the CA's root could not be read (${source}): ` +
      `${error instanceof Error ? error.message : error}. So ${pin}, which pins ${pinned}, cannot ` +
      "be compared with it before this reset. Run the stack's update, which compares it once the " +
      `CA runs, and then the reset. ${unchanged}`
    );
  }
  if (actual === pinned) {
    return null;
  }
  return (
    `${stackName}: the CA's root has the fingerprint ${actual}, but ${pin} pins ${pinned} ` +
    `(${source}), so the start after this reset would stop. Restore the file from a copy; or, ` +
    `only when the CA was replaced deliberately, write that fingerprint into the file. ${unchanged}`
  );
}

/**
 * Writes the root of a stack's CA and its fingerprint to .cache/pki/<preview|smoke|production|demo>/,
 * for the scripts on this machine that call into the stack (and the reverse proxy in front of the
 * production stack and the demo). Returns the path of the root.
 */
export function exportRoot({ cacheDir, stackName, pem, fingerprint }) {
  const dir = pkiDir(cacheDir, stackName);
  mkdirSync(dir, { recursive: true });
  const rootFile = join(dir, 'root_ca.crt');
  writeFileSync(rootFile, pem.endsWith('\n') ? pem : `${pem}\n`);
  writeFileSync(join(dir, 'root_ca.fingerprint'), `${normalizeFingerprint(fingerprint)}\n`);
  return rootFile;
}

/**
 * The files of a client certificate in `.cache/pki/<preview|smoke>/`, by default the test scripts'
 * (`webarchi-smoke`, which `smoke-cert` issues in each stack), as
 * {@link exportClientCertificate} writes them, with the stack's root to verify HealthyData by.
 */
export function clientCertificateFiles(cacheDir, stackName, subject = SCRIPTS_CLIENT_ID) {
  const dir = pkiDir(cacheDir, stackName);
  return {
    certFile: join(dir, `${subject}.crt`),
    keyFile: join(dir, `${subject}.key`),
    caFile: join(dir, 'root_ca.crt'),
  };
}

/** Writes a file next to its target and moves it into place, so no reader sees half of it. */
function writeAtomically(file, content, mode) {
  const temporary = `${file}.tmp`;
  // A leftover of an interrupted run would keep its mode: a new file gets the one given.
  rmSync(temporary, { force: true });
  writeFileSync(temporary, content, { mode });
  renameSync(temporary, file);
}

/**
 * Writes a client certificate that a stack's sidecar issued, with its key, to
 * .cache/pki/<preview|smoke>/ for the scripts on this machine (plan W5): the files that
 * `smoke-cert` holds for the test scripts, as an operator copies a certificate out of its host
 * group. Refuses a certificate whose CN is not `subject` and a key that is not its own, without
 * showing the key. The key gets mode 0600.
 * @returns {{ certFile: string, keyFile: string, caFile: string, validTo: string }}
 */
export function exportClientCertificate({
  cacheDir,
  stackName,
  subject = SCRIPTS_CLIENT_ID,
  certificatePem,
  keyPem,
}) {
  const [first] = pemCertificates(certificatePem);
  if (first === undefined) {
    throw new Error(`The client certificate of ${subject} holds no certificate`);
  }
  const leaf = new X509Certificate(first);
  if (!leaf.subject.split('\n').includes(`CN=${subject}`)) {
    throw new Error(`The client certificate of ${subject} has the subject ${leaf.subject}`);
  }
  let key;
  try {
    key = createPrivateKey(keyPem);
  } catch {
    throw new Error(`The key of the client certificate of ${subject} is no private key`);
  }
  if (!leaf.checkPrivateKey(key)) {
    throw new Error(`The key of the client certificate of ${subject} does not belong to it`);
  }
  const files = clientCertificateFiles(cacheDir, stackName, subject);
  mkdirSync(pkiDir(cacheDir, stackName), { recursive: true });
  const text = (pem) => (pem.endsWith('\n') ? pem : `${pem}\n`);
  writeAtomically(files.keyFile, text(String(keyPem)), 0o600);
  writeAtomically(files.certFile, text(String(certificatePem)), 0o644);
  return { ...files, validTo: new Date(leaf.validTo).toISOString() };
}

/**
 * Forgets a stack's CA once its volumes are removed: the exported root and client certificate,
 * and for the preview the pinned fingerprint, so that the next start pins the new CA. The
 * preview's provisioner password stays; the new CA is initialised with it. The production stack's
 * volumes are never removed by a script (issue #137), and the demo's reset keeps its CA's volume
 * (issue #286), so that the root the reverse proxy trusts stays: their CA is never forgotten.
 */
export function forgetCa({ cacheDir, stackName }) {
  if (isHostedStack(stackName)) {
    const { label } = hostedStack(stackName);
    throw new Error(
      `The CA of ${label} is never forgotten: no script removes its volume, which the root the ` +
        'reverse proxy trusts comes from',
    );
  }
  rmSync(pkiDir(cacheDir, stackName), { recursive: true, force: true });
  if (stackName === 'preview') {
    rmSync(fingerprintPinFile(cacheDir), { force: true });
  }
}
