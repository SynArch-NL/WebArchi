// WebArchi's tests of the templates: Archi has no tests of its templates plug-in. The installed
// template of Archi's plug-in is read as Archi made it.

import { readFileSync } from 'node:fs';

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { MAX_ARCHIVE_ENTRIES, loadArchimateFile, writeArchimateFile } from '@webarchi/archimate-io';
import { declaringEntries, withDeclaredCount } from '@webarchi/archimate-io/testing';
import { checkModel, visitModel, type ArchimateModel } from '@webarchi/core';

import {
  TEMPLATE_MESSAGES,
  TemplateReadError,
  isTemplateFile,
  keyThumbnailNumber,
  modelFromTemplate,
  readManifest,
  readTemplate,
  thumbnailNumberOf,
  thumbnailPath,
  writeManifest,
  writeTemplate,
} from '../src/index.ts';
import { archisurance, kitchenSink, sequentialIds } from './support.ts';

const INSTALLED = new URL(
  '../../../archi-master/com.archimatetool.templates/templates/customizable-report.architemplate',
  import.meta.url,
);

function installed(): Uint8Array {
  return new Uint8Array(readFileSync(INSTALLED));
}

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

function failure(run: () => unknown): TemplateReadError {
  try {
    run();
  } catch (error: unknown) {
    if (error instanceof TemplateReadError) {
      return error;
    }
    throw error;
  }
  throw new Error('No TemplateReadError');
}

function idsOf(model: ArchimateModel): string[] {
  const ids: string[] = [];
  visitModel(model, (object) => {
    const { id } = object as { readonly id?: unknown };
    if (typeof id === 'string') {
      ids.push(id);
    }
  });
  return ids;
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

describe('readTemplate', () => {
  it("reads Archi's installed template: the manifest, the thumbnails, and the model", () => {
    const template = readTemplate(installed());
    expect(template.manifest).toEqual({
      name: 'Customizable Report (with tag support)',
      description:
        'This template contains properties used to tune the "Customizable Report".\n\nThe view "_READ_ME_" contains documentation.',
      keyThumbnail: 'Thumbnails/1.png',
    });
    expect(keyThumbnailNumber(template.manifest)).toBe(1);
    expect([...template.thumbnails.keys()]).toEqual([2, 1]);
    expect(template.thumbnails.get(1)?.length).toBe(154120);
    const loaded = loadArchimateFile(template.modelFile);
    expect(loaded.modelCheck).toEqual([]);
    // The model of Archi's template has no name: a new model is called "(new) ".
    expect(loaded.model.name).toBe('');
    expect(loaded.model.properties.length).toBeGreaterThan(0);
  });

  it('writes the manifest as Archi does, byte for byte', () => {
    const original = new TextDecoder().decode(unzipSync(installed())['manifest.xml']);
    const manifest = readManifest(original);
    const timestamp = /timestamp="(\d+)"/.exec(original)?.[1];
    expect(writeManifest(manifest, Number(timestamp))).toBe(original);
  });

  it('refuses what is not a template, with Archi messages where Archi has them', () => {
    const zip = (entries: Record<string, string>) =>
      zipSync(
        Object.fromEntries(Object.entries(entries).map(([name, text]) => [name, strToU8(text)])),
      );
    expect(failure(() => readTemplate(strToU8('<model/>'))).code).toBe('NotATemplate');
    expect(failure(() => readTemplate(zip({ 'model.archimate': '<x/>' }))).message).toBe(
      TEMPLATE_MESSAGES.manifestMissing,
    );
    const wrong = failure(() =>
      readTemplate(zip({ 'manifest.xml': '<manifest type="canvas"/>', 'model.archimate': '' })),
    );
    expect([wrong.code, wrong.message]).toEqual(['WrongFormat', 'Wrong template format.']);
    expect(failure(() => readTemplate(zip({ 'manifest.xml': '<manifest' }))).code).toBe(
      'ManifestInvalid',
    );
    expect(failure(() => readTemplate(zip({ 'manifest.xml': '<manifest/>' }))).code).toBe(
      'ModelMissing',
    );
    // A manifest that nests deeper than the readers' limit (#290).
    const deep = `<manifest>${'<a>'.repeat(300)}${'</a>'.repeat(300)}</manifest>`;
    expect(failure(() => readTemplate(zip({ 'manifest.xml': deep }))).code).toBe('ManifestInvalid');
    expect(failure(() => readTemplate(installed(), { maxUnpackedBytes: 1000 })).code).toBe(
      'TemplateTooLarge',
    );
  });

  it('counts the bytes of a stored entry that declares fewer than it holds (#294)', () => {
    // A stored entry is copied as it lies in the archive, whatever it declares.
    const manifest = strToU8('<manifest type="model"><name>T</name></manifest>');
    const model = new Uint8Array(5000).fill(32);
    const forged = withDeclaredSize(
      zipSync({ 'manifest.xml': manifest, 'model.archimate': model }, { level: 0 }),
      'model.archimate',
      0,
    );

    expect(readTemplate(forged).modelFile.length).toBe(5000);
    expect(
      failure(() => readTemplate(forged, { maxUnpackedBytes: manifest.length + 4999 })).code,
    ).toBe('TemplateTooLarge');
    expect(
      readTemplate(forged, { maxUnpackedBytes: manifest.length + 5000 }).modelFile.length,
    ).toBe(5000);
  });

  it('inflates an entry no further than it declares (#358)', () => {
    // The model entry's stream holds 100,000 bytes and declares 10: the template is broken, and
    // is refused once its stream passes the declaration, not inflated to its end.
    const manifest = strToU8('<manifest type="model"><name>T</name></manifest>');
    const forged = withDeclaredSize(
      zipSync(
        { 'manifest.xml': manifest, 'model.archimate': new Uint8Array(100_000) },
        { level: 9 },
      ),
      'model.archimate',
      10,
    );
    const refused = failure(() => readTemplate(forged));
    expect([refused.code, refused.message]).toEqual([
      'NotATemplate',
      'The template cannot be read: the entry model.archimate holds more than the 10 bytes it declares',
    ]);
  });

  it('refuses a template that declares more entries than are read, before walking them (#358)', () => {
    const message = `The template has more than ${String(MAX_ARCHIVE_ENTRIES)} entries.`;
    // Four billion entries declared by some hundred bytes, which the detection of a template and
    // the reader walked one by one.
    const declaring = declaringEntries(2 ** 32 - 1);
    const started = performance.now();
    const refused = failure(() => readTemplate(declaring));
    expect([refused.code, refused.message]).toEqual(['TemplateTooLarge', message]);
    expect(isTemplateFile(declaring)).toBe(false);
    expect(performance.now() - started).toBeLessThan(2_000);
    // A template whose end record declares 65,535 entries.
    const template = withDeclaredCount(installed(), 0xffff);
    expect(failure(() => readTemplate(template)).code).toBe('TemplateTooLarge');
    expect(isTemplateFile(template)).toBe(false);
  });

  it('reads a manifest without a type, name, or description, as from Archi before 2.1', () => {
    expect(readManifest('<manifest/>')).toEqual({ name: '', description: '' });
    expect(readManifest('<manifest><description>D</description></manifest>')).toEqual({
      name: '',
      description: 'D',
    });
  });

  it('takes only the numbered thumbnails, as Archi shows them', () => {
    expect(thumbnailNumberOf('Thumbnails/1.png')).toBe(1);
    expect(thumbnailNumberOf('Thumbnails/12.png')).toBe(12);
    for (const path of [
      'Thumbnails/01.png',
      'Thumbnails/a.png',
      'images/1.png',
      'Thumbnails/1.PNG',
    ]) {
      expect(thumbnailNumberOf(path)).toBeUndefined();
    }
    expect(thumbnailPath(3)).toBe('Thumbnails/3.png');
    expect(
      keyThumbnailNumber({ name: '', description: '', keyThumbnail: 'Thumbnails/7.png' }),
    ).toBe(7);
    expect(keyThumbnailNumber({ name: '', description: '' })).toBeUndefined();
  });
});

describe('writeTemplate', () => {
  it('writes the manifest, the thumbnails, then the model, and reads back the same', () => {
    const model = archisurance();
    const modelFile = writeArchimateFile(model);
    const thumbnails = new Map([
      [1, PNG],
      [2, PNG.slice(0, 9)],
    ]);
    const manifest = {
      name: 'T <&>',
      description: 'Line 1\nLine 2',
      keyThumbnail: 'Thumbnails/1.png',
    };
    const bytes = writeTemplate({ manifest, modelFile, thumbnails }, { timestamp: 1700000000000 });
    expect(Object.keys(unzipSync(bytes))).toEqual([
      'manifest.xml',
      'Thumbnails/1.png',
      'Thumbnails/2.png',
      'model.archimate',
    ]);
    expect(new TextDecoder().decode(unzipSync(bytes)['manifest.xml'])).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<manifest type="model" timestamp="1700000000000">',
        '  <name>T &lt;&amp;&gt;</name>',
        '  <description>Line 1\r\nLine 2</description>',
        '  <key-thumbnail>Thumbnails/1.png</key-thumbnail>',
        '</manifest>',
        '',
      ].join('\r\n'),
    );
    const read = readTemplate(bytes);
    expect(read.manifest).toEqual(manifest);
    expect(read.thumbnails).toEqual(thumbnails);
    expect(read.modelFile).toEqual(modelFile);
    expect(
      writeTemplate({ manifest, modelFile, thumbnails }, { timestamp: 1700000000000 }),
    ).toEqual(bytes);
    expect(isTemplateFile(bytes)).toBe(true);
  });

  it('leaves the key thumbnail out of the manifest when it has none', () => {
    expect(writeManifest({ name: 'N', description: '' }, 5)).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\r\n<manifest type="model" timestamp="5">\r\n  <name>N</name>\r\n  <description />\r\n</manifest>\r\n',
    );
  });

  it('tells a template from a .archimate archive and from plain XML', () => {
    expect(isTemplateFile(installed())).toBe(true);
    expect(
      isTemplateFile(zipSync({ 'model.xml': strToU8('<x/>'), 'manifest.xml': strToU8('') })),
    ).toBe(false);
    expect(isTemplateFile(strToU8('<?xml version="1.0"?>'))).toBe(false);
  });
});

describe('modelFromTemplate', () => {
  it.each([
    ['Archisurance', archisurance],
    ['the kitchen sink', kitchenSink],
  ])('gives %s new IDs and the name "(new) <name>", and it passes the model checker', (_, load) => {
    const original = load();
    const template = readTemplate(
      writeTemplate({
        manifest: { name: original.name, description: original.purpose },
        modelFile: writeArchimateFile(original),
        thumbnails: new Map(),
      }),
    );
    const model = modelFromTemplate(
      loadArchimateFile(template.modelFile).model,
      sequentialIds('t-'),
    );
    expect(model.name).toBe(`(new) ${original.name}`);
    expect(checkModel(model)).toEqual([]);
    const before = idsOf(original);
    const after = idsOf(model);
    expect(after).toHaveLength(before.length);
    expect(after.filter((id) => before.includes(id))).toEqual([]);
  });
});
