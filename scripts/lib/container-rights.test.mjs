// What a container of a stack may do (#319, ADR-0018): every service of every compose file has the
// block without rights (no new privileges, no capability, a read-only root file system) and names
// its user. What a service has beyond that is listed here (a capability, root, a mount of the host, a
// tmpfs, what it shares with another container), so that a new exception fails until it is listed in the
// same change, where a reviewer sees it, and one that is gone is taken off. So does a key of a service
// that no list names, as Compose has many that give rights. The reason of each is at its line in the
// compose files and in infra/docker/README.md, "What a container may do". That the shared services
// agree with production's is held by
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
  web: ['CHOWN', 'SETGID', 'SETUID'],
});

/** The services that run as root, besides the certificate sidecars. */
const ROOT = ['ca-fingerprint', 'healthydata-schema', 'web', 'web-acme'];

/** Trilibre runs its image as built, whose user healthydata-image.test.mjs holds (#536). */
const IMAGE_USER = ['healthydata-api'];

/** A user and a group by their numbers, neither of them root's. */
const UNPRIVILEGED = /^[1-9]\d*:[1-9]\d*$/;

/** The files of the host that a service reads. Every other mount is a volume of the stack. */
const MOUNTS = /** @type {Readonly<Record<string, readonly string[]>>} */ ({
  // Trilibre's SQL files.
  'healthydata-postgres': ['../../.cache/healthydata/sql:/workspace/sql:ro'],
  'healthydata-schema': ['../../.cache/healthydata/sql:/healthydata-sql:ro'],
});

/** What a service writes in its memory. */
const TMPFS = /** @type {Readonly<Record<string, readonly string[]>>} */ ({
  'healthydata-postgres': ['/run/postgresql:uid=70,gid=70,mode=3775'],
  mailpit: ['/tmp'],
  web: ['/run'],
});

/** The namespaces that a service has in common with another container, or does without. */
const NAMESPACES = /** @type {Readonly<Record<string, Readonly<Record<string, string>>>>} */ ({
  'ca-fingerprint': { network_mode: 'none' },
  // For the signal after a renewal.
  'healthydata-postgres-cert': { pid: 'service:healthydata-postgres' },
});

/** The keys of a service that say what it may do. The tests below hold what each of them gives. */
const RIGHTS = [
  ...['cap_add', 'cap_drop', 'network_mode', 'pid', 'read_only', 'security_opt'],
  ...['secrets', 'tmpfs', 'user', 'volumes'],
];

/** The keys of a service that give it no right on the host or on another container. */
const PLAIN = [
  ...[
    'build',
    'command',
    'depends_on',
    'entrypoint',
    'environment',
    'healthcheck',
    'image',
    'init',
  ],
  ...['logging', 'mem_limit', 'memswap_limit', 'networks', 'pids_limit', 'ports', 'restart'],
];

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

/** What a mount in its short form takes, a volume or a folder of the host. */
const sourceOf = (/** @type {unknown} */ mount) => String(mount).split(':', 1).join('');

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
      const unknown = Object.keys(service).filter((key) => ![...RIGHTS, ...PLAIN].includes(key));
      expect(unknown, name).toEqual([]);
    }
  });

  it.each(FILES)('are given back only where a service needs them, in %s', (file) => {
    const services = servicesOf(file);
    const given = (/** @type {(name: string, service: Record<string, unknown>) => unknown} */ of) =>
      Object.fromEntries(services.map(([name, service]) => [name, of(name, service)]));
    expect(given((_name, service) => service.cap_add)).toEqual(given(reasoned));
  });

  it.each(FILES)('reach the host and other containers only as listed, in %s', (file) => {
    const services = servicesOf(file);
    /**
     * What a list has for the services of this file, and what they have.
     * @param {Readonly<Record<string, unknown>>} list
     * @param {(service: Record<string, unknown>) => unknown} of
     */
    const compared = (list, of) => {
      const all = services.map(([name, service]) => [name, list[name], of(service)]);
      const some = all.filter((each) => each[1] !== undefined || each[2] !== undefined);
      return [
        some.map(([name, , has]) => [name, has]),
        some.map(([name, listed]) => [name, listed]),
      ];
    };
    const volumes = /** @type {Record<string, unknown>} */ (valueAt(readCompose(file), 'volumes'));
    // Docker makes them for the stack. One with options of its own could be a folder of the host.
    expect(Object.values(volumes).filter((options) => options !== null)).toEqual([]);
    const [mounts, listedMounts] = compared(MOUNTS, (service) => {
      const mounted = /** @type {readonly unknown[]} */ (service.volumes ?? []);
      const others = mounted.filter((mount) => !Object.hasOwn(volumes, sourceOf(mount)));
      return others.length > 0 ? others : undefined;
    });
    expect(mounts).toEqual(listedMounts);
    const [tmpfs, listedTmpfs] = compared(TMPFS, (service) => service.tmpfs);
    expect(tmpfs).toEqual(listedTmpfs);
    const [shared, listedShared] = compared(NAMESPACES, ({ network_mode, pid }) =>
      network_mode === undefined && pid === undefined ? undefined : { network_mode, pid },
    );
    expect(shared).toEqual(listedShared);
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
    const lists = [CAPABILITIES, MOUNTS, TMPFS, NAMESPACES].flatMap((list) => Object.keys(list));
    expect([...lists, ...ROOT].filter((name) => !names.has(name))).toEqual([]);
  });
});

describe('what the web writes in its container (#319)', () => {
  const read = (/** @type {string} */ path) => readFileSync(join(REPO_ROOT, path), 'utf8');

  it.each(FILES)('is in its tmpfs or in its volume, in %s', (file) => {
    const web = Object.fromEntries(servicesOf(file)).web;
    // nginx's temporary files, on the disk. The tmpfs is held above.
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
