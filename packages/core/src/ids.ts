// Port of com.archimatetool.model.util.UUIDFactory.createID from Archi
// (archi-master/com.archimatetool.model/src/com/archimatetool/model/util/UUIDFactory.java),
// MIT licence; see THIRD_PARTY_NOTICES.md.
//
// Deviation from Archi: browsers only offer crypto.randomUUID in secure contexts (HTTPS or
// localhost), so a version 4 UUID is built from crypto.getRandomValues where it is missing.

/** The Web Crypto API, available in browsers and in Node.js as a global. */
declare const crypto: {
  randomUUID?: () => string;
  getRandomValues<T extends Uint8Array>(array: T): T;
};

/** Prefix of new IDs. It makes an ID a valid XML NCName, as the `.archimate` format needs. */
export const ARCHI_ID_PREFIX = 'id-';

/** A version 4 UUID (RFC 9562) from 16 random bytes. */
export function uuidFromRandomBytes(bytes: Uint8Array): string {
  if (bytes.length !== 16) {
    throw new Error(`A UUID needs 16 random bytes, got ${bytes.length}`);
  }
  const octets = Uint8Array.from(bytes);
  octets[6] = ((octets[6] ?? 0) & 0x0f) | 0x40; // version 4
  octets[8] = ((octets[8] ?? 0) & 0x3f) | 0x80; // variant 10
  const hex = Array.from(octets, (octet) => octet.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** A random version 4 UUID, also in browsers outside a secure context. */
export function randomUuid(): string {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : uuidFromRandomBytes(crypto.getRandomValues(new Uint8Array(16)));
}

/**
 * A new Archi-style ID: `id-` followed by a random UUID without dashes, for example
 * `id-0f8fad5bd9cb469fa16570867728950e`.
 */
export function createArchiId(uuid: () => string = randomUuid): string {
  return ARCHI_ID_PREFIX + uuid().replaceAll('-', '');
}
