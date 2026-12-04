import { isIP } from 'node:net';

import { DEFAULT_SEMANTIC_BASE_IRI, isSemanticBaseIri, userIri } from '@webarchi/core';
import {
  ON_BEHALF_OF_MAX_LENGTH,
  isOnBehalfOf,
  type ClientCertificateFiles,
} from '@webarchi/healthydata-client';

import { systemActor } from './models/actor.ts';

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
   * The system actor, `<base>actor/system` (ADR-0016): the actor of the calls outside a request
   * (the registry and the first admin at start, the metamodel load, the health probes), sent as
   * `x-on-behalf-of` and named in the provenance when no user is signed in; a request's calls name
   * the signed-in user instead. In its URI form when it has characters beyond ASCII. A user's IRI
   * under the same base, which is longer, is measured at start too (#327): a base IRI under which
   * it does not fit `x-on-behalf-of` is refused.
   */
  readonly systemActor: string;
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
  /**
   * The file with the key that signs session tokens (`WEBARCHI_SESSION_KEY_FILE`; one key, or two
   * during a rotation, 32 bytes or more each). Without it the app-api makes a random key at start,
   * so a development server works and every restart signs everyone out (ADR-0016).
   */
  readonly sessionKeyFile: string | undefined;
  /**
   * Whether a key marked `not-secret:` (the smoke stack's documented key) is accepted
   * (`WEBARCHI_ALLOW_NOT_SECRET_KEYS=true`); the preview never sets it.
   */
  readonly allowNotSecretKeys: boolean;
  /** The name of the session cookie, one per stack (`WEBARCHI_SESSION_COOKIE_NAME`). */
  readonly sessionCookieName: string;
  /**
   * Whether the cookie is `Secure` (`WEBARCHI_SESSION_COOKIE_SECURE`, true by default): `false`
   * only for a development server on a loopback address that is reached over plain HTTP by
   * another name than localhost.
   */
  readonly sessionCookieSecure: boolean;
  /** The file with the first admin's password (`WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD_FILE`). */
  readonly bootstrapAdminPasswordFile: string | undefined;
  /** Whether the first admin must change the password at the first login (default true). */
  readonly bootstrapAdminMustChangePassword: boolean;
  /** `WEBARCHI_BOOTSTRAP_ADMIN_RESET=1` for one start: the break-glass (bootstrap.ts). */
  readonly bootstrapAdminReset: boolean;
  /**
   * The first admin's e-mail address (`WEBARCHI_BOOTSTRAP_ADMIN_EMAIL`, ADR-0017): the address it
   * signs in with, given to an existing `admin` without one at start, verified by configuration.
   */
  readonly bootstrapAdminEmail: string | undefined;
  /** The mail transport (ADR-0017); none when `WEBARCHI_SMTP_URL` is not set. */
  readonly mail: MailConfig | undefined;
  /**
   * The OpenID Connect provider for single sign-on (iteration 20b, decisions 10.1 and 10.7 of
   * the authentication plan); none when `WEBARCHI_OIDC_ISSUER` is not set.
   */
  readonly oidc: OidcConfig | undefined;
  /**
   * `WEBARCHI_LOCAL_LOGIN` (true by default): whether the password and the code logins are
   * offered to every user. `false` needs a provider, and the first admin signs in locally either
   * way, the break-glass (decision 10.2).
   */
  readonly localLogin: boolean;
}

/** What a sign-in by an identity that no user holds does (decision 5.20). */
export type OidcProvision = 'none' | 'user' | 'disabled';

/** The OpenID Connect provider (iteration 20b): one issuer, pinned, as a confidential client. */
export interface OidcConfig {
  /** `WEBARCHI_OIDC_ISSUER`: the issuer, as the ID token's `iss` names it. */
  readonly issuer: string;
  /**
   * `WEBARCHI_OIDC_DISCOVERY_URL`: where the discovery document is fetched, whose `issuer` must
   * equal the issuer; the issuer's well-known document by default (decision 10.7).
   */
  readonly discoveryUrl: URL;
  /** `WEBARCHI_OIDC_CLIENT_ID`: the client (application) ID of the registration. */
  readonly clientId: string;
  /**
   * `WEBARCHI_PUBLIC_WEB_URL`: the web's address, of which the callback is
   * `/api/session/oidc/callback` and to which the sign-in returns; required with a provider.
   */
  readonly publicWebUrl: URL;
  /** `WEBARCHI_OIDC_CLIENT_SECRET_FILE`: the client secret, read at every token request. */
  readonly clientSecretFile: string;
  /** `WEBARCHI_OIDC_NAME`: the provider's name on the sign-in screen ("Microsoft"). */
  readonly name: string;
  /** `WEBARCHI_OIDC_PROVISION`: `none` by default. */
  readonly provision: OidcProvision;
  /**
   * `WEBARCHI_OIDC_ALLOW_HTTP`: the issuer and the discovery over plain HTTP, for the smoke
   * stack's mock provider only; an ID token is a sign-in secret.
   */
  readonly allowHttp: boolean;
}

/**
 * How the app-api sends mail (ADR-0017): through SMTP, or through Microsoft Graph for a Microsoft
 * 365 tenant, with the sender and the web's address for the text.
 */
export type MailConfig = SmtpMailConfig | GraphMailConfig;

export interface SmtpMailConfig {
  readonly transport: 'smtp';
  /** `WEBARCHI_SMTP_URL`: `smtp://` (STARTTLS required) or `smtps://` (TLS from the start). */
  readonly smtpUrl: URL;
  /**
   * `WEBARCHI_SMTP_ALLOW_PLAINTEXT`: `smtp://` without STARTTLS, for the smoke stack's Mailpit and
   * a development server only, and never with credentials; the codes are sign-in secrets.
   */
  readonly allowPlaintext: boolean;
  /** `WEBARCHI_SMTP_USER` with `WEBARCHI_SMTP_PASSWORD_FILE`; the file alone means no authentication. */
  readonly user: string | undefined;
  readonly passwordFile: string | undefined;
  /** `WEBARCHI_MAIL_FROM`: the sender, an address or `Name <address>`. */
  readonly from: string;
  /** `WEBARCHI_PUBLIC_WEB_URL`: the web's address, which the mail names. */
  readonly publicWebUrl: URL;
}

/**
 * Microsoft Graph's `sendMail` with an app registration's client credentials (decision 9.8): the
 * tenant, the application (client) ID, and the file with its client secret. Exchange Online scopes
 * what the application may send as to the sender's mailbox (docs/testing.md, "Preview stack").
 */
export interface GraphMailConfig {
  readonly transport: 'graph';
  /** `WEBARCHI_MAIL_GRAPH_TENANT_ID`: the directory (tenant) ID, or its domain. */
  readonly tenantId: string;
  /** `WEBARCHI_MAIL_GRAPH_CLIENT_ID`: the application (client) ID. */
  readonly clientId: string;
  /** `WEBARCHI_MAIL_GRAPH_CLIENT_SECRET_FILE`: the client secret, read at every token request. */
  readonly clientSecretFile: string;
  /** `WEBARCHI_MAIL_FROM`: the address of the mailbox that sends; its name is the mailbox's. */
  readonly from: string;
  /** `WEBARCHI_PUBLIC_WEB_URL`: the web's address, which the mail names. */
  readonly publicWebUrl: URL;
}

/** A GUID, as Entra writes a tenant ID or an application ID. */
const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A tenant's domain, such as `contoso.onmicrosoft.com`, which Entra takes instead of its ID. */
const TENANT_DOMAIN_PATTERN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;

/** An e-mail address as the app-api takes it: one `@` with something on either side, at most 320. */
export const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+$/;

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
  sessionCookieName: 'webarchi_session_dev',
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
  checkUserActor(semanticBaseIri);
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
    sessionKeyFile: nonEmpty(env.WEBARCHI_SESSION_KEY_FILE),
    allowNotSecretKeys: parseBoolean(
      'WEBARCHI_ALLOW_NOT_SECRET_KEYS',
      env.WEBARCHI_ALLOW_NOT_SECRET_KEYS,
      false,
    ),
    sessionCookieName: parseCookieName(
      'WEBARCHI_SESSION_COOKIE_NAME',
      nonEmpty(env.WEBARCHI_SESSION_COOKIE_NAME) ?? DEFAULTS.sessionCookieName,
    ),
    sessionCookieSecure: parseCookieSecure(
      env.WEBARCHI_SESSION_COOKIE_SECURE,
      nonEmpty(env.WEBARCHI_APP_API_HOST) ?? DEFAULTS.host,
    ),
    bootstrapAdminPasswordFile: nonEmpty(env.WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD_FILE),
    bootstrapAdminMustChangePassword: parseBoolean(
      'WEBARCHI_BOOTSTRAP_ADMIN_MUST_CHANGE',
      env.WEBARCHI_BOOTSTRAP_ADMIN_MUST_CHANGE,
      true,
    ),
    bootstrapAdminReset: parseBoolean(
      'WEBARCHI_BOOTSTRAP_ADMIN_RESET',
      env.WEBARCHI_BOOTSTRAP_ADMIN_RESET,
      false,
    ),
    bootstrapAdminEmail: parseEmail(
      'WEBARCHI_BOOTSTRAP_ADMIN_EMAIL',
      nonEmpty(env.WEBARCHI_BOOTSTRAP_ADMIN_EMAIL),
    ),
    mail: parseMail(env),
    ...parseSingleSignOn(env),
    // No default, so that a certificate is only ever presented when given on purpose.
    healthyDataClientCertificate: parseClientCertificate(
      nonEmpty(env.HEALTHYDATA_CLIENT_CERT_FILE),
      nonEmpty(env.HEALTHYDATA_CLIENT_KEY_FILE),
    ),
    systemActor: parseOnBehalfOf(systemActor(semanticBaseIri)),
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
 * The URI form of an IRI (RFC 3987 §3.1), with every character beyond printable ASCII
 * percent-encoded as UTF-8, as a header of `fetch` is a byte string. An ASCII IRI, such as the
 * default, stays as it is.
 */
function uriFormOf(iri: string): string {
  return iri.replace(/[^\x21-\x7e]/gu, (character) =>
    [...Buffer.from(character, 'utf8')]
      .map((byte) => `%${byte.toString(16).toUpperCase().padStart(2, '0')}`)
      .join(''),
  );
}

/** An ID as the access store gives one to a user: every user's IRI is as long as this one's. */
const ANY_USER_ID = '00000000-0000-0000-0000-000000000000';

/**
 * Refuses a base IRI under which a user's IRI, `<base>user/<uuid>`, does not fit HealthyData's
 * `x-on-behalf-of` (#327). It is the actor of every HealthyData call of a signed-in request and
 * the longest actor the app-api sends, 29 characters longer than the system actor's: with only
 * the system actor measured, such a base started and then failed every call of a signed-in
 * request. The URI form is measured, as for the system actor.
 */
function checkUserActor(baseIri: string): void {
  const length = uriFormOf(userIri(baseIri, ANY_USER_ID)).length;
  if (length > ON_BEHALF_OF_MAX_LENGTH) {
    const longest = ON_BEHALF_OF_MAX_LENGTH - userIri('', ANY_USER_ID).length;
    throw new ConfigError(
      `WEBARCHI_SEMANTIC_BASE_IRI gives a user's actor IRI of ${String(length)} characters, more ` +
        `than the ${String(ON_BEHALF_OF_MAX_LENGTH)} of HealthyData's x-on-behalf-of: the base ` +
        `IRI is at most ${String(longest)} characters, in its URI form`,
    );
  }
}

/** The actor as `x-on-behalf-of` takes it: the URI form of its IRI, within HealthyData's limit. */
function parseOnBehalfOf(actor: string): string {
  const uri = uriFormOf(actor);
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

/** `true`, `false`, `1`, `0`, `yes`, `no`, in any case; the default when unset. */
function parseBoolean(name: string, raw: string | undefined, fallback: boolean): boolean {
  const value = nonEmpty(raw)?.toLowerCase();
  if (value === undefined) {
    return fallback;
  }
  if (['true', '1', 'yes'].includes(value)) {
    return true;
  }
  if (['false', '0', 'no'].includes(value)) {
    return false;
  }
  throw new ConfigError(`${name} must be true or false, got "${value}"`);
}

/** A cookie name: letters, digits, and underscores. */
function parseCookieName(name: string, value: string): string {
  if (!/^[A-Za-z0-9_]{1,64}$/.test(value)) {
    throw new ConfigError(
      `${name} must be a cookie name of letters, digits, and underscores, got "${value}"`,
    );
  }
  return value;
}

/**
 * `Secure` is the rule; `false` is taken from a development server on a loopback address only, so
 * that a stack can never serve the cookie over plain HTTP by mistake (ADR-0016).
 */
function parseCookieSecure(raw: string | undefined, host: string): boolean {
  const secure = parseBoolean('WEBARCHI_SESSION_COOKIE_SECURE', raw, true);
  if (!secure && !isLoopback(host)) {
    throw new ConfigError(
      `WEBARCHI_SESSION_COOKIE_SECURE=false is allowed on a loopback address only, not on ${host}`,
    );
  }
  return secure;
}

function isLoopback(host: string): boolean {
  return host === 'localhost' || host === '::1' || host.startsWith('127.');
}

/** Addresses or CIDR ranges (`10.231.17.0/24`, `127.0.0.1`, `::1`), each once. */
function parseTrustProxy(name: string, raw: string | undefined): readonly string[] {
  const ranges: string[] = [];
  for (const item of (nonEmpty(raw) ?? '').split(',')) {
    const value = item.trim();
    if (value === '') {
      continue;
    }
    // eslint-disable-next-line no-restricted-syntax -- an address with its prefix length, not an IRI.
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

/** An e-mail address in lower case, or undefined; a malformed one refuses to start. */
function parseEmail(name: string, value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value.length > 320 || !EMAIL_PATTERN.test(value)) {
    throw new ConfigError(`${name} must be an e-mail address, got "${value}"`);
  }
  return value.toLowerCase();
}

/** The sender's address of `WEBARCHI_MAIL_FROM`: an address, or the one of `Name <address>`. */
function senderAddress(from: string): string {
  const address = /<([^>]+)>\s*$/.exec(from)?.[1] ?? from;
  if (!EMAIL_PATTERN.test(address)) {
    throw new ConfigError(
      `WEBARCHI_MAIL_FROM must be an address or "Name <address>", got "${from}"`,
    );
  }
  return address;
}

/**
 * The mail transport from its variables: Microsoft Graph with `WEBARCHI_MAIL_GRAPH_TENANT_ID`,
 * SMTP with `WEBARCHI_SMTP_URL`, never both, or undefined without either. Credentials are never
 * part of the URL (they belong in the password file), and a transport needs its sender and the
 * web's address, which the mail names.
 */
function parseMail(env: Environment): MailConfig | undefined {
  const graph = parseGraphMail(env);
  const raw = nonEmpty(env.WEBARCHI_SMTP_URL);
  // Read with either transport, so that a malformed value never passes unnoticed.
  const allowPlaintext = parseBoolean(
    'WEBARCHI_SMTP_ALLOW_PLAINTEXT',
    env.WEBARCHI_SMTP_ALLOW_PLAINTEXT,
    false,
  );
  if (graph !== undefined) {
    if (raw !== undefined || nonEmpty(env.WEBARCHI_SMTP_USER) !== undefined || allowPlaintext) {
      throw new ConfigError(
        'WEBARCHI_MAIL_GRAPH_TENANT_ID and the SMTP settings (WEBARCHI_SMTP_URL, WEBARCHI_SMTP_USER, WEBARCHI_SMTP_ALLOW_PLAINTEXT) name two transports: set one of them',
      );
    }
    return graph;
  }
  const user = nonEmpty(env.WEBARCHI_SMTP_USER);
  const passwordFile = nonEmpty(env.WEBARCHI_SMTP_PASSWORD_FILE);
  const from = nonEmpty(env.WEBARCHI_MAIL_FROM);
  const web = nonEmpty(env.WEBARCHI_PUBLIC_WEB_URL);
  if (raw === undefined) {
    // The password file alone is harmless (a stack mounts its secret always); a user is not.
    if (user !== undefined) {
      throw new ConfigError('WEBARCHI_SMTP_USER needs WEBARCHI_SMTP_URL');
    }
    return undefined;
  }
  let smtpUrl: URL;
  try {
    smtpUrl = new URL(raw);
  } catch {
    throw new ConfigError(`WEBARCHI_SMTP_URL must be an absolute URL, got "${raw}"`);
  }
  if (smtpUrl.protocol !== 'smtp:' && smtpUrl.protocol !== 'smtps:') {
    throw new ConfigError(
      `WEBARCHI_SMTP_URL must be smtp:// or smtps://, got "${smtpUrl.protocol}"`,
    );
  }
  if (smtpUrl.username !== '' || smtpUrl.password !== '') {
    throw new ConfigError(
      'WEBARCHI_SMTP_URL must not carry credentials: set WEBARCHI_SMTP_USER and WEBARCHI_SMTP_PASSWORD_FILE',
    );
  }
  if (user !== undefined && passwordFile === undefined) {
    throw new ConfigError('WEBARCHI_SMTP_USER needs WEBARCHI_SMTP_PASSWORD_FILE');
  }
  if (allowPlaintext && user !== undefined) {
    throw new ConfigError(
      'WEBARCHI_SMTP_ALLOW_PLAINTEXT is for a server without credentials: credentials never cross the network in the clear',
    );
  }
  if (from === undefined) {
    throw new ConfigError('WEBARCHI_SMTP_URL needs WEBARCHI_MAIL_FROM, the sender');
  }
  senderAddress(from);
  if (web === undefined) {
    throw new ConfigError(
      'WEBARCHI_SMTP_URL needs WEBARCHI_PUBLIC_WEB_URL, the address the mail names',
    );
  }
  return {
    transport: 'smtp',
    smtpUrl,
    allowPlaintext,
    user,
    passwordFile,
    from,
    publicWebUrl: parseUrl('WEBARCHI_PUBLIC_WEB_URL', web),
  };
}

/**
 * Microsoft Graph as the transport (decision 9.8): the tenant, the application, and its secret's
 * file together, with the sender's mailbox and the web's address; none of them without the others.
 */
function parseGraphMail(env: Environment): GraphMailConfig | undefined {
  const tenantId = nonEmpty(env.WEBARCHI_MAIL_GRAPH_TENANT_ID);
  const clientId = nonEmpty(env.WEBARCHI_MAIL_GRAPH_CLIENT_ID);
  const clientSecretFile = nonEmpty(env.WEBARCHI_MAIL_GRAPH_CLIENT_SECRET_FILE);
  if (tenantId === undefined) {
    // The secret's file alone is harmless (a stack mounts its secret always); an ID is not.
    if (clientId !== undefined) {
      throw new ConfigError('WEBARCHI_MAIL_GRAPH_CLIENT_ID needs WEBARCHI_MAIL_GRAPH_TENANT_ID');
    }
    return undefined;
  }
  if (!GUID_PATTERN.test(tenantId) && !TENANT_DOMAIN_PATTERN.test(tenantId)) {
    throw new ConfigError(
      `WEBARCHI_MAIL_GRAPH_TENANT_ID must be the directory (tenant) ID or its domain, got "${tenantId}"`,
    );
  }
  if (clientId === undefined || !GUID_PATTERN.test(clientId)) {
    throw new ConfigError(
      'WEBARCHI_MAIL_GRAPH_TENANT_ID needs WEBARCHI_MAIL_GRAPH_CLIENT_ID, the application (client) ID',
    );
  }
  if (clientSecretFile === undefined) {
    throw new ConfigError(
      'WEBARCHI_MAIL_GRAPH_TENANT_ID needs WEBARCHI_MAIL_GRAPH_CLIENT_SECRET_FILE',
    );
  }
  const from = nonEmpty(env.WEBARCHI_MAIL_FROM);
  if (from === undefined) {
    throw new ConfigError(
      'WEBARCHI_MAIL_GRAPH_TENANT_ID needs WEBARCHI_MAIL_FROM, the mailbox that sends',
    );
  }
  const web = nonEmpty(env.WEBARCHI_PUBLIC_WEB_URL);
  if (web === undefined) {
    throw new ConfigError(
      'WEBARCHI_MAIL_GRAPH_TENANT_ID needs WEBARCHI_PUBLIC_WEB_URL, the address the mail names',
    );
  }
  return {
    transport: 'graph',
    tenantId,
    clientId,
    clientSecretFile,
    from: senderAddress(from).toLowerCase(),
    publicWebUrl: parseUrl('WEBARCHI_PUBLIC_WEB_URL', web),
  };
}

const OIDC_PROVISIONS: readonly OidcProvision[] = ['none', 'user', 'disabled'];

/** The well-known discovery document of an issuer (OpenID Connect Discovery 1.0, section 4). */
function wellKnownOf(issuer: URL): URL {
  const base = issuer.href.endsWith('/') ? issuer.href : `${issuer.href}/`;
  return new URL('.well-known/openid-configuration', base);
}

/** A URL of the provider: `https:`, or `http:` for the smoke stack's mock with `allowHttp`. */
function providerUrl(name: string, raw: string, allowHttp: boolean): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError(`${name} must be a URL, got "${raw}"`);
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && allowHttp)) {
    throw new ConfigError(
      `${name} must be https:// (http:// only with WEBARCHI_OIDC_ALLOW_HTTP=true, for the smoke stack's mock provider), got "${raw}"`,
    );
  }
  return url;
}

/**
 * The provider of single sign-on (iteration 20b) from its variables, and whether the local login
 * stays: without `WEBARCHI_OIDC_ISSUER` no provider, and then none of the other settings but the
 * secret file, which a stack mounts always; with it, the client ID and the secret file.
 */
function parseSingleSignOn(env: Environment): Pick<AppConfig, 'oidc' | 'localLogin'> {
  const issuer = nonEmpty(env.WEBARCHI_OIDC_ISSUER);
  const clientId = nonEmpty(env.WEBARCHI_OIDC_CLIENT_ID);
  const clientSecretFile = nonEmpty(env.WEBARCHI_OIDC_CLIENT_SECRET_FILE);
  const discovery = nonEmpty(env.WEBARCHI_OIDC_DISCOVERY_URL);
  const name = nonEmpty(env.WEBARCHI_OIDC_NAME);
  const provision = nonEmpty(env.WEBARCHI_OIDC_PROVISION);
  const allowHttp = parseBoolean('WEBARCHI_OIDC_ALLOW_HTTP', env.WEBARCHI_OIDC_ALLOW_HTTP, false);
  const localLogin = parseBoolean('WEBARCHI_LOCAL_LOGIN', env.WEBARCHI_LOCAL_LOGIN, true);
  if (issuer === undefined) {
    const stray = [
      clientId === undefined ? [] : ['WEBARCHI_OIDC_CLIENT_ID'],
      discovery === undefined ? [] : ['WEBARCHI_OIDC_DISCOVERY_URL'],
      name === undefined ? [] : ['WEBARCHI_OIDC_NAME'],
      provision === undefined ? [] : ['WEBARCHI_OIDC_PROVISION'],
      allowHttp ? ['WEBARCHI_OIDC_ALLOW_HTTP'] : [],
    ].flat();
    if (stray.length > 0) {
      throw new ConfigError(
        `${stray.join(', ')} need${stray.length === 1 ? 's' : ''} WEBARCHI_OIDC_ISSUER`,
      );
    }
    if (!localLogin) {
      throw new ConfigError(
        'WEBARCHI_LOCAL_LOGIN=false needs WEBARCHI_OIDC_ISSUER: without a provider nobody but the first admin could sign in',
      );
    }
    return { oidc: undefined, localLogin };
  }
  if (!localLogin && nonEmpty(env.WEBARCHI_BOOTSTRAP_ADMIN_EMAIL) === undefined) {
    throw new ConfigError(
      'WEBARCHI_LOCAL_LOGIN=false needs WEBARCHI_BOOTSTRAP_ADMIN_EMAIL: the first admin is the break-glass that signs in locally',
    );
  }
  const issuerUrl = providerUrl('WEBARCHI_OIDC_ISSUER', issuer, allowHttp);
  if (issuerUrl.search !== '' || issuerUrl.hash !== '') {
    throw new ConfigError(`WEBARCHI_OIDC_ISSUER takes no query or fragment, got "${issuer}"`);
  }
  if (clientId === undefined) {
    throw new ConfigError('WEBARCHI_OIDC_ISSUER needs WEBARCHI_OIDC_CLIENT_ID');
  }
  if (clientSecretFile === undefined) {
    throw new ConfigError('WEBARCHI_OIDC_ISSUER needs WEBARCHI_OIDC_CLIENT_SECRET_FILE');
  }
  const web = nonEmpty(env.WEBARCHI_PUBLIC_WEB_URL);
  if (web === undefined) {
    throw new ConfigError(
      "WEBARCHI_OIDC_ISSUER needs WEBARCHI_PUBLIC_WEB_URL: the web's address, where the provider sends the browser back",
    );
  }
  // The callback under the web's address carries the code and sets the session cookie, which a
  // browser keeps over https alone: plain http only where the mock provider is allowed.
  const webUrl = parseUrl('WEBARCHI_PUBLIC_WEB_URL', web);
  if (webUrl.protocol !== 'https:' && !(webUrl.protocol === 'http:' && allowHttp)) {
    throw new ConfigError(
      `WEBARCHI_PUBLIC_WEB_URL must be https:// with a provider (http:// only with WEBARCHI_OIDC_ALLOW_HTTP=true, for a development web), got "${web}"`,
    );
  }
  if (provision !== undefined && !OIDC_PROVISIONS.includes(provision as OidcProvision)) {
    throw new ConfigError(
      `WEBARCHI_OIDC_PROVISION must be one of ${OIDC_PROVISIONS.join(', ')}, got "${provision}"`,
    );
  }
  return {
    oidc: {
      issuer,
      publicWebUrl: webUrl,
      discoveryUrl:
        discovery === undefined
          ? wellKnownOf(issuerUrl)
          : providerUrl('WEBARCHI_OIDC_DISCOVERY_URL', discovery, allowHttp),
      clientId,
      clientSecretFile,
      name: name ?? 'Single sign-on',
      provision: (provision as OidcProvision | undefined) ?? 'none',
      allowHttp,
    },
    localLogin,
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
