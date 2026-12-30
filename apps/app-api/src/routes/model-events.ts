// The event stream of an open model (ADR-0019): `GET /api/models/:modelId/events`, Server-Sent
// Events that tell a reader of the model of every change that another tab made, so that what it
// shows follows without a reload. An event names what changed, never content: the client reads
// that through the read routes, as after its own edit. The stream reads nothing but the model's
// last change when it opens, writes nothing, and ends when the model is deleted, when the caller
// may no longer read it, when the session ends, and when the app-api stops.

import { randomBytes } from 'node:crypto';

import { Type, type Static } from 'typebox';

import { isModelId, modelIri } from '@webarchi/model-rdf';

import type { Session } from '../access/authentication.ts';
import { sessionOf } from '../access/route-guards.ts';
import type { AppInstance } from '../app-instance.ts';
import { ErrorResponse, errorBody, sendDomainError } from '../errors.ts';
import type { ModelChange, ModelChanges } from '../models/changes.ts';
import { LastChange, ModelParams } from '../models/read-contract.ts';
import { ModelReadError, type ModelReader } from '../models/reader.ts';
import { READ_ERROR_STATUS } from './read-models.ts';

/** A comment line this often keeps the connection alive through proxies with an idle timeout. */
export const HEARTBEAT_MS = 25_000;
/** This often a stream checks that its session holds and that the caller may still read the model. */
export const RECHECK_MS = 60_000;
/** How long a client waits before it connects again after a lost connection (`retry`). */
export const RETRY_MS = 3_000;
/** At most this many open streams per user; one more answers 429. */
export const MAX_STREAMS_PER_USER = 32;

const EmptyData = Type.Object({}, { additionalProperties: false });

/** The messages of the stream: the name of each event with its data, as JSON. */
export const ModelEventMessage = Type.Union(
  [
    Type.Object(
      {
        event: Type.Literal('hello'),
        data: Type.Object({
          stream: Type.String({
            description:
              'The ID of this stream. A write that names it in `x-webarchi-stream` is not told to it ' +
              'again: the tab that made a change reads what it changed itself.',
          }),
          lastChange: Type.Union([LastChange, Type.Null()], {
            description:
              "The model's last change when the stream opened, null when it has none. A client compares " +
              'it with the last change that it knows: one of which it has read what that change and ' +
              'every change before it changed. When that is another one, or none, the client may have ' +
              'missed changes: it reads everything of the model again, and then knows this one. It ' +
              'also knows the last change of a `change` that it followed, and that of its own write ' +
              'when the stream that the write named was still open at the answer and has told no ' +
              '`access` since. One that came with a read of the model alone says nothing of the ' +
              'changes before it, so the client does not know it. The reads with which a client opens ' +
              'a model may hold different changes: each whose `304` says so names the last change that ' +
              'its answer holds in the header `x-webarchi-last-change`, as JSON, `null` when it has ' +
              'none, also when it answers that an object of the model is not there.',
          }),
        }),
      },
      { description: 'The first message.' },
    ),
    Type.Object(
      {
        event: Type.Literal('change'),
        data: Type.Object({
          lastChange: LastChange,
          operations: Type.Array(Type.String(), {
            description:
              "The types of the operation's parts in their order, one for an operation that is no " +
              'compound: what a client reads again (`readsChangedBy` of the editing package).',
          }),
        }),
      },
      { description: 'Another tab changed the model with one operation.' },
    ),
    Type.Object(
      { event: Type.Literal('access'), data: EmptyData },
      {
        description:
          "The caller's grant on the model changed: read the model's `access` again. When the " +
          'caller may no longer read the model, or the app-api stops while it checks that, the ' +
          'stream ends after this message, without the changes that it held back meanwhile.',
      },
    ),
    Type.Object(
      { event: Type.Literal('deleted'), data: EmptyData },
      { description: 'The model is deleted; the stream ends after this message.' },
    ),
  ],
  { description: 'One message of the stream.' },
);
export type ModelEventMessage = Static<typeof ModelEventMessage>;

export interface ModelEventRouteDependencies {
  readonly changes: Pick<ModelChanges, 'subscribe'>;
  readonly reader: Pick<ModelReader, 'lastChange'>;
  /** The base of instance IRIs, for the model's IRI. */
  readonly baseIri: string;
  /**
   * Whether the caller's session still holds and the caller may still read the model; checked every
   * {@link RECHECK_MS} and on a change of the caller's grant.
   */
  readonly allowed: (session: Session, model: string) => Promise<boolean>;
  readonly heartbeatMs?: number;
  readonly recheckMs?: number;
  readonly maxStreamsPerUser?: number;
  readonly newStreamId?: () => string;
}

/** One message in the form of Server-Sent Events. */
function message(event: ModelEventMessage): string {
  return `event: ${event.event}\ndata: ${JSON.stringify(event.data)}\n\n`;
}

export function registerModelEventRoutes(
  app: AppInstance,
  deps: ModelEventRouteDependencies,
): void {
  const heartbeatMs = deps.heartbeatMs ?? HEARTBEAT_MS;
  const recheckMs = deps.recheckMs ?? RECHECK_MS;
  const maxStreams = deps.maxStreamsPerUser ?? MAX_STREAMS_PER_USER;
  const newStreamId = deps.newStreamId ?? (() => randomBytes(16).toString('base64url'));
  /** The open streams, which end when the app-api stops, so that it can. */
  const open = new Set<() => void>();
  /** The open streams per user, by the user's IRI. */
  const perUser = new Map<string, number>();

  app.addHook('preClose', (done) => {
    for (const end of [...open]) {
      end();
    }
    done();
  });

  app.get(
    '/api/models/:modelId/events',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: "Follow the model's changes",
        description:
          'Server-Sent Events (`text/event-stream`): `hello` first, then `change` for every ' +
          'operation that another tab commits, `access` when the caller’s grant changes, and ' +
          '`deleted` when the model is deleted; a comment line every 25 s keeps the connection ' +
          'alive. An event names what changed, never content: the client reads that again ' +
          'through the read routes (ADR-0019). The stream ends when the model is deleted, when ' +
          'the caller may no longer read it, when the session ends, and when the app-api stops; ' +
          'the client connects again and compares the `lastChange` of the new `hello` with the ' +
          'last change that it knows, which need not be the one that it read last (see `hello`). ' +
          'The tab that made a change names its stream in `x-webarchi-stream` on the write and is ' +
          'not told. At most 32 streams per user (429).',
        tags: ['models'],
        params: ModelParams,
        response: {
          200: {
            description: 'The stream, one message after another.',
            content: { 'text/event-stream': { schema: ModelEventMessage } },
          },
          403: ErrorResponse,
          404: ErrorResponse,
          429: ErrorResponse,
          500: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const session = sessionOf(request);
      // The contract's pattern takes `.` and `..`, which are the ID of no model: such a request
      // finds none, as on the read routes, before the model's IRI is built (issue #326).
      if (!isModelId(request.params.modelId)) {
        return reply
          .code(404)
          .send(
            errorBody(
              request,
              404,
              `No model ${request.params.modelId} is stored`,
              'ModelNotFound',
            ),
          );
      }
      const model = modelIri(deps.baseIri, request.params.modelId);
      const user = session.user.iri;
      // The place is taken before the read below, so that streams asked for together count each
      // other, and given back when the stream does not open.
      const taken = perUser.get(user) ?? 0;
      if (taken >= maxStreams) {
        return reply
          .code(429)
          .send(
            errorBody(
              request,
              429,
              `At most ${String(maxStreams)} event streams per user`,
              'TooManyStreams',
            ),
          );
      }
      perUser.set(user, taken + 1);
      const giveBack = () => {
        const count = (perUser.get(user) ?? 1) - 1;
        if (count > 0) {
          perUser.set(user, count);
        } else {
          perUser.delete(user);
        }
      };
      // The stream listens before it reads the last change, so that no change falls between the
      // read and the listening: what comes during the read is kept and told after `hello`. A change
      // that the read already saw is then told once more, which costs the client one read.
      const stream = newStreamId();
      let early: ModelChange[] | undefined = [];
      let deliver = (change: ModelChange): void => {
        early?.push(change);
      };
      const unsubscribe = deps.changes.subscribe(model, (change) => {
        deliver(change);
      });
      // The caller's access is checked once more after the stream listens: a grant taken away
      // between the route's authorization and the listening is told to no one (fail closed).
      const check = (): Promise<boolean> =>
        deps.allowed(session, model).catch((error: unknown) => {
          request.log.warn({ err: error }, 'event stream not checked; refusing it');
          return false;
        });
      /** The changes of the caller's grant heard while the stream opens. */
      const accessHeard = () =>
        (early ?? []).filter((change) => change.kind === 'access' && change.user === user).length;
      const permitted = check();
      let lastChange;
      let stillAllowed: boolean;
      try {
        [lastChange, stillAllowed] = await Promise.all([
          deps.reader.lastChange(request.params.modelId),
          permitted,
        ]);
      } catch (error: unknown) {
        unsubscribe();
        giveBack();
        if (!(error instanceof ModelReadError)) {
          throw error;
        }
        // The read of the model's own triples fails for a missing model, a stored model that
        // cannot be read, or HealthyData that cannot answer.
        return sendDomainError(request, reply, error, READ_ERROR_STATUS);
      }
      // A change of the grant heard while the stream opened may have come after that check: the
      // stream checks again before it tells the caller anything of the model.
      for (let checked = 0; stillAllowed && accessHeard() > checked;) {
        checked = accessHeard();
        stillAllowed = await check();
      }
      if (!stillAllowed) {
        unsubscribe();
        giveBack();
        return reply
          .code(403)
          .send(errorBody(request, 403, 'You may no longer read this model', 'Forbidden'));
      }

      const raw = reply.raw;
      // The headers that hooks put on the reply, such as CORS for another shell, go with the
      // stream: a hijacked reply no longer writes them itself.
      const hooked = Object.fromEntries(
        Object.entries(reply.getHeaders()).filter(
          (entry): entry is [string, string | number | string[]] => entry[1] !== undefined,
        ),
      );
      reply.hijack();
      raw.writeHead(200, {
        ...hooked,
        'content-type': 'text/event-stream; charset=utf-8',
        // Never stored, and never transformed: a proxy that compresses or buffers holds events back.
        'cache-control': 'no-store, no-transform',
        // nginx passes the stream on as it comes instead of buffering it (the web's /api/).
        'x-accel-buffering': 'no',
      });
      raw.write(`retry: ${String(RETRY_MS)}\n\n`);
      raw.write(message({ event: 'hello', data: { stream, lastChange: lastChange ?? null } }));

      let ended = false;
      let checking = false;
      /** A check asked for while one ran, and whether it announces; it runs after that one. */
      let queued: boolean | undefined;
      /**
       * The changes and the deletion heard while a check runs or another is queued after it: told
       * once the last of those checks finds that the caller may still read the model, dropped when
       * one does not, so that a revoked caller hears nothing after (fail closed; issue #383). A
       * check that passes says nothing of what came after a later change of the grant, which its
       * read may not have seen.
       */
      let held: ModelChange[] | undefined;
      // The heartbeat and the recheck below are set before anything calls end().
      function end(): void {
        if (ended) {
          return;
        }
        if (checking) {
          // The app-api stops during a check: what is held is dropped, which `access` says as after a
          // check that answers no (#586). Also when nothing is held, which the caller may not learn.
          send({ event: 'access', data: {} });
        }
        ended = true;
        clearInterval(heartbeat);
        clearInterval(recheck);
        unsubscribe();
        open.delete(end);
        giveBack();
        raw.end();
      }
      function send(event: ModelEventMessage): void {
        if (!ended) {
          raw.write(message(event));
        }
      }
      /** Whether the session holds and the caller may still read the model; fails closed. */
      async function allowed(): Promise<boolean> {
        try {
          return await deps.allowed(session, model);
        } catch (error: unknown) {
          request.log.warn({ err: error }, 'event stream not rechecked; ending it');
          return false;
        }
      }
      /** The check queued behind the one that ran, taken up by the same run; none once ended. */
      function takeQueued(): boolean | undefined {
        const next = ended ? undefined : queued;
        queued = undefined;
        return next;
      }
      /**
       * Checks the stream again; `announce` tells the client to read its `access` again. Checks
       * asked for while one runs follow it in the same run, one at a time, and nothing is told
       * until the last has passed.
       */
      async function checkAgain(announce: boolean): Promise<void> {
        if (ended) {
          return;
        }
        if (checking) {
          queued = (queued ?? false) || announce;
          return;
        }
        checking = true;
        held = [];
        let announcing = announce;
        let still: boolean;
        try {
          for (;;) {
            still = await allowed();
            const next = still ? takeQueued() : undefined;
            if (next === undefined) {
              break;
            }
            // The grant changed again, or the periodic check came, while this check ran: its read
            // may predate that change, so what is held waits for the next check, which announces
            // in this one's place when either asked for it.
            announcing ||= next;
          }
        } finally {
          checking = false;
        }
        if (!still) {
          // What came during this check, or during an earlier one of the same run, is never told.
          held = undefined;
          queued = undefined;
          send({ event: 'access', data: {} });
          end();
          return;
        }
        if (announcing) {
          send({ event: 'access', data: {} });
        }
        const kept = held;
        held = undefined;
        for (const change of kept) {
          heard(change);
        }
      }

      function heard(change: ModelChange): void {
        if (change.kind !== 'access' && held !== undefined) {
          held.push(change);
          return;
        }
        switch (change.kind) {
          case 'change':
            if (change.origin !== stream) {
              send({
                event: 'change',
                data: { lastChange: change.lastChange, operations: [...change.operations] },
              });
            }
            return;
          case 'deleted':
            send({ event: 'deleted', data: {} });
            end();
            return;
          case 'access':
            if (change.user === user) {
              void checkAgain(true);
            }
            return;
        }
      }

      const heartbeat = setInterval(() => {
        if (!ended) {
          raw.write(': keep-alive\n\n');
        }
      }, heartbeatMs);
      const recheck = setInterval(() => {
        void checkAgain(false);
      }, recheckMs);
      heartbeat.unref();
      recheck.unref();
      open.add(end);
      raw.on('close', end);
      raw.on('error', end);
      // From now on a change is told as it comes, after the ones that came during the read.
      const missed = early;
      early = undefined;
      deliver = heard;
      for (const change of missed) {
        heard(change);
      }
      // A client that left while the last change was read closed the connection already.
      if (raw.destroyed) {
        end();
      }
    },
  );
}
