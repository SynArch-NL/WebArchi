// The mock provider as a service (iteration 20b, workset O3): the smoke stack runs it beside the
// web, configured by its environment with fixed and documented non-secrets (docs/testing.md, the
// smoke stack's compose file), published on the host's loopback interface for the browser and
// reached under its service name by the app-api. A test double, never for an installation.

import { startMockProvider, type StartedMockProvider } from './index.ts';

/** The default port of the service, the smoke stack's fixed one. */
export const DEFAULT_PORT = 3012;

export interface ServiceSettings {
  /** `OIDC_MOCK_ISSUER`: the issuer, where the browser reaches the authorization endpoint. */
  readonly issuer: string;
  /**
   * `OIDC_MOCK_BACKEND_BASE`: where the client reaches the token endpoint and the keys, when that
   * differs from the issuer (the service's name on the stack's network).
   */
  readonly backendBase: string | undefined;
  /** `OIDC_MOCK_HOST`: the interface to listen on; every interface by default. */
  readonly host: string;
  /** `OIDC_MOCK_PORT`: the port; 3012 by default. */
  readonly port: number;
  /** `OIDC_MOCK_CLIENT_ID` and `OIDC_MOCK_CLIENT_SECRET`: the one client the service knows. */
  readonly clients: Readonly<Record<string, string>>;
}

function given(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): string | undefined {
  const value = env[name]?.trim();
  return value === undefined || value === '' ? undefined : value;
}

function required(env: Readonly<Record<string, string | undefined>>, name: string): string {
  const value = given(env, name);
  if (value === undefined) {
    throw new Error(`${name} is required`);
  }
  return value;
}

/**
 * An address the endpoints are built on: `http://host[:port]`, without a path or a slash. Plain
 * HTTP only: the service is `node:http`, and an `https:` address would be advertised and served by
 * nothing.
 */
function base(name: string, value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a URL, got "${value}"`);
  }
  if (url.protocol !== 'http:' || url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    throw new Error(
      `${name} must be http://host[:port] without a path (the service speaks plain HTTP), got "${value}"`,
    );
  }
  return url.origin;
}

/** The settings of the service from its environment; a missing or malformed one is an error. */
export function settingsFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): ServiceSettings {
  const issuer = base('OIDC_MOCK_ISSUER', required(env, 'OIDC_MOCK_ISSUER'));
  const backend = given(env, 'OIDC_MOCK_BACKEND_BASE');
  const backendBase = backend === undefined ? undefined : base('OIDC_MOCK_BACKEND_BASE', backend);
  const portGiven = given(env, 'OIDC_MOCK_PORT');
  const port = portGiven === undefined ? DEFAULT_PORT : Number(portGiven);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`OIDC_MOCK_PORT must be a port number, got "${portGiven ?? ''}"`);
  }
  return {
    issuer,
    backendBase: backendBase === issuer ? undefined : backendBase,
    host: given(env, 'OIDC_MOCK_HOST') ?? '0.0.0.0',
    port,
    clients: { [required(env, 'OIDC_MOCK_CLIENT_ID')]: required(env, 'OIDC_MOCK_CLIENT_SECRET') },
  };
}

/** Starts the service and says where it listens and what it names. */
export async function startService(
  settings: ServiceSettings,
  log: (line: string) => void = (line) => {
    console.error(line);
  },
): Promise<StartedMockProvider> {
  const started = await startMockProvider({
    issuer: settings.issuer,
    host: settings.host,
    port: settings.port,
    clients: settings.clients,
    ...(settings.backendBase === undefined ? {} : { backendBase: settings.backendBase }),
  });
  log(
    `oidc-mock: listening on ${started.url}; issuer ${settings.issuer}; token endpoint and keys ` +
      `under ${settings.backendBase ?? settings.issuer}; clients ${Object.keys(settings.clients).join(', ')}`,
  );
  return started;
}
