// Port of com.archimatetool.model.util.UUIDFactory.createID from Archi
// (archi-master/com.archimatetool.model/src/com/archimatetool/model/util/UUIDFactory.java),
// MIT licence; see THIRD_PARTY_NOTICES.md.

/** The Web Crypto API, available in browsers and in Node.js as a global. */
declare const crypto: { randomUUID(): string };

/** Prefix of new IDs. It makes an ID a valid XML NCName, as the `.archimate` format needs. */
export const ARCHI_ID_PREFIX = 'id-';

/**
 * A new Archi-style ID: `id-` followed by a random UUID without dashes, for example
 * `id-0f8fad5bd9cb469fa16570867728950e`.
 */
export function createArchiId(randomUUID: () => string = () => crypto.randomUUID()): string {
  return ARCHI_ID_PREFIX + randomUUID().replaceAll('-', '');
}
