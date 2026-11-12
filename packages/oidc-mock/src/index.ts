// A mock OpenID Connect provider (iteration 20b, decision 10.10 of the authentication plan): the
// discovery document, an authorization endpoint that asserts the subject and the claims it is
// asked for (by query, or by a small form for a browser), the token endpoint with PKCE (S256) and
// the client secret, and the keys. The app-api's tests run it in process; the smoke stack runs it
// as a service beside the web (workset O3). It knows nothing of a real user and keeps nothing but
// the codes it issued, for a minute: it is a test double, never a provider for an installation.
//
// The issuer may differ from where the browser reaches the authorization endpoint
// (`authorizeBase`) and from where the token and keys endpoints are reached (`backendBase`): in the
// smoke stack the issuer and the authorization endpoint are the host's loopback address, which the
// browser reaches, and the token and keys endpoints carry the service's name, which the app-api
// reaches (decision 10.7).

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { SignJWT, exportJWK, generateKeyPair, type JWK } from 'jose';

/** The claims an authorization asserts, beside the subject. */
export interface AssertedClaims {
  readonly email?: string;
  readonly name?: string;
  readonly emailVerified?: boolean;
  readonly preferredUsername?: string;
}

export interface MockProviderOptions {
  /** The issuer, as the discovery document and the ID tokens name it. */
  readonly issuer: string;
  /** The clients the mock knows: the client ID and its secret. */
  readonly clients: Readonly<Record<string, string>>;
  /** Where the browser reaches the authorization endpoint; the issuer by default. */
  readonly authorizeBase?: string;
  /** Where the client reaches the token and keys endpoints; the issuer by default. */
  readonly backendBase?: string;
  /** Seconds since the epoch. */
  readonly now?: () => number;
  /** How long an ID token is valid, in seconds. */
  readonly tokenTtlSeconds?: number;
}

export interface MockProvider {
  /** Serves the endpoints: a handler for `node:http`. */
  readonly handler: (request: IncomingMessage, response: ServerResponse) => void;
  /** The discovery document, as `/.well-known/openid-configuration` serves it. */
  readonly discovery: () => Record<string, unknown>;
  /** The public keys, as `/jwks` serves them. */
  readonly jwks: () => Promise<{ keys: JWK[] }>;
  /**
   * An ID token signed by the mock for a subject, outside the flow: for a test that needs one
   * with claims the flow would never produce, such as another issuer or audience.
   */
  readonly mintIdToken: (
    claims: { readonly sub: string; readonly aud: string; readonly nonce?: string } & Record<
      string,
      unknown
    >,
    options?: { readonly issuer?: string; readonly expiresInSeconds?: number },
  ) => Promise<string>;
  /** How many codes were issued, for a test that counts the sign-ins. */
  readonly issued: () => number;
}

/** The query of an authorization request, as the mock takes it. */
interface AuthorizationRequest {
  readonly clientId: string;
  readonly redirectUri: string;
  readonly state: string | undefined;
  readonly nonce: string | undefined;
  readonly codeChallenge: string | undefined;
  readonly codeChallengeMethod: string | undefined;
  readonly scope: string | undefined;
  readonly responseType: string | undefined;
}

interface IssuedCode {
  readonly clientId: string;
  readonly redirectUri: string;
  readonly nonce: string | undefined;
  readonly codeChallenge: string | undefined;
  readonly sub: string;
  readonly claims: AssertedClaims;
  readonly expiresAt: number;
  /** What a test asked the token to say instead of the truth: the issuer, the audience, the expiry. */
  readonly issuerOverride: string | undefined;
  readonly audienceOverride: string | undefined;
  readonly expiresInOverride: number | undefined;
}

const CODE_TTL_SECONDS = 60;
const KEY_ID = 'mock-1';

const base64url = (bytes: Buffer): string => bytes.toString('base64url');

function s256(verifier: string): string {
  return base64url(createHash('sha256').update(verifier).digest());
}

function sameString(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function text(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** The small form a browser gets when the authorization request names no subject. */
function authorizationForm(request: AuthorizationRequest, query: URLSearchParams): string {
  const hidden = [...query.entries()]
    .filter(
      ([key]) => !['sub', 'email', 'name', 'email_verified', 'preferred_username'].includes(key),
    )
    .map(
      ([key, value]) =>
        `<input type="hidden" name="${escapeHtml(key)}" value="${escapeHtml(value)}">`,
    )
    .join('\n');
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Mock provider</title></head>
<body>
<h1>Mock provider</h1>
<p>Sign in to ${escapeHtml(request.clientId)} as whom?</p>
<form method="get" action="/authorize">
${hidden}
<label>Subject <input name="sub" required autofocus></label>
<label>E-mail <input name="email" type="email"></label>
<label>Name <input name="name"></label>
<label><input name="email_verified" type="checkbox" value="true"> E-mail verified</label>
<button type="submit">Sign in</button>
</form>
</body>
</html>
`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    request.on('error', reject);
  });
}

export async function createMockProvider(options: MockProviderOptions): Promise<MockProvider> {
  const now = options.now ?? (() => Math.floor(Date.now() / 1000));
  const tokenTtl = options.tokenTtlSeconds ?? 300;
  const authorizeBase = (options.authorizeBase ?? options.issuer).replace(/\/$/, '');
  const backendBase = (options.backendBase ?? options.issuer).replace(/\/$/, '');
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const publicJwk = { ...(await exportJWK(publicKey)), kid: KEY_ID, alg: 'RS256', use: 'sig' };
  const codes = new Map<string, IssuedCode>();
  let issued = 0;

  const discovery = (): Record<string, unknown> => ({
    issuer: options.issuer,
    authorization_endpoint: `${authorizeBase}/authorize`,
    token_endpoint: `${backendBase}/token`,
    jwks_uri: `${backendBase}/jwks`,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256'],
    scopes_supported: ['openid', 'profile', 'email'],
    token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
    code_challenge_methods_supported: ['S256'],
    claims_supported: [
      'sub',
      'iss',
      'aud',
      'exp',
      'iat',
      'nonce',
      'email',
      'email_verified',
      'name',
      'preferred_username',
    ],
  });

  async function mintIdToken(
    claims: { readonly sub: string; readonly aud: string; readonly nonce?: string } & Record<
      string,
      unknown
    >,
    mintOptions: { readonly issuer?: string; readonly expiresInSeconds?: number } = {},
  ): Promise<string> {
    const at = now();
    const { sub, aud, nonce, ...rest } = claims;
    return new SignJWT({ ...rest, ...(nonce === undefined ? {} : { nonce }) })
      .setProtectedHeader({ alg: 'RS256', kid: KEY_ID })
      .setIssuer(mintOptions.issuer ?? options.issuer)
      .setSubject(sub)
      .setAudience(aud)
      .setIssuedAt(at)
      .setExpirationTime(at + (mintOptions.expiresInSeconds ?? tokenTtl))
      .sign(privateKey);
  }

  function prune(): void {
    const at = now();
    for (const [code, entry] of codes) {
      if (entry.expiresAt <= at) {
        codes.delete(code);
      }
    }
  }

  function authorize(url: URL, response: ServerResponse): void {
    const query = url.searchParams;
    const request: AuthorizationRequest = {
      clientId: query.get('client_id') ?? '',
      redirectUri: query.get('redirect_uri') ?? '',
      state: query.get('state') ?? undefined,
      nonce: query.get('nonce') ?? undefined,
      codeChallenge: query.get('code_challenge') ?? undefined,
      codeChallengeMethod: query.get('code_challenge_method') ?? undefined,
      scope: query.get('scope') ?? undefined,
      responseType: query.get('response_type') ?? undefined,
    };
    if (!(request.clientId in options.clients)) {
      sendJson(response, 400, {
        error: 'unauthorized_client',
        error_description: 'unknown client',
      });
      return;
    }
    if (request.responseType !== 'code' || request.redirectUri === '') {
      sendJson(response, 400, { error: 'invalid_request' });
      return;
    }
    if (request.codeChallenge !== undefined && request.codeChallengeMethod !== 'S256') {
      sendJson(response, 400, { error: 'invalid_request', error_description: 'S256 only' });
      return;
    }
    const sub = query.get('sub');
    if (sub === null || sub === '') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(authorizationForm(request, query));
      return;
    }
    // What the mock asserts: the subject and the claims of the query. `nonce_override`,
    // `issuer_override`, `audience_override`, and `expires_in_override` let a test mint a token
    // that a client must refuse: another nonce, another issuer, another audience, or expired.
    const email = query.get('email');
    const name = query.get('name');
    const preferredUsername = query.get('preferred_username');
    const emailVerified = query.get('email_verified');
    const claims: AssertedClaims = {
      ...(email === null ? {} : { email }),
      ...(name === null ? {} : { name }),
      ...(preferredUsername === null ? {} : { preferredUsername }),
      ...(emailVerified === null ? {} : { emailVerified: emailVerified === 'true' }),
    };
    prune();
    const code = base64url(randomBytes(24));
    codes.set(code, {
      clientId: request.clientId,
      redirectUri: request.redirectUri,
      nonce: query.get('nonce_override') ?? request.nonce,
      codeChallenge: request.codeChallenge,
      sub,
      claims,
      expiresAt: now() + CODE_TTL_SECONDS,
      issuerOverride: query.get('issuer_override') ?? undefined,
      audienceOverride: query.get('audience_override') ?? undefined,
      expiresInOverride:
        query.get('expires_in_override') === null
          ? undefined
          : Number(query.get('expires_in_override')),
    });
    issued += 1;
    const back = new URL(request.redirectUri);
    back.searchParams.set('code', code);
    if (request.state !== undefined) {
      back.searchParams.set('state', request.state);
    }
    response.writeHead(302, { location: back.href, 'cache-control': 'no-store' });
    response.end();
  }

  async function token(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const form = new URLSearchParams(await readBody(request));
    let clientId = form.get('client_id') ?? '';
    let clientSecret = form.get('client_secret') ?? '';
    const basic = text(request.headers.authorization);
    if (basic?.startsWith('Basic ') === true) {
      const [id, secret] = Buffer.from(basic.slice(6), 'base64').toString('utf8').split(':');
      clientId = decodeURIComponent(id ?? '');
      clientSecret = decodeURIComponent(secret ?? '');
    }
    const known = options.clients[clientId];
    if (known === undefined || !sameString(known, clientSecret)) {
      sendJson(response, 401, { error: 'invalid_client' });
      return;
    }
    if (form.get('grant_type') !== 'authorization_code') {
      sendJson(response, 400, { error: 'unsupported_grant_type' });
      return;
    }
    prune();
    const code = form.get('code') ?? '';
    const entry = codes.get(code);
    codes.delete(code);
    if (entry?.clientId !== clientId) {
      sendJson(response, 400, { error: 'invalid_grant', error_description: 'unknown code' });
      return;
    }
    if (form.get('redirect_uri') !== entry.redirectUri) {
      sendJson(response, 400, { error: 'invalid_grant', error_description: 'redirect_uri' });
      return;
    }
    if (entry.codeChallenge !== undefined) {
      const verifier = form.get('code_verifier') ?? '';
      if (!sameString(s256(verifier), entry.codeChallenge)) {
        sendJson(response, 400, { error: 'invalid_grant', error_description: 'code_verifier' });
        return;
      }
    }
    const idToken = await mintIdToken(
      {
        sub: entry.sub,
        aud: entry.audienceOverride ?? clientId,
        ...(entry.nonce === undefined ? {} : { nonce: entry.nonce }),
        ...(entry.claims.email === undefined ? {} : { email: entry.claims.email }),
        ...(entry.claims.name === undefined ? {} : { name: entry.claims.name }),
        ...(entry.claims.preferredUsername === undefined
          ? {}
          : { preferred_username: entry.claims.preferredUsername }),
        ...(entry.claims.emailVerified === undefined
          ? {}
          : { email_verified: entry.claims.emailVerified }),
      },
      {
        ...(entry.issuerOverride === undefined ? {} : { issuer: entry.issuerOverride }),
        ...(entry.expiresInOverride === undefined
          ? {}
          : { expiresInSeconds: entry.expiresInOverride }),
      },
    );
    sendJson(response, 200, {
      access_token: base64url(randomBytes(24)),
      token_type: 'Bearer',
      expires_in: tokenTtl,
      id_token: idToken,
    });
  }

  const handler = (request: IncomingMessage, response: ServerResponse): void => {
    const url = new URL(request.url ?? '/', 'http://mock.invalid');
    const route = `${request.method ?? 'GET'} ${url.pathname}`;
    void (async () => {
      try {
        switch (route) {
          case 'GET /.well-known/openid-configuration':
            sendJson(response, 200, discovery());
            return;
          case 'GET /jwks':
            sendJson(response, 200, { keys: [publicJwk] });
            return;
          case 'GET /authorize':
            authorize(url, response);
            return;
          case 'POST /token':
            await token(request, response);
            return;
          default:
            sendJson(response, 404, { error: 'not_found' });
        }
      } catch (error: unknown) {
        sendJson(response, 500, { error: 'server_error', error_description: String(error) });
      }
    })();
  };

  return {
    handler,
    discovery,
    jwks: () => Promise.resolve({ keys: [publicJwk] }),
    mintIdToken,
    issued: () => issued,
  };
}

export interface StartedMockProvider extends MockProvider {
  /** Where the mock listens: `http://<host>:<port>`. */
  readonly url: string;
  readonly server: Server;
  readonly close: () => Promise<void>;
}

/**
 * Starts the mock on a port: `0` takes a free one, and the issuer is then the listening address
 * unless given. The address the browser and the client reach it at can differ from the issuer
 * (`authorizeBase`, `backendBase`), as in the smoke stack.
 */
export async function startMockProvider(
  options: Omit<MockProviderOptions, 'issuer'> & {
    readonly issuer?: string;
    readonly host?: string;
    readonly port?: number;
  },
): Promise<StartedMockProvider> {
  const host = options.host ?? '127.0.0.1';
  const started: { provider?: MockProvider } = {};
  const server = createServer((request, response) => {
    if (started.provider === undefined) {
      sendJson(response, 503, { error: 'starting' });
      return;
    }
    started.provider.handler(request, response);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  const { port } = server.address() as AddressInfo;
  const url = `http://${host}:${String(port)}`;
  const provider = await createMockProvider({
    clients: options.clients,
    issuer: options.issuer ?? url,
    ...(options.authorizeBase === undefined ? {} : { authorizeBase: options.authorizeBase }),
    ...(options.backendBase === undefined ? {} : { backendBase: options.backendBase }),
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.tokenTtlSeconds === undefined ? {} : { tokenTtlSeconds: options.tokenTtlSeconds }),
  });
  started.provider = provider;
  return {
    ...provider,
    url,
    server,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error === undefined) {
            resolve();
          } else {
            reject(error);
          }
        });
      }),
  };
}
