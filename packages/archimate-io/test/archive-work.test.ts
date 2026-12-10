// The work of reading an archive is bounded (issue #358), not only the bytes that it unpacks to
// (#294): a compressed entry is inflated no further than it declares, and the number of entries
// that a directory declares is checked before the directory is walked. Both were measured with
// the reader before: 0.14 s for every entry that named one stream of 64 MiB while declaring
// nothing, and 1.5 s for a directory of a hundred bytes that declared four million entries.
//
// The tests measure that work by what the reader hands the inflater, not by the time it takes,
// which a loaded machine stretches past any bound that a regression would cross too (issue #460).

import type * as Fflate from 'fflate';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  declaringEntries,
  sharedStreamArchive,
  withDeclaredCount,
  withDeclaredSize,
  zip64Archive,
} from '../testing/index.ts';
import {
  ArchimateParseError,
  ArchiveReadError,
  MAX_ARCHIVE_ENTRIES,
  archiveEntryNames,
  readArchimateFile,
  unzipEntries,
} from '../src/index.ts';

const MODEL = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Work" id="m1" version="5.0.0">
  <folder name="Views" id="f1" type="diagrams"/>
</archimate:model>`);
const MIB = 1024 * 1024;
const LIMIT = 32 * MIB;
/**
 * The processor time within which the archive of {@link MAX_ARCHIVE_ENTRIES} entries is read:
 * five times what it was measured at, as the garbage collector's threads count in it too.
 */
const MAX_READ_PROCESSOR_MS = 1_500;

/**
 * The work that the reader hands the inflater of `fflate`: the compressed bytes that it inflates,
 * and the inflaters of pieces that it sets up, counted since the last test began.
 */
const inflation = vi.hoisted(() => ({ compressed: 0, inflaters: 0 }));

vi.mock('fflate', async (importOriginal) => {
  const fflate = await importOriginal<typeof Fflate>();
  class Inflate extends fflate.Inflate {
    constructor(...args: ConstructorParameters<typeof fflate.Inflate>) {
      super(...args);
      inflation.inflaters++;
    }

    override push(chunk: Uint8Array, final?: boolean): void {
      inflation.compressed += chunk.length;
      super.push(chunk, final);
    }
  }
  const inflateSync = (data: Uint8Array): Uint8Array => {
    inflation.compressed += data.length;
    return fflate.inflateSync(data);
  };
  return { ...fflate, Inflate, inflateSync };
});

beforeEach(() => {
  inflation.compressed = 0;
  inflation.inflaters = 0;
});

/** Whether two byte arrays hold the same bytes; quicker than a deep comparison of large ones. */
function same(a: Uint8Array | undefined, b: Uint8Array): boolean {
  return a !== undefined && Buffer.compare(a, b) === 0;
}

/** The problems of a refusal. */
function refusalOf(bytes: Uint8Array): { issues: [string, string][] } {
  try {
    readArchimateFile(bytes, { maxUnpackedBytes: LIMIT });
  } catch (error) {
    if (error instanceof ArchimateParseError) {
      return { issues: error.issues.map((issue) => [issue.code, issue.message]) };
    }
    throw error;
  }
  throw new Error('The archive was read');
}

describe('a compressed entry is inflated no further than it declares (#358)', () => {
  it('refuses entries that name one long stream while declaring nothing, at the first', () => {
    // Forty entries that each declare no bytes and name one stream of 64 MiB of zeros, some tens
    // of kilobytes: each counts nothing against the limit, so only their stream can stop them.
    const bytes = sharedStreamArchive({
      files: { 'model.xml': MODEL },
      shared: Array.from({ length: 40 }, (_, index) => `images/${String(index)}.png`),
      content: new Uint8Array(64 * MIB),
      declared: 0,
    });
    expect(bytes.length).toBeLessThan(100_000);
    const { issues } = refusalOf(bytes);
    expect(issues).toEqual([
      [
        'ArchiveError',
        'The zip archive cannot be read: the entry images/0.png holds more than the 0 bytes it declares',
      ],
    ]);
    // The first entry alone was opened, and of its stream no more than its first piece inflated:
    // inflated to its end, as before, the stream of one entry is nearly the whole archive (each
    // entry took 0.14 s), and of all forty entries forty times that.
    expect(inflation.inflaters).toBe(1);
    expect(inflation.compressed).toBeGreaterThan(0);
    expect(inflation.compressed).toBeLessThan(bytes.length / 2);
  });

  it('refuses an entry whose stream holds one byte more than it declares, and reads it at its size', () => {
    const image = new Uint8Array(100_000).fill(7);
    const archive = zipSync({ 'model.xml': MODEL, 'images/a.png': image }, { level: 9 });
    expect(refusalOf(withDeclaredSize(archive, 'images/a.png', 99_999)).issues).toEqual([
      [
        'ArchiveError',
        'The zip archive cannot be read: the entry images/a.png holds more than the 99999 bytes it declares',
      ],
    ]);
    expect(readArchimateFile(archive).images.get('images/a.png')).toEqual(image);
  });

  it('reads an entry whose stream holds fewer bytes than it declares as the bytes it holds', () => {
    // As the reader did before: the declaration counts against the limit, the stream is what is
    // kept.
    const image = new Uint8Array(1000).fill(7);
    const archive = zipSync({ 'model.xml': MODEL, 'images/a.png': image }, { level: 9 });
    const forged = withDeclaredSize(archive, 'images/a.png', 5000);
    expect(readArchimateFile(forged).images.get('images/a.png')).toEqual(image);
  });

  it('reads entries larger than a piece of the inflater whole', () => {
    // An entry is inflated a piece of its stream at a time: text compresses well, so each of its
    // pieces inflates to many times its size, and noise does not compress.
    const text = strToU8(
      Array.from({ length: 40_000 }, (_, index) => `<a name="n${String(index)}"/>`).join(''),
    );
    let state = 0x2545f491;
    const noise = Uint8Array.from({ length: 200_000 }, () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return state & 0xff;
    });
    const entries: Zippable = { 'model.xml': MODEL, 'images/t.svg': text, 'images/n.png': noise };
    for (const level of [0, 1, 9] as const) {
      const file = readArchimateFile(zipSync(entries, { level }), { maxUnpackedBytes: LIMIT });
      expect(same(file.images.get('images/t.svg'), text)).toBe(true);
      expect(same(file.images.get('images/n.png'), noise)).toBe(true);
    }
  });
});

describe('the number of entries of an archive is checked before its directory is walked (#358)', () => {
  it('refuses a directory of a hundred bytes that declares four billion entries', () => {
    const bytes = declaringEntries(2 ** 32 - 1);
    expect(bytes.length).toBeLessThan(200);
    const { issues } = refusalOf(bytes);
    const message = `The archive has more than ${String(MAX_ARCHIVE_ENTRIES)} entries.`;
    // Refused by its count, before the directory is walked: a walk would refuse this archive for
    // the first entry that it does not hold, with another problem, or walk it if it held them.
    expect(issues).toEqual([['ArchiveTooLarge', message]]);
    // WebArchi's own limit: a caller answers its sentence.
    let refused: unknown;
    try {
      readArchimateFile(bytes);
    } catch (error) {
      refused = error;
    }
    expect((refused as ArchimateParseError).ownLimitMessage).toBe(message);
    expect(() => archiveEntryNames(bytes)).toThrow(ArchiveReadError);
  });

  it('reads an archive of as many entries as it may have, and refuses one more', () => {
    const images = (count: number) => {
      const entries: Zippable = { 'model.xml': MODEL };
      for (let index = 1; index < count; index++) {
        entries[`images/${String(index)}.png`] = Uint8Array.of(index % 251);
      }
      return zipSync(entries);
    };
    const full = images(MAX_ARCHIVE_ENTRIES);
    const before = process.cpuUsage();
    expect(readArchimateFile(full).images.size).toBe(MAX_ARCHIVE_ENTRIES - 1);
    const { user, system } = process.cpuUsage(before);
    // Every entry inflated at once and once, without an inflater of pieces: setting one up for
    // each of 10,000 small entries took half a second, where the whole archive takes a fraction of
    // one (ADR-0010).
    expect(inflation.inflaters).toBe(0);
    expect(inflation.compressed).toBeGreaterThan(0);
    expect(inflation.compressed).toBeLessThanOrEqual(full.length);
    // The work of the read alone, the archive built before it: the processor time of this process,
    // which other processes on a loaded machine barely stretch, where they stretch the time on the
    // clock (issue #460). Measured at some 0.3 s (0.35 s beside a process that spins on every
    // processor, where the clock showed three times its unloaded time); a read that copies the
    // archive for every entry took 2.6 s, and one that walks the directory once per entry more.
    expect((user + system) / 1000).toBeLessThan(MAX_READ_PROCESSOR_MS);
    expect(refusalOf(images(MAX_ARCHIVE_ENTRIES + 1)).issues).toEqual([
      ['ArchiveTooLarge', `The archive has more than ${String(MAX_ARCHIVE_ENTRIES)} entries.`],
    ]);
  });

  it('goes by the number that the end record declares', () => {
    // A directory of two entries that declares 65,535: refused before it is walked.
    const archive = zipSync({ 'model.xml': MODEL, 'images/a.png': new Uint8Array(10) });
    expect(refusalOf(withDeclaredCount(archive, 0xffff)).issues[0]?.[0]).toBe('ArchiveTooLarge');
    // One that declares fewer entries than it holds is read as far as it declares.
    expect(readArchimateFile(withDeclaredCount(archive, 1)).images.size).toBe(0);
  });

  it('refuses a directory that the archive does not hold', () => {
    expect(refusalOf(declaringEntries(5)).issues).toEqual([
      [
        'ArchiveError',
        'The zip archive cannot be read: a record lies beyond the end of the archive',
      ],
    ]);
  });
});

describe('the directory of an archive', () => {
  it('reads the sizes and offsets that the ZIP64 records keep', () => {
    const image = new Uint8Array(3000).fill(9);
    const file = readArchimateFile(zip64Archive({ 'model.xml': MODEL, 'images/a.png': image }));
    expect(file.model.name).toBe('Work');
    expect(file.images.get('images/a.png')).toEqual(image);
  });

  it('reads the names of its entries as UTF-8 when an entry says so', () => {
    const names = archiveEntryNames(zipSync({ 'images/café ☕.png': new Uint8Array(1) }));
    expect(names).toEqual(['images/café ☕.png']);
  });

  it('asks for every entry before it unpacks any', () => {
    const asked: string[] = [];
    const archive = zipSync({ 'a.txt': strToU8('a'), 'b.txt': strToU8('b') }, { level: 9 });
    expect(() =>
      unzipEntries(withDeclaredSize(archive, 'a.txt', 0), (entry) => {
        asked.push(entry.name);
        if (entry.name === 'b.txt') {
          throw new Error('refused for its size');
        }
        return true;
      }),
    ).toThrow('refused for its size');
    // The entry that holds more than it declares was not unpacked: the refusal came first.
    expect(asked).toEqual(['a.txt', 'b.txt']);
  });

  it('takes an entry named like a property of an object as any other', () => {
    // An archive's own name for an entry, which a record of entries by name took as its prototype.
    const archive = zip64Archive(Object.fromEntries([['__proto__', strToU8('x')]]));
    const entries = unzipEntries(archive, () => true);
    expect([...entries.keys()]).toEqual(['__proto__']);
  });
});
