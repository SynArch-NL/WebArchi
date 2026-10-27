// Whether a stack may switch HealthyData to `TLS_CLIENT_CERT=required` (plan W5d): HealthyData's
// precondition (its docs/api/api-layer.md, "Client certificates") is that every caller has run
// through a renewal of its certificate and past the expiry of the certificate it had before, with
// its requests still authenticated by the certificate and no `certificate-ignored` warning for it.
// Before that expiry the old certificate still authenticates, so a caller that never picked up its
// renewal would pass unnoticed. The check reads, and changes nothing: the sidecars' logs and
// certificates, HealthyData's `Audit` lines, the installer's last run, and one read of the test
// scripts with their certificate alone (`scripts/healthydata-certificates.mjs`).

import { X509Certificate } from 'node:crypto';

import { pemCertificates } from './pki.mjs';

/** The callers, their sidecars, and how each shows that it uses its current certificate. */
export const CALLERS = Object.freeze([
  Object.freeze({ client: 'webarchi-app-api', sidecar: 'app-api-cert', evidence: 'writes' }),
  Object.freeze({
    client: 'webarchi-installer',
    sidecar: 'semantic-install-cert',
    evidence: 'run',
    service: 'semantic-install',
  }),
  Object.freeze({ client: 'webarchi-smoke', sidecar: 'smoke-cert', evidence: 'probe' }),
]);

/** A line of a sidecar (`issue-and-renew.sh`): `<time> pki[<name>]: issued: …` or `renewed …`. */
const SIDECAR_EVENT =
  /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ) pki\[[^\]]*\]: (issued:|renewed certificate)/;

/**
 * The issues and renewals in a sidecar's log, oldest first.
 * @returns {Array<{ kind: 'issued' | 'renewed', time: number }>}
 */
export function parseSidecarEvents(log) {
  const events = [];
  for (const line of String(log).split('\n')) {
    const match = SIDECAR_EVENT.exec(line.trim());
    if (match !== null) {
      events.push({
        kind: match[2] === 'issued:' ? 'issued' : 'renewed',
        time: Date.parse(match[1]),
      });
    }
  }
  return events.sort((a, b) => a.time - b.time);
}

/** The validity of the first certificate of a PEM text. */
export function certificateValidity(pem) {
  const [leaf] = pemCertificates(pem);
  if (leaf === undefined) {
    throw new Error('no certificate');
  }
  const certificate = new X509Certificate(leaf);
  return { validFrom: Date.parse(certificate.validFrom), validTo: Date.parse(certificate.validTo) };
}

/**
 * When every certificate of a sidecar but its current one has expired: the one before the current
 * one was issued at the second-latest event of its log (or, with one event, before this container
 * logged anything, so before that event) and lives as long as the current one. `renewed` says
 * whether the log shows a renewal at all.
 * @param {{ events: ReturnType<typeof parseSidecarEvents>,
 *   validity: ReturnType<typeof certificateValidity> }} options
 * @returns {{ renewed: boolean, previousExpiry: number | undefined }}
 */
export function previousExpiry({ events, validity }) {
  const lifetime = validity.validTo - validity.validFrom;
  const before = events.at(-2) ?? events.at(-1);
  return {
    renewed: events.some((event) => event.kind === 'renewed'),
    previousExpiry: before === undefined ? undefined : before.time + lifetime,
  };
}

/**
 * Whether a sidecar's current certificate (the leaf and the intermediate, as the sidecar writes
 * them) chains to the stack's root and names the client, as HealthyData will verify it: the reason
 * when not, or undefined.
 */
export function chainProblem({ pem, rootPem, subject, now = Date.now() }) {
  const [leafPem, ...intermediates] = pemCertificates(pem);
  const [root] = pemCertificates(rootPem).map((block) => new X509Certificate(block));
  if (leafPem === undefined || root === undefined) {
    return 'no certificate or no root to check';
  }
  const leaf = new X509Certificate(leafPem);
  if (!leaf.subject.split('\n').includes(`CN=${subject}`)) {
    return `its certificate has the subject ${leaf.subject.replaceAll('\n', ', ')}`;
  }
  if (now < Date.parse(leaf.validFrom) || now >= Date.parse(leaf.validTo)) {
    return `its certificate is not valid now (${leaf.validFrom} to ${leaf.validTo})`;
  }
  let issued = leaf;
  for (const block of intermediates) {
    const intermediate = new X509Certificate(block);
    if (!issued.checkIssued(intermediate) || !issued.verify(intermediate.publicKey)) {
      return `its certificate is not issued by ${intermediate.subject.replaceAll('\n', ', ')}`;
    }
    issued = intermediate;
  }
  if (!issued.checkIssued(root) || !issued.verify(root.publicKey)) {
    return "its certificate does not chain to the stack's root";
  }
  return undefined;
}

/**
 * The verdict for one caller. Everybody: its sidecar has renewed a certificate, every certificate
 * before the current one has expired, the current one chains to the stack's root, and HealthyData
 * neither ignored (`certificate-ignored`) nor refused a certificate of it, nor audited a request
 * of it with another credential, since that expiry. Then per caller:
 * - the app-api, a long-running process that must follow its renewals (HealthyData's case): at
 *   least one audited request since that expiry;
 * - the installer, a one-shot process that reads its files anew on every run, so that it cannot
 *   hold an earlier certificate: its last run succeeded, with nothing ignored or refused since it
 *   started;
 * - the test scripts, which take their copy again when due: a read with the current certificate
 *   alone answers 200.
 * @param {{ caller: (typeof CALLERS)[number], now: number,
 *   events: ReturnType<typeof parseSidecarEvents>,
 *   validity: ReturnType<typeof certificateValidity>, chain?: string,
 *   audit: Array<{ event: string, client?: string, credential?: string, reason?: string,
 *     certificate?: { subject?: string }, time?: number }>,
 *   run?: { startedAt: number, exitCode: number, running: boolean },
 *   probe?: { status: number } }} input
 * @returns {{ client: string, ready: boolean, details: string[], problems: string[] }}
 */
export function judgeCaller({ caller, now, events, validity, chain, audit, run, probe }) {
  const { client, evidence } = caller;
  const details = [];
  const problems = [];
  const iso = (time) => new Date(time).toISOString();
  details.push(`current certificate ${iso(validity.validFrom)} to ${iso(validity.validTo)}`);
  if (chain !== undefined) {
    problems.push(chain);
  }

  const { renewed, previousExpiry: expiry } = previousExpiry({ events, validity });
  if (!renewed) {
    problems.push(`its sidecar has not renewed a certificate yet (${events.length} issues logged)`);
  }
  if (expiry === undefined) {
    problems.push('its sidecar logged no certificate');
  } else if (now <= expiry) {
    problems.push(`the certificate before the current one is valid until ${iso(expiry)}`);
  } else {
    details.push(`every earlier certificate expired by ${iso(expiry)}`);
  }
  // The installer's evidence is its last run, whenever it was; everybody else's comes after the
  // expiry of the earlier certificates.
  const since =
    evidence === 'run' && run !== undefined ? run.startedAt : (expiry ?? Number.POSITIVE_INFINITY);
  const mine = audit.filter((entry) => entry.time !== undefined && entry.time >= since);

  const ignored = mine.filter(
    (entry) => entry.event === 'certificate-ignored' && entry.client === client,
  );
  if (ignored.length > 0) {
    problems.push(`${ignored.length} certificate-ignored warnings (${ignored[0].reason})`);
  }
  const refused = mine.filter(
    (entry) => entry.event === 'refused' && entry.certificate?.subject === client,
  );
  if (refused.length > 0) {
    problems.push(`${refused.length} refusals of its certificate (${refused[0].reason})`);
  }
  const requests = mine.filter((entry) => entry.event === 'request' && entry.client === client);
  const other = requests.filter((entry) => entry.credential !== 'certificate');
  if (other.length > 0) {
    const credentials = [...new Set(other.map((entry) => entry.credential))].join(', ');
    problems.push(`${other.length} of ${requests.length} audited requests with ${credentials}`);
  }

  if (evidence === 'writes') {
    if (requests.length === 0) {
      problems.push('no audited write since then: make an edit (the GUI) and check again');
    } else {
      details.push(`${requests.length} audited requests since, all with its certificate`);
    }
  } else if (evidence === 'run') {
    if (run === undefined) {
      problems.push('the installer has not run');
    } else if (run.running || run.exitCode !== 0) {
      problems.push(
        `the installer's run of ${iso(run.startedAt)} ${run.running ? 'still runs' : `exited with ${run.exitCode}`}`,
      );
    } else {
      details.push(
        `the installer's last run, at ${iso(run.startedAt)}, succeeded` +
          (requests.length > 0
            ? ` with ${requests.length} audited writes, all with its certificate`
            : '') +
          ' (it reads its files anew on every run)',
      );
    }
  } else if (probe === undefined) {
    problems.push('no read with the certificate alone was made');
  } else if (probe.status !== 200) {
    problems.push(`a read with the certificate alone answered HTTP ${probe.status}`);
  } else {
    details.push('a read with the current certificate alone answered 200');
  }
  return { client, ready: problems.length === 0, details: [...details, ...problems], problems };
}
