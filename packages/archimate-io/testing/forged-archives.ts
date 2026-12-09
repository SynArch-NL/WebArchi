// Hand-made zip archives that claim what no writer of an archive does, as an upload may (issues
// #294 and #358): an entry that declares fewer bytes than its stream holds, entries that share one
// stream, a directory that declares more entries than it holds, and a directory that keeps its
// sizes in the ZIP64 records. Written byte by byte from the format's specification (PKWARE's
// APPNOTE.TXT), for the tests of the readers and of the routes that take uploads.

import { deflateSync, strFromU8, strToU8 } from 'fflate';

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
const ZIP64_END_SIGNATURE = 0x06064b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const DEFLATED = 8;
const STORED = 0;
/** Flag 11: the name is UTF-8. */
const UTF8_NAME = 0x800;

/** Little-endian fields, appended one after the other. */
class Fields {
  readonly #parts: Uint8Array[] = [];
  length = 0;

  #add(part: Uint8Array): this {
    this.#parts.push(part);
    this.length += part.length;
    return this;
  }

  u16(value: number): this {
    return this.#add(Uint8Array.of(value & 0xff, (value >>> 8) & 0xff));
  }

  u32(value: number): this {
    const part = new Uint8Array(4);
    new DataView(part.buffer).setUint32(0, value, true);
    return this.#add(part);
  }

  u64(value: number): this {
    const part = new Uint8Array(8);
    new DataView(part.buffer).setBigUint64(0, BigInt(value), true);
    return this.#add(part);
  }

  bytes(part: Uint8Array): this {
    return this.#add(part);
  }

  toBytes(): Uint8Array {
    const bytes = new Uint8Array(this.length);
    let at = 0;
    for (const part of this.#parts) {
      bytes.set(part, at);
      at += part.length;
    }
    return bytes;
  }
}

interface HeaderValues {
  readonly name: string;
  readonly method: number;
  readonly size: number;
  readonly originalSize: number;
  readonly local: number;
  /** The ZIP64 extra field, with the three values, and 0xFFFFFFFF in their fields of the header. */
  readonly zip64?: boolean;
}

function localHeader(name: Uint8Array, method: number, data: Uint8Array, declared: number) {
  return new Fields()
    .u32(LOCAL_SIGNATURE)
    .u16(20)
    .u16(UTF8_NAME)
    .u16(method)
    .u32(0)
    .u32(0)
    .u32(data.length)
    .u32(declared)
    .u16(name.length)
    .u16(0)
    .bytes(name)
    .bytes(data)
    .toBytes();
}

function centralHeader(values: HeaderValues): Uint8Array {
  const name = strToU8(values.name);
  const wide = values.zip64 === true;
  const header = new Fields()
    .u32(CENTRAL_SIGNATURE)
    .u16(45)
    .u16(45)
    .u16(UTF8_NAME)
    .u16(values.method)
    .u32(0)
    .u32(0)
    .u32(wide ? 0xffffffff : values.size)
    .u32(wide ? 0xffffffff : values.originalSize)
    .u16(name.length)
    .u16(wide ? 28 : 0)
    .u16(0)
    .u16(0)
    .u16(0)
    .u32(0)
    .u32(wide ? 0xffffffff : values.local)
    .bytes(name);
  if (wide) {
    // The ZIP64 extra field: the original size, the size, and the offset, in this order.
    header.u16(1).u16(24).u64(values.originalSize).u64(values.size).u64(values.local);
  }
  return header.toBytes();
}

/** The end record, after a directory of `count` entries and `size` bytes at `offset`. */
function endRecord(count: number, size: number, offset: number): Uint8Array {
  return new Fields()
    .u32(END_SIGNATURE)
    .u16(0)
    .u16(0)
    .u16(Math.min(count, 0xffff))
    .u16(Math.min(count, 0xffff))
    .u32(size)
    .u32(offset)
    .u16(0)
    .toBytes();
}

/** The ZIP64 end record and its locator, for a directory of `count` entries at `offset`. */
function zip64End(at: number, count: number, size: number, offset: number): Uint8Array {
  return new Fields()
    .u32(ZIP64_END_SIGNATURE)
    .u64(44)
    .u16(45)
    .u16(45)
    .u32(0)
    .u32(0)
    .u64(count)
    .u64(count)
    .u64(size)
    .u64(offset)
    .u32(ZIP64_LOCATOR_SIGNATURE)
    .u32(0)
    .u64(at)
    .u32(1)
    .toBytes();
}

export interface SharedStreamArchive {
  /** The entries before the shared ones, each deflated and declaring its true size. */
  readonly files: Readonly<Record<string, Uint8Array>>;
  /** The names of the entries that all name one stream, in the order of the directory. */
  readonly shared: readonly string[];
  /** What the shared stream inflates to. */
  readonly content: Uint8Array;
  /** The bytes that each shared entry declares to unpack to. */
  readonly declared: number;
}

/**
 * An archive with the given files and then entries that all name one deflated stream of the given
 * content, each declaring the given size: entries that declare nothing cost the whole stream
 * each, to a reader that inflates a stream to its end.
 */
export function sharedStreamArchive(archive: SharedStreamArchive): Uint8Array {
  const body = new Fields();
  const directory = new Fields();
  for (const [name, content] of Object.entries(archive.files)) {
    const data = deflateSync(content, { level: 9 });
    const local = body.length;
    body.bytes(localHeader(strToU8(name), DEFLATED, data, content.length));
    directory.bytes(
      centralHeader({
        name,
        method: DEFLATED,
        size: data.length,
        originalSize: content.length,
        local,
      }),
    );
  }
  const stream = deflateSync(archive.content, { level: 9 });
  const local = body.length;
  const [first] = archive.shared;
  if (first !== undefined) {
    body.bytes(localHeader(strToU8(first), DEFLATED, stream, 0));
  }
  for (const name of archive.shared) {
    directory.bytes(
      centralHeader({
        name,
        method: DEFLATED,
        size: stream.length,
        originalSize: archive.declared,
        local,
      }),
    );
  }
  const count = Object.keys(archive.files).length + archive.shared.length;
  return new Fields()
    .bytes(body.toBytes())
    .bytes(directory.toBytes())
    .bytes(endRecord(count, directory.length, body.length))
    .toBytes();
}

/**
 * An archive of the given files, each deflated and declaring its true size: what a writer of
 * archives makes, for a caller that has no writer of its own.
 */
export function deflatedArchive(files: Readonly<Record<string, Uint8Array>>): Uint8Array {
  return sharedStreamArchive({ files, shared: [], content: new Uint8Array(0), declared: 0 });
}

/**
 * Some hundred bytes that start as an archive and whose ZIP64 end record declares `count` entries
 * in a directory that the file does not hold: a reader that walks the directory as declared walks
 * them all.
 */
export function declaringEntries(count: number): Uint8Array {
  const head = strToU8('PK\u0003\u0004');
  return new Fields()
    .bytes(head)
    .bytes(zip64End(head.length, count, 0, 0x7fffffff))
    .bytes(endRecord(0xffff, 0, 0xffffffff))
    .toBytes();
}

/**
 * An archive of stored files whose directory keeps the sizes and the offset of every entry in the
 * ZIP64 extra field, and the number of entries in the ZIP64 end record, as a writer of archives
 * does beyond 4 GiB or 65,535 entries.
 */
export function zip64Archive(files: Readonly<Record<string, Uint8Array>>): Uint8Array {
  const body = new Fields();
  const directory = new Fields();
  for (const [name, content] of Object.entries(files)) {
    const local = body.length;
    body.bytes(localHeader(strToU8(name), STORED, content, content.length));
    directory.bytes(
      centralHeader({
        name,
        method: STORED,
        size: content.length,
        originalSize: content.length,
        local,
        zip64: true,
      }),
    );
  }
  const count = Object.keys(files).length;
  const zip64At = body.length + directory.length;
  return new Fields()
    .bytes(body.toBytes())
    .bytes(directory.toBytes())
    .bytes(zip64End(zip64At, count, directory.length, body.length))
    .bytes(endRecord(0xffff, 0xffffffff, 0xffffffff))
    .toBytes();
}

/** Where the end record of an archive lies: the last signature, as a reader finds it. */
function endRecordOf(archive: Uint8Array): number {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  for (let at = archive.length - 22; at >= 0; at--) {
    if (view.getUint32(at, true) === END_SIGNATURE) {
      return at;
    }
  }
  throw new Error('The archive has no end record');
}

/**
 * The archive with another number of entries declared in its end record, as a hand-made archive
 * may declare: up to 65,535, beyond which a directory needs the ZIP64 records.
 */
export function withDeclaredCount(archive: Uint8Array, count: number): Uint8Array {
  const forged = archive.slice();
  const view = new DataView(forged.buffer);
  const end = endRecordOf(forged);
  view.setUint16(end + 8, count, true);
  view.setUint16(end + 10, count, true);
  return forged;
}

/**
 * The archive with another unpacked size declared for one entry, in the central directory, which
 * a reader of the archive goes by.
 */
export function withDeclaredSize(archive: Uint8Array, entry: string, size: number): Uint8Array {
  const forged = archive.slice();
  const view = new DataView(forged.buffer);
  for (let at = 0; at + 46 <= forged.length; at++) {
    if (view.getUint32(at, true) === CENTRAL_SIGNATURE) {
      const name = strFromU8(forged.subarray(at + 46, at + 46 + view.getUint16(at + 28, true)));
      if (name === entry) {
        view.setUint32(at + 24, size, true);
        return forged;
      }
    }
  }
  throw new Error(`The archive has no entry ${entry}`);
}
