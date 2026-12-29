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
//                       the memory of that service's container
//   MEMORY_OTHER        the memory of every other service's container, for each of them
//
// They are checked here, so that a value that is no limit stops a start before the stack changes:
// Docker reads 0 as no limit at all, and refuses another wrong value only once it creates
// the container, in the middle of an update. The smoke stack has no settings: it runs with the
// defaults, whatever the environment holds, so that its suites are their proof.

/** The least memory that a setting may give, in MiB: above what the smallest service takes. */
const LEAST_MEMORY_MB = 64;

/** @param {string} value */
const megabytes = (value) => {
  const match = /^([1-9]\d{0,5})([mg])$/.exec(value);
  return match === null ? 0 : Number(match[1]) * (match[2] === 'g' ? 1024 : 1);
};

/**
 * A whole number between two others, without a sign or a leading zero.
 * @param {number} least
 * @param {number} most
 */
const between = (least, most) => (/** @type {string} */ value) =>
  /^[1-9]\d{0,6}$/.test(value) && Number(value) >= least && Number(value) <= most;

const LOG_SIZE = {
  valid: (/** @type {string} */ value) => megabytes(value) > 0,
  takes: 'a whole number with m or g, such as 20m',
};
const MEMORY = {
  valid: (/** @type {string} */ value) => megabytes(value) >= LEAST_MEMORY_MB,
  takes: `a whole number with m or g, at least ${String(LEAST_MEMORY_MB)}m, such as 512m or 4g`,
};

/** Each setting with the variable of the compose files that it sets, and what it takes. */
const LIMITS = Object.freeze({
  LOG_MAX_SIZE: { variable: 'WEBARCHI_LOG_MAX_SIZE', ...LOG_SIZE },
  LOG_MAX_FILES: {
    variable: 'WEBARCHI_LOG_MAX_FILES',
    valid: between(1, 100),
    takes: 'a whole number from 1 to 100',
  },
  MAX_PROCESSES: {
    variable: 'WEBARCHI_MAX_PROCESSES',
    valid: between(100, 100_000),
    takes: 'a whole number from 100 to 100000',
  },
  MEMORY_APP_API: { variable: 'WEBARCHI_MEMORY_APP_API', ...MEMORY },
  MEMORY_HEALTHYDATA_API: { variable: 'WEBARCHI_MEMORY_HEALTHYDATA_API', ...MEMORY },
  MEMORY_HEALTHYDATA_POSTGRES: { variable: 'WEBARCHI_MEMORY_HEALTHYDATA_POSTGRES', ...MEMORY },
  MEMORY_SEMANTIC_INSTALL: { variable: 'WEBARCHI_MEMORY_SEMANTIC_INSTALL', ...MEMORY },
  MEMORY_OTHER: { variable: 'WEBARCHI_MEMORY_OTHER', ...MEMORY },
});

export const CONTAINER_LIMIT_KEYS = Object.freeze(Object.keys(LIMITS));

/**
 * The variables that the compose files take their limits from, out of the values of a settings
 * file. A setting that is not there, or empty, gives an empty variable, for which the compose file
 * has its default. Every setting is given, so that a variable left set in the caller's environment
 * changes no container.
 * @param {Readonly<Record<string, string | undefined>>} values
 * @param {string} what the owner of the settings, for a message
 * @returns {Readonly<Record<string, string>>}
 */
export function containerLimits(values, what) {
  return Object.freeze(
    Object.fromEntries(
      Object.entries(LIMITS).map(([key, { variable, valid, takes }]) => {
        const value = (values[key] ?? '').trim().toLowerCase();
        if (value !== '' && !valid(value)) {
          throw new Error(`The ${key} of ${what} is no limit: it takes ${takes}, not ${value}`);
        }
        return [variable, value];
      }),
    ),
  );
}

/** The limits of the compose files themselves: of the smoke stack, and of an action that starts nothing. */
export const DEFAULT_CONTAINER_LIMITS = containerLimits({}, 'a stack without settings');
