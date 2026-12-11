/**
 * The proof that a `replaceModel` restores a content that its model held (issue #488, ADR-0010):
 * the inverse of an import and of a `replaceModel` carries, in `restores`, the version of the
 * content that it puts back, as the mapping of that content gives it (`restoredVersion`), with an
 * HMAC-SHA-256 over the model and that version under the session key. The app-api gives the proof
 * only for the content of the stored model as it read it, so an editor cannot make one for another
 * content or another model. A
 * content above the capacity budget is written only with a proof whose MAC holds and whose version
 * is that of the content (`replaceContent`); any other is checked as a plain `replaceModel` is.
 *
 * The MAC is checked on the thread of the requests, so that the key never leaves it; the reading
 * process gets the version alone, and compares it with that of the content that it maps.
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** The keys that sign and verify: the session keys (`session-token.ts`), current one first. */
export interface RestoreKeys {
  readonly current: Buffer;
  readonly accepted: readonly Buffer[];
}

export interface RestoreProofs {
  /** The proof that `model` held the content of `version`. */
  sign(model: string, version: string): string;
  /** The version that a proof names for `model` when its MAC holds; `undefined` otherwise. */
  verify(model: string, proof: string | undefined): string | undefined;
}

/** A version of a content: the 32 hexadecimal digits of `contentVersion`. */
const VERSION = /^[0-9a-f]{32}$/;

/** The most characters of a proof: the version, a dot, and the MAC in base64url. */
export const MAX_RESTORE_PROOF_LENGTH = 100;

function mac(key: Buffer, model: string, version: string): Buffer {
  // The prefix keeps these MACs apart from every other use of the session key.
  return createHmac('sha256', key).update(`webarchi-restore:${model}:${version}`).digest();
}

/** The proofs under the keys; without keys under a key of this process, which a restart voids. */
export function restoreProofs(keys?: RestoreKeys): RestoreProofs {
  const own = randomBytes(32);
  const { current, accepted } = keys ?? { current: own, accepted: [own] };
  return {
    sign(model, version) {
      return `${version}.${mac(current, model, version).toString('base64url')}`;
    },
    verify(model, proof) {
      if (proof === undefined) {
        return undefined;
      }
      const dot = proof.indexOf('.');
      const version = proof.slice(0, dot);
      if (dot < 0 || !VERSION.test(version)) {
        return undefined;
      }
      const given = Buffer.from(proof.slice(dot + 1), 'base64url');
      return accepted.some((key) => {
        const expected = mac(key, model, version);
        return given.length === expected.length && timingSafeEqual(given, expected);
      })
        ? version
        : undefined;
    },
  };
}
