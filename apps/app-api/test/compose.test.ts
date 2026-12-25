// The composition of the app-api as the server starts it (#316): from a configuration, over
// HealthyData in memory, with none of the stand-ins that the other tests give for the session keys
// and the mail. What ran only in a stack before: the keys of the key file and the refusal of one
// marked not secret, the choice of the mail's transport, and the start of the access data with its
// retry, its stop, and the settings of the first admin. The limits on the sign-in are the
// composition's in every test of them (session-limits.test.ts, oidc-routes.test.ts).

import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { memoryCertificate, memoryHealthyData } from '@webarchi/healthydata-client/testing';
import { profileTriples } from '@webarchi/semantic-install';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BOOTSTRAP_RETRY_MS } from '../src/access/bootstrap.ts';
import { clientSecretFrom } from '../src/access/oidc-client.ts';
import { loadSessionKeys } from '../src/access/session-key-file.ts';
import { issueToken, parseSessionKeys } from '../src/access/session-token.ts';
import { composeApp, type Composition } from '../src/compose.ts';
import { loadConfig, type Environment } from '../src/config.ts';
import { NO_MAILER } from '../src/mail/mailer.ts';
import { createMailer } from '../src/mail/transport.ts';
import { quadTriple } from './memory-client.ts';
import { APP_API_CLIENT } from './operations-app.ts';

const ADMIN_EMAIL = 'admin@example.org';
const PASSWORD = 'a password of twelve or more';
const key = () => randomBytes(32).toString('base64url');

let dir: string;
const file = (name: string, content: string) => {
  const path = join(dir, name);
  writeFileSync(path, content);
  return path;
};
const composed: Composition[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-compose-'));
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const { app } of composed.splice(0)) {
    await app.close();
  }
  rmSync(dir, { recursive: true, force: true });
});

/** A HealthyData that the installation has run on and that holds no user; it fails while `down`. */
function installedStorage() {
  const state = { down: false };
  const healthyData = memoryHealthyData(profileTriples('empty').map(quadTriple), {
    clients: [APP_API_CLIENT],
    instead: () => {
      if (state.down) {
        throw new TypeError('fetch failed');
      }
      return undefined;
    },
  });
  return Object.assign(state, { fetch: healthyData.fetch });
}

/** The composition of an environment, over a storage of its own or, as at a restart, over another's. */
async function compose(env: Environment = {}, storage = installedStorage()) {
  const lines: { readonly level: number; readonly msg?: string }[] = [];
  const composition = await composeApp(
    loadConfig({
      WEBARCHI_SESSION_KEY_FILE: file('session-key', key()),
      WEBARCHI_BOOTSTRAP_ADMIN_EMAIL: ADMIN_EMAIL,
      WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD_FILE: file('admin-password', `${PASSWORD}\n`),
      WEBARCHI_BOOTSTRAP_ADMIN_MUST_CHANGE: 'false',
      ...env,
    }),
    {
      healthyData: {
        fetch: storage.fetch,
        clientCertificate: memoryCertificate(APP_API_CLIENT.id),
      },
      logStream: { write: (line) => lines.push(JSON.parse(line) as (typeof lines)[number]) },
    },
  );
  composed.push(composition);
  const said = () => lines.map((line) => line.msg);
  const signIn = (password = PASSWORD) =>
    composition.app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: ADMIN_EMAIL, password, bearer: true },
    });
  return { ...composition, storage, said, signIn };
}

describe('the session keys at start', () => {
  const NOT_SECRET = `not-secret:${key()}`;

  it('refuses to start with a key marked not secret', async () => {
    await expect(
      compose({ WEBARCHI_SESSION_KEY_FILE: file('documented-key', NOT_SECRET) }),
    ).rejects.toThrow(/holds a key marked not-secret, which only the smoke stack may use/);
  });

  it('refuses it as the earlier key of a rotation too', async () => {
    await expect(
      compose({ WEBARCHI_SESSION_KEY_FILE: file('rotated-keys', `${key()}\n${NOT_SECRET}\n`) }),
    ).rejects.toThrow(/marked not-secret/);
  });

  it('starts with it where the configuration allows one, as the smoke stack does', async () => {
    const { sessionKeys } = await compose({
      WEBARCHI_SESSION_KEY_FILE: file('documented-key', NOT_SECRET),
      WEBARCHI_ALLOW_NOT_SECRET_KEYS: 'true',
    });
    expect(sessionKeys).toEqual(parseSessionKeys(NOT_SECRET));
  });

  it('takes the sessions that the key of the file signed, and no others', async () => {
    const content = key();
    const { app, accessData } = await compose({
      WEBARCHI_SESSION_KEY_FILE: file('own-key', content),
    });
    await accessData.access.ensureRegistry('https://synarch.nl/id/actor/system');
    const { id, credentialVersion } = await accessData.access.createUser(
      { email: 'ann@example.org', displayName: 'Ann', level: 'user', mustChangePassword: false },
      'https://synarch.nl/id/actor/system',
    );
    const asked = async (signedWith: string) => {
      const now = Math.floor(Date.now() / 1000);
      const claims = { userId: id, credentialVersion };
      const { token } = issueToken(parseSessionKeys(signedWith), claims, now);
      const headers = { authorization: `Bearer ${token}` };
      return (await app.inject({ url: '/api/models', headers })).statusCode;
    };
    expect(await asked(content)).toBe(200);
    expect(await asked(key())).toBe(401);
  });

  it('makes a key of its own without a file, another at every start, and says so', () => {
    const warnings: string[] = [];
    const load = () =>
      loadSessionKeys({ sessionKeyFile: undefined, allowNotSecretKeys: false }, (message) =>
        warnings.push(message),
      );
    const [first, second] = [load(), load()];
    expect(first.current).toHaveLength(32);
    expect(first.current.equals(second.current)).toBe(false);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toMatch(/^WEBARCHI_SESSION_KEY_FILE is not set/);
  });
});

describe('the transport of the mail', () => {
  const FROM = 'webarchi@example.org';
  const WEB = 'https://web.example.org';
  const codeOffered = async ({ app }: Pick<Composition, 'app'>) =>
    (await app.inject({ url: '/api/session/methods' })).json<{ code: boolean }>().code;

  it('is none without one in the configuration, and then no code is offered', async () => {
    expect(createMailer(loadConfig({}).mail)).toBe(NO_MAILER);
    expect(await codeOffered(await compose())).toBe(false);
  });

  it('is SMTP with WEBARCHI_SMTP_URL, and then a code is offered', async () => {
    const env = {
      // A port that nothing listens on: the send fails at the connection, which names the transport.
      WEBARCHI_SMTP_URL: 'smtp://127.0.0.1:9',
      WEBARCHI_MAIL_FROM: FROM,
      WEBARCHI_PUBLIC_WEB_URL: WEB,
    };
    expect(await codeOffered(await compose(env))).toBe(true);
    await expect(
      createMailer(loadConfig(env).mail).send({ to: 'ann@example.org', subject: 's', text: 't' }),
    ).rejects.toMatchObject({ name: 'MailTransportError', command: 'CONN' });
  });

  it('is Microsoft Graph with WEBARCHI_MAIL_GRAPH_TENANT_ID', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', (input: string | URL) => {
      asked.push(String(input));
      return Promise.resolve(new Response('{}', { status: 400 }));
    });
    const mailer = createMailer(
      loadConfig({
        WEBARCHI_MAIL_GRAPH_TENANT_ID: 'tenant.example.org',
        WEBARCHI_MAIL_GRAPH_CLIENT_ID: '11111111-2222-4333-8444-555555555555',
        WEBARCHI_MAIL_GRAPH_CLIENT_SECRET_FILE: file('graph-secret', 'secret'),
        WEBARCHI_MAIL_FROM: FROM,
        WEBARCHI_PUBLIC_WEB_URL: WEB,
      }).mail,
    );
    await expect(
      mailer.send({ to: 'ann@example.org', subject: 's', text: 't' }),
    ).rejects.toMatchObject({ name: 'GraphMailError' });
    expect(asked).toEqual([
      'https://login.microsoftonline.com/tenant.example.org/oauth2/v2.0/token',
    ]);
  });
});

describe('the client secret of the provider', () => {
  it('is what its file holds at the time it is read, without the line end', () => {
    const path = file('client-secret', 'the first secret\n');
    expect(clientSecretFrom(path)).toBe('the first secret');
    writeFileSync(path, 'the second secret');
    expect(clientSecretFrom(path)).toBe('the second secret');
    writeFileSync(path, '\n');
    expect(() => clientSecretFrom(path)).toThrow(/client-secret holds no client secret/);
  });
});

describe('the start beside the requests', { timeout: 30_000 }, () => {
  it('creates the first admin, who signs in, and loads the metamodel', async () => {
    const { start, said, signIn, app } = await compose();
    expect((await signIn()).statusCode).toBe(503);
    const onMisconfigured = vi.fn();
    start(onMisconfigured);
    await vi.waitFor(
      () => {
        expect(said()).toEqual(expect.arrayContaining(['access data ready', 'metamodel loaded']));
      },
      { timeout: 10_000 },
    );
    const session = await signIn();
    expect(session.statusCode).toBe(200);
    const headers = { authorization: `Bearer ${session.json<{ token: string }>().token}` };
    expect((await app.inject({ url: '/api/metamodel', headers })).statusCode).toBe(200);
    expect(onMisconfigured).not.toHaveBeenCalled();
  });

  it('tries the access data again after a while when the storage does not answer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { start, said, storage, signIn } = await compose();
    const failures = () => said().filter((msg) => msg === 'access data not ready; retrying');
    const settled = async (holds: () => boolean) => {
      while (!holds()) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    };
    storage.down = true;
    const onMisconfigured = vi.fn();
    start(onMisconfigured);
    await settled(() => failures().length === 1);
    // Not before its time, and once more while the storage stays down.
    await vi.advanceTimersByTimeAsync(BOOTSTRAP_RETRY_MS - 1);
    expect(failures()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await settled(() => failures().length === 2);
    storage.down = false;
    await vi.advanceTimersByTimeAsync(BOOTSTRAP_RETRY_MS);
    await settled(() => said().includes('access data ready'));
    vi.useRealTimers();
    expect((await signIn()).statusCode).toBe(200);
    expect(onMisconfigured).not.toHaveBeenCalled();
  });

  it('tells of a configuration that can never succeed, once, and does not try again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { start, said } = await compose({
      WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD_FILE: join(dir, 'no-such-file'),
    });
    const onMisconfigured = vi.fn();
    start(onMisconfigured);
    while (onMisconfigured.mock.calls.length === 0) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    const MISCONFIGURED = 'the bootstrap of the access data is misconfigured; stopping';
    expect(said().filter((msg) => msg === MISCONFIGURED)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(3 * BOOTSTRAP_RETRY_MS);
    expect(onMisconfigured).toHaveBeenCalledTimes(1);
    expect(said()).not.toContain('access data not ready; retrying');
  });

  it('has the first admin change the password, and sets it from the file again only when asked', async () => {
    const storage = installedStorage();
    /** Starts the app-api on that storage, and waits until its access data are ready. */
    const started = async (env: Environment) => {
      const composition = await compose(env, storage);
      composition.start(vi.fn());
      await vi.waitFor(
        () => {
          expect(composition.said()).toContain('access data ready');
        },
        { timeout: 10_000 },
      );
      return composition;
    };
    const first = await started({ WEBARCHI_BOOTSTRAP_ADMIN_MUST_CHANGE: undefined });
    expect((await first.signIn()).json()).toMatchObject({ user: { mustChangePassword: true } });

    const other = 'another password of twelve or more';
    const env = {
      WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD_FILE: file('other-password', `${other}\n`),
    };
    const restarted = await started(env);
    expect((await restarted.signIn(other)).statusCode).toBe(401);
    expect((await restarted.signIn()).statusCode).toBe(200);

    const reset = await started({ ...env, WEBARCHI_BOOTSTRAP_ADMIN_RESET: '1' });
    expect((await reset.signIn()).statusCode).toBe(401);
    expect((await reset.signIn(other)).statusCode).toBe(200);
  });
});
