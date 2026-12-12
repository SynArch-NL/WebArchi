// The event stream of an open model (ADR-0019): the app-api tells the tab of every change that
// another tab made, and the tab reads again what it changed, as after its own edit. This module
// keeps the stream open: it connects again after a lost connection, and after a refusal (a session
// or a grant that ended, a deleted model, too many tabs) a while later. The stream's ID goes with
// every write of the tab to its model (`x-webarchi-stream`), so that the app-api does not tell the
// tab of its own edits.

import { pathSegment, type LastChange, type ModelEventMessage } from '@webarchi/app-api-client';

import { api } from './queries.ts';

type Data<Event extends ModelEventMessage['event']> = Extract<
  ModelEventMessage,
  { event: Event }
>['data'];

export interface ModelEventHandlers {
  /**
   * The stream opened, with the model's last change at that moment; `again` after a lost
   * connection or a refusal, when the tab may have missed changes.
   */
  readonly hello: (data: Data<'hello'>, again: boolean) => void;
  /** Another tab changed the model. */
  readonly change: (data: Data<'change'>) => void;
  /** The user's grant on the model changed; the stream may end after it. */
  readonly access: () => void;
  /** The model is deleted; the stream ends. */
  readonly deleted: () => void;
  /**
   * The app-api refused the stream or could not be reached: the tab reads the model again, which
   * shows a session or a grant that ended as every read does.
   */
  readonly refused: () => void;
}

/** The part of EventSource that the stream uses; a test hands in its own. */
export interface EventSourceLike {
  readonly readyState: number;
  onopen: ((event: Event) => void) | null;
  onerror: ((event: Event) => void) | null;
  addEventListener(type: string, listener: (event: MessageEvent<string>) => void): void;
  close(): void;
}

export interface FollowOptions {
  readonly connect?: (url: string) => EventSourceLike;
  /** The wait before the first try after a refusal; it doubles up to {@link MAX_RETRY_MS}. */
  readonly retryMs?: number;
}

/** EventSource's `CLOSED`: the browser will not connect again by itself. */
const CLOSED = 2;
export const FIRST_RETRY_MS = 5_000;
export const MAX_RETRY_MS = 60_000;

/** The stream of each open model by the model's ID, for the header of the tab's writes. */
const streams = new Map<string, string>();

/** The ID of the tab's stream of a model, while it is open. */
export function streamOf(modelId: string): string | undefined {
  return streams.get(modelId);
}

// Every write of the tab to a model names the tab's stream of that model.
api.interceptors.request.use((request, options) => {
  const modelId = (options.path as { modelId?: unknown } | undefined)?.modelId;
  if (request.method === 'GET' || typeof modelId !== 'string') {
    return request;
  }
  const stream = streams.get(modelId);
  if (stream !== undefined) {
    request.headers.set('x-webarchi-stream', stream);
  }
  return request;
});

/** Whether two last changes are the same change; none and none are. */
export function sameChange(
  one: LastChange | null | undefined,
  other: LastChange | null | undefined,
): boolean {
  if (one === undefined || one === null || other === undefined || other === null) {
    return (one ?? null) === (other ?? null);
  }
  return one.at === other.at && one.by === other.by && one.operation === other.operation;
}

/** The data of a message, or nothing when it is not JSON. */
function parsed(event: MessageEvent<string>): unknown {
  try {
    return JSON.parse(event.data);
  } catch {
    return undefined;
  }
}

/**
 * Follows the changes of a model until the answer is called. A tab follows one model at a time
 * per workbench, and a model once.
 */
export function followModel(
  modelId: string,
  handlers: ModelEventHandlers,
  options: FollowOptions = {},
): () => void {
  const connect: ((url: string) => EventSourceLike) | undefined =
    options.connect ??
    (typeof EventSource === 'function' ? (url: string) => new EventSource(url) : undefined);
  if (connect === undefined) {
    return () => undefined; // no EventSource, as in a test's DOM: the tab reads as before
  }
  const firstRetry = options.retryMs ?? FIRST_RETRY_MS;
  const url = `/api/models/${pathSegment(modelId, 'modelId')}/events`;
  let source: EventSourceLike | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  /** Whether the stream opened or failed before: a hello then may follow missed changes. */
  let before = false;
  let retry = firstRetry;

  const open = () => {
    timer = undefined;
    const current = connect(url);
    source = current;
    current.addEventListener('hello', (event) => {
      const data = parsed(event) as Data<'hello'> | undefined;
      if (data === undefined || stopped) {
        return;
      }
      streams.set(modelId, data.stream);
      retry = firstRetry;
      const again = before;
      before = true;
      handlers.hello(data, again);
    });
    current.addEventListener('change', (event) => {
      const data = parsed(event) as Data<'change'> | undefined;
      if (data !== undefined && !stopped) {
        handlers.change(data);
      }
    });
    current.addEventListener('access', () => {
      if (!stopped) {
        handlers.access();
      }
    });
    current.addEventListener('deleted', () => {
      if (!stopped) {
        stop();
        handlers.deleted();
      }
    });
    current.onerror = () => {
      if (stopped || current !== source) {
        return;
      }
      // The stream ended or broke: its ID no longer names a stream.
      streams.delete(modelId);
      before = true;
      if (current.readyState !== CLOSED) {
        return; // the browser connects again by itself, after the stream's `retry`
      }
      // A refusal, or no app-api: read the model again, and try again later.
      current.close();
      handlers.refused();
      timer = setTimeout(open, retry);
      retry = Math.min(retry * 2, MAX_RETRY_MS);
    };
  };

  function stop(): void {
    stopped = true;
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    source?.close();
    streams.delete(modelId);
  }

  open();
  return stop;
}
