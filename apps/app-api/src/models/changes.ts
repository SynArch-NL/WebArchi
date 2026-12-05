// The changes of stored models as they happen (ADR-0019): every committed write of a model's
// content, its deletion, and every change of a grant on it, announced in the app-api's memory to
// whoever listens, which is the event stream of each open model (routes/model-events.ts). The
// app-api is the only writer of models (AGENTS.md), and one app-api process serves a stack, so its
// own writes are every change there is to announce, and its memory is where they meet.
//
// A write names the stream of the tab that made it (`x-webarchi-stream`, kept per request through
// AsyncLocalStorage, as the actor is): that stream does not hear of the write again, as the tab
// reads what its own edit changed itself (performance plan, phase C).

import { AsyncLocalStorage } from 'node:async_hooks';

import type { LastChange } from './read-contract.ts';

/** The header with which a client names its event stream on a write. */
export const STREAM_HEADER = 'x-webarchi-stream';

/** A stream's ID: 22 characters of base64url, 128 random bits. */
export const STREAM_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;

/** A change of a stored model, by the model's IRI. */
export type ModelChange =
  | {
      /** One committed operation changed the model's content. */
      readonly kind: 'change';
      readonly model: string;
      /** The model's last change, as the model's read and the operation's answer give it. */
      readonly lastChange: LastChange;
      /** The types of the operation's parts, in their order; one for an operation that is no compound. */
      readonly operations: readonly string[];
      /** The stream of the tab that made the change, when it named one. */
      readonly origin: string | undefined;
    }
  | {
      /**
       * The model is deleted, with everything it holds; every stream of it ends. A stream hears so
       * unless a check of its caller's access was under way and answers no: then it ends with
       * `access` alone (ADR-0019, "What a stream tells during a check").
       */
      readonly kind: 'deleted';
      readonly model: string;
    }
  | {
      /** A grant on the model was given, changed, or taken away. */
      readonly kind: 'access';
      readonly model: string;
      /** The user whose grant it is. */
      readonly user: string;
    };

export type ChangeListener = (change: ModelChange) => void;

export interface ModelChanges {
  /** Announces a committed change to the listeners of its model. */
  publish(change: ModelChange): void;
  /** Listens to the changes of a model, by its IRI; the answer stops listening. */
  subscribe(model: string, listener: ChangeListener): () => void;
}

/** The changes in the memory of this process. */
export function createModelChanges(
  options: { readonly onListenerError?: (error: unknown) => void } = {},
): ModelChanges {
  const listeners = new Map<string, Set<ChangeListener>>();
  return {
    publish(change) {
      // A copy: a listener may stop listening while it hears the change, as a deleted model's does.
      for (const listener of [...(listeners.get(change.model) ?? [])]) {
        try {
          listener(change);
        } catch (error: unknown) {
          // A listener's failure is its own; the write is committed and the others still hear it.
          options.onListenerError?.(error);
        }
      }
    },
    subscribe(model, listener) {
      let set = listeners.get(model);
      if (set === undefined) {
        set = new Set();
        listeners.set(model, set);
      }
      set.add(listener);
      return () => {
        const current = listeners.get(model);
        if (current === undefined) {
          return;
        }
        current.delete(listener);
        if (current.size === 0) {
          listeners.delete(model);
        }
      };
    },
  };
}

/** The types of an operation's parts: a compound's operations, or the operation itself. */
export function operationTypes(operation: {
  readonly type: string;
  readonly operations?: readonly { readonly type: string }[];
}): string[] {
  return operation.type === 'compound' && operation.operations !== undefined
    ? operation.operations.map((part) => part.type)
    : [operation.type];
}

const origins = new AsyncLocalStorage<string | undefined>();

/**
 * Runs `run` with the stream that the request names in `x-webarchi-stream`; a value that is no
 * stream ID names none.
 */
export function withChangeOrigin<T>(header: string | string[] | undefined, run: () => T): T {
  const value = typeof header === 'string' && STREAM_ID_PATTERN.test(header) ? header : undefined;
  return origins.run(value, run);
}

/** The stream that the request that runs named, if any. */
export function changeOrigin(): string | undefined {
  return origins.getStore();
}
