// What an event stream tells while it checks the caller's access again (ADR-0019; issue #323):
// the changes that come during a check are held, told in their order once the check finds that
// the caller may still read the model, and never told when it does not, whether the check answers
// no, fails, was asked for by a change of the grant, or is the periodic one. A check asked for while
// one runs holds them too, and a deletion is held the same way (issue #383). The route alone, with
// a check that the test releases, so that the changes come while it is under way.

import { modelIri } from '@webarchi/model-rdf';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createModelChanges, type ModelChanges } from '../src/models/changes.ts';
import { registerModelEventRoutes } from '../src/routes/model-events.ts';
import { BASE_IRI } from './operations-app.ts';
import { fastifySignedInAs } from './route-alone.ts';

const MODEL = modelIri(BASE_IRI, 'm1');
const OTHER_MODEL = modelIri(BASE_IRI, 'm2');
/** The user who follows the stream. */
const USER = `${BASE_IRI}user/follower`;

interface Message {
  readonly event: string;
  readonly data: Record<string, unknown>;
}

/** The answer of a check that the test gives: yes, no, or a failure of the check itself. */
type Release = (answer: boolean | Error) => void;

/**
 * The period of the periodic check in the tests that cause it. Those tests fake the interval
 * timers alone (HTTP and `setTimeout` stay real), so that the periodic check comes exactly when the
 * test advances them by this period, and never by itself while the test waits.
 */
const PERIOD_MS = 60_000;

/** Fakes the interval timers alone, before the stream sets its own; undone after every test. */
function fakeIntervals(): void {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
}

/** The periodic check of a stream opened after {@link fakeIntervals}, now. */
function periodicCheck(): void {
  vi.advanceTimersByTime(PERIOD_MS);
}

afterEach(() => {
  vi.useRealTimers();
});

/**
 * A stream of `m1` whose first check, at the opening, passes, and whose later checks wait for the
 * test; with the messages after `hello` as they come.
 */
async function openStream(options: { readonly recheckMs?: number } = {}) {
  const changes: ModelChanges = createModelChanges();
  const waiting: Release[] = [];
  let checks = 0;
  let listening = false;
  const app = fastifySignedInAs(USER);
  registerModelEventRoutes(app, {
    changes: {
      subscribe: (model, listener) => {
        const unsubscribe = changes.subscribe(model, listener);
        listening = true;
        return () => {
          listening = false;
          unsubscribe();
        };
      },
    },
    reader: { lastChange: () => Promise.resolve(undefined) },
    baseIri: BASE_IRI,
    newStreamId: () => 'own-stream',
    ...(options.recheckMs === undefined ? {} : { recheckMs: options.recheckMs }),
    allowed: () => {
      checks += 1;
      if (checks === 1) {
        return Promise.resolve(true);
      }
      return new Promise<boolean>((resolve, reject) => {
        waiting.push((answer) => {
          if (typeof answer === 'boolean') {
            resolve(answer);
          } else {
            reject(answer);
          }
        });
      });
    },
  });
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const controller = new AbortController();
  const response = await fetch(`${address}/api/models/m1/events`, { signal: controller.signal });
  expect(response.status).toBe(200);
  const messages: Message[] = [];
  let ended = false;
  const reading = (async () => {
    const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    try {
      for (;;) {
        const read = await reader?.read();
        if (read === undefined || read.done) {
          break;
        }
        buffer += read.value;
        for (let at = buffer.indexOf('\n\n'); at >= 0; at = buffer.indexOf('\n\n')) {
          const block = buffer.slice(0, at);
          buffer = buffer.slice(at + 2);
          const event = /^event: (.*)$/m.exec(block)?.[1];
          const data = /^data: (.*)$/m.exec(block)?.[1];
          if (event !== undefined) {
            messages.push({ event, data: JSON.parse(data ?? '{}') as Record<string, unknown> });
          }
        }
      }
    } catch {
      // Closed by the test.
    }
    ended = true;
  })();
  /** Waits until the condition holds; fails after a second. */
  async function until(what: string, holds: () => boolean): Promise<void> {
    const started = Date.now();
    while (!holds()) {
      if (Date.now() - started > 2000) {
        throw new Error(`${what} did not happen; the messages: ${JSON.stringify(messages)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }
  await until('hello', () => messages.length === 1);
  expect(messages[0]).toMatchObject({ event: 'hello', data: { stream: 'own-stream' } });
  return {
    changes,
    /** The messages after `hello`, by their event and the operation of a change. */
    told: () =>
      messages
        .slice(1)
        .map((message) =>
          message.event === 'change'
            ? `change ${(message.data.lastChange as { operation: string }).operation}`
            : message.event,
        ),
    ended: () => ended,
    checks: () => checks,
    /** Whether the stream still listens to the changes: it stops when it ends, on either side. */
    listening: () => listening,
    until,
    /** Waits for the check that is under way and answers it. */
    async release(answer: boolean | Error): Promise<void> {
      await until('a check', () => waiting.length > 0);
      waiting.shift()?.(answer);
    },
    /** The app-api stops, and ends its streams. */
    async stop(): Promise<void> {
      await app.close();
    },
    /** The client leaves: it closes its connection, and the app-api goes on. */
    leave(): void {
      controller.abort();
    },
    async close(): Promise<void> {
      controller.abort();
      await reading;
      const closing = app.close();
      app.server.closeAllConnections();
      await closing;
    },
  };
}

/** A change of the model by another tab, named by its operation; from `origin` when given. */
function change(operation: string, origin?: string, model = MODEL) {
  return {
    kind: 'change' as const,
    model,
    lastChange: { by: `${BASE_IRI}user/someone-else`, at: '2026-12-04T12:00:00.000Z', operation },
    operations: [operation],
    origin,
  };
}

const grantChanged = { kind: 'access' as const, model: MODEL, user: USER };
/** Long enough for a message that was written to reach the test's reader. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

describe('the changes that come while a stream checks access again (issue #323)', () => {
  it('are told to nobody before the check answers', async () => {
    const stream = await openStream();
    try {
      stream.changes.publish(grantChanged);
      stream.changes.publish(change('first'));
      stream.changes.publish(change('second'));
      await stream.until('the check', () => stream.checks() === 2);
      await settle();
      // The check is under way: neither the changes nor `access` have been told.
      expect(stream.told()).toEqual([]);
      await stream.release(true);
      await stream.until('the changes', () => stream.told().length === 3);
      expect(stream.told()).toEqual(['access', 'change first', 'change second']);
      expect(stream.ended()).toBe(false);
    } finally {
      await stream.close();
    }
  });

  it('are never told when the check finds the grant gone, and the stream ends', async () => {
    const stream = await openStream();
    try {
      stream.changes.publish(grantChanged);
      stream.changes.publish(change('first'));
      stream.changes.publish(change('second'));
      await stream.release(false);
      await stream.until('the end', () => stream.ended());
      expect(stream.told()).toEqual(['access']);
      // Nor is anything that comes after it: the stream stopped listening.
      stream.changes.publish(change('third'));
      await settle();
      expect(stream.told()).toEqual(['access']);
    } finally {
      await stream.close();
    }
  });

  it('are never told when the check itself fails, and the stream ends', async () => {
    const stream = await openStream();
    try {
      stream.changes.publish(grantChanged);
      stream.changes.publish(change('first'));
      await stream.release(new Error('Trilibre cannot answer'));
      await stream.until('the end', () => stream.ended());
      expect(stream.told()).toEqual(['access']);
    } finally {
      await stream.close();
    }
  });

  it('are never told when the periodic check finds the grant gone, which no change announced', async () => {
    fakeIntervals();
    const stream = await openStream({ recheckMs: PERIOD_MS });
    try {
      // No change of the grant is heard: the check of every interval starts by itself.
      periodicCheck();
      expect(stream.checks()).toBe(2);
      stream.changes.publish(change('first'));
      await settle();
      expect(stream.told()).toEqual([]);
      await stream.release(false);
      await stream.until('the end', () => stream.ended());
      expect(stream.told()).toEqual(['access']);
    } finally {
      await stream.close();
    }
  });

  it('are told without `access` once the periodic check passes', async () => {
    fakeIntervals();
    const stream = await openStream({ recheckMs: PERIOD_MS });
    try {
      periodicCheck();
      expect(stream.checks()).toBe(2);
      stream.changes.publish(change('first'));
      await stream.release(true);
      await stream.until('the change', () => stream.told().length === 1);
      expect(stream.told()).toEqual(['change first']);
    } finally {
      await stream.close();
    }
  });

  it("are told without the stream's own change and without those of another model", async () => {
    const stream = await openStream();
    try {
      stream.changes.publish(grantChanged);
      stream.changes.publish(change('own', 'own-stream'));
      stream.changes.publish(change('elsewhere', undefined, OTHER_MODEL));
      stream.changes.publish(change('another tab', 'another-stream'));
      await stream.release(true);
      await stream.until('the change', () => stream.told().length === 2);
      await settle();
      expect(stream.told()).toEqual(['access', 'change another tab']);
    } finally {
      await stream.close();
    }
  });

  it('are never told when they come during a second check, which a change of the grant asked for meanwhile, and that one answers no', async () => {
    const stream = await openStream();
    try {
      stream.changes.publish(grantChanged);
      stream.changes.publish(change('during the first'));
      // The grant changes again while the first check is under way: a second check follows it.
      stream.changes.publish(grantChanged);
      await stream.release(true);
      await stream.until('the second check', () => stream.checks() === 3);
      // The first check passed, but the grant changed after its read began: nothing is told yet,
      // not even `access`, which the second check tells in its place (issue #383).
      await settle();
      expect(stream.told()).toEqual([]);
      stream.changes.publish(change('during the second'));
      await stream.release(false);
      await stream.until('the end', () => stream.ended());
      // Neither change is told, and the stream ends with `access` alone.
      expect(stream.told()).toEqual(['access']);
      await settle();
      expect(stream.told()).toEqual(['access']);
    } finally {
      await stream.close();
    }
  });

  it('are held through a second check that a change of the grant asked for, and told once it passes (issue #383)', async () => {
    const stream = await openStream();
    try {
      stream.changes.publish(grantChanged);
      stream.changes.publish(change('during the first'));
      stream.changes.publish(grantChanged);
      await stream.release(true);
      await stream.until('the second check', () => stream.checks() === 3);
      stream.changes.publish(change('during the second'));
      await settle();
      expect(stream.told()).toEqual([]);
      await stream.release(true);
      await stream.until('the changes', () => stream.told().length === 3);
      // One `access` for both changes of the grant, then the changes in their order.
      expect(stream.told()).toEqual([
        'access',
        'change during the first',
        'change during the second',
      ]);
      expect(stream.ended()).toBe(false);
    } finally {
      await stream.close();
    }
  });
});

describe('what a stream tells after its caller lost the grant while a check was under way (issue #383)', () => {
  it('tells no change that came after a second change of the grant, when the first check passes and the second does not', async () => {
    const stream = await openStream();
    try {
      // A check runs; the grant is taken away meanwhile; another tab then changes the model.
      stream.changes.publish(grantChanged);
      stream.changes.publish(grantChanged);
      stream.changes.publish(change('after the revocation'));
      // The first check read the grant before it was taken away and answers yes.
      await stream.release(true);
      await stream.until('the second check', () => stream.checks() === 3);
      await settle();
      expect(stream.told()).toEqual([]);
      await stream.release(false);
      await stream.until('the end', () => stream.ended());
      expect(stream.told()).toEqual(['access']);
    } finally {
      await stream.close();
    }
  });

  it('holds what came after a change of the grant during a periodic check the same way', async () => {
    fakeIntervals();
    const stream = await openStream({ recheckMs: PERIOD_MS });
    try {
      periodicCheck();
      expect(stream.checks()).toBe(2);
      // The grant changes during the periodic check, and the model after it.
      stream.changes.publish(grantChanged);
      stream.changes.publish(change('after the revocation'));
      await stream.release(true);
      await stream.until('the check of the grant', () => stream.checks() === 3);
      await settle();
      expect(stream.told()).toEqual([]);
      await stream.release(false);
      await stream.until('the end', () => stream.ended());
      expect(stream.told()).toEqual(['access']);
    } finally {
      await stream.close();
    }
  });

  it('tells `access` for a change of the grant during a periodic check once the check of the grant passes, then what it held', async () => {
    fakeIntervals();
    const stream = await openStream({ recheckMs: PERIOD_MS });
    try {
      periodicCheck();
      expect(stream.checks()).toBe(2);
      // The grant changes during the periodic check, which does not announce; the check of the
      // grant queued behind it does, in its place.
      stream.changes.publish(grantChanged);
      stream.changes.publish(change('after the change of the grant'));
      await stream.release(true);
      await stream.until('the check of the grant', () => stream.checks() === 3);
      await settle();
      expect(stream.told()).toEqual([]);
      await stream.release(true);
      await stream.until('the changes', () => stream.told().length === 2);
      expect(stream.told()).toEqual(['access', 'change after the change of the grant']);
    } finally {
      await stream.close();
    }
  });

  it('tells `access` for a change of the grant once a periodic check that came during its check passes, then what it held', async () => {
    fakeIntervals();
    const stream = await openStream({ recheckMs: PERIOD_MS });
    try {
      expect(stream.checks()).toBe(1);
      stream.changes.publish(grantChanged);
      expect(stream.checks()).toBe(2);
      // The periodic check comes during the check of the grant and is queued behind it.
      periodicCheck();
      expect(stream.checks()).toBe(2);
      await stream.release(true);
      await stream.until('the periodic check', () => stream.checks() === 3);
      await settle();
      // The check of the grant passed with the periodic one queued: nothing is told yet, not even
      // its `access`, which the periodic check tells in its place.
      expect(stream.told()).toEqual([]);
      stream.changes.publish(change('during the periodic check'));
      await stream.release(true);
      await stream.until('the change', () => stream.told().length === 2);
      expect(stream.told()).toEqual(['access', 'change during the periodic check']);
    } finally {
      await stream.close();
    }
  });

  it('tells no deletion that came during a check that answers no: the stream ends with `access` alone', async () => {
    const stream = await openStream();
    try {
      stream.changes.publish(grantChanged);
      stream.changes.publish({ kind: 'deleted', model: MODEL });
      await stream.until('the check', () => stream.checks() === 2);
      await settle();
      expect(stream.told()).toEqual([]);
      expect(stream.ended()).toBe(false);
      await stream.release(false);
      await stream.until('the end', () => stream.ended());
      expect(stream.told()).toEqual(['access']);
    } finally {
      await stream.close();
    }
  });

  it('tells a deletion that came during a check once it passes, after what came before it, and ends', async () => {
    const stream = await openStream();
    try {
      stream.changes.publish(grantChanged);
      stream.changes.publish(change('before the deletion'));
      stream.changes.publish({ kind: 'deleted', model: MODEL });
      await stream.until('the check', () => stream.checks() === 2);
      await settle();
      expect(stream.told()).toEqual([]);
      await stream.release(true);
      await stream.until('the end', () => stream.ended());
      expect(stream.told()).toEqual(['access', 'change before the deletion', 'deleted']);
    } finally {
      await stream.close();
    }
  });

  it('tells no deletion that came during a second check of the grant which answers no', async () => {
    const stream = await openStream();
    try {
      stream.changes.publish(grantChanged);
      stream.changes.publish(grantChanged);
      stream.changes.publish({ kind: 'deleted', model: MODEL });
      await stream.release(true);
      await stream.until('the second check', () => stream.checks() === 3);
      await settle();
      expect(stream.told()).toEqual([]);
      await stream.release(false);
      await stream.until('the end', () => stream.ended());
      expect(stream.told()).toEqual(['access']);
    } finally {
      await stream.close();
    }
  });

  it('runs no queued check once the client has left during a check', async () => {
    const stream = await openStream();
    try {
      stream.changes.publish(grantChanged);
      await stream.until('the check', () => stream.checks() === 2);
      // The grant changes again during the check, and the client leaves before it answers.
      stream.changes.publish(grantChanged);
      stream.leave();
      await stream.until('the end of the stream', () => !stream.listening());
      await stream.release(true);
      await settle();
      // The check queued behind it would read the storage for a stream that is gone.
      expect(stream.checks()).toBe(2);
    } finally {
      await stream.close();
    }
  });

  // Whoever lost the grant does not learn from the end whether the model was changed meanwhile.
  it.each([
    { when: 'a check that held a change', checks: true, published: ['first'], told: ['access'] },
    { when: 'a check that held nothing', checks: true, published: [], told: ['access'] },
    { when: 'no check', checks: false, published: ['first'], told: ['change first'] },
  ])(
    'tells by `access` alone that it may drop changes, as the app-api stops (#586): during $when',
    async ({ checks, published, told }) => {
      fakeIntervals();
      const stream = await openStream({ recheckMs: PERIOD_MS });
      try {
        if (checks) {
          periodicCheck();
        }
        expect(stream.checks()).toBe(checks ? 2 : 1);
        for (const operation of published) {
          stream.changes.publish(change(operation));
        }
        await stream.stop();
        await stream.until('the end', () => stream.ended());
        expect(stream.told()).toEqual(told);
      } finally {
        await stream.close();
      }
    },
  );

  it('tells a deletion at once when no check is under way', async () => {
    const stream = await openStream();
    try {
      stream.changes.publish({ kind: 'deleted', model: MODEL });
      await stream.until('the end', () => stream.ended());
      expect(stream.told()).toEqual(['deleted']);
      expect(stream.checks()).toBe(1);
    } finally {
      await stream.close();
    }
  });
});
