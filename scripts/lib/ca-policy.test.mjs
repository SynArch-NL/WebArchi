// The certificate policy of each stack's CA (plan W5; HealthyData's docs/operations/pki.md,
// "Certificate policy"): `CA_POLICY_ALLOW_CN` and `CA_POLICY_ALLOW_DNS` of the `ca` service, which
// HealthyData's `ca-entrypoint.sh` writes into the CA's `config/ca.json`, must list exactly the
// names that the stack's sidecars request. A name missing from a list makes the CA refuse that
// sidecar, and the stack does not come up; a name too many lets a holder of the provisioner
// password mint a certificate the stack does not use.

import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { CLIENT_IDS, PRODUCTION_CLIENT_IDS, SCRIPTS_CLIENT_ID } from './healthydata-clients.mjs';
import { BOOTSTRAP_ROLE, TCP_ROLES } from './healthydata-database.mjs';
import { REPO_ROOT } from './healthydata.mjs';

// The clients each stack issues a certificate for: the production stack and the demo have no
// client for test scripts on their host (issues #137 and #286).
const STACKS = [
  { name: 'smoke', file: 'infra/docker/docker-compose.test.yml', clients: CLIENT_IDS },
  { name: 'preview', file: 'infra/docker/docker-compose.preview.yml', clients: CLIENT_IDS },
  {
    name: 'production',
    file: 'infra/docker/docker-compose.production.yml',
    clients: PRODUCTION_CLIENT_IDS,
  },
  { name: 'demo', file: 'infra/docker/docker-compose.demo.yml', clients: PRODUCTION_CLIENT_IDS },
];

/**
 * A compose file as Compose reads it, with the merge keys (`<<: *cert-sidecar`) applied.
 * @param {string} file
 */
function readCompose(file) {
  return parse(readFileSync(join(REPO_ROOT, file), 'utf8'), { merge: true });
}

/**
 * A comma-separated list as `ca-entrypoint.sh` reads it: items trimmed, empty ones left out.
 * @param {unknown} value
 */
function policyList(value) {
  return String(value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

/**
 * The certificates the sidecars of a stack request: the services that run `issue-and-renew.sh`,
 * with their subject and SANs. Without `CERT_SANS`, `step ca certificate` gives a certificate its
 * subject as its one DNS SAN.
 * @param {{ services: Record<string, { entrypoint?: string[], environment: Record<string, unknown> }> }} compose
 */
function sidecars(compose) {
  return Object.entries(compose.services)
    .filter(([, service]) => (service.entrypoint ?? []).includes('/pki/issue-and-renew.sh'))
    .map(([name, service]) => {
      const subject = String(service.environment.CERT_SUBJECT);
      // As issue-and-renew.sh reads it: split on commas, nothing trimmed, so that a space after a
      // comma shows as a SAN that is no DNS name.
      const value = String(service.environment.CERT_SANS ?? '');
      const sans = value === '' ? [] : value.split(',');
      return { name, subject, sans: sans.length > 0 ? sans : [subject] };
    });
}

const unique = (/** @type {string[]} */ values) => [...new Set(values)].sort();

/** A DNS name as the CA's policy compares it: lowercase labels of letters, digits and hyphens. */
const DNS_NAME = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*$/;

describe.each(STACKS)('the CA of the $name stack', ({ name, file, clients }) => {
  const compose = readCompose(file);
  const ca = compose.services.ca;
  const certificates = sidecars(compose);
  const allowedCn = policyList(ca.environment.CA_POLICY_ALLOW_CN);
  const allowedDns = policyList(ca.environment.CA_POLICY_ALLOW_DNS);
  const domain = `.webarchi-${name}.test`;

  it("runs HealthyData's entrypoint, baked into its image, which writes the policy", () => {
    expect(ca.build).toEqual({ context: 'pki', dockerfile: '../ca.Dockerfile' });
    expect(ca.entrypoint).toEqual(['/bin/bash', '/pki/ca-entrypoint.sh']);
    const dockerfile = readFileSync(join(REPO_ROOT, 'infra/docker/ca.Dockerfile'), 'utf8');
    expect(dockerfile).toMatch(/^FROM smallstep\/step-ca:\S+$/m);
    expect(dockerfile).toMatch(/^COPY ca-entrypoint\.sh \/pki\/ca-entrypoint\.sh$/m);
    expect(statSync(join(REPO_ROOT, 'infra/docker/pki/ca-entrypoint.sh')).isFile()).toBe(true);
  });

  it('allows exactly the CNs of its sidecars, each once', () => {
    expect(unique(allowedCn)).toHaveLength(allowedCn.length);
    expect(unique(allowedCn)).toEqual(unique(certificates.map((sidecar) => sidecar.subject)));
  });

  it('gives each sidecar SANs that are DNS names as the sidecar splits them', () => {
    for (const sidecar of certificates) {
      for (const san of sidecar.sans) {
        expect(san, sidecar.name).toMatch(DNS_NAME);
      }
    }
  });

  it('allows exactly the DNS SANs of its sidecars, each once', () => {
    expect(unique(allowedDns)).toHaveLength(allowedDns.length);
    expect(unique(allowedDns)).toEqual(unique(certificates.flatMap((sidecar) => sidecar.sans)));
    for (const dns of allowedDns) {
      expect(dns).toMatch(DNS_NAME);
    }
  });

  it("gives every client certificate an explicit SAN in the stack's domain, never a bare ID", () => {
    // A client certificate's subject is a client ID or a database role, no DNS name of its own.
    const clients = certificates.filter((sidecar) => !sidecar.subject.includes('.'));
    expect(clients.length).toBeGreaterThan(0);
    for (const sidecar of clients) {
      expect(sidecar.sans, sidecar.name).toEqual([
        `${sidecar.subject.replace(/_/g, '-')}${domain}`,
      ]);
    }
    for (const id of [...CLIENT_IDS, ...TCP_ROLES, BOOTSTRAP_ROLE]) {
      expect(allowedDns).not.toContain(id);
    }
  });

  it("issues the database roles' certificates of W6, and none for the bootstrap superuser", () => {
    const subjects = certificates.map((sidecar) => sidecar.subject);
    expect(subjects).toEqual(expect.arrayContaining(TCP_ROLES));
    expect(allowedCn).toEqual(expect.arrayContaining(TCP_ROLES));
    expect(allowedCn).not.toContain(BOOTSTRAP_ROLE);
    expect(allowedDns).not.toContain(`${BOOTSTRAP_ROLE}${domain}`);
  });

  it("issues a certificate for every one of the stack's clients of HealthyData, and no other", () => {
    const subjects = certificates.map((sidecar) => sidecar.subject);
    expect(unique(subjects)).toEqual(expect.arrayContaining([...clients]));
    for (const id of CLIENT_IDS.filter((client) => !clients.includes(client))) {
      expect(subjects).not.toContain(id);
      expect(allowedCn).not.toContain(id);
    }
    const authClients = JSON.parse(compose.services['healthydata-api'].environment.AUTH_CLIENTS);
    expect(authClients.map((/** @type {{ id: string }} */ client) => client.id)).toEqual([
      ...clients,
    ]);
  });

  it.runIf(clients.includes(SCRIPTS_CLIENT_ID))(
    "keeps the test scripts' certificate in a host group of its own",
    () => {
      const smoke = certificates.find((sidecar) => sidecar.name === 'smoke-cert');
      expect(smoke?.subject).toBe('webarchi-smoke');
      // In a host group of its own: a volume no other service mounts.
      const volume = compose.services['smoke-cert'].volumes.find((/** @type {unknown} */ entry) =>
        String(entry).endsWith(':/certs'),
      );
      const mounts = Object.entries(compose.services).filter(([, service]) =>
        (service.volumes ?? []).some(
          (/** @type {unknown} */ entry) => String(entry).split(':')[0] === volume.split(':')[0],
        ),
      );
      expect(mounts.map(([service]) => service)).toEqual(['smoke-cert']);
    },
  );

  it('names in its server certificates only what callers use', () => {
    const servers = certificates.filter((sidecar) => sidecar.subject.includes('.'));
    for (const sidecar of servers) {
      expect(sidecar.subject.endsWith(domain), sidecar.name).toBe(true);
      expect(sidecar.sans[0], sidecar.name).toBe(sidecar.subject);
    }
  });
});

describe('the smoke stack', () => {
  it("names each client's certificate subject in HealthyData's AUTH_CLIENTS", () => {
    const compose = readCompose('infra/docker/docker-compose.test.yml');
    const clients = JSON.parse(compose.services['healthydata-api'].environment.AUTH_CLIENTS);
    expect(
      clients.map((/** @type {{ id: string, certificateSubject: string }} */ client) => [
        client.id,
        client.certificateSubject,
      ]),
    ).toEqual(CLIENT_IDS.map((id) => [id, id]));
  });
});
