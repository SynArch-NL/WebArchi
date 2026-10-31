/**
 * The actor of a change (ADR-0016): the signed-in user of the request that runs, whose IRI the
 * authentication sets (access/actor-context.ts), or the system actor outside a request and before a
 * user is known: the registry and the first admin at start, the metamodel load, the health probes,
 * and the installer's demo model. The provenance of every change names it, and the app-api sends
 * it to HealthyData as `x-on-behalf-of`, so that HealthyData's audit line and WebArchi's
 * provenance name the same actor.
 */

import { systemActorIri } from '@webarchi/core';

import { currentActor } from '../access/actor-context.ts';

/** The system actor of an installation: `<base>actor/system`. */
export function systemActor(baseIri: string): string {
  return systemActorIri(baseIri);
}

/** The actor of the request that runs, or the system actor. */
export function requestActor(baseIri: string): string {
  return currentActor(systemActor(baseIri));
}
