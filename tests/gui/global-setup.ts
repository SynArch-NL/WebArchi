// Before the GUI tests: the web of the smoke stack answers, the admin's session is stored as the
// storage state (auth.ts), and the demo model is stored.

import '../../scripts/lib/require-stack-lock.mjs';

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';

import { ADMIN_STORAGE_STATE, CLASSIC_SHELL, SMOKE_ADMIN, WEB_ORIGIN } from './auth.ts';

/**
 * How long an answer of the web is waited for: as long as an assertion of the suite waits. It only
 * bounds a web that does not answer; the setup runs just after the stack started, when the machine
 * is at its busiest.
 */
const ANSWER_MS = 20_000;

/**
 * Trusts the stack's root for this process's fetches, as the smoke suite does (ADR-0016): the web
 * serves TLS from the stack's own CA, whose root `pnpm stack:test:up` exports to
 * .cache/pki/smoke/root_ca.crt (or WEBARCHI_SMOKE_CA_FILE).
 */
function trustStackRoot(web: string): void {
  if (new URL(web).protocol !== 'https:') {
    return;
  }
  const caFile =
    process.env.WEBARCHI_SMOKE_CA_FILE ??
    fileURLToPath(new URL('../../.cache/pki/smoke/root_ca.crt', import.meta.url));
  if (!existsSync(caFile)) {
    throw new Error(
      `${caFile} does not exist; it is the root that ${web} is verified against. Start the smoke stack with "pnpm stack:test:up", which exports it.`,
    );
  }
  tls.setDefaultCACertificates([...tls.getCACertificates('default'), readFileSync(caFile, 'utf8')]);
}

/**
 * Signs in through the web with the cookie form, as the browser will, and writes the cookie as the
 * storage state of every context. The app-api's start may still be creating the first admin
 * (`503 NoUsers`), so the login waits a little for it. Answers the `Cookie` header of the session.
 */
async function signInAsAdmin(web: string): Promise<string> {
  const deadline = Date.now() + 90_000;
  for (;;) {
    const response = await fetch(`${web}/api/session`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        origin: WEB_ORIGIN,
      },
      body: JSON.stringify(SMOKE_ADMIN),
      signal: AbortSignal.timeout(ANSWER_MS),
    }).catch((error: unknown) => {
      throw new Error(
        `The web of the smoke stack does not answer at ${web} (${String(error)}). Start it with "pnpm stack:test:up".`,
      );
    });
    if (response.status === 503 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5_000));
      continue;
    }
    if (!response.ok) {
      throw new Error(
        `The login of ${SMOKE_ADMIN.email} answered HTTP ${String(response.status)}: ${await response.text()}`,
      );
    }
    const setCookie = response.headers.get('set-cookie') ?? '';
    const [pair = '', ...attributes] = setCookie.split(';').map((part) => part.trim());
    const separator = pair.indexOf('=');
    if (separator <= 0) {
      throw new Error(`The login set no session cookie: ${setCookie}`);
    }
    const name = pair.slice(0, separator);
    const value = pair.slice(separator + 1);
    const maxAge = attributes.find((attribute) => attribute.toLowerCase().startsWith('max-age='));
    const expires =
      maxAge === undefined ? -1 : Math.floor(Date.now() / 1000) + Number(maxAge.split('=')[1]);
    const state = {
      cookies: [
        {
          name,
          value,
          domain: new URL(web).hostname,
          path: '/api',
          expires,
          httpOnly: true,
          secure: true,
          sameSite: 'Strict',
        },
      ],
      // The classic shell, which the classic shell's flows expect (auth.ts).
      origins: [CLASSIC_SHELL],
    };
    mkdirSync(dirname(ADMIN_STORAGE_STATE), { recursive: true });
    writeFileSync(ADMIN_STORAGE_STATE, `${JSON.stringify(state, null, 2)}\n`);
    return `${name}=${value}`;
  }
}

export default async function globalSetup(): Promise<void> {
  const web = process.env.WEBARCHI_SMOKE_WEB_URL ?? 'https://localhost:5274';
  trustStackRoot(web);
  const cookie = await signInAsAdmin(web);
  const response = await fetch(`${web}/api/models/demo-archisurance`, {
    headers: { cookie },
    signal: AbortSignal.timeout(ANSWER_MS),
  }).catch((error: unknown) => {
    throw new Error(
      `The web of the smoke stack does not answer at ${web} (${String(error)}). Start it with "pnpm stack:test:up".`,
    );
  });
  if (!response.ok) {
    throw new Error(
      `The smoke stack has no demo model (${String(response.status)}). Its installation profile must be demo.`,
    );
  }
}
