// The client of the OpenID Connect provider (iteration 20b; the authentication plan's sections
// 2.9 and 10.3): the authorization code flow with PKCE as a confidential client, through
// `openid-client`. The discovery document is fetched by the app-api itself from the discovery
// address and checked against the issuer, so that the two can differ where they must (decision
// 10.7, the smoke stack's mock provider); it is fetched again, and the configuration rebuilt, after
// a failed token exchange or verification that implicates the metadata or the keys (the provider
// not answering, answering with a failure of its own, or a token that does not verify), once per
// minute at most, as `openid-client` refreshes the keys on an unknown key ID by itself but keeps
// the endpoints as fetched. The metadata in hand stays while a refetch is throttled or fails, and a
// wrong state, nonce, or code of a request refetches nothing: one wrong callback never takes the
// sign-in down. The client secret is read from its file at every exchange, so that a rotation
// needs no restart.

import { readFileSync } from 'node:fs';

import * as client from 'openid-client';

import type { OidcConfig } from '../config.ts';

/** The claims of a verified ID token that the sign-in uses. */
export interface OidcClaims {
  readonly issuer: string;
  readonly subject: string;
  readonly email?: string;
  readonly emailVerified?: boolean;
  readonly name?: string;
  readonly preferredUsername?: string;
}

export interface OidcClient {
  /** Where to send the browser, for a request with the given state, nonce, and PKCE challenge. */
  authorizationUrl(request: {
    readonly state: string;
    readonly nonce: string;
    readonly codeChallenge: string;
    readonly redirectUri: string;
  }): Promise<URL>;
  /**
   * Exchanges the code of the callback and verifies the ID token (the issuer, the audience, the
   * nonce, the signature, the expiry); `currentUrl` is the callback's public address with the
   * query the provider sent, from which the code and the state are taken.
   */
  exchange(request: {
    readonly currentUrl: URL;
    readonly codeVerifier: string;
    readonly expectedState: string;
    readonly expectedNonce: string;
  }): Promise<OidcClaims>;
}

export class OidcError extends Error {
  override readonly name = 'OidcError';
  readonly code: 'DiscoveryFailed' | 'ExchangeFailed';

  constructor(code: 'DiscoveryFailed' | 'ExchangeFailed', message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

export interface OidcClientOptions {
  readonly config: OidcConfig;
  /** The client secret, read at every exchange. */
  readonly readSecret: () => string;
  readonly fetch?: typeof fetch;
  /** Seconds since the epoch. */
  readonly now?: () => number;
  /** How long a failed discovery or exchange is not retried, in seconds. */
  readonly retryAfterSeconds?: number;
}

/** The client secret in its file, read at every exchange, so that a rotation needs no restart. */
export function clientSecretFrom(file: string): string {
  const secret = readFileSync(file, 'utf8').trim();
  if (secret === '') {
    throw new Error(`${file} holds no client secret`);
  }
  return secret;
}

const DEFAULT_RETRY_AFTER_SECONDS = 60;
export const OIDC_SCOPE = 'openid profile email';

export function createOidcClient(options: OidcClientOptions): OidcClient {
  const { config } = options;
  const fetchFn = options.fetch ?? fetch;
  const now = options.now ?? (() => Math.floor(Date.now() / 1000));
  const retryAfter = options.retryAfterSeconds ?? DEFAULT_RETRY_AFTER_SECONDS;
  let metadata: client.ServerMetadata | undefined;
  let lastFetchAt = -Infinity;
  let pending: Promise<client.ServerMetadata> | undefined;

  /** The discovery document in hand, or fetched now; a refetch within the retry time waits. */
  function serverMetadata(): Promise<client.ServerMetadata> {
    return metadata === undefined ? refresh() : Promise.resolve(metadata);
  }

  /**
   * Fetches the discovery document again, once per retry time at most, and keeps the document in
   * hand when the fetch is throttled or fails; without one in hand, the failure is the caller's.
   */
  function refresh(): Promise<client.ServerMetadata> {
    pending ??= (async () => {
      try {
        if (now() < lastFetchAt + retryAfter) {
          if (metadata !== undefined) {
            return metadata;
          }
          throw new OidcError(
            'DiscoveryFailed',
            'The provider is not reachable; tried a moment ago',
          );
        }
        lastFetchAt = now();
        try {
          metadata = await fetchMetadata();
          return metadata;
        } catch (error: unknown) {
          if (metadata !== undefined) {
            return metadata;
          }
          throw error;
        }
      } finally {
        pending = undefined;
      }
    })();
    return pending;
  }

  /**
   * Whether a failed exchange says something about the provider or its keys, which a fresh
   * discovery document may put right: not a refusal of this request (a wrong state, nonce, or
   * code, or the provider's own error answer), which says nothing about the metadata.
   */
  function implicatesMetadata(error: unknown): boolean {
    if (error instanceof client.AuthorizationResponseError || error instanceof client.ClientError) {
      return false;
    }
    if (error instanceof client.ResponseBodyError) {
      return error.status >= 500;
    }
    return true;
  }

  async function fetchMetadata(): Promise<client.ServerMetadata> {
    let document: unknown;
    try {
      const response = await fetchFn(config.discoveryUrl, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${String(response.status)}`);
      }
      document = await response.json();
    } catch (error: unknown) {
      throw new OidcError(
        'DiscoveryFailed',
        `The discovery document of ${config.discoveryUrl.href} could not be fetched: ${String(error)}`,
        { cause: error },
      );
    }
    if (
      typeof document !== 'object' ||
      document === null ||
      (document as { issuer?: unknown }).issuer !== config.issuer
    ) {
      throw new OidcError(
        'DiscoveryFailed',
        `The discovery document of ${config.discoveryUrl.href} names another issuer than ${config.issuer}`,
      );
    }
    return document as client.ServerMetadata;
  }

  /** The configuration of a request: the metadata with the secret as read now. */
  async function configuration(): Promise<client.Configuration> {
    const server = await serverMetadata();
    const built = new client.Configuration(server, config.clientId, options.readSecret());
    if (config.allowHttp) {
      // Deprecated in the library's sense of "stands out": plain HTTP is the smoke stack's mock
      // provider only (decision 10.7), which the configuration allows on purpose.
      // eslint-disable-next-line @typescript-eslint/no-deprecated
      client.allowInsecureRequests(built);
    }
    if (options.fetch !== undefined) {
      built[client.customFetch] = options.fetch as client.CustomFetch;
    }
    return built;
  }

  return {
    async authorizationUrl(request) {
      const built = await configuration();
      return client.buildAuthorizationUrl(built, {
        redirect_uri: request.redirectUri,
        scope: OIDC_SCOPE,
        state: request.state,
        nonce: request.nonce,
        code_challenge: request.codeChallenge,
        code_challenge_method: 'S256',
        response_mode: 'query',
      });
    },

    async exchange(request) {
      const built = await configuration();
      let tokens: client.TokenEndpointResponse & client.TokenEndpointResponseHelpers;
      try {
        tokens = await client.authorizationCodeGrant(built, request.currentUrl, {
          pkceCodeVerifier: request.codeVerifier,
          expectedState: request.expectedState,
          expectedNonce: request.expectedNonce,
          idTokenExpected: true,
        });
      } catch (error: unknown) {
        if (implicatesMetadata(error)) {
          // In the background: this request fails either way; the next one may find it right.
          refresh().catch(() => undefined);
        }
        throw new OidcError('ExchangeFailed', `The code could not be exchanged: ${String(error)}`, {
          cause: error,
        });
      }
      const claims = tokens.claims();
      if (claims === undefined || typeof claims.sub !== 'string' || claims.iss !== config.issuer) {
        throw new OidcError('ExchangeFailed', 'The ID token names no subject or another issuer');
      }
      const email = claims.email;
      const name = claims.name;
      const preferredUsername = claims.preferred_username;
      const emailVerified = claims.email_verified;
      return {
        issuer: claims.iss,
        subject: claims.sub,
        ...(typeof email === 'string' ? { email } : {}),
        ...(typeof emailVerified === 'boolean' ? { emailVerified } : {}),
        ...(typeof name === 'string' ? { name } : {}),
        ...(typeof preferredUsername === 'string' ? { preferredUsername } : {}),
      };
    },
  };
}
