// What the reader of an archive inflates of an entry that holds more than it declares (issue
// #358): at most a piece of its stream beyond its declaration, never the whole stream. The
// inflater is counted, since the time that a whole stream of some megabytes takes is too short to
// tell the two apart (ADR-0010).

import type * as Fflate from 'fflate';
import { strToU8, zipSync } from 'fflate';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sharedStreamArchive } from '../testing/index.ts';
import { ArchimateParseError, readArchimateFile } from '../src/index.ts';

const counted = vi.hoisted(() => ({ bytes: 0 }));

// The inflater of fflate as it is, counting the bytes that it gives, by piece and whole.
vi.mock('fflate', async (importOriginal) => {
  const fflate = await importOriginal<typeof Fflate>();
  class CountedInflate extends fflate.Inflate {
    constructor(ondata?: Fflate.FlateStreamHandler) {
      super((data, final) => {
        counted.bytes += data.length;
        ondata?.(data, final);
      });
    }
  }
  return {
    ...fflate,
    Inflate: CountedInflate,
    inflateSync: (data: Uint8Array, options?: Fflate.InflateOptions) => {
      const inflated = fflate.inflateSync(data, options);
      counted.bytes += inflated.length;
      return inflated;
    },
  };
});

const MIB = 1024 * 1024;
const MODEL = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Work" id="m1" version="5.0.0">
  <folder name="Views" id="f1" type="diagrams"/>
</archimate:model>`);

beforeEach(() => {
  counted.bytes = 0;
});

describe('the bytes inflated of an entry (#358)', () => {
  it('stops at the piece of its stream that passes its declaration', () => {
    // An entry that declares ten bytes and names a stream of 64 MiB, some tens of kilobytes: a
    // piece of 16 KiB inflates to some 16 MiB, the whole stream to 64 MiB.
    const bytes = sharedStreamArchive({
      files: { 'model.xml': MODEL },
      shared: ['images/a.png'],
      content: new Uint8Array(64 * MIB),
      declared: 10,
    });
    counted.bytes = 0;
    expect(() => readArchimateFile(bytes, { maxUnpackedBytes: 32 * MIB })).toThrow(
      ArchimateParseError,
    );
    expect(counted.bytes).toBeGreaterThan(10);
    expect(counted.bytes).toBeLessThan(16.5 * MIB);
  });

  it('inflates an entry that holds what it declares once', () => {
    const image = new Uint8Array(4 * MIB).fill(7);
    const archive = zipSync({ 'model.xml': MODEL, 'images/a.png': image }, { level: 9 });
    counted.bytes = 0;
    expect(readArchimateFile(archive).images.get('images/a.png')).toHaveLength(image.length);
    expect(counted.bytes).toBe(MODEL.length + image.length);
  });
});
