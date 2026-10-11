import { DEFAULT_SEMANTIC_BASE_IRI, isSemanticBaseIri } from '@webarchi/core';

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface AppConfig {
  readonly host: string;
  readonly port: number;
  readonly logLevel: LogLevel;
  readonly healthyDataBaseUrl: URL;
  readonly healthyDataTimeoutMs: number;
  /** Time allowed for writing a model, including HealthyData's SHACL validation of the dataset. */
  readonly healthyDataWriteTimeoutMs: number;
  /** The request body limit of HealthyData (its `HTTP_BODY_LIMIT_BYTES`). */
  readonly healthyDataBodyLimitBytes: number;
  /**
   * HealthyData's mutation token (`TRIPLE_MUTATION_TOKEN`), which edits need to change and delete
   * triples (ADR-0014). Server configuration only, never in web code or in Git (`AGENTS.md`).
   * Without it, reads work and operations answer `WritesDisabled`.
   */
  readonly healthyDataMutationToken: string | undefined;
  /** The base of instance IRIs (`SEMANTIC_BASE_IRI`, ADR-0005), ending with a slash. */
  readonly semanticBaseIri: string;
  /** The largest `.archimate` file that an import accepts, in bytes. */
  readonly importMaxBytes: number;
  /** The capacity budget of a dataset in triples, semantic assets included (ADR-0010). */
  readonly datasetTripleBudget: number;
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
  healthyDataWriteTimeoutMs: 120_000,
  /** HealthyData's default; the WebArchi stacks raise both to 64 MiB. */
  healthyDataBodyLimitBytes: 8 * 1024 * 1024,
  semanticBaseIri: DEFAULT_SEMANTIC_BASE_IRI,
  importMaxBytes: 32 * 1024 * 1024,
  /**
   * ADR-0010: raised by the user from 120,000 on 2026-10-09, once the worker heap of 2048 MB let
   * full validations fit up to HealthyData's limit of 250,000 triples.
   */
  datasetTripleBudget: 200_000,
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
    healthyDataWriteTimeoutMs: parseInteger(
      'HEALTHYDATA_WRITE_TIMEOUT_MS',
      env.HEALTHYDATA_WRITE_TIMEOUT_MS,
      DEFAULTS.healthyDataWriteTimeoutMs,
      1000,
      600_000,
    ),
    healthyDataBodyLimitBytes: parseInteger(
      'HEALTHYDATA_BODY_LIMIT_BYTES',
      env.HEALTHYDATA_BODY_LIMIT_BYTES,
      DEFAULTS.healthyDataBodyLimitBytes,
      1024,
      64 * 1024 * 1024,
    ),
    semanticBaseIri: parseBaseIri(
      'WEBARCHI_SEMANTIC_BASE_IRI',
      nonEmpty(env.WEBARCHI_SEMANTIC_BASE_IRI) ?? DEFAULTS.semanticBaseIri,
    ),
    importMaxBytes: parseInteger(
      'WEBARCHI_IMPORT_MAX_BYTES',
      env.WEBARCHI_IMPORT_MAX_BYTES,
      DEFAULTS.importMaxBytes,
      1024,
      256 * 1024 * 1024,
    ),
    datasetTripleBudget: parseInteger(
      'WEBARCHI_DATASET_TRIPLE_BUDGET',
      env.WEBARCHI_DATASET_TRIPLE_BUDGET,
      DEFAULTS.datasetTripleBudget,
      1000,
      10_000_000,
    ),
    revision: nonEmpty(env.WEBARCHI_REVISION) ?? DEFAULTS.revision,
    // The same name as the installer's; no default, so that development writes only when a token
    // is given on purpose.
    healthyDataMutationToken: nonEmpty(env.HEALTHYDATA_MUTATION_TOKEN),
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

function parseBaseIri(name: string, value: string): string {
  if (!isSemanticBaseIri(value)) {
    throw new ConfigError(`${name} must be an absolute IRI that ends with a slash, got "${value}"`);
  }
  return value;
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
