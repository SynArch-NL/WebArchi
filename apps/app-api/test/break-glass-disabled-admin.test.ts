// The break-glass of an installation with the local login off (iteration 20b, decision 10.2;
// issue #323): the first admin's address signs in locally only while an enabled admin holds it.
// The admin who holds it and is disabled gets the answer of every other address, `403
// LocalLoginOff`, for the password and for the code, and no mail; enabled again, the same
// requests sign in. Over HealthyData in memory.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bootstrapAccess } from '../src/access/bootstrap.ts';
import { codeFor } from './mail-codes.ts';
import { SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const PASSWORD = 'a password of twelve or more';
const ADMIN_EMAIL = 'admin@example.org';
const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

type App = OperationsApp & { access: NonNullable<OperationsApp['access']> };

let built: OperationsApp | undefined;
let dir: string;
let adminId: string;

function appOf(): App {
  if (built?.access === undefined) {
    throw new Error('the app was not built');
  }
  return built as App;
}

const post = (url: string, payload: Record<string, unknown>) =>
  appOf().app.inject({ method: 'POST', url, payload });

async function setEnabled(enabled: boolean): Promise<void> {
  const { access } = appOf();
  await access.store.updateUser(adminId, { enabled }, SYSTEM_ACTOR);
  access.authentication.forget(adminId);
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-break-glass-'));
  writeFileSync(join(dir, 'admin-password'), `${PASSWORD}\n`);
  built = await operationsApp([], {
    access: { localLogin: false, provider: { name: 'Mock' }, breakGlassEmail: ADMIN_EMAIL },
  });
  const { access } = appOf();
  await bootstrapAccess({
    store: access.store,
    grants: access.grants,
    systemActor: SYSTEM_ACTOR,
    passwordFile: join(dir, 'admin-password'),
    email: ADMIN_EMAIL,
    reset: false,
    mustChangePassword: false,
    log: silentLog,
  });
  adminId = (await access.store.userByEmail(ADMIN_EMAIL))?.id ?? '';
  // A second admin, so that the first one can be disabled at all.
  await access.store.createUser(
    {
      email: 'second@example.org',
      displayName: 'Second',
      level: 'admin',
      mustChangePassword: false,
    },
    SYSTEM_ACTOR,
  );
}, 60_000);

afterAll(async () => {
  await built?.app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('the break-glass of a disabled admin (issue #323)', { timeout: 30_000 }, () => {
  it('is off: the password and the code answer 403 LocalLoginOff, and no code is mailed', async () => {
    await setEnabled(false);
    const { access } = appOf();
    const password = await post('/api/session', { email: ADMIN_EMAIL, password: PASSWORD });
    expect(password.statusCode).toBe(403);
    expect(password.json()).toMatchObject({ code: 'LocalLoginOff' });
    expect(password.headers['set-cookie']).toBeUndefined();
    const mailed = access.mailer.sent.length;
    expect((await post('/api/session/code', { email: ADMIN_EMAIL })).statusCode).toBe(202);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(access.mailer.sent.length).toBe(mailed);
    const verify = await post('/api/session/code/verify', { email: ADMIN_EMAIL, code: '123456' });
    expect(verify.statusCode).toBe(403);
    expect(verify.json()).toMatchObject({ code: 'LocalLoginOff' });
  });

  it('is on again once the admin is enabled: the control', async () => {
    await setEnabled(true);
    const password = await post('/api/session', { email: ADMIN_EMAIL, password: PASSWORD });
    expect(password.statusCode).toBe(200);
    expect((await post('/api/session/code', { email: ADMIN_EMAIL })).statusCode).toBe(202);
    const code = await codeFor(appOf().access.mailer, ADMIN_EMAIL);
    const verify = await post('/api/session/code/verify', { email: ADMIN_EMAIL, code });
    expect(verify.statusCode).toBe(200);
  });
});
