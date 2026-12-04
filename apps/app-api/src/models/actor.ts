/**
 * The actor of a change (ADR-0016): the signed-in user of the request that runs, whose IRI the
 * authentication sets (access/actor-context.ts), or the system actor outside a request and before a
 * user is known: the registry and the first admin at start, the metamodel load, the health probes,
 * and the installer's demo model. The provenance of every change names it, and the app-api sends
 * it to HealthyData as `x-on-behalf-of`, so that HealthyData's audit line and WebArchi's
 * provenance name the same actor. The header takes the URI form of the IRI (ADR-0015), which for
 * an ASCII base IRI, such as the default, is the IRI itself.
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

/**
 * The URI form of an IRI (RFC 3987 §3.1), with every character beyond printable ASCII
 * percent-encoded as UTF-8, as a header of `fetch` is a byte string. An ASCII IRI, such as the
 * default, stays as it is.
 */
export function uriFormOf(iri: string): string {
  return iri.replace(/[^\x21-\x7e]/gu, (character) =>
    [...Buffer.from(character, 'utf8')]
      .map((byte) => `%${byte.toString(16).toUpperCase().padStart(2, '0')}`)
      .join(''),
  );
}

/**
 * The actor as `x-on-behalf-of` names it: the URI form of {@link requestActor}, for the signed-in
 * user as for the system actor (ADR-0015, #327). It is what the configuration measures at start
 * (`checkUserActor`), so a base IRI that starts never has an actor that the header refuses.
 */
export function onBehalfOfActor(baseIri: string): string {
  return uriFormOf(requestActor(baseIri));
}
