// What a container of a stack may do (#319, ADR-0018): every service of every compose file has the
// block without rights (no new privileges, no capability, a read-only root file system) and names
// its user. What a service has beyond that is listed here, so that a new exception fails until it
// is listed in the same change, where a reviewer sees it, and one that is gone is taken off. The
// reason of each is at its line in the compose files and in infra/docker/README.md, "What a
// container may do". That the shared services agree with production's is held by
// compose-parity.test.mjs and demo-stack.test.mjs; here a service that one stack has alone is held too.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { readCompose, valueAt } from './compose-parity.mjs';
import { REPO_ROOT } from './healthydata.mjs';

const FOLDER = join(REPO_ROOT, 'infra/docker');
const FILES = readdirSync(FOLDER).filter((name) => /^docker-compose\..*\.yml$/.test(name));

/** The capabilities of a service. A service that is not listed has none. */
const CAPABILITIES = /** @type {Readonly<Record<string, readonly string[]>>} */ ({
  ca: ['NET_BIND_SERVICE'],
  'ca-fingerprint': ['DAC_OVERRIDE'],
  web: ['CHOWN', 'NET_BIND_SERVICE', 'SETGID', 'SETUID'],
});

/** The services that run as root, besides the certificate sidecars. */
const ROOT = ['ca-fingerprint', 'healthydata-schema', 'web', 'web-acme'];

/** Trilibre runs its image as built, whose user healthydata-image.test.mjs holds (#536). */
const IMAGE_USER = ['healthydata-api'];

/** A user and a group by their numbers, neither of them root's. */
const UNPRIVILEGED = /^[1-9]\d*:[1-9]\d*$/;

/** Keys of a service that would give it more than the block takes away. */
const FORBIDDEN = ['privileged', 'devices', 'group_add', 'userns_mode', 'cgroup'];

/** Keys that share something of the host with a container when their value is `host`. */
const SHARED = ['network_mode', 'pid', 'ipc', 'uts'];

/**
 * @param {string} file
 * @returns {[string, Record<string, unknown>][]}
 */
const servicesOf = (file) =>
  Object.entries(
    /** @type {Record<string, Record<string, unknown>>} */ (valueAt(readCompose(file), 'services')),
  );

/** @param {Record<string, unknown>} service */
const isSidecar = (service) =>
  valueAt(service, 'build.dockerfile') === '../cert-sidecar.Dockerfile';

/**
 * The capabilities that a service has a reason for: a sidecar those of what its variables ask of
 * it, any other service those of the list.
 * @param {string} name
 * @param {Record<string, unknown>} service
 */
function reasoned(name, service) {
  if (!isSidecar(service)) {
    return CAPABILITIES[name];
  }
  const owner = valueAt(service, 'environment.CERT_OWNER') !== undefined;
  const reloads = valueAt(service, 'environment.RELOAD_PROCESS') !== undefined;
  const needed = [
    ...(owner ? ['CHOWN', 'DAC_OVERRIDE', 'FOWNER'] : []),
    ...(reloads ? ['KILL'] : []),
  ];
  return needed.length === 0 ? undefined : needed;
}

describe('the rights of the containers in the compose files (#319)', () => {
  it('are looked for in every compose file', () => {
    expect(FILES.sort()).toEqual([
      'docker-compose.demo.yml',
      'docker-compose.preview.yml',
      'docker-compose.production.yml',
      'docker-compose.test.yml',
    ]);
  });

  it.each(FILES)('are taken from every service of %s', (file) => {
    for (const [name, service] of servicesOf(file)) {
      expect(service.security_opt, name).toEqual(['no-new-privileges:true']);
      expect(service.cap_drop, name).toEqual(['ALL']);
      const more = [
        ...FORBIDDEN.filter((key) => key in service),
        ...SHARED.filter((key) => service[key] === 'host'),
      ];
      expect(more, name).toEqual([]);
    }
  });

  it.each(FILES)('are given back only where a service needs them, in %s', (file) => {
    const services = servicesOf(file);
    const given = (/** @type {(name: string, service: Record<string, unknown>) => unknown} */ of) =>
      Object.fromEntries(services.map(([name, service]) => [name, of(name, service)]));
    expect(given((_name, service) => service.cap_add)).toEqual(given(reasoned));
  });

  it.each(FILES)('are not root’s, but for the services listed, in %s', (file) => {
    for (const [name, service] of servicesOf(file)) {
      if (ROOT.includes(name) || isSidecar(service)) {
        expect(service.user, name).toBe('root');
      } else if (!IMAGE_USER.includes(name)) {
        expect(service.user, name).toMatch(UNPRIVILEGED);
      }
    }
  });

  // Compose copies a secret from a variable into the container when it makes it, and refuses to for
  // a read-only one ("`file` is the sole supported option"), so that is the one reason.
  it.each(FILES)('leave the root file system writable only for a secret, in %s', (file) => {
    for (const [name, service] of servicesOf(file)) {
      expect(service.read_only, name).toBe(service.secrets === undefined);
    }
  });

  it('list no service that is in none of the files', () => {
    const names = new Set(FILES.flatMap((file) => servicesOf(file).map(([name]) => name)));
    expect([...Object.keys(CAPABILITIES), ...ROOT].filter((name) => !names.has(name))).toEqual([]);
  });
});

describe('what the web writes in its container (#319)', () => {
  const read = (/** @type {string} */ path) => readFileSync(join(REPO_ROOT, path), 'utf8');

  it.each(FILES)('is in its tmpfs or in its volume, in %s', (file) => {
    const web = Object.fromEntries(servicesOf(file)).web;
    expect(web?.tmpfs).toEqual(['/run']);
    // nginx's temporary files, on the disk.
    expect(web?.volumes).toEqual(['web_certs:/certs:ro', 'web_cache:/var/cache/nginx']);
  });

  it('is under /run, all that its entrypoint writes itself', () => {
    const entrypoint = read('infra/docker/web-entrypoint.sh');
    const written = [...entrypoint.matchAll(/^([A-Z_]+)=(\/\S+)$/gm)].map((match) => [
      match[1],
      match[2],
    ]);
    expect(Object.fromEntries(written)).toEqual({
      CRT: '/certs/tls.crt',
      KEY: '/certs/tls.key',
      SETTINGS: '/run/webarchi',
      ERROR_LOG_PIPE: '/run/web-error-log',
    });
  });
});
