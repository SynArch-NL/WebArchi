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

// The IDs that a model may hold. These rules are WebArchi's own (ADR-0007, issue #326): Archi
// reads any text as an ID (EMF's ID attribute; ModelChecker.checkHasIdentifier asks only that it
// is set) and makes none of the IDs refused here itself.

/** The most characters (code points) of an Archi ID, as the contracts of the app-api take. */
export const MAX_ARCHI_ID_LENGTH = 200;

/**
 * Why an ID cannot be the ID of an object:
 * - `WhiteSpace`: a file writes references as IDs separated by white space, so it breaks them;
 * - `UnpairedSurrogate`: half of a character, which no file, IRI, or address can hold;
 * - `DotSegment`: `.` or `..`, which every address reads as a step in its path, also when it is
 *   percent-encoded, so that no address can name the object;
 * - `TooLong`: more than {@link MAX_ARCHI_ID_LENGTH} characters, which no contract takes.
 */
export const ARCHI_ID_PROBLEMS = [
  'WhiteSpace',
  'UnpairedSurrogate',
  'DotSegment',
  'TooLong',
] as const;

export type ArchiIdProblem = (typeof ARCHI_ID_PROBLEMS)[number];

/** With the Unicode flag a surrogate pair is one character, so this finds unpaired ones only. */
const UNPAIRED_SURROGATE = /\p{Cs}/u;

/** Whether a text holds half of a surrogate pair without its other half. */
export function hasUnpairedSurrogate(text: string): boolean {
  return UNPAIRED_SURROGATE.test(text);
}

/** The characters (code points) of a text. */
function characters(text: string): string[] {
  return Array.from(text);
}

/** Whether a text is longer than a number of characters, counted as code points. */
function isLongerThan(text: string, limit: number): boolean {
  if (text.length <= limit) {
    return false;
  }
  // A character takes at most two code units, so only a text up to twice the limit is counted.
  return text.length > limit * 2 || characters(text).length > limit;
}

/**
 * Why a text cannot be the ID of an object of a model, or `undefined` when it can. An empty ID is
 * no ID at all, which is not this function's question.
 */
export function archiIdProblem(id: string): ArchiIdProblem | undefined {
  if (/\s/.test(id)) {
    return 'WhiteSpace';
  }
  if (hasUnpairedSurrogate(id)) {
    return 'UnpairedSurrogate';
  }
  if (id === '.' || id === '..') {
    return 'DotSegment';
  }
  return isLongerThan(id, MAX_ARCHI_ID_LENGTH) ? 'TooLong' : undefined;
}

/**
 * Whether a problem is one of an address only (`DotSegment`, `TooLong`): a file and an IRI hold
 * such an ID, and no address of an object names it. These are asked where an ID comes in, not of
 * an object that is stored already (ADR-0007, "Which IDs an object may have"). The other two no
 * file holds, so they are a problem everywhere.
 */
export function isAddressOnlyProblem(problem: ArchiIdProblem): boolean {
  return problem === 'DotSegment' || problem === 'TooLong';
}

/** A sentence part for each problem, to follow the ID: "Identifier 'a b' contains white space". */
export const ARCHI_ID_PROBLEM_TEXT: Readonly<Record<ArchiIdProblem, string>> = {
  WhiteSpace: 'contains white space',
  UnpairedSurrogate: 'holds half of a surrogate pair, which is no character',
  DotSegment: 'is a step in a path, which no address can name',
  TooLong: `is longer than ${String(MAX_ARCHI_ID_LENGTH)} characters`,
};

/** The most characters of an ID that a message shows. */
const SHOWN_ID_LENGTH = 60;

/** An ID as a message shows it: a long one cut off, since a person reads the message. */
export function shownArchiId(id: string): string {
  // Twice the characters in code units, and one more, tells whether there are more characters.
  const start = characters(id.slice(0, 2 * SHOWN_ID_LENGTH + 2));
  return start.length > SHOWN_ID_LENGTH ? `${start.slice(0, SHOWN_ID_LENGTH).join('')}…` : id;
}
