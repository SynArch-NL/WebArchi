import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { createModel, createObject, type ArchimateModel } from '@webarchi/core';

import { exchangeId, validateExchangeXml, writeExchangeXml } from '../src/index.ts';
import { smallModel } from './small-model.ts';
import { archisurance, kitchenSink } from './support.ts';

const SMALL_MODEL_XML = readFileSync(
  new URL('./fixtures/small-model.xml', import.meta.url),
  'utf8',
);

function withViews(model: ArchimateModel, views: ArchimateModel['folders'][number]['elements']) {
  return {
    ...model,
    folders: model.folders.map((folder) =>
      folder.type === 'diagrams' ? { ...folder, elements: views } : folder,
    ),
  };
}

describe('writeExchangeXml', () => {
  it('writes every part in the order and form of Archi', () => {
    // The fixture was checked line by line against XMLModelExporter; workset 13 of iteration 17
    // compares exports with those of Archi's command line.
    const xml = writeExchangeXml(smallModel(), {
      language: 'en',
      organizations: true,
      metadata: { title: 'T', creator: 'C' },
      lineSeparator: '\n',
    });
    expect(xml).toBe(SMALL_MODEL_XML);
  });

  it('writes CRLF by default, as JDOM does on every platform', () => {
    const xml = writeExchangeXml(smallModel());
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\r\n<model ')).toBe(true);
    expect(xml.endsWith('</model>\r\n')).toBe(true);
    expect(xml.replace(/\r\n/g, '')).not.toMatch(/\n/);
  });

  it('writes no language, organizations, or metadata unless asked', () => {
    const xml = writeExchangeXml(smallModel(), { lineSeparator: '\n' });
    expect(xml).not.toContain('xml:lang');
    expect(xml).not.toContain('<organizations>');
    expect(xml).not.toContain('xmlns:dc');
    expect(xml).not.toContain('<metadata>');
    expect(xml).toContain(
      'xsi:schemaLocation="http://www.opengroup.org/xsd/archimate/3.0/ http://www.opengroup.org/xsd/archimate/3.1/archimate3_Diagram.xsd"',
    );
  });

  it("writes the Dublin Core terms in the order of Archi's dialog, leaving out empty ones", () => {
    const xml = writeExchangeXml(smallModel(), {
      metadata: { rights: 'R', title: 'T', subject: '' },
      lineSeparator: '\n',
    });
    expect(xml).toContain(
      '<metadata>\n    <schema>Dublin Core</schema>\n    <schemaversion>1.1</schemaversion>\n    <dc:title>T</dc:title>\n    <dc:rights>R</dc:rights>\n  </metadata>',
    );
  });

  it('prefixes IDs that start with a digit', () => {
    expect(exchangeId('11f5304f')).toBe('id-11f5304f');
    expect(exchangeId('id-11f5304f')).toBe('id-11f5304f');
    expect(exchangeId('a1')).toBe('a1');
  });

  it('writes the empty model with its mandatory name only', () => {
    const model = { ...createModel(''), id: 'empty' };
    const xml = writeExchangeXml(model, { lineSeparator: '\n' });
    expect(xml).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.opengroup.org/xsd/archimate/3.0/ http://www.opengroup.org/xsd/archimate/3.1/archimate3_Diagram.xsd" identifier="empty">\n  <name />\n</model>\n',
    );
  });

  it('escapes text and attributes as JDOM, and writes characters beyond the BMP as references', () => {
    const base = createModel('A <b> & "c" \u{1F600}');
    const element = createObject('BusinessActor', { id: 'x', name: 'Tab\there' });
    const model = {
      ...base,
      id: 'm"1',
      folders: base.folders.map((folder) =>
        folder.type === 'business' ? { ...folder, elements: [element] } : folder,
      ),
    };
    const xml = writeExchangeXml(model, { lineSeparator: '\n' });
    expect(xml).toContain('identifier="m&quot;1"');
    expect(xml).toContain('<name>A &lt;b&gt; &amp; "c" &#x1f600;</name>');
    expect(xml).toContain('<name>Tab\there</name>');
  });

  it('leaves out sketch views, and writes a reference to one as a label', () => {
    const base = createModel('M');
    const sketch = createObject('SketchModel', { id: 's1', name: 'Sketch' });
    const reference = createObject('DiagramModelReference', {
      id: 'ref',
      referencedModel: 's1',
      bounds: createObject('Bounds', { x: 0, y: 0, width: 120, height: 55 }),
    });
    const archimateView = createObject('ArchimateDiagramModel', {
      id: 'v',
      name: 'V',
      children: [reference],
    });
    const xml = writeExchangeXml(withViews(base, [sketch, archimateView]), {
      organizations: true,
      lineSeparator: '\n',
    });
    expect(xml).not.toContain('identifier="s1"');
    expect(xml).not.toContain('identifierRef="s1"');
    expect(xml).toContain('<node identifier="ref" xsi:type="Label" x="0" y="0" w="120" h="55">');
    expect(xml).toContain('<label>Sketch</label>');
    expect(xml).not.toContain('<viewRef');
  });

  it('writes a reference to an ArchiMate view with its name and viewRef', () => {
    const base = createModel('M');
    const target = createObject('ArchimateDiagramModel', { id: 't', name: 'Target' });
    const reference = createObject('DiagramModelReference', {
      id: 'ref',
      referencedModel: 't',
      bounds: createObject('Bounds', { x: 0, y: 0, width: 120, height: 55 }),
    });
    const view = createObject('ArchimateDiagramModel', {
      id: 'v',
      name: 'V',
      children: [reference],
    });
    const xml = writeExchangeXml(withViews(base, [target, view]), { lineSeparator: '\n' });
    expect(xml).toContain('<label>Target</label>');
    expect(xml).toContain('<viewRef ref="t" />');
  });

  it('writes a group with its bounds before its type, its label, and its children', () => {
    const base = createModel('M');
    const group = createObject('DiagramModelGroup', {
      id: 'g',
      name: 'G',
      documentation: 'D',
      bounds: createObject('Bounds', { x: 10, y: 10, width: 400, height: 140 }),
      children: [
        createObject('DiagramModelNote', {
          id: 'n',
          bounds: createObject('Bounds', { x: 20, y: 30, width: 185, height: 80 }),
        }),
      ],
    });
    const view = createObject('ArchimateDiagramModel', { id: 'v', name: 'V', children: [group] });
    const xml = writeExchangeXml(withViews(base, [view]), { lineSeparator: '\n' });
    expect(xml).toContain(
      '<node identifier="g" x="10" y="10" w="400" h="140" xsi:type="Container">\n          <label>G</label>\n          <documentation>D</documentation>\n          <style>\n            <fillColor r="210" g="215" b="215" a="100" />',
    );
    expect(xml).toContain('<node identifier="n" xsi:type="Label" x="30" y="40" w="185" h="80">');
  });

  it('writes absolute bendpoints shifted by the negative offset, none for a connection to a connection', () => {
    const base = createModel('M');
    const a = createObject('BusinessActor', { id: 'a' });
    const b = createObject('BusinessRole', { id: 'b' });
    const r = createObject('AssignmentRelationship', { id: 'r', source: 'a', target: 'b' });
    const line = createObject('DiagramModelConnection', {
      id: 'line',
      source: 'n',
      target: 'c',
      lineWidth: 2,
      bendpoints: [
        createObject('DiagramModelBendpoint', { startX: 0, startY: 0, endX: 0, endY: 0 }),
      ],
    });
    const objectA = createObject('DiagramModelArchimateObject', {
      id: 'oa',
      archimateElement: 'a',
      bounds: createObject('Bounds', { x: -50, y: 0, width: 100, height: 50 }),
      sourceConnections: [
        createObject('DiagramModelArchimateConnection', {
          id: 'c',
          archimateRelationship: 'r',
          source: 'oa',
          target: 'ob',
          targetConnections: ['line'],
          bendpoints: [
            createObject('DiagramModelBendpoint', {
              startX: 100,
              startY: -10,
              endX: -50,
              endY: -10,
            }),
          ],
        }),
      ],
    });
    const objectB = createObject('DiagramModelArchimateObject', {
      id: 'ob',
      archimateElement: 'b',
      bounds: createObject('Bounds', { x: 150, y: 0, width: 100, height: 50 }),
      targetConnections: ['c'],
    });
    const noteObject = createObject('DiagramModelNote', {
      id: 'n',
      bounds: createObject('Bounds', { x: 0, y: 100, width: 100, height: 50 }),
      sourceConnections: [line],
    });
    const view = createObject('ArchimateDiagramModel', {
      id: 'v',
      name: 'V',
      children: [objectA, objectB, noteObject],
    });
    const model = {
      ...withViews(base, [view]),
      folders: withViews(base, [view]).folders.map((folder) =>
        folder.type === 'business'
          ? { ...folder, elements: [a, b] }
          : folder.type === 'relations'
            ? { ...folder, elements: [r] }
            : folder,
      ),
    };
    const xml = writeExchangeXml(model, { lineSeparator: '\n' });
    // The bendpoint: from the source centre (0, 25) + (100, -10) and the target centre (200, 25)
    // + (-50, -10), half each: (125, 15); the offset is (-50, 0).
    expect(xml).toContain('<node identifier="oa" elementRef="a" xsi:type="Element" x="0" y="0"');
    expect(xml).toContain('<bendpoint x="175" y="15" />');
    expect(xml).toContain(
      '<connection identifier="line" xsi:type="Line" source="n" target="c">\n          <style lineWidth="2">\n            <lineColor r="0" g="0" b="0" />',
    );
    expect(xml.split('<bendpoint ')).toHaveLength(2);
  });

  it('writes valid files of Archisurance and the kitchen sink', async () => {
    for (const model of [archisurance(), kitchenSink()]) {
      const xml = writeExchangeXml(model, { language: 'en', organizations: true });
      const validation = await validateExchangeXml(xml);
      expect(validation.issues).toEqual([]);
    }
  });
});
