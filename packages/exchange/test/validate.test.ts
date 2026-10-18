import { describe, expect, it } from 'vitest';

import { isExchangeXml, validateExchangeXml } from '../src/index.ts';
import { readArchiExchangeTestData } from './support.ts';

describe('validateExchangeXml', () => {
  it("accepts Archi's test files", async () => {
    for (const name of ['Sample1.xml', 'bendpoint.test.xml']) {
      expect(await validateExchangeXml(readArchiExchangeTestData(name))).toEqual({
        valid: true,
        issues: [],
      });
    }
  });

  it('names the line and the problem of an invalid file', async () => {
    const text = readArchiExchangeTestData('Sample1.xml').replace(
      'xsi:type="BusinessRole"',
      'xsi:type="Nonsense"',
    );
    const validation = await validateExchangeXml(text);
    expect(validation.valid).toBe(false);
    expect(validation.issues[0]).toMatchObject({ line: 5 });
    expect(validation.issues[0]?.message).toContain('Nonsense');
  });

  it('accepts an element of an unknown namespace in the metadata, as Archi does', async () => {
    const text = readArchiExchangeTestData('Sample1.xml').replace(
      '<name xml:lang="en">Test</name>',
      '<name xml:lang="en">Test</name><metadata><schema>Dublin Core</schema><schemaversion>1.1</schemaversion><dc:title xmlns:dc="http://purl.org/dc/elements/1.1/">T</dc:title><x:other xmlns:x="urn:example">y</x:other></metadata>',
    );
    expect(await validateExchangeXml(text)).toEqual({ valid: true, issues: [] });
  });

  it('refuses a file that is not well-formed', async () => {
    const validation = await validateExchangeXml('<model');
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
});
