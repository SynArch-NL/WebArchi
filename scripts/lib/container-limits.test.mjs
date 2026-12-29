// What a container of a stack may take (#319, ADR-0018): every service of every compose file has a
// limit on its log, its memory, and its processes, with one default in the four files, by the variable
// of its own setting; the heap of a main process follows from the memory; the settings of an
// installation reach the variables of those files, and a value that is no limit is refused.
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
  mainHeapMb,
} from './container-limits.mjs';
import { REPO_ROOT } from './healthydata.mjs';

const FOLDER = join(REPO_ROOT, 'infra/docker');
const FILES = readdirSync(FOLDER).filter((name) => /^docker-compose\..*\.yml$/.test(name));

/** A variable of a compose file with its default: `${WEBARCHI_MEMORY_OTHER:-512m}`. */
const LIMIT = /^\$\{(WEBARCHI_[A-Z_]+):-([0-9]+[mg]?)\}$/;

/** The services with a memory of their own; every other one has that of WEBARCHI_MEMORY_OTHER. */
const MEMORY = {
  'app-api': 'WEBARCHI_MEMORY_APP_API',
  'healthydata-api': 'WEBARCHI_MEMORY_HEALTHYDATA_API',
  'healthydata-postgres': 'WEBARCHI_MEMORY_HEALTHYDATA_POSTGRES',
  'semantic-install': 'WEBARCHI_MEMORY_SEMANTIC_INSTALL',
};

/** The services whose main process has its heap by their memory. */
const HEAP = {
  'app-api': 'WEBARCHI_HEAP_APP_API',
  'healthydata-api': 'WEBARCHI_HEAP_HEALTHYDATA_API',
};

/**
 * Where a service has its limits, each with the variable that it is by, or how that one begins: which
 * memory a service has is held by its name, below.
 */
const PLACES = {
  'logging.options.max-size': 'WEBARCHI_LOG_MAX_SIZE',
  'logging.options.max-file': 'WEBARCHI_LOG_MAX_FILES',
  pids_limit: 'WEBARCHI_MAX_PROCESSES',
  mem_limit: 'WEBARCHI_MEMORY_',
  memswap_limit: 'WEBARCHI_MEMORY_',
};

/**
 * The places at which the services of a compose file lack a limit that an installation can set.
 * @param {unknown} compose
 * @returns {string[]}
 */
function unlimited(compose) {
  const services = /** @type {Record<string, unknown>} */ (valueAt(compose, 'services'));
  return Object.entries(services).flatMap(([name, service]) =>
    Object.entries(PLACES)
      .filter(([place, by]) => !LIMIT.exec(String(valueAt(service, place)))?.[1]?.startsWith(by))
      .map(([place]) => `${name}: ${place}`),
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
    [...text.matchAll(/\$\{(WEBARCHI_(?:LOG|MAX|MEMORY|HEAP)_[A-Z_]+):-([^}]*)\}/g)].map(
      (match) => [match[1] ?? '', match[2] ?? ''],
    ),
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
      Object.keys(PLACES).map((place) => `web: ${place}`),
    );
    // A limit by the variable of another setting is none of its own.
    const exchanged = { services: { web: { pids_limit: '${WEBARCHI_LOG_MAX_FILES:-5}' } } };
    expect(unlimited(exchanged)).toContain('web: pids_limit');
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

  it.each(FILES)('are those of the setting that names the service, in %s', (file) => {
    const services = /** @type {Record<string, unknown>} */ (
      valueAt(readCompose(file), 'services')
    );
    /** @param {(service: unknown) => unknown} value */
    const variables = (value) =>
      Object.fromEntries(
        Object.entries(services).flatMap(([name, service]) => {
          const found = /\$\{(WEBARCHI_[A-Z_]+):-/.exec(String(value(service)));
          return found === null ? [] : [[name, found[1]]];
        }),
      );
    expect(variables((service) => valueAt(service, 'mem_limit'))).toEqual({
      ...Object.fromEntries(Object.keys(services).map((name) => [name, 'WEBARCHI_MEMORY_OTHER'])),
      ...MEMORY,
    });
    expect(variables((service) => valueAt(service, 'environment.NODE_OPTIONS'))).toEqual(HEAP);
    for (const name of Object.keys(HEAP)) {
      expect(valueAt(services[name], 'environment.NODE_OPTIONS'), name).toMatch(
        /^--max-old-space-size=\$\{[A-Z_]+:-\d+\}$/,
      );
    }
  });

  it('have one default in the four files, which their setting would take', () => {
    const production = defaultsOf('docker-compose.production.yml');
    for (const file of FILES) {
      expect(defaultsOf(file), file).toEqual(production);
    }
    // Without the heaps, which have no setting: they are what the defaults of the memory give.
    const settings = Object.fromEntries(
      Object.entries(production)
        .filter(([variable]) => !variable.startsWith('WEBARCHI_HEAP_'))
        .map(([variable, value]) => [variable.replace('WEBARCHI_', ''), value]),
    );
    expect(Object.keys(settings).sort()).toEqual([...CONTAINER_LIMIT_KEYS].sort());
    expect(containerLimits(settings, 'the defaults')).toEqual(production);
  });

  it('leave 1 GiB beside the heaps of the processes that a container runs side by side', () => {
    const heap = (/** @type {string} */ file, /** @type {string} */ name) => {
      const found = new RegExp(`${name} = ([\\d_]+)`).exec(
        readFileSync(join(REPO_ROOT, file), 'utf8'),
      );
      return Number(found?.[1]?.replaceAll('_', ''));
    };
    const others = {
      APP_API:
        heap('apps/app-api/src/models/reading-limits.ts', 'READ_MEMORY_MB') +
        heap('apps/app-api/src/models/layout.ts', 'LAYOUT_MEMORY_MB'),
      HEALTHYDATA_API: Number(
        valueAt(
          readCompose('docker-compose.production.yml'),
          'services.healthydata-api.environment.SHACL_WORKER_MAX_OLD_GENERATION_MB',
        ),
      ),
    };
    const defaults = defaultsOf('docker-compose.production.yml');
    for (const [service, other] of Object.entries(others)) {
      const memory =
        Number(/^(\d+)g$/.exec(defaults[`WEBARCHI_MEMORY_${service}`] ?? '')?.[1]) * 1024;
      const main = Number(defaults[`WEBARCHI_HEAP_${service}`]);
      expect(memory - main - other, service).toBe(1024);
    }
  });
});

describe('the heap of a main process (#319)', () => {
  it('is what the other heaps and 1 GiB leave of the memory, and at least half', () => {
    expect(mainHeapMb('6g', 2048)).toBe(3072);
    expect(mainHeapMb('8g', 2048)).toBe(5120);
    expect(mainHeapMb('8191m', 2048)).toBe(5119);
    expect(mainHeapMb('5g', 2048)).toBe(2560);
    expect(mainHeapMb('1025m', 2048)).toBe(512);
  });

  it('follows from the memory that an installation sets', () => {
    expect(
      containerLimits({ MEMORY_APP_API: '8g', MEMORY_HEALTHYDATA_API: '2g' }, 'the demo'),
    ).toEqual({
      ...DEFAULT_CONTAINER_LIMITS,
      WEBARCHI_MEMORY_APP_API: '8g',
      WEBARCHI_HEAP_APP_API: '5632',
      WEBARCHI_MEMORY_HEALTHYDATA_API: '2g',
      WEBARCHI_HEAP_HEALTHYDATA_API: '1024',
    });
  });
});

describe('the settings of the limits (#319)', () => {
  it('reach the variables of the compose files, empty for the default', () => {
    expect(containerLimits({ MEMORY_OTHER: ' 1G ', LOG_MAX_FILES: '3' }, 'the demo')).toEqual({
      ...DEFAULT_CONTAINER_LIMITS,
      WEBARCHI_MEMORY_OTHER: '1g',
      WEBARCHI_LOG_MAX_FILES: '3',
    });
    expect(new Set(Object.values(DEFAULT_CONTAINER_LIMITS))).toEqual(new Set(['']));
  });

  /** What each setting takes, from the least to the most. */
  const BOUNDS = /** @type {const} */ ([
    ['LOG_MAX_SIZE', '1m', '1g'],
    ['LOG_MAX_FILES', '1', '100'],
    ['MAX_PROCESSES', '100', '100000'],
    ['MEMORY_APP_API', '1g', '128g'],
    ['MEMORY_HEALTHYDATA_API', '1g', '128g'],
    ['MEMORY_HEALTHYDATA_POSTGRES', '256m', '128g'],
    ['MEMORY_SEMANTIC_INSTALL', '512m', '128g'],
    ['MEMORY_OTHER', '256m', '128g'],
  ]);
  /** Values that no setting of the kind takes: no number, no unit, or beyond the bounds. */
  const REFUSED = {
    size: ['0', '0g', '-1', '-4g', 'none', '4', '4096', '20k', '4t', '4gb', '1.5g', '4 g', '1e3m'],
    count: ['0', '-1', '2.5', '5m', 'all', '1000000'],
  };

  it('are listed here, every one', () => {
    expect(BOUNDS.map(([key]) => key).sort()).toEqual([...CONTAINER_LIMIT_KEYS].sort());
  });

  it.each(BOUNDS)(
    'take %s from %s to %s, and refuse another value with these',
    (key, least, most) => {
      for (const value of [least, most]) {
        expect(() => containerLimits({ [key]: value }, 'the demo')).not.toThrow();
      }
      const size = /[mg]$/.test(least);
      const beyond = size
        ? [
            `${String((least.endsWith('g') ? 1024 : 1) * Number.parseInt(least, 10) - 1)}m`,
            `${String(Number.parseInt(most, 10) * 1024 + 1)}m`,
          ]
        : [String(Number(least) - 1), String(Number(most) + 1)];
      for (const value of [...(size ? REFUSED.size : REFUSED.count), ...beyond]) {
        expect(() => containerLimits({ [key]: value }, 'the demo'), value).toThrow(
          `The ${key} of the demo cannot be ${value}: it takes a whole number ` +
            `${size ? 'with m or g, ' : ''}from ${least} to ${most}`,
        );
      }
    },
  );

  it('refuse a slip of the unit of a memory, whatever its number', () => {
    const takes = (/** @type {string} */ value) => {
      try {
        containerLimits({ MEMORY_OTHER: value }, 'the demo');
        return true;
      } catch {
        return false;
      }
    };
    expect(takes('5000m')).toBe(true);
    expect(takes('5000g')).toBe(false);
    for (let number = 1; number <= 1000; number += 1) {
      expect(takes(`${String(number)}m`) && takes(`${String(number)}g`), String(number)).toBe(
        false,
      );
    }
  });
});
