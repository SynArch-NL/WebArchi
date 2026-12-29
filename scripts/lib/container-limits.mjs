// What a container of a stack may take (#319, ADR-0018): how much it writes to its log, how much
// memory it holds, and how many processes it starts. The defaults are in the compose files, with
// the measurement behind them in docs/measurements/container-limits.md; an installation gives other
// values in its own settings (preview-settings.mjs, production-settings.mjs):
//
//   LOG_MAX_SIZE, LOG_MAX_FILES
//                       the size at which a container's log goes on in a new file, and how many files
//                       are kept, for every container alike
//   MAX_PROCESSES       the most processes and threads of one container, for every container alike
//   MEMORY_APP_API, MEMORY_HEALTHYDATA_API, MEMORY_HEALTHYDATA_POSTGRES, MEMORY_SEMANTIC_INSTALL
//                       the memory of that service's container; for the app-api and for Trilibre
//                       (HealthyData) also the heap of its main process, which follows from it
//   MEMORY_OTHER        the memory of every other service's container, for each of them
//
// They are checked here, so that a value that is no limit stops a start before the stack changes:
// Docker reads 0 as no limit at all, and refuses another wrong value only once it creates
// the container, in the middle of an update. The smoke stack has no settings: it runs with the
// defaults, whatever the environment holds, so that its suites are their proof.

/**
 * The most memory of a container. No service needs near as much; with the least that a setting takes
 * (at least 256m) it refuses a slip of the unit, such as 5000g for 5000m or 6m for 6g: no number is
 * taken with both units.
 */
const MOST_MEMORY = '128g';

/**
 * What the processes of a container take outside their heaps, in MiB, the uploads that wait for
 * their reading included (docs/measurements/container-limits.md).
 */
const OUTSIDE_THE_HEAPS_MB = 1024;

/** @param {string} value */
const megabytes = (value) => {
  const match = /^([1-9]\d{0,5})([mg])$/.exec(value);
  return match === null ? 0 : Number(match[1]) * (match[2] === 'g' ? 1024 : 1);
};

/**
 * The heap of the main process of a container, in MiB (`--max-old-space-size`), by the memory of the
 * container: what the heaps of its other processes and the memory outside the heaps leave of it, and
 * at least half. The compose files give it as NODE_OPTIONS. Without it, Node takes 2 GiB under every
 * limit from 4 GiB to under 15 GiB, so that more memory would give no more heap.
 * @param {string} memory such as 6g, one that its setting takes
 * @param {number} otherHeapsMb
 */
export const mainHeapMb = (memory, otherHeapsMb) =>
  Math.floor(
    Math.max(megabytes(memory) / 2, megabytes(memory) - otherHeapsMb - OUTSIDE_THE_HEAPS_MB),
  );

/**
 * A whole number between two others, without a sign or a leading zero.
 * @param {number} least
 * @param {number} most
 */
const between = (least, most) => ({
  valid: (/** @type {string} */ value) =>
    /^[1-9]\d{0,6}$/.test(value) && Number(value) >= least && Number(value) <= most,
  takes: `a whole number from ${String(least)} to ${String(most)}`,
});

/**
 * A size between two others.
 * @param {string} least
 * @param {string} most
 */
const size = (least, most) => ({
  valid: (/** @type {string} */ value) =>
    megabytes(value) >= megabytes(least) && megabytes(value) <= megabytes(most),
  takes: `a whole number with m or g, from ${least} to ${most}`,
});

/**
 * Each setting with the variable of the compose files that it sets, and what it takes. The least
 * memory is what the service starts and installs with, about twice what it was measured to take for
 * that; the measurement has the numbers. `heap` is for a service whose main process gets its heap by
 * the memory: its variable, and the heaps of the other processes of the container.
 * @type {Readonly<Record<string, { variable: string, valid: (value: string) => boolean, takes: string,
 *   heap?: { variable: string, otherHeapsMb: number } }>>}
 */
const LIMITS = Object.freeze({
  LOG_MAX_SIZE: { variable: 'WEBARCHI_LOG_MAX_SIZE', ...size('1m', '1g') },
  LOG_MAX_FILES: { variable: 'WEBARCHI_LOG_MAX_FILES', ...between(1, 100) },
  MAX_PROCESSES: { variable: 'WEBARCHI_MAX_PROCESSES', ...between(100, 100_000) },
  MEMORY_APP_API: {
    variable: 'WEBARCHI_MEMORY_APP_API',
    ...size('1g', MOST_MEMORY),
    // The reading of files and the layout of views: READ_MEMORY_MB and LAYOUT_MEMORY_MB.
    heap: { variable: 'WEBARCHI_HEAP_APP_API', otherHeapsMb: 1024 + 512 },
  },
  MEMORY_HEALTHYDATA_API: {
    variable: 'WEBARCHI_MEMORY_HEALTHYDATA_API',
    ...size('1g', MOST_MEMORY),
    // The validation: SHACL_WORKER_MAX_OLD_GENERATION_MB of the compose files.
    heap: { variable: 'WEBARCHI_HEAP_HEALTHYDATA_API', otherHeapsMb: 2048 },
  },
  MEMORY_HEALTHYDATA_POSTGRES: {
    variable: 'WEBARCHI_MEMORY_HEALTHYDATA_POSTGRES',
    ...size('256m', MOST_MEMORY),
  },
  MEMORY_SEMANTIC_INSTALL: {
    variable: 'WEBARCHI_MEMORY_SEMANTIC_INSTALL',
    ...size('512m', MOST_MEMORY),
  },
  MEMORY_OTHER: { variable: 'WEBARCHI_MEMORY_OTHER', ...size('256m', MOST_MEMORY) },
});

export const CONTAINER_LIMIT_KEYS = Object.freeze(Object.keys(LIMITS));

/**
 * The variables that the compose files take their limits from, out of the values of a settings
 * file. A setting that is not there, or empty, gives an empty variable, for which the compose file
 * has its default. Every variable is given, so that one left set in the caller's environment
 * changes no container.
 * @param {Readonly<Record<string, string | undefined>>} values
 * @param {string} what the owner of the settings, for a message
 * @returns {Readonly<Record<string, string>>}
 */
export function containerLimits(values, what) {
  return Object.freeze(
    Object.fromEntries(
      Object.entries(LIMITS).flatMap(([key, { variable, valid, takes, heap }]) => {
        const value = (values[key] ?? '').trim().toLowerCase();
        if (value !== '' && !valid(value)) {
          throw new Error(`The ${key} of ${what} cannot be ${value}: it takes ${takes}`);
        }
        const limit = [variable, value];
        return heap === undefined
          ? [limit]
          : [
              limit,
              [heap.variable, value === '' ? '' : String(mainHeapMb(value, heap.otherHeapsMb))],
            ];
      }),
    ),
  );
}

/** The limits of the compose files themselves: of the smoke stack, and of an action that starts nothing. */
export const DEFAULT_CONTAINER_LIMITS = containerLimits({}, 'a stack without settings');
