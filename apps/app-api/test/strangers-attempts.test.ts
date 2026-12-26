// What a stranger's attempts at an address do to its user (issue #296, ADR-0017), over HealthyData
// in memory: the failures, the code requests, and the wrong entries of a code are counted per pair
// of e-mail address and client, so that a stranger spends only what is the stranger's own.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { hashPassword } from '../src/access/password.ts';
import { codeFor } from './mail-codes.ts';
import { SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const PASSWORD = 'the right password of the test';
const WRONG = 'not the password at all';
/** Two clients, by their addresses (RFC 5737). */
const USER = '192.0.2.10';
const STRANGER = '198.51.100.20';
let clock = 1_800_000_000;
let built: OperationsApp | undefined;
let hash: string;

function appOf(): OperationsApp {
  if (built === undefined) {
    throw new Error('the app was not built');
  }
  return built;
}

const addr = (name: string) => `${name}@example.org`;

async function userOf(name: string) {
  return appOf().access.store.createUser(
    {
      email: addr(name),
      displayName: name,
      level: 'user',
      emailVerified: true,
      passwordHash: hash,
      mustChangePassword: false,
    },
    SYSTEM_ACTOR,
  );
}

const post = (client: string, url: string, payload: object, headers: Record<string, string> = {}) =>
  appOf().app.inject({ method: 'POST', url, payload, headers, remoteAddress: client });

const login = (client: string, email: string, password: string) =>
  post(client, '/api/session', { email, password, bearer: true });
const requestCode = (client: string, email: string) => post(client, '/api/session/code', { email });
const enterCode = (client: string, email: string, code: string) =>
  post(client, '/api/session/code/verify', { email, code, bearer: true });

const mailsTo = (email: string) => appOf().access.mailer.sent.filter((mail) => mail.to === email);

/** A code of the same form that is not the one given. */
const otherThan = (code: string) =>
  String((Number(code) + 1) % 10 ** code.length).padStart(code.length, '0');

beforeAll(async () => {
  built = await operationsApp([], {
    access: { nowSeconds: () => clock },
    now: () => new Date(clock * 1000),
  });
  await appOf().access.store.ensureRegistry(SYSTEM_ACTOR);
  hash = await hashPassword(PASSWORD);
});

afterAll(async () => {
  await built?.app.close();
});

// Every test starts after the longest window of the one before.
beforeEach(() => {
  clock += 25 * 60 * 60;
});

describe("a stranger's attempts at an address (#296)", () => {
  it("refuse the stranger, and leave the user's sign-in alone", async () => {
    await userOf('besieged');
    for (let attempt = 0; attempt < 5; attempt++) {
      expect((await login(STRANGER, addr('besieged'), WRONG)).statusCode).toBe(401);
    }
    expect((await login(STRANGER, addr('besieged'), PASSWORD)).statusCode).toBe(429);
    expect((await login(USER, addr('besieged'), PASSWORD)).statusCode).toBe(200);
  });

  it("refuse the stranger's code requests for the day, and leave the user's request alone", async () => {
    await userOf('flooded');
    let granted = 0;
    for (let request = 0; request < 12; request++) {
      if (request % 3 === 0) {
        clock += 16 * 60;
      }
      granted += (await requestCode(STRANGER, addr('flooded'))).statusCode === 202 ? 1 : 0;
    }
    expect(granted).toBe(10);
    expect((await requestCode(STRANGER, addr('flooded'))).statusCode).toBe(429);
    const mailed = mailsTo(addr('flooded')).length;
    expect((await requestCode(USER, addr('flooded'))).statusCode).toBe(202);
    await expect.poll(() => mailsTo(addr('flooded')).length).toBe(mailed + 1);
    const code = await codeFor(appOf().access.mailer, addr('flooded'));
    expect((await enterCode(USER, addr('flooded'), code)).statusCode).toBe(200);
  });

  it("do not void the user's code by wrong entries", async () => {
    await userOf('entered');
    expect((await requestCode(USER, addr('entered'))).statusCode).toBe(202);
    const code = await codeFor(appOf().access.mailer, addr('entered'));
    for (let attempt = 0; attempt < 5; attempt++) {
      expect((await enterCode(STRANGER, addr('entered'), otherThan(code))).statusCode).toBe(401);
    }
    // The stranger has no try left, the right code included.
    clock += 61;
    expect((await enterCode(STRANGER, addr('entered'), code)).statusCode).toBe(401);
    expect((await enterCode(USER, addr('entered'), code)).statusCode).toBe(200);
  });

  it("leave the signed-in user's password change alone", async () => {
    await userOf('changing');
    const signedIn = await login(USER, addr('changing'), PASSWORD);
    const { token } = signedIn.json<{ token: string }>();
    for (let attempt = 0; attempt < 5; attempt++) {
      expect((await login(STRANGER, addr('changing'), WRONG)).statusCode).toBe(401);
    }
    const changed = await post(
      USER,
      '/api/session/password',
      { currentPassword: PASSWORD, newPassword: 'the next password of the test' },
      { authorization: `Bearer ${token}` },
    );
    expect(changed.statusCode).toBe(200);
  });
});

describe('the wrong codes of one client (#296)', () => {
  it('are a hundred a day at every address together, after which its codes wait and its passwords do not', async () => {
    await userOf('later');
    let refused = 0;
    let request = 0;
    for (; request < 100; request++) {
      if (request % 50 === 0) {
        clock += 16 * 60;
      }
      // Five at an address: within the limits of the pair, and of the client in fifteen minutes.
      const answer = await enterCode(
        STRANGER,
        addr(`nobody-${String(Math.floor(request / 5))}`),
        '00000000',
      );
      refused += answer.statusCode === 401 ? 1 : 0;
    }
    expect(refused).toBe(100);
    clock += 16 * 60;
    const beyond = await enterCode(STRANGER, addr('later'), '00000000');
    expect(beyond.statusCode).toBe(429);
    expect(beyond.json()).toMatchObject({ code: 'TooManyAttempts' });
    // Until the first of them is a day old, not until the end of a minute.
    expect(Number(beyond.headers['retry-after'])).toBe(24 * 60 * 60 - 32 * 60);
    expect((await login(STRANGER, addr('later'), PASSWORD)).statusCode).toBe(200);
    expect((await enterCode(USER, addr('later'), '00000000')).statusCode).toBe(401);
  });
});

describe('a code of another length than eight digits (#296)', () => {
  it('is answered as one that is no longer valid when it has six, as the codes mailed before had', async () => {
    await userOf('earlier');
    expect((await requestCode(USER, addr('earlier'))).statusCode).toBe(202);
    const code = await codeFor(appOf().access.mailer, addr('earlier'));
    const before = await enterCode(USER, addr('earlier'), code.slice(0, 6));
    expect(before.statusCode).toBe(401);
    expect(before.json()).toMatchObject({
      code: 'InvalidCode',
      message: 'The code is wrong or no longer valid',
    });
    for (const none of [code.slice(0, 5), `${code}0`, `${code.slice(0, 4)} ${code.slice(4)}`]) {
      const answer = await enterCode(USER, addr('earlier'), none);
      expect(answer.json(), none).toMatchObject({ statusCode: 400, code: 'InvalidRequest' });
    }
    expect((await enterCode(USER, addr('earlier'), code)).statusCode).toBe(200);
  });
});

describe('the client of an attempt (#296)', () => {
  const PROXY = '10.231.17.10';
  /** Whether the address is refused to the user after a stranger's five failures. */
  async function refusedAfterStranger(
    trustProxy: readonly string[],
    [stranger, user]: readonly [string, string],
  ): Promise<boolean> {
    const { app } = await operationsApp([], { access: { nowSeconds: () => clock }, trustProxy });
    try {
      const attempt = async (client: string) =>
        (
          await app.inject({
            method: 'POST',
            url: '/api/session/code/verify',
            payload: { email: addr('kim'), code: '00000000' },
            remoteAddress: PROXY,
            headers: { 'x-forwarded-for': client },
          })
        ).statusCode;
      for (let count = 0; count < 5; count++) {
        expect(await attempt(stranger)).toBe(401);
      }
      expect(await attempt(stranger)).toBe(429);
      return (await attempt(user)) === 429;
    } finally {
      await app.close();
    }
  }

  it('is the one that the trusted proxy names', async () => {
    expect(await refusedAfterStranger([PROXY], [STRANGER, USER])).toBe(false);
  });

  it('is the proxy, one for everybody, while the proxy is not trusted', async () => {
    expect(await refusedAfterStranger([], [STRANGER, USER])).toBe(true);
  });

  describe('is the same for every address of an IPv6 network of 48 bits', () => {
    // Two addresses of the networks that one connection may have, and one of another connection.
    const [one, another, elsewhere] = ['2001:db8:1:2::1', '2001:db8:1:3::1', '2001:db8:2:2::1'];

    it('at the entry of a code, behind the trusted proxy too', async () => {
      expect(await refusedAfterStranger([PROXY], [one, another])).toBe(true);
      expect(await refusedAfterStranger([PROXY], [one, elsewhere])).toBe(false);
    });

    it('at the five tries of a client at one code', async () => {
      const email = addr('network-tries');
      await userOf('network-tries');
      expect((await requestCode(elsewhere, email)).statusCode).toBe(202);
      const code = await codeFor(appOf().access.mailer, email);
      // Each wrong entry from an address of its own in the network.
      for (let entry = 0; entry < 5; entry++) {
        const client = `2001:db8:1:${String(entry)}::1`;
        expect((await enterCode(client, email, otherThan(code))).statusCode).toBe(401);
      }
      // Once the pair is no longer refused, the network has no try left, the right code included.
      clock += 61;
      expect((await enterCode('2001:db8:1:9::1', email, code)).statusCode).toBe(401);
      expect((await enterCode(elsewhere, email, code)).statusCode).toBe(200);
    });

    it('at the sign-in with a password', async () => {
      await userOf('network');
      for (let attempt = 0; attempt < 5; attempt++) {
        expect((await login(one, addr('network'), WRONG)).statusCode).toBe(401);
      }
      expect((await login(another, addr('network'), PASSWORD)).statusCode).toBe(429);
      expect((await login(elsewhere, addr('network'), PASSWORD)).statusCode).toBe(200);
    });

    it('at a request for a code', async () => {
      for (let request = 0; request < 3; request++) {
        expect((await requestCode(one, addr('nobody-network'))).statusCode).toBe(202);
      }
      expect((await requestCode(another, addr('nobody-network'))).statusCode).toBe(429);
      expect((await requestCode(elsewhere, addr('nobody-network'))).statusCode).toBe(202);
    });

    it('at the change of a password', async () => {
      await userOf('network-changing');
      const signedIn = await login(elsewhere, addr('network-changing'), PASSWORD);
      const { token } = signedIn.json<{ token: string }>();
      const change = (client: string) =>
        post(
          client,
          '/api/session/password',
          { currentPassword: PASSWORD, newPassword: 'the next password of the test' },
          { authorization: `Bearer ${token}` },
        );
      for (let attempt = 0; attempt < 5; attempt++) {
        expect((await login(one, addr('network-changing'), WRONG)).statusCode).toBe(401);
      }
      expect((await change(another)).statusCode).toBe(429);
      expect((await change(elsewhere)).statusCode).toBe(200);
    });
  });
});
