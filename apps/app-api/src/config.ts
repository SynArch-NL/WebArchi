import { isIP } from 'node:net';

import { DEFAULT_SEMANTIC_BASE_IRI, isSemanticBaseIri } from '@webarchi/core';
import {
  ON_BEHALF_OF_MAX_LENGTH,
  isOnBehalfOf,
  type ClientCertificateFiles,
} from '@webarchi/healthydata-client';

import { localActorIri } from './models/actor.ts';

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
   * The app-api's client certificate for HealthyData (`HEALTHYDATA_CLIENT_CERT_FILE`,
   * `HEALTHYDATA_CLIENT_KEY_FILE`; HealthyData's phase 1b.2, plan W5): the files of its sidecar,
   * whose CN is the app-api's client ID, presented on every connection and read again when the
   * sidecar renews them. HealthyData's certificate is verified against the process's trust
   * (`NODE_EXTRA_CA_CERTS`). It is the app-api's only credential since W5d (HealthyData's
   * `TLS_CLIENT_CERT=required`; ADR-0015): it authorises reads, writes, and transactions alike.
   * Without it, HealthyData answers 401: reads answer `StorageUnavailable`, writes
   * `WritesDisabled`, and `GET /api/health` reports HealthyData down.
   */
  readonly healthyDataClientCertificate: ClientCertificateFiles | undefined;
  /**
   * The actor sent as `x-on-behalf-of` with every call to HealthyData: the IRI that the provenance
   * of a change names (decision H, ADR-0015), in its URI form when it has characters beyond ASCII.
   */
  readonly healthyDataOnBehalfOf: string;
  /** The base of instance IRIs (`SEMANTIC_BASE_IRI`, ADR-0005), ending with a slash. */
  readonly semanticBaseIri: string;
  /** The largest `.archimate` file that an import accepts, in bytes. */
  readonly importMaxBytes: number;
  /** The capacity budget of a dataset in triples, semantic assets included (ADR-0010). */
  readonly datasetTripleBudget: number;
  /** Git revision of this WebArchi build, reported by the health endpoint. */
  readonly revision: string;
  /**
   * The origins of other shells that may call the app-api from a browser
   * (`WEBARCHI_APP_API_CORS_ORIGINS`, a comma-separated list such as `https://shell.example`):
   * the app-api then answers their cross-origin requests with the CORS headers. Empty by default:
   * the web app reaches the app-api through its own origin's `/api` proxy and needs none.
   */
  readonly corsOrigins: readonly string[];
  /**
   * The proxies in front of the app-api whose `X-Forwarded-For` and `X-Forwarded-Proto` are
   * trusted (`WEBARCHI_APP_API_TRUST_PROXY`, a comma-separated list of addresses or CIDR ranges,
   * such as the network of the web's nginx): the client's address is then the one that proxy saw.
   * Empty by default: a request's address is its socket's. The web's nginx overwrites
   * `X-Forwarded-For` with the client's address, so a client cannot choose it (ADR-0016).
   */
  readonly trustProxy: readonly string[];
}

export type Environment = Readonly<Record<string, string | undefined>>;

/**
 * All settings use namespaced variables. Generic names such as PORT, HOST or LOG_LEVEL are
 * deliberately ignored: dev runners and tools set them for other processes (e.g. PORT for the
 * Vite server), and `pnpm --parallel` passes them on to every app.
 *
 * Defaults target a local development server: HealthyData of the smoke stack (3011, over HTTPS
 * with the smoke stack's root in `NODE_EXTRA_CA_CERTS`), never the preview stack, because
 * development may write test data.
 */
const DEFAULTS = {
  host: '127.0.0.1',
  port: 3202,
  logLevel: 'info',
  healthyDataBaseUrl: 'https://localhost:3011',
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

/**
 * Variables that the app-api no longer reads, with the reason. A value left set would otherwise be
 * ignored silently; its value is never shown.
 */
const REMOVED_VARIABLES: Readonly<Record<string, string>> = {
  HEALTHYDATA_CLIENT_ID:
    'removed in W5d: HealthyData authenticates the app-api by its client certificate only ' +
    '(TLS_CLIENT_CERT=required); unset it and set HEALTHYDATA_CLIENT_CERT_FILE and ' +
    'HEALTHYDATA_CLIENT_KEY_FILE',
  HEALTHYDATA_CLIENT_SECRET:
    'removed in W5d: HealthyData authenticates the app-api by its client certificate only ' +
    '(TLS_CLIENT_CERT=required) and takes no secret; unset it and set ' +
    'HEALTHYDATA_CLIENT_CERT_FILE and HEALTHYDATA_CLIENT_KEY_FILE',
};

export function loadConfig(env: Environment = process.env): AppConfig {
  for (const [name, reason] of Object.entries(REMOVED_VARIABLES)) {
    if (nonEmpty(env[name]) !== undefined) {
      throw new ConfigError(`${name} is set, but was ${reason}`);
    }
  }
  const semanticBaseIri = parseBaseIri(
    'WEBARCHI_SEMANTIC_BASE_IRI',
    nonEmpty(env.WEBARCHI_SEMANTIC_BASE_IRI) ?? DEFAULTS.semanticBaseIri,
  );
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
    semanticBaseIri,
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
    corsOrigins: parseOrigins('WEBARCHI_APP_API_CORS_ORIGINS', env.WEBARCHI_APP_API_CORS_ORIGINS),
    trustProxy: parseTrustProxy('WEBARCHI_APP_API_TRUST_PROXY', env.WEBARCHI_APP_API_TRUST_PROXY),
    // No default, so that a certificate is only ever presented when given on purpose.
    healthyDataClientCertificate: parseClientCertificate(
      nonEmpty(env.HEALTHYDATA_CLIENT_CERT_FILE),
      nonEmpty(env.HEALTHYDATA_CLIENT_KEY_FILE),
    ),
    healthyDataOnBehalfOf: parseOnBehalfOf(localActorIri(semanticBaseIri)),
  };
}

/**
 * The client certificate from its two variables: both or neither. The files are read at the first
 * call to HealthyData, which reports a file that is missing or unusable.
 */
function parseClientCertificate(
  certFile: string | undefined,
  keyFile: string | undefined,
): ClientCertificateFiles | undefined {
  if (certFile === undefined && keyFile === undefined) {
    return undefined;
  }
  if (certFile === undefined || keyFile === undefined) {
    throw new ConfigError(
      'HEALTHYDATA_CLIENT_CERT_FILE and HEALTHYDATA_CLIENT_KEY_FILE must be set together, or neither',
    );
  }
  return { certFile, keyFile };
}

/**
 * The actor as `x-on-behalf-of` takes it: the URI form of its IRI (RFC 3987 §3.1), with every
 * character beyond printable ASCII percent-encoded as UTF-8, as a header of `fetch` is a byte
 * string. An ASCII IRI, such as the default, is sent as it is.
 */
function parseOnBehalfOf(actor: string): string {
  const uri = actor.replace(/[^\x21-\x7e]/gu, (character) =>
    [...Buffer.from(character, 'utf8')]
      .map((byte) => `%${byte.toString(16).toUpperCase().padStart(2, '0')}`)
      .join(''),
  );
  if (!isOnBehalfOf(uri)) {
    throw new ConfigError(
      `WEBARCHI_SEMANTIC_BASE_IRI gives an actor IRI of ${String(uri.length)} characters, more than ` +
        `the ${String(ON_BEHALF_OF_MAX_LENGTH)} of HealthyData's x-on-behalf-of`,
    );
  }
  return uri;
}

/**
 * A list of origins, comma-separated: each an http or https URL with a host and nothing more (no
 * path beyond `/`, query, fragment, or credentials), taken in the form a browser sends as
 * `Origin` (a lower-case host, the default port left out), each once, in their order. An empty
 * variable is no origin.
 */
function parseOrigins(name: string, raw: string | undefined): readonly string[] {
  const origins: string[] = [];
  for (const item of (nonEmpty(raw) ?? '').split(',')) {
    const value = item.trim();
    if (value === '') {
      continue;
    }
    let url: URL | undefined;
    try {
      url = new URL(value);
    } catch {
      url = undefined;
    }
    if (
      url === undefined ||
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      url.username !== '' ||
      url.password !== '' ||
      url.pathname !== '/' ||
      value.includes('?') ||
      value.includes('#')
    ) {
      throw new ConfigError(
        `${name} must be a comma-separated list of origins such as https://shell.example, got "${value}"`,
      );
    }
    if (!origins.includes(url.origin)) {
      origins.push(url.origin);
    }
  }
  return origins;
}

/** Addresses or CIDR ranges (`10.231.17.0/24`, `127.0.0.1`, `::1`), each once. */
function parseTrustProxy(name: string, raw: string | undefined): readonly string[] {
  const ranges: string[] = [];
  for (const item of (nonEmpty(raw) ?? '').split(',')) {
    const value = item.trim();
    if (value === '') {
      continue;
    }
    const [address = '', prefix, ...rest] = value.split('/');
    const family = isIP(address);
    const validPrefix =
      prefix === undefined || (/^\d+$/.test(prefix) && Number(prefix) <= (family === 4 ? 32 : 128));
    if (rest.length > 0 || family === 0 || !validPrefix) {
      throw new ConfigError(
        `${name} must be a comma-separated list of addresses or CIDR ranges such as 10.231.17.0/24, got "${value}"`,
      );
    }
    if (!ranges.includes(value)) {
      ranges.push(value);
    }
  }
  return ranges;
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
