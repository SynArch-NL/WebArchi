// The token of a conditional read (performance plan F9, #77): the ETag of an answer at one address
// that follows from the model's own triples, from the `access` answered to the caller, and from the
// app-api that answers. Every write of a model rewrites its own triples (its last change), so a
// write changes the token, as the reads' check of consistency already relies on (ADR-0011). The
// access follows from the caller's role and level, so a changed grant or level changes the token
// too (ADR-0016). The release names the app-api's revision and its start, so that an answer in
// another form is never taken for an unchanged one after a release or a restart.

import { createHash } from 'node:crypto';

export function readToken(parts: {
  readonly release: string;
  /** The request's path and query: a token names the answer of one address alone. */
  readonly url: string;
  readonly fingerprint: string;
  readonly access: unknown;
}): string {
  const hash = createHash('sha256')
    .update(JSON.stringify([parts.release, parts.url, parts.fingerprint, parts.access ?? null]))
    .digest('base64url');
  return `"${hash}"`;
}

/**
 * Whether `If-None-Match` names the token, compared weakly as a read asks (RFC 9110, 13.1.2):
 * nginx makes the ETag of an answer it compresses weak. `*` names none: whether there is an
 * answer is known only once the read has looked, which a conditional read does not wait for.
 */
export function namesToken(ifNoneMatch: string | undefined, token: string): boolean {
  if (ifNoneMatch === undefined) {
    return false;
  }
  return ifNoneMatch
    .split(',')
    .map((each) => each.trim().replace(/^W\//, ''))
    .some((each) => each === token);
}
