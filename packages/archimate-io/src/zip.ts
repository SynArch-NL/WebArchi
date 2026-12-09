// Reads the entries of an uploaded zip archive from its central directory, within two bounds on
// the work of reading it (issue #358), which the readers of a model file and of a template share:
// - the number of entries that the directory declares is checked before the directory is walked,
//   since nothing else bounds it: an archive of a hundred bytes can declare four billion;
// - a compressed entry is inflated to the bytes that it declares and no further, and an entry
//   whose stream holds more is refused as a broken archive, where the inflater ran its stream to
//   the end whatever the entry declared.
// The directory is walked to its end before any entry is unpacked, so that a caller who refuses an
// entry for its declared size does so before anything is unpacked.
//
// Written from the ZIP format's specification (PKWARE's APPNOTE.TXT, sections 4.3 and 4.5.3);
// fflate (MIT) inflates. The names are read as fflate's reader of the archive read them: UTF-8
// when the entry says so (flag 11), Latin-1 otherwise.

import { Inflate, inflateSync, strFromU8 } from 'fflate';

/**
 * The most entries that the directory of an archive may declare. A model file holds its model and
 * its images, a template its manifest, its model file, and its thumbnails (Archi writes at most
 * 51): far fewer than this. No model within the capacity budget stores so many images (each takes
 * four triples, and the figure that shows it more), and an archive of this many tiny entries is
 * read within a fraction of a second (ADR-0010).
 */
export const MAX_ARCHIVE_ENTRIES = 10_000;

/**
 * The compressed bytes that the inflater is given at a time. An entry whose stream holds more
 * than it declares is refused after the piece in which its bytes pass the declaration, and a piece
 * inflates to at most about a thousand times its size, so this bounds what such an entry costs
 * beyond its declaration: 16.5 MiB of inflating, once, as the archive is refused then.
 */
const INFLATE_PIECE = 16 * 1024;

const END_SIGNATURE = 0x06054b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const ZIP64_END_SIGNATURE = 0x06064b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
/** The length of the end record without its comment, which may be up to 65,535 bytes long. */
const END_LENGTH = 22;
const MAX_COMMENT = 0xffff;
const STORED = 0;
const DEFLATED = 8;
/** The value of a 32-bit size or offset whose true value is in the ZIP64 extra field. */
const IN_ZIP64 = 0xffffffff;
const ZIP64_EXTRA = 0x0001;
/** Flag 11: the name of the entry is UTF-8. */
const UTF8_NAME = 0x800;

/** An entry of an archive as its directory declares it, before it is unpacked. */
export interface ArchiveEntryInfo {
  readonly name: string;
  /** The method of the entry: 0 stored, 8 deflated. */
  readonly compression: number;
  /** The bytes that the entry takes in the archive. */
  readonly size: number;
  /** The bytes that the entry declares to unpack to. */
  readonly originalSize: number;
}

interface Entry extends ArchiveEntryInfo {
  /** Where its local header lies in the archive. */
  readonly local: number;
}

export type ArchiveReadFailure =
  /** The directory declares more entries than {@link MAX_ARCHIVE_ENTRIES}. */
  | 'TooManyEntries'
  /** The archive is broken: its records cannot be read, or an entry holds more than it declares. */
  | 'Unreadable';

/** An archive that cannot be read, or that declares more entries than are read. */
export class ArchiveReadError extends Error {
  override readonly name = 'ArchiveReadError';
  readonly failure: ArchiveReadFailure;

  constructor(failure: ArchiveReadFailure, message: string) {
    super(message);
    this.failure = failure;
  }
}

const broken = (message: string) => new ArchiveReadError('Unreadable', message);

function u16(bytes: Uint8Array, at: number): number {
  if (at < 0 || at + 2 > bytes.length) {
    throw broken('a record lies beyond the end of the archive');
  }
  return (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8);
}

function u32(bytes: Uint8Array, at: number): number {
  return (u16(bytes, at) | (u16(bytes, at + 2) << 16)) >>> 0;
}

function u64(bytes: Uint8Array, at: number): number {
  const value = u32(bytes, at) + u32(bytes, at + 4) * 2 ** 32;
  if (!Number.isSafeInteger(value)) {
    throw broken('a size or offset is too large');
  }
  return value;
}

/** Where the end record lies: the last signature within the length of a comment from the end. */
function endRecord(bytes: Uint8Array): number {
  const last = bytes.length - END_LENGTH;
  for (let at = last; at >= 0 && last - at <= MAX_COMMENT; at--) {
    if (u32(bytes, at) === END_SIGNATURE) {
      return at;
    }
  }
  throw broken('it has no end of central directory');
}

/**
 * The number of entries that the directory of an archive declares and where the directory begins,
 * from the ZIP64 records when the archive has them, which can declare more than 65,535 entries.
 */
function directoryOf(bytes: Uint8Array): { count: number; offset: number } {
  const end = endRecord(bytes);
  let count = u16(bytes, end + 10);
  let offset = u32(bytes, end + 16);
  if (end >= 20 && u32(bytes, end - 20) === ZIP64_LOCATOR_SIGNATURE) {
    const zip64 = u64(bytes, end - 12);
    if (u32(bytes, zip64) === ZIP64_END_SIGNATURE) {
      count = u64(bytes, zip64 + 32);
      offset = u64(bytes, zip64 + 48);
    }
  }
  return { count, offset };
}

/** The sizes and offset of an entry, from its ZIP64 extra field for those that are kept there. */
function zip64Values(
  bytes: Uint8Array,
  extra: number,
  extraEnd: number,
  values: { size: number; originalSize: number; local: number },
): { size: number; originalSize: number; local: number } {
  for (let at = extra; at + 4 <= extraEnd; at += 4 + u16(bytes, at + 2)) {
    if (u16(bytes, at) === ZIP64_EXTRA) {
      // In this order, each only when its field in the header says so.
      let next = at + 4;
      const read = (value: number) => {
        if (value !== IN_ZIP64) {
          return value;
        }
        const wide = u64(bytes, next);
        next += 8;
        return wide;
      };
      const originalSize = read(values.originalSize);
      const size = read(values.size);
      const local = read(values.local);
      return { size, originalSize, local };
    }
  }
  return values;
}

/** The entries of the directory, after checking how many it declares. */
function directoryEntries(bytes: Uint8Array): Entry[] {
  const { count, offset } = directoryOf(bytes);
  if (count > MAX_ARCHIVE_ENTRIES) {
    throw new ArchiveReadError(
      'TooManyEntries',
      `it declares ${String(count)} entries, more than ${String(MAX_ARCHIVE_ENTRIES)}`,
    );
  }
  const entries: Entry[] = [];
  let at = offset;
  for (let index = 0; index < count; index++) {
    if (u32(bytes, at) !== CENTRAL_SIGNATURE) {
      throw broken(`its directory has no entry ${String(index + 1)} of ${String(count)}`);
    }
    const flags = u16(bytes, at + 8);
    const compression = u16(bytes, at + 10);
    const nameLength = u16(bytes, at + 28);
    const extraLength = u16(bytes, at + 30);
    const commentLength = u16(bytes, at + 32);
    const nameStart = at + 46;
    const extraStart = nameStart + nameLength;
    const extraEnd = extraStart + extraLength;
    if (extraEnd > bytes.length) {
      throw broken('a record lies beyond the end of the archive');
    }
    const name = strFromU8(bytes.subarray(nameStart, extraStart), (flags & UTF8_NAME) === 0);
    const values = zip64Values(bytes, extraStart, extraEnd, {
      size: u32(bytes, at + 20),
      originalSize: u32(bytes, at + 24),
      local: u32(bytes, at + 42),
    });
    entries.push({ name, compression, ...values });
    at = extraEnd + commentLength;
  }
  return entries;
}

/**
 * The bytes of a deflated entry, inflated piece by piece and no further than it declares: an entry
 * whose stream holds more is refused once the piece in which it passes its declaration is inflated.
 * A stream of one piece is inflated at once, which costs the same and spares the many small
 * entries of an archive the setting up of an inflater of pieces (10,000 entries of a few bytes:
 * half a second with it).
 *
 * The pieces are the compressed bytes that the directory declares for the entry. When it declares
 * more than its stream takes, the inflater keeps the bytes after the end of the stream and copies
 * them again with every piece, so that such an entry costs time that grows with the square of
 * those bytes: 2.2 s for 8 MiB of them, which no writer of an archive leaves. The budget of time
 * of a reading bounds it (ADR-0010).
 */
function inflateWithin(data: Uint8Array, declared: number, name: string): Uint8Array {
  const holdsMore = () =>
    broken(`the entry ${name} holds more than the ${String(declared)} bytes it declares`);
  if (data.length <= INFLATE_PIECE) {
    const whole = inflateSync(data);
    if (whole.length > declared) {
      throw holdsMore();
    }
    return whole;
  }
  const unpacked = new Uint8Array(declared);
  let length = 0;
  const inflater = new Inflate((piece) => {
    if (length + piece.length > declared) {
      throw holdsMore();
    }
    unpacked.set(piece, length);
    length += piece.length;
  });
  for (let at = 0; ; at += INFLATE_PIECE) {
    const last = at + INFLATE_PIECE >= data.length;
    inflater.push(data.subarray(at, at + INFLATE_PIECE), last);
    if (last) {
      break;
    }
  }
  return length === declared ? unpacked : unpacked.slice(0, length);
}

/** The bytes of an entry, unpacked. */
function unpackEntry(bytes: Uint8Array, entry: Entry): Uint8Array {
  if (u32(bytes, entry.local) !== LOCAL_SIGNATURE) {
    throw broken(`the entry ${entry.name} has no local header`);
  }
  const start = entry.local + 30 + u16(bytes, entry.local + 26) + u16(bytes, entry.local + 28);
  const data = bytes.subarray(start, start + entry.size);
  if (entry.compression === STORED) {
    // Copied as it lies, whatever it declares (`unpackedSizeOf` counts it so).
    return data.slice();
  }
  if (entry.compression === DEFLATED) {
    return inflateWithin(data, entry.originalSize, entry.name);
  }
  throw broken(
    `the entry ${entry.name} has the unknown compression type ${String(entry.compression)}`,
  );
}

/**
 * The names of the entries of an archive, in the order of its directory. Throws
 * {@link ArchiveReadError} for an archive that cannot be read or declares more than
 * {@link MAX_ARCHIVE_ENTRIES} entries, before its directory is walked.
 */
export function archiveEntryNames(bytes: Uint8Array): string[] {
  return directoryEntries(bytes).map((entry) => entry.name);
}

/**
 * The entries of an archive that `keep` takes, unpacked, by name; of entries with the same name the
 * last. `keep` is asked for every entry in the order of the directory before any entry is
 * unpacked, so that what it throws comes first. Throws {@link ArchiveReadError} for an archive that
 * cannot be read, declares more than {@link MAX_ARCHIVE_ENTRIES} entries (before its directory is
 * walked), or has a compressed entry whose stream holds more than the entry declares; and the
 * error of the inflater for a stream that cannot be inflated.
 */
export function unzipEntries(
  bytes: Uint8Array,
  keep: (entry: ArchiveEntryInfo) => boolean,
): Map<string, Uint8Array> {
  const kept = directoryEntries(bytes).filter((entry) => keep(entry));
  const unpacked = new Map<string, Uint8Array>();
  for (const entry of kept) {
    unpacked.set(entry.name, unpackEntry(bytes, entry));
  }
  return unpacked;
}
