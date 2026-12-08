import { strFromU8, strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  ArchimateParseError,
  imageFormat,
  isZip,
  readArchimateFile,
  type ArchimateIssue,
  type ReadOptions,
} from '../src/index.ts';
import { readArchiTestData, readArchiTestModel } from './archi-test-models.ts';

const NAMESPACES =
  'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate"';

/** A model with a view that shows the given image paths in image objects. */
function modelWithImages(...imagePaths: string[]): string {
  const children = imagePaths
    .map(
      (path, index) =>
        `<child xsi:type="archimate:DiagramModelImage" id="i${index}" imagePath="${path}"/>`,
    )
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<archimate:model ${NAMESPACES} name="Images" id="m1" version="5.0.0">
  <folder name="Views" id="f1" type="diagrams">
    <element xsi:type="archimate:ArchimateDiagramModel" name="View" id="v1">${children}</element>
  </folder>
</archimate:model>`;
}

const PNG = readArchiTestData('img/img1.png');

/**
 * The archive with another unpacked size declared for one entry, in the central directory, which
 * a reader of the archive goes by: what a hand-made archive may claim.
 */
function withDeclaredSize(archive: Uint8Array, entry: string, size: number): Uint8Array {
  const forged = archive.slice();
  const view = new DataView(forged.buffer);
  const CENTRAL_HEADER = 0x02014b50;
  for (let at = 0; at + 46 <= forged.length; at++) {
    if (view.getUint32(at, true) === CENTRAL_HEADER) {
      const name = strFromU8(forged.subarray(at + 46, at + 46 + view.getUint16(at + 28, true)));
      if (name === entry) {
        view.setUint32(at + 24, size, true);
        return forged;
      }
    }
  }
  throw new Error(`The archive has no entry ${entry}`);
}

function errorsOf(bytes: Uint8Array, options?: ReadOptions): [string, string][] {
  try {
    readArchimateFile(bytes, options);
  } catch (error) {
    if (error instanceof ArchimateParseError) {
      return error.issues
        .filter((issue: ArchimateIssue) => issue.severity === 'error')
        .map((issue) => [issue.code, issue.message]);
    }
    throw error;
  }
  throw new Error('expected an ArchimateParseError');
}

describe('readArchimateFile', () => {
  it("reads Archi's zipped test model with its images (ArchiveManagerTests)", () => {
    const file = readArchimateFile(readArchiTestData('models/model_zipped.archimate'));
    expect(file.archive).toBe(true);
    expect(file.model.name).toBe('Zip Test');
    expect([...file.images.keys()]).toEqual([
      'images/_F9Ip0Jb1EeOiBL92y1mEug.jpg',
      'images/_Mpy0QJbjEeOMRJdWZYcr1g.png',
    ]);
    expect([...file.images.values()].map(imageFormat)).toEqual(['jpeg', 'png']);
    // Every image of the model is in the archive; the model has a later model version.
    expect(file.warnings.map((warning) => warning.code)).toEqual(['LaterModelVersion']);
  });

  it('reads a plain XML file', () => {
    const file = readArchimateFile(strToU8(readArchiTestModel('archisurance')));
    expect(file).toMatchObject({ archive: false, warnings: [] });
    expect(file.model.name).toBe('Archisurance');
    expect(file.images.size).toBe(0);
  });

  it('reads the model and the images of an archive and ignores other entries', () => {
    const bytes = zipSync({
      'model.xml': strToU8(modelWithImages('images/a.png')),
      'images/': new Uint8Array(0),
      'images/a.png': PNG,
      'images/unused.png': PNG,
      'readme.txt': strToU8('not part of the model'),
    });
    const file = readArchimateFile(bytes);
    expect(file.archive).toBe(true);
    expect([...file.images.keys()]).toEqual(['images/a.png', 'images/unused.png']);
    // Buffer.compare, because a deep toEqual of the bytes takes seconds.
    expect(Buffer.compare(file.images.get('images/a.png') ?? new Uint8Array(0), PNG)).toBe(0);
    expect(file.warnings).toEqual([]);
  });

  it('reads an archive whose entries are stored without compression', () => {
    const bytes = zipSync({ 'model.xml': strToU8(modelWithImages()) }, { level: 0 });
    expect(readArchimateFile(bytes).model.name).toBe('Images');
  });

  it('warns once for every image path without an image in the file', () => {
    const file = readArchimateFile(
      strToU8(modelWithImages('images/a.png', 'images/a.png', 'images/b.png')),
    );
    expect(file.warnings.map((warning) => [warning.code, warning.message])).toEqual([
      ['MissingImage', "The image 'images/a.png' is not in the file."],
      ['MissingImage', "The image 'images/b.png' is not in the file."],
    ]);
  });

  describe('archive errors', () => {
    it('rejects an archive without model.xml', () => {
      expect(errorsOf(zipSync({ 'images/a.png': PNG }))).toEqual([
        ['ArchiveError', 'The zip archive has no model.xml.'],
      ]);
    });

    it('recognises the three signatures that a zip archive starts with', () => {
      expect(isZip(new Uint8Array([0x50, 0x4b, 3, 4]))).toBe(true);
      expect(isZip(new Uint8Array([0x50, 0x4b, 5, 6]))).toBe(true);
      expect(isZip(new Uint8Array([0x50, 0x4b, 7, 8]))).toBe(true);
      expect(isZip(new Uint8Array([0x50, 0x4b, 3, 3]))).toBe(false);
      expect(isZip(strToU8('<?xml version="1.0"?>'))).toBe(false);
      expect(isZip(new Uint8Array(0))).toBe(false);
    });

    it('rejects an archive that cannot be read', () => {
      const [error] = errorsOf(strToU8('PK\u0003\u0004 not really a zip archive'));
      expect(error?.[0]).toBe('ArchiveError');
      expect(error?.[1]).toMatch(/^The zip archive cannot be read: /);
    });

    it('rejects an archive that is larger than the limit when unpacked, before unpacking it', () => {
      const bytes = zipSync({ 'model.xml': strToU8(modelWithImages()), 'images/a.png': PNG });
      expect(errorsOf(bytes, { maxUnpackedBytes: 1000 })).toEqual([
        ['ArchiveTooLarge', 'The archive is larger than 1000 bytes when unpacked.'],
      ]);
      // WebArchi's own limit, not Archi's: a caller answers its sentence (#294).
      let refused: unknown;
      try {
        readArchimateFile(bytes, { maxUnpackedBytes: 1000 });
      } catch (error) {
        refused = error;
      }
      expect((refused as ArchimateParseError).ownLimitMessage).toBe(
        'The archive is larger than 1000 bytes when unpacked.',
      );
    });

    it('goes by what an entry declares, before it unpacks or reads the entry', () => {
      // A few bytes that declare 3 GiB, and are no XML: refused for the size, not as XML, so
      // nothing of the entry was unpacked or parsed.
      const forged = withDeclaredSize(
        zipSync({ 'model.xml': strToU8('not XML') }),
        'model.xml',
        3 * 1024 * 1024 * 1024,
      );
      expect(forged.length).toBeLessThan(200);
      expect(errorsOf(forged, { maxUnpackedBytes: 32 * 1024 * 1024 })).toEqual([
        ['ArchiveTooLarge', 'The archive is larger than 33554432 bytes when unpacked.'],
      ]);
      expect(errorsOf(zipSync({ 'model.xml': strToU8('not XML') })).map(([code]) => code)).toEqual([
        'XmlError',
      ]);
    });

    it('counts the bytes of a stored entry that declares fewer than it holds (#294)', () => {
      // A stored entry is copied as it lies in the archive, whatever it declares.
      const model = strToU8(modelWithImages());
      const image = new Uint8Array(5000).fill(7);
      const forged = withDeclaredSize(
        zipSync({ 'model.xml': model, 'images/a.png': image }, { level: 0 }),
        'images/a.png',
        0,
      );
      // The reader of the archive gives all its bytes back, so they count.
      expect(readArchimateFile(forged).images.get('images/a.png')?.length).toBe(5000);
      expect(errorsOf(forged, { maxUnpackedBytes: model.length + 4999 })).toEqual([
        [
          'ArchiveTooLarge',
          `The archive is larger than ${String(model.length + 4999)} bytes when unpacked.`,
        ],
      ]);
      expect(readArchimateFile(forged, { maxUnpackedBytes: model.length + 5000 }).images.size).toBe(
        1,
      );
    });

    it('refuses a compressed entry whose stream holds more than it declares (#358)', () => {
      // The entry is inflated no further than it declares: what its stream holds beyond that
      // makes the archive a broken one, as no writer of an archive declares less than it packs.
      const model = strToU8(modelWithImages());
      const forged = withDeclaredSize(
        zipSync({ 'model.xml': model, 'images/a.png': new Uint8Array(100_000) }, { level: 9 }),
        'images/a.png',
        10,
      );
      expect(errorsOf(forged, { maxUnpackedBytes: model.length + 10 })).toEqual([
        [
          'ArchiveError',
          'The zip archive cannot be read: the entry images/a.png holds more than the 10 bytes it declares',
        ],
      ]);
      // With its true size it is read.
      const file = readArchimateFile(
        zipSync({ 'model.xml': model, 'images/a.png': new Uint8Array(100_000) }, { level: 9 }),
      );
      expect(file.images.get('images/a.png')?.length).toBe(100_000);
    });

    it('passes on the errors of the model in an archive', () => {
      const bytes = zipSync({ 'model.xml': strToU8(readArchiTestModel('compatibility2')) });
      expect(errorsOf(bytes).map(([code]) => code)).toEqual(['UnknownPackage', 'UnknownClass']);
    });
  });

  describe('encodings', () => {
    const xml = modelWithImages().replace('name="Images"', 'name="Café ☕"');

    it('reads UTF-8 with and without a byte order mark', () => {
      expect(readArchimateFile(strToU8(xml)).model.name).toBe('Café ☕');
      const withMark = new Uint8Array([0xef, 0xbb, 0xbf, ...strToU8(xml)]);
      expect(readArchimateFile(withMark).model.name).toBe('Café ☕');
    });

    it('reads UTF-16 with a byte order mark', () => {
      const utf16 = new Uint8Array(2 + xml.length * 2);
      utf16.set([0xff, 0xfe]);
      for (let index = 0; index < xml.length; index++) {
        const code = xml.charCodeAt(index);
        utf16[2 + index * 2] = code & 0xff;
        utf16[3 + index * 2] = code >> 8;
      }
      expect(readArchimateFile(utf16).model.name).toBe('Café ☕');
    });

    it('reads the encoding of the XML declaration', () => {
      const latin1 = modelWithImages()
        .replace('encoding="UTF-8"', 'encoding="ISO-8859-1"')
        .replace('name="Images"', 'name="Café"');
      const bytes = Uint8Array.from(latin1, (character) => character.charCodeAt(0));
      expect(readArchimateFile(bytes).model.name).toBe('Café');
    });

    it('rejects bytes that are not valid in the encoding, and unknown encodings', () => {
      const invalid = strToU8(xml);
      invalid[invalid.indexOf(0xc3)] = 0xff;
      expect(errorsOf(invalid)).toEqual([['XmlError', 'The file is not valid utf-8 text.']]);
      expect(errorsOf(strToU8(xml.replace('UTF-8', 'x-bogus')))).toEqual([
        ['XmlError', "The encoding 'x-bogus' is not supported."],
      ]);
    });
  });
});
