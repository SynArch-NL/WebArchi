// The event streams of open models in the smoke stack (ADR-0019), through the web's address, so
// that nginx is part of what is tested: a stream that nginx buffered would hold its events back.
// On a model of their own, which the owner of the suite creates, shares with the reader and the
// editor, and deletes at the end: the refusals; the reader hears the editor's edit within the
// budget while the editor's own stream does not; a changed grant tells `access`, a grant taken
// away ends the stream; and the model's deletion ends the last one with `deleted`.

import { assert } from '../../../scripts/lib/smoke-runner.mjs';
import { JSON_HEADERS } from './clients.mjs';

/** @typedef {import('./clients.mjs').Client} Client */
/** @typedef {import('./context.mjs').SmokeContext} SmokeContext */

/** How long another tab may wait for a change: the acceptance of issue #145. */
const EVENT_BUDGET_MS = 2_000;

/**
 * A message of a stream, or `end` when the server ended it.
 * @typedef {'end' | { event: string, data: any }} Message
 */

/**
 * @typedef {object} EventStream
 * @property {number} status
 * @property {string | null} contentType
 * @property {(ms: number) => Promise<Message>} next the next message, in order; fails after `ms`
 *   without one
 * @property {(ms: number) => Promise<boolean>} quiet whether no message came within `ms`
 * @property {() => void} close
 */

/**
 * Opens an event stream as a caller. The body of a refused stream is read and dropped.
 * @param {Pick<Client, 'fetch'>} client
 * @param {string} url
 * @returns {Promise<EventStream>}
 */
export async function openEventStream(client, url) {
  const controller = new AbortController();
  const response = await client.fetch(url, {
    headers: { accept: 'text/event-stream' },
    signal: controller.signal,
  });
  /** @type {Message[]} */
  const queue = [];
  /** @type {((item: Message) => void)[]} */
  const waiters = [];
  /** @param {Message} item */
  const deliver = (item) => {
    const waiter = waiters.shift();
    if (waiter === undefined) {
      queue.push(item);
    } else {
      waiter(item);
    }
  };
  if (response.status === 200 && response.body !== null) {
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    void (async () => {
      let buffer = '';
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          buffer += value;
          let at = buffer.indexOf('\n\n');
          while (at >= 0) {
            const block = buffer.slice(0, at);
            buffer = buffer.slice(at + 2);
            let event;
            let data = '';
            for (const line of block.split('\n')) {
              if (line.startsWith('event: ')) {
                event = line.slice('event: '.length);
              } else if (line.startsWith('data: ')) {
                data += line.slice('data: '.length);
              }
            }
            if (event !== undefined) {
              deliver({ event, data: JSON.parse(data) });
            }
            at = buffer.indexOf('\n\n');
          }
        }
      } catch {
        // Closed by the suite.
      }
      deliver('end');
    })();
  } else {
    await response.arrayBuffer();
  }
  /** @type {EventStream['next']} */
  const next = (ms) => {
    const first = queue.shift();
    if (first !== undefined) {
      return Promise.resolve(first);
    }
    return new Promise((resolve, reject) => {
      const take = (/** @type {Message} */ item) => {
        clearTimeout(timer);
        resolve(item);
      };
      const timer = setTimeout(() => {
        waiters.splice(waiters.indexOf(take), 1);
        reject(new Error(`no message within ${ms} ms`));
      }, ms);
      waiters.push(take);
    });
  };
  return {
    status: response.status,
    contentType: response.headers.get('content-type'),
    next,
    async quiet(ms) {
      if (queue.length > 0) {
        return false;
      }
      try {
        queue.unshift(await next(ms));
        return false;
      } catch {
        return true;
      }
    },
    close() {
      controller.abort();
    },
  };
}

/**
 * What a step that failed left behind: its streams end, and its model goes. Nothing is left after
 * the last step passed but the streams of this process.
 * @param {Pick<SmokeContext, 'webUrl' | 'clients' | 'shared'>} context
 */
async function endModelEvents({ webUrl, clients: { owner }, shared }) {
  shared.withdraw('readerStream')?.close();
  shared.withdraw('editorStream')?.close();
  const model = shared.withdraw('eventsModel');
  if (model !== undefined) {
    await owner
      .callJson(`${webUrl}/api/models/${model.id}`, { method: 'DELETE' })
      .catch(() => undefined);
  }
}

/**
 * The steps of the event streams.
 * @param {SmokeContext} context
 */
export async function modelEventSteps(context) {
  const { step, webUrl, writeBudgetMs, clients, shared } = context;
  const { anonymous, nobody, reader, editor, owner } = clients;
  /**
   * @param {Client} client
   * @param {string} modelId
   */
  const streamAs = (client, modelId) =>
    openEventStream(client, `${webUrl}/api/models/${modelId}/events`);
  /**
   * The first message of a stream, which must be its hello.
   * @param {EventStream} stream
   * @param {string} who
   */
  const hello = async (stream, who) => {
    assert(stream.status === 200, `the stream of ${who} answered HTTP ${stream.status}`);
    const first = await stream.next(writeBudgetMs);
    assert(
      first !== 'end' && first.event === 'hello',
      `${who}'s stream began with ${JSON.stringify(first)}`,
    );
    return first.data;
  };
  /**
   * @param {'editor' | 'owner'} role
   * @param {string} modelId
   * @param {string} name
   * @param {string} [stream]
   */
  const rename = async (role, modelId, name, stream) => {
    const url = `${webUrl}/api/models/${modelId}`;
    const { version } = (await clients[role].callJson(url)).json;
    const { response } = await clients[role].callJson(`${url}/operations`, {
      method: 'POST',
      headers: {
        ...JSON_HEADERS,
        ...(stream === undefined ? {} : { 'x-webarchi-stream': stream }),
      },
      body: JSON.stringify({
        operation: { type: 'rename', target: { kind: 'model' }, name, expected: version },
      }),
    });
    assert(response.status === 200, `the rename by ${role} answered HTTP ${response.status}`);
  };

  await step('the owner creates a model for the event streams and shares it', async () => {
    const grants = /** @type {const} */ ([
      ['reader', reader.id],
      ['editor', editor.id],
    ]);
    const { response: created, json: model } = await owner.callJson(`${webUrl}/api/models`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ name: 'Smoke events model' }),
    });
    assert(created.status === 201, `the create answered HTTP ${created.status}`);
    shared.give('eventsModel', { id: model.id });
    for (const [role, userId] of grants) {
      const { response: given } = await owner.callJson(
        `${webUrl}/api/models/${model.id}/access/${userId}`,
        { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ role }) },
      );
      assert(given.status === 200, `the grant of ${role} answered HTTP ${given.status}`);
    }
    return model.id;
  });

  await step(
    'through the web, a model’s stream answers 401 without a session and 403 without a grant',
    async () => {
      const model = shared.need('eventsModel');
      const anonymousStream = await streamAs(anonymous, model.id);
      assert(anonymousStream.status === 401, `anonymous: HTTP ${anonymousStream.status}`);
      const refused = await streamAs(nobody, model.id);
      assert(refused.status === 403, `a user without a grant: HTTP ${refused.status}`);
      return '401, 403';
    },
  );

  await step(
    `through the web, the reader hears the editor's edit within ${EVENT_BUDGET_MS} ms, and the editor's own stream does not`,
    async () => {
      const model = shared.need('eventsModel');
      const readerStream = await streamAs(reader, model.id);
      shared.give('readerStream', readerStream);
      const editorStream = await streamAs(editor, model.id);
      shared.give('editorStream', editorStream);
      assert(
        readerStream.contentType === 'text/event-stream; charset=utf-8',
        `the stream's content type is ${readerStream.contentType}`,
      );
      await hello(readerStream, 'the reader');
      const editorHello = await hello(editorStream, 'the editor');
      const started = performance.now();
      await rename(
        'editor',
        model.id,
        'Smoke events model, renamed by the editor',
        editorHello.stream,
      );
      const heard = await readerStream.next(EVENT_BUDGET_MS);
      const latency = Math.round(performance.now() - started);
      assert(
        heard !== 'end' &&
          heard.event === 'change' &&
          heard.data.lastChange.by === editor.iri &&
          heard.data.operations.join() === 'rename',
        `the reader heard ${JSON.stringify(heard)}`,
      );
      // The owner's edit, sent without a stream, is the first that the editor's stream tells.
      await rename('owner', model.id, 'Smoke events model, renamed by the owner');
      const told = await editorStream.next(EVENT_BUDGET_MS);
      assert(
        told !== 'end' && told.event === 'change' && told.data.lastChange.by === owner.iri,
        `the editor's stream told ${JSON.stringify(told)}`,
      );
      const second = await readerStream.next(EVENT_BUDGET_MS);
      assert(second !== 'end' && second.event === 'change', 'the reader missed the second edit');
      // What a read holds passes nginx too (#656).
      const { response } = await reader.getJson(`${webUrl}/api/models/${model.id}/tree`);
      const holds = response.headers.get('x-webarchi-last-change');
      assert(
        holds === JSON.stringify(second.data.lastChange),
        `the tree read after the second edit holds ${holds}`,
      );
      return `the reader heard the edit ${latency} ms after it was sent`;
    },
  );

  await step(
    'a changed grant tells access; a grant taken away tells access and ends the stream',
    async () => {
      const model = shared.need('eventsModel');
      const readerStream = shared.need('readerStream');
      const editorStream = shared.need('editorStream');
      const { response: promoted } = await owner.callJson(
        `${webUrl}/api/models/${model.id}/access/${reader.id}`,
        { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ role: 'editor' }) },
      );
      assert(promoted.status === 200, `the change of the grant answered HTTP ${promoted.status}`);
      const changed = await readerStream.next(EVENT_BUDGET_MS);
      assert(changed !== 'end' && changed.event === 'access', `then ${JSON.stringify(changed)}`);
      assert(await editorStream.quiet(500), "the editor's stream told another user's grant");
      const { response: taken } = await owner.callJson(
        `${webUrl}/api/models/${model.id}/access/${reader.id}`,
        { method: 'DELETE' },
      );
      assert(taken.status === 204, `taking the grant answered HTTP ${taken.status}`);
      const told = await readerStream.next(EVENT_BUDGET_MS);
      assert(told !== 'end' && told.event === 'access', `then ${JSON.stringify(told)}`);
      const ended = await readerStream.next(EVENT_BUDGET_MS);
      assert(ended === 'end', `the stream went on with ${JSON.stringify(ended)}`);
      const again = await streamAs(reader, model.id);
      assert(again.status === 403, `the stream opened again with HTTP ${again.status}`);
      return 'access, then access and the end, then 403';
    },
  );

  await step("the model's deletion tells deleted and ends the stream", async () => {
    const editorStream = shared.need('editorStream');
    const model = shared.need('eventsModel');
    const { response: deleted } = await owner.callJson(`${webUrl}/api/models/${model.id}`, {
      method: 'DELETE',
    });
    assert(deleted.status === 204, `the delete answered HTTP ${deleted.status}`);
    shared.withdraw('eventsModel');
    const told = await editorStream.next(EVENT_BUDGET_MS);
    assert(
      told !== 'end' && told.event === 'deleted',
      `the editor's stream told ${JSON.stringify(told)}`,
    );
    const ended = await editorStream.next(EVENT_BUDGET_MS);
    assert(ended === 'end', `the stream went on with ${JSON.stringify(ended)}`);
    return 'deleted, then the end';
  });

  await endModelEvents(context);
}
