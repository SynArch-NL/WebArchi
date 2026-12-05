// The event streams of open models in the smoke stack (ADR-0019), through the web's address, so
// that nginx is part of what is tested: a stream that nginx buffered would hold its events back.
// On a model of their own, which the owner of the suite creates, shares with the reader and the
// editor, and deletes at the end: the refusals; the reader hears the editor's edit within the
// budget while the editor's own stream does not; a changed grant tells `access`, a grant taken
// away ends the stream; and the model's deletion ends the last one with `deleted`.

/** How long another tab may wait for a change: the acceptance of issue #145. */
export const EVENT_BUDGET_MS = 2_000;

/**
 * Opens an event stream: its status, its content type, and its messages in order (`end` when the
 * server ended it). `next(ms)` fails after `ms` without a message; `quiet(ms)` says whether none
 * came. The body of a refused stream is read and dropped.
 */
export async function openEventStream(url, init = {}) {
  const controller = new AbortController();
  // A Headers object, as `anonymous` gives, keeps its marker only when it is merged as headers.
  const headers = new Headers(init.headers);
  headers.set('accept', 'text/event-stream');
  const response = await fetch(url, { ...init, headers, signal: controller.signal });
  const queue = [];
  const waiters = [];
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
  const next = (ms) => {
    if (queue.length > 0) {
      return Promise.resolve(queue.shift());
    }
    return new Promise((resolve, reject) => {
      const take = (item) => {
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
 * Runs the steps. `roles` maps a role to its bearer token, `roleIds` and `roleIris` to its user's
 * ID and IRI; `anonymous` marks a request that goes without the suite's session.
 */
export async function modelEventsSmoke({
  step,
  assert,
  skip,
  anonymous,
  webUrl,
  budgetMs,
  roles,
  roleIds,
  roleIris,
}) {
  const json = { 'content-type': 'application/json', accept: 'application/json' };
  const as = (role, url, init = {}) =>
    fetch(url, {
      ...init,
      headers: {
        accept: 'application/json',
        ...init.headers,
        authorization: `Bearer ${roles[role]}`,
      },
      signal: AbortSignal.timeout(budgetMs),
    });
  const streamAs = (role, modelId) =>
    openEventStream(`${webUrl}/api/models/${modelId}/events`, {
      headers: { authorization: `Bearer ${roles[role]}` },
    });
  /** The first message of a stream, which must be its hello. */
  const hello = async (stream, who) => {
    assert(stream.status === 200, `the stream of ${who} answered HTTP ${stream.status}`);
    const first = await stream.next(budgetMs);
    assert(
      first !== 'end' && first.event === 'hello',
      `${who}'s stream began with ${JSON.stringify(first)}`,
    );
    return first.data;
  };
  const rename = async (role, modelId, name, stream) => {
    const { version } = await (await as(role, `${webUrl}/api/models/${modelId}`)).json();
    const response = await as(role, `${webUrl}/api/models/${modelId}/operations`, {
      method: 'POST',
      headers: { ...json, ...(stream === undefined ? {} : { 'x-webarchi-stream': stream }) },
      body: JSON.stringify({
        operation: { type: 'rename', target: { kind: 'model' }, name, expected: version },
      }),
    });
    assert(response.status === 200, `the rename by ${role} answered HTTP ${response.status}`);
  };

  const model = { id: undefined };
  const open = [];
  await step('the owner creates a model for the event streams and shares it', async () => {
    if (['owner', 'reader', 'editor'].some((role) => roles[role] === undefined)) {
      return skip('no owner, reader, or editor');
    }
    const created = await as('owner', `${webUrl}/api/models`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ name: 'Smoke events model' }),
    });
    assert(created.status === 201, `the create answered HTTP ${created.status}`);
    model.id = (await created.json()).id;
    for (const role of ['reader', 'editor']) {
      const given = await as('owner', `${webUrl}/api/models/${model.id}/access/${roleIds[role]}`, {
        method: 'PUT',
        headers: json,
        body: JSON.stringify({ role }),
      });
      assert(given.status === 200, `the grant of ${role} answered HTTP ${given.status}`);
    }
    return model.id;
  });
  if (model.id === undefined) {
    return;
  }

  try {
    await step(
      'through the web, a model’s stream answers 401 without a session and 403 without a grant',
      async () => {
        const anonymousStream = await openEventStream(
          `${webUrl}/api/models/${model.id}/events`,
          anonymous({}),
        );
        assert(anonymousStream.status === 401, `anonymous: HTTP ${anonymousStream.status}`);
        const nobody = await streamAs('nobody', model.id);
        assert(nobody.status === 403, `a user without a grant: HTTP ${nobody.status}`);
        return '401, 403';
      },
    );

    let reader;
    let editor;
    await step(
      `through the web, the reader hears the editor's edit within ${EVENT_BUDGET_MS} ms, and the editor's own stream does not`,
      async () => {
        reader = await streamAs('reader', model.id);
        editor = await streamAs('editor', model.id);
        open.push(reader, editor);
        assert(
          reader.contentType === 'text/event-stream; charset=utf-8',
          `the stream's content type is ${reader.contentType}`,
        );
        await hello(reader, 'the reader');
        const editorHello = await hello(editor, 'the editor');
        const started = performance.now();
        await rename(
          'editor',
          model.id,
          'Smoke events model, renamed by the editor',
          editorHello.stream,
        );
        const heard = await reader.next(EVENT_BUDGET_MS);
        const latency = Math.round(performance.now() - started);
        assert(
          heard !== 'end' &&
            heard.event === 'change' &&
            heard.data.lastChange.by === roleIris.editor &&
            heard.data.operations.join() === 'rename',
          `the reader heard ${JSON.stringify(heard)}`,
        );
        // The owner's edit, sent without a stream, is the first that the editor's stream tells.
        await rename('owner', model.id, 'Smoke events model, renamed by the owner');
        const told = await editor.next(EVENT_BUDGET_MS);
        assert(
          told !== 'end' && told.event === 'change' && told.data.lastChange.by === roleIris.owner,
          `the editor's stream told ${JSON.stringify(told)}`,
        );
        const second = await reader.next(EVENT_BUDGET_MS);
        assert(second !== 'end' && second.event === 'change', 'the reader missed the second edit');
        return `the reader heard the edit ${latency} ms after it was sent`;
      },
    );

    await step(
      'a changed grant tells access; a grant taken away tells access and ends the stream',
      async () => {
        if (reader === undefined || editor === undefined) {
          return skip('no streams');
        }
        const promoted = await as(
          'owner',
          `${webUrl}/api/models/${model.id}/access/${roleIds.reader}`,
          {
            method: 'PUT',
            headers: json,
            body: JSON.stringify({ role: 'editor' }),
          },
        );
        assert(promoted.status === 200, `the change of the grant answered HTTP ${promoted.status}`);
        const changed = await reader.next(EVENT_BUDGET_MS);
        assert(changed !== 'end' && changed.event === 'access', `then ${JSON.stringify(changed)}`);
        assert(await editor.quiet(500), "the editor's stream told another user's grant");
        const taken = await as(
          'owner',
          `${webUrl}/api/models/${model.id}/access/${roleIds.reader}`,
          {
            method: 'DELETE',
          },
        );
        assert(taken.status === 204, `taking the grant answered HTTP ${taken.status}`);
        const told = await reader.next(EVENT_BUDGET_MS);
        assert(told !== 'end' && told.event === 'access', `then ${JSON.stringify(told)}`);
        const ended = await reader.next(EVENT_BUDGET_MS);
        assert(ended === 'end', `the stream went on with ${JSON.stringify(ended)}`);
        const again = await streamAs('reader', model.id);
        assert(again.status === 403, `the stream opened again with HTTP ${again.status}`);
        return 'access, then access and the end, then 403';
      },
    );

    await step("the model's deletion tells deleted and ends the stream", async () => {
      if (editor === undefined) {
        return skip('no stream');
      }
      const deleted = await as('owner', `${webUrl}/api/models/${model.id}`, { method: 'DELETE' });
      assert(deleted.status === 204, `the delete answered HTTP ${deleted.status}`);
      model.id = undefined;
      const told = await editor.next(EVENT_BUDGET_MS);
      assert(
        told !== 'end' && told.event === 'deleted',
        `the editor's stream told ${JSON.stringify(told)}`,
      );
      const ended = await editor.next(EVENT_BUDGET_MS);
      assert(ended === 'end', `the stream went on with ${JSON.stringify(ended)}`);
      return 'deleted, then the end';
    });
  } finally {
    for (const stream of open) {
      stream.close();
    }
    if (model.id !== undefined) {
      await as('owner', `${webUrl}/api/models/${model.id}`, { method: 'DELETE' }).catch(
        () => undefined,
      );
    }
  }
}
