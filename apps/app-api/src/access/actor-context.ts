// The actor of the request that runs (ADR-0016): the signed-in user's IRI, which the model's last
// change names and the HealthyData client sends as `x-on-behalf-of` with every call of the request.
// Kept per request through AsyncLocalStorage, as the call log is (healthydata/call-log.ts): an
// `onRequest` hook opens a holder for the request, and the authentication fills it in once it knows
// the user. Outside a request, or before a user is known, the actor is the system actor.

import { AsyncLocalStorage } from 'node:async_hooks';

interface ActorHolder {
  actor: string | undefined;
}

const storage = new AsyncLocalStorage<ActorHolder>();

/** Runs `run` with an actor holder for the request, which {@link setActor} fills in. */
export function withActorHolder<T>(run: () => T): T {
  return storage.run({ actor: undefined }, run);
}

/** Names the actor of the request that runs; outside a request nothing is kept. */
export function setActor(actor: string): void {
  const holder = storage.getStore();
  if (holder !== undefined) {
    holder.actor = actor;
  }
}

/**
 * The actor of the request that runs, or `fallback` outside a request and before the
 * authentication named one (the system actor, for the registry and the first admin at start, the
 * metamodel load, and the health probes).
 */
export function currentActor(fallback: string): string {
  return storage.getStore()?.actor ?? fallback;
}
