import { describe, expect, it } from 'vitest';

import { isExchangeXml, validateExchangeXml } from '../src/index.ts';
import { readArchiExchangeTestData } from './support.ts';

describe('validateExchangeXml', () => {
  it("accepts Archi's test files", () => {
    for (const name of ['Sample1.xml', 'bendpoint.test.xml']) {
      expect(validateExchangeXml(readArchiExchangeTestData(name))).toEqual({
        valid: true,
        issues: [],
      });
    }
  });

  it('names the line and the problem of an invalid file', () => {
    const text = readArchiExchangeTestData('Sample1.xml').replace(
      'xsi:type="BusinessRole"',
      'xsi:type="Nonsense"',
    );
    const validation = validateExchangeXml(text);
    expect(validation.valid).toBe(false);
    expect(validation.issues[0]).toMatchObject({ line: 5 });
    expect(validation.issues[0]?.message).toContain('Nonsense');
  });

  it('accepts an element of an unknown namespace in the metadata, as Archi does', () => {
    const text = readArchiExchangeTestData('Sample1.xml').replace(
      '<name xml:lang="en">Test</name>',
      '<name xml:lang="en">Test</name><metadata><schema>Dublin Core</schema><schemaversion>1.1</schemaversion><dc:title xmlns:dc="http://purl.org/dc/elements/1.1/">T</dc:title><x:other xmlns:x="urn:example">y</x:other></metadata>',
    );
    expect(validateExchangeXml(text)).toEqual({ valid: true, issues: [] });
  });

  it('refuses a file that is not well-formed', () => {
    const validation = validateExchangeXml('<model');
    expect(validation.valid).toBe(false);
    expect(validation.issues.length).toBeGreaterThan(0);
  });
});

describe('validateExchangeXml on a hostile file (issue #326)', () => {
  const NAMESPACE = 'http://www.opengroup.org/xsd/archimate/3.0/';
  const withDoctype = (declarations: string, name: string) =>
    `<?xml version="1.0"?><!DOCTYPE model [${declarations}]>` +
    `<model xmlns="${NAMESPACE}" identifier="id-1"><name>${name}</name></model>`;

  it('refuses a DOCTYPE with an entity that the text uses, where libxml2 raises its base error', () => {
    // libxml2 cannot validate the document and raises XmlError itself, not the subclass with the
    // details of a file's errors: it was thrown on, and the import answered 500.
    const validation = validateExchangeXml(withDoctype('<!ENTITY a "x">', '&a;'));
    expect(validation.valid).toBe(false);
    expect(validation.issues).toEqual([
      { message: 'The file cannot be validated: Invalid input or internal error' },
    ]);
  });

  it('loads no external entity, not even a file that the validator holds itself', () => {
    // The XSDs are served to libxml2 from memory under their file names, so an entity can name
    // one; nothing else is within reach.
    const validation = validateExchangeXml(withDoctype('<!ENTITY a SYSTEM "dc.xsd">', '&a;'));
    expect(validation.valid).toBe(false);
    expect(JSON.stringify(validation.issues)).not.toContain('schema');
  });

  it('refuses an entity that expands to a billion characters, without expanding it', () => {
    const levels = Array.from({ length: 9 }, (_, index) => {
      const name = String.fromCharCode(97 + index);
      const below = index === 0 ? 'xxxxxxxxxx' : `&${String.fromCharCode(96 + index)};`.repeat(10);
      return `<!ENTITY ${name} "${below}">`;
    }).join('');
    const start = performance.now();
    const validation = validateExchangeXml(withDoctype(levels, '&i;'));
    expect(validation.valid).toBe(false);
    expect(validation.issues.length).toBeGreaterThan(0);
    expect(performance.now() - start).toBeLessThan(5000);
  });

  it.each([
    ['an entity that is not declared', '<model xmlns="urn:x">&a;</model>'],
    ['no text at all', ''],
    ['a character that XML cannot hold', '<model xmlns="urn:x">\u0000</model>'],
    ['an unpaired surrogate', '<model xmlns="urn:x">\ud800</model>'],
    ['text that is no XML', 'PK\u0003\u0004 not xml'],
  ])('answers a verdict, and never throws, for %s', (_what, text) => {
    const validation = validateExchangeXml(text);
    expect(validation.valid).toBe(false);
    expect(validation.issues.length).toBeGreaterThan(0);
  });
});

describe('isExchangeXml', () => {
  it('recognises the root of an exchange file, with or without a prefix', () => {
    expect(isExchangeXml(readArchiExchangeTestData('Sample1.xml'))).toBe(true);
    expect(
      isExchangeXml(
        '<?xml version="1.0"?>\n<!-- c --><a:model xmlns:a="http://www.opengroup.org/xsd/archimate/3.0/" identifier="m"/>',
      ),
    ).toBe(true);
  });

  it('does not take an .archimate file or another document for one', () => {
    expect(
      isExchangeXml(
        '<?xml version="1.0" encoding="UTF-8"?>\n<archimate:model xmlns:archimate="http://www.archimatetool.com/archimate" name="M"/>',
      ),
    ).toBe(false);
    expect(isExchangeXml('<model xmlns="urn:other"/>')).toBe(false);
    expect(isExchangeXml('<models xmlns="http://www.opengroup.org/xsd/archimate/3.0/"/>')).toBe(
      false,
    );
  });

  it('reads the namespace of the root alone, behind every kind of part that may come before it', () => {
    const model = '<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/"/>';
    expect(isExchangeXml(`\uFEFF<?xml version="1.0"?><?a b>c?><!-- <d> -->\n${model}`)).toBe(true);
    expect(isExchangeXml(`<!-- ${model} --><model xmlns="urn:other"/>`)).toBe(false);
    // The name of the declaration is the root's own prefix, letter by letter, and a value that
    // reads like a declaration is none.
    const namespace = 'http://www.opengroup.org/xsd/archimate/3.0/';
    expect(isExchangeXml(`<a.b:model xmlns:a.b='${namespace}'/>`)).toBe(true);
    expect(isExchangeXml(`<a.b:model xmlns:aXb="${namespace}"/>`)).toBe(false);
    expect(isExchangeXml(`<model name=' xmlns="${namespace}"'/>`)).toBe(false);
    // Another root that holds a model of the format.
    expect(isExchangeXml(`<!-- a --><b><!-- c -->${model}</b>`)).toBe(false);
    // The format has no document type declaration.
    expect(isExchangeXml(`<!DOCTYPE model>${model}`)).toBe(false);
  });

  it('walks once over the parts before the root, and over its start tag', () => {
    // Both take some milliseconds. The limit is far above that, for a busy machine.
    const started = performance.now();
    expect(isExchangeXml(`${'<?x?>'.repeat(28)}<other/>`)).toBe(false);
    expect(isExchangeXml(`<${'.'.repeat(20_000)}:model${' xmlns:'.repeat(300_000)}>`)).toBe(false);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
