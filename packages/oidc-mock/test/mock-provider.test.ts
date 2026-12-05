// The mock provider: its discovery names the issuer and the endpoints where the browser and the
// client reach them, an authorization asserts the subject and the claims asked for, the token
// endpoint takes the code once with the right verifier and secret, and the ID token verifies
// against the keys.

import { createHash, randomBytes } from 'node:crypto';

import { createLocalJWKSet, jwtVerify } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startMockProvider, type StartedMockProvider } from '../src/index.ts';

let mock: StartedMockProvider;

beforeAll(async () => {
  mock = await startMockProvider({ clients: { webarchi: 'the secret' } });
});

afterAll(async () => {
  await mock.close();
});

const verifier = () => randomBytes(32).toString('base64url');
const challenge = (value: string) => createHash('sha256').update(value).digest('base64url');

async function authorize(params: Record<string, string>): Promise<URL> {
  const url = new URL(`${mock.url}/authorize`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  const response = await fetch(url, { redirect: 'manual' });
  expect(response.status).toBe(302);
  return new URL(response.headers.get('location') ?? '');
}

async function exchange(form: Record<string, string>) {
  const response = await fetch(`${mock.url}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe('the mock provider', () => {
  it('serves its discovery document with the issuer and the endpoints', async () => {
    const response = await fetch(`${mock.url}/.well-known/openid-configuration`);
    const document = (await response.json()) as Record<string, unknown>;
    expect(document).toMatchObject({
      issuer: mock.url,
      authorization_endpoint: `${mock.url}/authorize`,
      token_endpoint: `${mock.url}/token`,
      jwks_uri: `${mock.url}/jwks`,
      code_challenge_methods_supported: ['S256'],
    });
  });

  it('asserts the subject and the claims asked for, and signs an ID token the keys verify', async () => {
    const codeVerifier = verifier();
    const back = await authorize({
      client_id: 'webarchi',
      redirect_uri: 'https://web.example/api/session/oidc/callback',
      response_type: 'code',
      scope: 'openid profile email',
      state: 'the-state',
      nonce: 'the-nonce',
      code_challenge: challenge(codeVerifier),
      code_challenge_method: 'S256',
      sub: 'sub-1',
      email: 'kim@example.org',
      name: 'Kim',
      email_verified: 'true',
    });
    expect(back.origin + back.pathname).toBe('https://web.example/api/session/oidc/callback');
    expect(back.searchParams.get('state')).toBe('the-state');
    const code = back.searchParams.get('code') ?? '';
    expect(code).not.toBe('');
    const { status, body } = await exchange({
      grant_type: 'authorization_code',
      code,
      redirect_uri: 'https://web.example/api/session/oidc/callback',
      client_id: 'webarchi',
      client_secret: 'the secret',
      code_verifier: codeVerifier,
    });
    expect(status).toBe(200);
    const keys = createLocalJWKSet(await mock.jwks());
    const { payload } = await jwtVerify(String(body.id_token), keys, {
      issuer: mock.url,
      audience: 'webarchi',
    });
    expect(payload).toMatchObject({
      sub: 'sub-1',
      nonce: 'the-nonce',
      email: 'kim@example.org',
      name: 'Kim',
      email_verified: true,
    });
    // A code is spent with its exchange.
    expect(
      (
        await exchange({
          grant_type: 'authorization_code',
          code,
          redirect_uri: 'https://web.example/api/session/oidc/callback',
          client_id: 'webarchi',
          client_secret: 'the secret',
          code_verifier: codeVerifier,
        })
      ).status,
    ).toBe(400);
    expect(mock.issued()).toBe(1);
  });

  it('refuses a wrong verifier, a wrong secret, an unknown client, and a wrong redirect', async () => {
    const codeVerifier = verifier();
    const ask = () =>
      authorize({
        client_id: 'webarchi',
        redirect_uri: 'https://web.example/cb',
        response_type: 'code',
        code_challenge: challenge(codeVerifier),
        code_challenge_method: 'S256',
        sub: 'sub-2',
      });
    const base = {
      grant_type: 'authorization_code',
      redirect_uri: 'https://web.example/cb',
      client_id: 'webarchi',
      client_secret: 'the secret',
      code_verifier: codeVerifier,
    };
    let code = (await ask()).searchParams.get('code') ?? '';
    expect((await exchange({ ...base, code, code_verifier: verifier() })).status).toBe(400);
    code = (await ask()).searchParams.get('code') ?? '';
    expect((await exchange({ ...base, code, client_secret: 'wrong' })).status).toBe(401);
    code = (await ask()).searchParams.get('code') ?? '';
    expect(
      (await exchange({ ...base, code, redirect_uri: 'https://other.example/cb' })).status,
    ).toBe(400);
    const unknown = await fetch(
      `${mock.url}/authorize?client_id=nobody&redirect_uri=https://x&response_type=code&sub=s`,
      { redirect: 'manual' },
    );
    expect(unknown.status).toBe(400);
  });

  it('shows a form when no subject is named, for a browser', async () => {
    const response = await fetch(
      `${mock.url}/authorize?client_id=webarchi&redirect_uri=https://web.example/cb&response_type=code&state=s`,
    );
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('name="sub"');
    expect(html).toContain('value="https://web.example/cb"');
  });

  it('mints a token for another issuer or audience, for a test of the client', async () => {
    const token = await mock.mintIdToken(
      { sub: 's', aud: 'other' },
      { issuer: 'https://evil.example' },
    );
    const keys = createLocalJWKSet(await mock.jwks());
    await expect(jwtVerify(token, keys, { issuer: mock.url })).rejects.toThrow();
  });
});
