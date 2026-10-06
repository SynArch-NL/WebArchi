export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface AppConfig {
  readonly host: string;
  readonly port: number;
  readonly logLevel: LogLevel;
  readonly healthyDataBaseUrl: URL;
  readonly healthyDataTimeoutMs: number;
  /** Git revision of this WebArchi build, reported by the health endpoint. */
  readonly revision: string;
}

export type Environment = Readonly<Record<string, string | undefined>>;

/**
 * All settings use namespaced variables. Generic names such as PORT, HOST or LOG_LEVEL are
 * deliberately ignored: dev runners and tools set them for other processes (e.g. PORT for the
 * Vite server), and `pnpm --parallel` passes them on to every app.
 *
 * Defaults target a local development server: HealthyData of the smoke stack (3011),
 * never the preview stack, because development may write test data.
 */
const DEFAULTS = {
  host: '127.0.0.1',
  port: 3202,
  logLevel: 'info',
  healthyDataBaseUrl: 'http://localhost:3011',
  healthyDataTimeoutMs: 5000,
  revision: 'dev',
} as const;

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

export function loadConfig(env: Environment = process.env): AppConfig {
  return {
    host: nonEmpty(env.WEBARCHI_APP_API_HOST) ?? DEFAULTS.host,
    port: parseInteger('WEBARCHI_APP_API_PORT', env.WEBARCHI_APP_API_PORT, DEFAULTS.port, 1, 65535),
    logLevel: parseLogLevel(env.WEBARCHI_APP_API_LOG_LEVEL),
    healthyDataBaseUrl: parseUrl(
      'HEALTHYDATA_API_BASE_URL',
      nonEmpty(env.HEALTHYDATA_API_BASE_URL) ?? DEFAULTS.healthyDataBaseUrl,
    ),
    healthyDataTimeoutMs: parseInteger(
      'HEALTHYDATA_TIMEOUT_MS',
      env.HEALTHYDATA_TIMEOUT_MS,
      DEFAULTS.healthyDataTimeoutMs,
      100,
      120_000,
    ),
    revision: nonEmpty(env.WEBARCHI_REVISION) ?? DEFAULTS.revision,
  };
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === '' ? undefined : trimmed;
}

function parseInteger(
  name: string,
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const value = nonEmpty(raw);
  if (value === undefined) {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new ConfigError(`${name} must be an integer between ${min} and ${max}, got "${value}"`);
  }
  return parsed;
}

function parseLogLevel(raw: string | undefined): LogLevel {
  const value = nonEmpty(raw) ?? DEFAULTS.logLevel;
  const level = LOG_LEVELS.find((candidate) => candidate === value);
  if (level === undefined) {
    throw new ConfigError(
      `WEBARCHI_APP_API_LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}, got "${value}"`,
    );
  }
  return level;
}

function parseUrl(name: string, value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError(`${name} must be an absolute URL, got "${value}"`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ConfigError(`${name} must use http or https, got "${value}"`);
  }
  return url;
}
