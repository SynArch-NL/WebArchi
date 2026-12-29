// What a container of a stack may take (#319, ADR-0018): every service of every compose file has a
// limit on its log, its memory, and its processes, with one default in the four files; the settings
// of an installation reach the variables of those files, and a value that is no limit is refused.
// That the shared services agree with production's is held by compose-parity.test.mjs and
// demo-stack.test.mjs; here also a service that one stack has alone is held.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { readCompose, valueAt } from './compose-parity.mjs';
import {
  CONTAINER_LIMIT_KEYS,
  DEFAULT_CONTAINER_LIMITS,
  containerLimits,
} from './container-limits.mjs';
import { REPO_ROOT } from './healthydata.mjs';

const FOLDER = join(REPO_ROOT, 'infra/docker');
const FILES = readdirSync(FOLDER).filter((name) => /^docker-compose\..*\.yml$/.test(name));

/** A variable of a compose file with its default: `${WEBARCHI_MEMORY_OTHER:-512m}`. */
const LIMIT = /^\$\{(WEBARCHI_[A-Z_]+):-([0-9]+[mg]?)\}$/;

/** Where a service has its limits. */
const PLACES = [
  'logging.options.max-size',
  'logging.options.max-file',
  'pids_limit',
  'mem_limit',
  'memswap_limit',
];

/**
 * The places at which the services of a compose file lack a limit that an installation can set.
 * @param {unknown} compose
 * @returns {string[]}
 */
function unlimited(compose) {
  const services = /** @type {Record<string, unknown>} */ (valueAt(compose, 'services'));
  return Object.entries(services).flatMap(([name, service]) =>
    PLACES.filter((place) => !LIMIT.test(String(valueAt(service, place)))).map(
      (place) => `${name}: ${place}`,
    ),
  );
}

/**
 * The defaults of a compose file by their variable.
 * @param {string} file
 * @returns {Record<string, string>}
 */
function defaultsOf(file) {
  const text = readFileSync(join(FOLDER, file), 'utf8');
  return Object.fromEntries(
    [...text.matchAll(/\$\{(WEBARCHI_(?:LOG|MAX|MEMORY)_[A-Z_]+):-([^}]*)\}/g)].map((match) => [
      match[1] ?? '',
      match[2] ?? '',
    ]),
  );
}

describe('the limits of the containers in the compose files (#319)', () => {
  it('are looked for in every compose file', () => {
    expect(FILES.sort()).toEqual([
      'docker-compose.demo.yml',
      'docker-compose.preview.yml',
      'docker-compose.production.yml',
      'docker-compose.test.yml',
    ]);
    expect(unlimited({ services: { web: { image: 'x', mem_limit: 0 } } })).toEqual(
      PLACES.map((place) => `web: ${place}`),
    );
  });

  it.each(FILES)('are there for every service of %s, with no swap beside the memory', (file) => {
    const compose = readCompose(file);
    expect(unlimited(compose)).toEqual([]);
    for (const [name, service] of Object.entries(
      /** @type {Record<string, unknown>} */ (valueAt(compose, 'services')),
    )) {
      expect(valueAt(service, 'logging.driver'), name).toBe('json-file');
      expect(valueAt(service, 'memswap_limit'), name).toBe(valueAt(service, 'mem_limit'));
    }
  });

  it('have one default in the four files, which their setting would take', () => {
    const production = defaultsOf('docker-compose.production.yml');
    for (const file of FILES) {
      expect(defaultsOf(file), file).toEqual(production);
    }
    const settings = Object.fromEntries(
      Object.entries(production).map(([variable, value]) => [
        variable.replace('WEBARCHI_', ''),
        value,
      ]),
    );
    expect(Object.keys(settings).sort()).toEqual([...CONTAINER_LIMIT_KEYS].sort());
    expect(containerLimits(settings, 'the defaults')).toEqual(production);
  });

  it('leave room for the heaps of the processes that a container runs side by side', () => {
    /** The heap that Node takes for itself under a limit from 4 to 15 GiB, in MiB, as measured. */
    const NODE_HEAP = 2240;
    const heap = (/** @type {string} */ file, /** @type {string} */ name) => {
      const found = new RegExp(`${name} = ([\\d_]+)`).exec(
        readFileSync(join(REPO_ROOT, file), 'utf8'),
      );
      return Number(found?.[1]?.replaceAll('_', ''));
    };
    const production = readCompose('docker-compose.production.yml');
    const defaults = defaultsOf('docker-compose.production.yml');
    const gigabytes = (/** @type {string} */ variable) =>
      Number(/^(\d+)g$/.exec(defaults[variable] ?? '')?.[1]) * 1024;
    expect(gigabytes('WEBARCHI_MEMORY_APP_API')).toBeGreaterThan(
      NODE_HEAP +
        heap('apps/app-api/src/models/reading-limits.ts', 'READ_MEMORY_MB') +
        heap('apps/app-api/src/models/layout.ts', 'LAYOUT_MEMORY_MB'),
    );
    expect(gigabytes('WEBARCHI_MEMORY_HEALTHYDATA_API')).toBeGreaterThan(
      NODE_HEAP +
        Number(
          valueAt(
            production,
            'services.healthydata-api.environment.SHACL_WORKER_MAX_OLD_GENERATION_MB',
          ),
        ),
    );
  });
});

describe('the settings of the limits (#319)', () => {
  it('reach the variables of the compose files, empty for the default', () => {
    expect(containerLimits({ MEMORY_APP_API: ' 6G ', LOG_MAX_FILES: '3' }, 'the demo')).toEqual({
      ...DEFAULT_CONTAINER_LIMITS,
      WEBARCHI_MEMORY_APP_API: '6g',
      WEBARCHI_LOG_MAX_FILES: '3',
    });
    expect(new Set(Object.values(DEFAULT_CONTAINER_LIMITS))).toEqual(new Set(['']));
  });

  const MEMORY = 'a whole number with m or g, at least 64m, such as 512m or 4g';
  it.each([
    ...['0', '0g', '-1', '-4g', 'none', '4', '4096', '4t', '4gb', '1.5g', '4 g', '63m', '1e3m'].map(
      (value) => ['MEMORY_APP_API', value, MEMORY],
    ),
    ...['0', '-1m', '20', '20k', 'big'].map((value) => [
      'LOG_MAX_SIZE',
      value,
      'a whole number with m or g, such as 20m',
    ]),
    ...['0', '-1', '101', '2.5', '5m'].map((value) => [
      'LOG_MAX_FILES',
      value,
      'a whole number from 1 to 100',
    ]),
    ...['0', '-1', '99', '100001', 'all'].map((value) => [
      'MAX_PROCESSES',
      value,
      'a whole number from 100 to 100000',
    ]),
  ])('refuse %s=%s, with what it takes', (key, value, takes) => {
    expect(() => containerLimits({ [key]: value }, 'the demo')).toThrow(
      `The ${key} of the demo is no limit: it takes ${takes}, not ${value}`,
    );
  });

  it('take the least and the most that they name', () => {
    for (const values of [
      { MEMORY_OTHER: '64m', LOG_MAX_SIZE: '1m', LOG_MAX_FILES: '1', MAX_PROCESSES: '100' },
      { MEMORY_OTHER: '999g', LOG_MAX_SIZE: '9g', LOG_MAX_FILES: '100', MAX_PROCESSES: '100000' },
    ]) {
      expect(() => containerLimits(values, 'the demo')).not.toThrow();
    }
  });
});
