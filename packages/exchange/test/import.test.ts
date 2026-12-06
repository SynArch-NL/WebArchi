import { MAX_XML_DEPTH } from '@webarchi/archimate-io';
import { describe, expect, it } from 'vitest';

import {
  checkModel,
  createObject,
  visitModel,
  type ArchimateDiagramModel,
  type ArchimateModel,
  type DiagramModelArchimateObject,
  type Folder,
} from '@webarchi/core';

import {
  ExchangeImportError,
  XmlReadError,
  nestsTooDeep,
  parseExchangeXml,
  readXml,
  writeExchangeXml,
} from '../src/index.ts';
import { smallModel } from './small-model.ts';
import { archisurance, kitchenSink, sequentialIds } from './support.ts';

const HEAD =
  '<?xml version="1.0" encoding="UTF-8"?><model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="m">';

function file(body: string): string {
  return `${HEAD}${body}</model>`;
}

const TWO_ELEMENTS = `<elements>
  <element identifier="a" xsi:type="BusinessActor"><name>A</name></element>
  <element identifier="b" xsi:type="BusinessRole"><name>B</name></element>
</elements>`;

function folder(model: ArchimateModel, type: string): Folder {
  const found = model.folders.find((candidate) => candidate.type === type);
  if (found === undefined) {
    throw new Error(`no ${type} folder`);
  }
  return found;
}

function views(model: ArchimateModel): ArchimateDiagramModel[] {
  const list: ArchimateDiagramModel[] = [];
  visitModel(folder(model, 'diagrams'), (object) => {
    if (object.eClass === 'ArchimateDiagramModel') {
      list.push(object);
    }
  });
  return list;
}

function importError(text: string): ExchangeImportError {
  try {
    parseExchangeXml(text);
  } catch (error) {
    if (error instanceof ExchangeImportError) {
      return error;
    }
    throw error;
  }
  throw new Error('no error');
}

describe('parseExchangeXml', () => {
  it('reads what it wrote of the small model', () => {
    const model = parseExchangeXml(
      writeExchangeXml(smallModel(), { language: 'en', organizations: true }),
      { newId: sequentialIds() },
    );
    expect(checkModel(model)).toEqual([]);
    expect(model).toMatchObject({ id: 'id-1model', name: 'Model & "Co"', purpose: 'P & <q>' });
    expect(model.properties).toEqual([{ eClass: 'Property', key: 'k', value: 'v' }]);
    const [actor, role] = folder(model, 'business').elements;
    // Names are normalised, documentation keeps its line breaks.
    expect(actor).toMatchObject({
      id: 'id-1actor',
      name: 'Actor',
      documentation: 'Line 1\r\nLine 2',
    });
    expect(model.profiles).toMatchObject([{ name: 'Customer', conceptType: 'BusinessActor' }]);
    expect(actor).toMatchObject({ profiles: [model.profiles[0]?.id] });
    expect(actor && 'properties' in actor ? actor.properties : []).toEqual([
      { eClass: 'Property', key: 'Owner', value: 'Me' },
    ]);
    expect(role).toMatchObject({ id: 'role', name: 'Role' });
    expect(folder(model, 'other').elements).toMatchObject([{ eClass: 'Junction', type: 'or' }]);
    expect(folder(model, 'relations').elements).toMatchObject([
      { eClass: 'AccessRelationship', accessType: 1, source: 'id-1actor', target: 'role' },
      { eClass: 'AssociationRelationship', directed: true },
      { eClass: 'InfluenceRelationship', strength: '++' },
    ]);
    const [view] = views(model);
    expect(view).toMatchObject({ id: 'v1', name: 'View', viewpoint: 'layered' });
    const [outer, note] = view?.children ?? [];
    // Back to relative bounds, without the negative offset that the export added.
    expect(outer).toMatchObject({
      id: 'o1',
      bounds: { x: 30, y: 20, width: 120, height: 55 },
      fillColor: '#ff0000',
      alpha: 128,
    });
    expect(outer).not.toHaveProperty('font');
    const inner = (outer as DiagramModelArchimateObject).children[0];
    expect(inner).toMatchObject({
      id: 'o2',
      bounds: { x: 5, y: 5, width: 50, height: 20 },
      font: '1|Arial|11.0|1|',
    });
    // The fill colour that the export wrote is Archi's default, so nothing is stored.
    expect(inner).not.toHaveProperty('fillColor');
    expect(note).toMatchObject({ eClass: 'DiagramModelNote', content: 'A note', textAlignment: 1 });
    // The nested connection that the export left out is made again.
    const nested = (outer as DiagramModelArchimateObject).sourceConnections;
    expect(nested).toMatchObject([
      { eClass: 'DiagramModelArchimateConnection', archimateRelationship: 'r1', source: 'o1' },
    ]);
    expect(nested[0]?.id).toMatch(/^new-\d+$/);
    expect(inner).toMatchObject({ targetConnections: [nested[0]?.id] });
  });

  it('takes the text in the language asked, else the first', () => {
    const text = file(`<name xml:lang="nl">Model</name><name xml:lang="en">Model EN</name>
      <elements><element identifier="a" xsi:type="BusinessActor"><name>Only</name></element></elements>`);
    expect(parseExchangeXml(text).name).toBe('Model EN');
    expect(parseExchangeXml(text, { language: 'nl' }).name).toBe('Model');
    expect(parseExchangeXml(text, { language: 'fr' }).name).toBe('Model');
  });

  it('builds the folders of the organizations, and keeps concepts in their default top folder', () => {
    const text = file(`<name>M</name>${TWO_ELEMENTS}
      <organizations>
        <item><label>Business</label><documentation>The business</documentation>
          <item><label>Actors</label><documentation>Who</documentation><item identifierRef="a"/></item>
          <item><label>Empty</label></item>
        </item>
        <item><label>Mine</label><item identifierRef="b"/></item>
        <item><label>Lost</label><item><label>Gone</label></item></item>
      </organizations>`);
    const model = parseExchangeXml(text);
    const business = folder(model, 'business');
    expect(business.documentation).toBe('The business');
    expect(business.elements).toEqual([]);
    expect(business.folders.map((sub) => [sub.name, sub.documentation])).toEqual([
      ['Actors', 'Who'],
      ['Empty', ''],
      ['Mine', ''],
    ]);
    expect(business.folders[0]?.elements.map((element) => element.id)).toEqual(['a']);
    // A top item that names no top folder of Archi is a folder in the object's default folder.
    expect(business.folders[2]?.elements.map((element) => element.id)).toEqual(['b']);
    // An empty folder under such an item is lost, as in Archi.
    expect(JSON.stringify(model)).not.toContain('Gone');
  });

  it('turns attachments into bendpoints at their midpoints', () => {
    const text = file(`<name>M</name>${TWO_ELEMENTS}
      <relationships><relationship identifier="r" source="a" target="b" xsi:type="Assignment"/></relationships>
      <views><diagrams><view identifier="v" xsi:type="Diagram"><name>V</name>
        <node identifier="na" elementRef="a" xsi:type="Element" x="0" y="0" w="100" h="50"/>
        <node identifier="nb" elementRef="b" xsi:type="Element" x="300" y="0" w="100" h="50"/>
        <connection identifier="c" relationshipRef="r" xsi:type="Relationship" source="na" target="nb">
          <sourceAttachment x="100" y="25"/>
          <bendpoint x="200" y="100"/>
          <targetAttachment x="300" y="25"/>
        </connection>
      </view></diagrams></views>`);
    const [view] = views(parseExchangeXml(text));
    const source = view?.children[0] as DiagramModelArchimateObject;
    // (150, 62), then (200, 100), then (250, 62), each from the centres (50, 25) and (350, 25).
    expect(source.sourceConnections[0]?.bendpoints).toMatchObject([
      { startX: 100, startY: 37, endX: -200, endY: 37 },
      { startX: 150, startY: 75, endX: -150, endY: 75 },
      { startX: 200, startY: 37, endX: -100, endY: 37 },
    ]);
  });

  it('sets the ends of a relationship to the objects that its connection joins, as connect does', () => {
    const text = file(`<name>M</name><elements>
        <element identifier="a" xsi:type="BusinessActor"><name>A</name></element>
        <element identifier="b" xsi:type="BusinessRole"><name>B</name></element>
        <element identifier="c" xsi:type="BusinessRole"><name>C</name></element>
      </elements>
      <relationships><relationship identifier="r" source="a" target="b" xsi:type="Assignment"/></relationships>
      <views><diagrams><view identifier="v" xsi:type="Diagram"><name>V</name>
        <node identifier="na" elementRef="a" xsi:type="Element" x="0" y="0" w="100" h="50"/>
        <node identifier="nc" elementRef="c" xsi:type="Element" x="300" y="0" w="100" h="50"/>
        <connection identifier="x" relationshipRef="r" xsi:type="Relationship" source="na" target="nc"/>
      </view></diagrams></views>`);
    const model = parseExchangeXml(text);
    expect(folder(model, 'relations').elements[0]).toMatchObject({ source: 'a', target: 'c' });
  });

  it('drops a line between two element objects, as Archi does', () => {
    const text = file(`<name>M</name>${TWO_ELEMENTS}
      <views><diagrams><view identifier="v" xsi:type="Diagram"><name>V</name>
        <node identifier="na" elementRef="a" xsi:type="Element" x="0" y="0" w="100" h="50"/>
        <node identifier="nb" elementRef="b" xsi:type="Element" x="300" y="0" w="100" h="50"/>
        <node identifier="n" xsi:type="Label" x="0" y="200" w="100" h="50"><label>Note</label></node>
        <connection identifier="x" xsi:type="Line" source="na" target="nb"/>
        <connection identifier="y" xsi:type="Line" source="n" target="nb"/>
      </view></diagrams></views>`);
    const model = parseExchangeXml(text);
    expect(checkModel(model)).toEqual([]);
    const [view] = views(model);
    expect(view?.children[0]).toMatchObject({ sourceConnections: [] });
    expect(view?.children[2]).toMatchObject({ sourceConnections: [{ id: 'y' }] });
  });

  it('reads groups, view references, and nodes with children as groups', () => {
    const text = file(`<name>M</name>${TWO_ELEMENTS}
      <views><diagrams>
        <view identifier="v" xsi:type="Diagram"><name>V</name>
          <node identifier="g" xsi:type="Container" x="10" y="10" w="400" h="200"><documentation>D</documentation>
            <node identifier="na" elementRef="a" xsi:type="Element" x="20" y="30" w="100" h="50"/>
          </node>
          <node identifier="l" xsi:type="Label" x="0" y="300" w="100" h="50">
            <node identifier="nb" elementRef="b" xsi:type="Element" x="10" y="310" w="10" h="10"/>
          </node>
          <node identifier="ref" xsi:type="Label" x="0" y="400" w="100" h="50"><label>W</label><viewRef ref="w"/></node>
        </view>
        <view identifier="w" xsi:type="Diagram"><name>W</name></view>
      </diagrams></views>`);
    const model = parseExchangeXml(text);
    expect(checkModel(model)).toEqual([]);
    const [view] = views(model);
    expect(view?.children).toMatchObject([
      {
        eClass: 'DiagramModelGroup',
        name: 'Group',
        documentation: 'D',
        textAlignment: 1,
        children: [{ id: 'na', bounds: { x: 10, y: 20 } }],
      },
      { eClass: 'DiagramModelGroup', name: 'Group', children: [{ id: 'nb' }] },
      { eClass: 'DiagramModelReference', referencedModel: 'w', textAlignment: 2 },
    ]);
  });

  it("refuses a file with Archi's messages", () => {
    expect(importError(file('<name>M</name>')).message).toBe('No Elements found');
    expect(
      importError(
        file('<name>M</name><elements><element identifier="a" xsi:type="Thing"/></elements>'),
      ).message,
    ).toBe('Element for type: Thing not found.');
    expect(
      importError(
        file('<name>M</name><elements><element identifier="a" xsi:type="Assignment"/></elements>'),
      ).message,
    ).toBe('Element for type: Assignment not found.');
    expect(
      importError(
        file(
          `<name>M</name>${TWO_ELEMENTS}<relationships><relationship identifier="r" source="a" target="z" xsi:type="Assignment"/></relationships>`,
        ),
      ).message,
    ).toBe('Target Concept not found for id: z');
    expect(
      importError(
        file(
          `<name>M</name>${TWO_ELEMENTS}<views><diagrams><view identifier="v"><name>V</name><node identifier="n" elementRef="a" xsi:type="Element" x="0" y="0" w="10"/></view></diagrams></views>`,
        ),
      ).message,
    ).toBe('Co-ordinate value not found');
    expect(
      importError(
        file(
          `<name>M</name>${TWO_ELEMENTS}<views><diagrams><view identifier="v"><name>V</name><node identifier="n" xsi:type="Label" x="0" y="0" w="10" h="10"><viewRef ref="nowhere"/></node></view></diagrams></views>`,
        ),
      ).message,
    ).toBe('View not found for reference: nowhere');
    expect(importError('<other/>').message).toBe('The file is not an Open Exchange model.');
  });

  it('keeps a model\'s own "specialization" property as a property, as only concepts have one', () => {
    const original = kitchenSink();
    const model = parseExchangeXml(
      writeExchangeXml(
        {
          ...original,
          properties: [
            ...original.properties,
            createObject('Property', { key: 'Specialization', value: 'Gold' }),
          ],
        },
        { language: 'en' },
      ),
    );
    expect(checkModel(model)).toEqual([]);
    expect(model.properties.map(({ key, value }) => [key, value])).toContainEqual([
      'Specialization',
      'Gold',
    ]);
    expect(model.profiles.some((profile) => profile.conceptType === 'ArchimateModel')).toBe(false);
  });

  it('refuses a DOCTYPE', () => {
    expect(() => parseExchangeXml('<!DOCTYPE model []><model/>')).toThrow(
      'A DOCTYPE is not allowed.',
    );
  });

  it('stops reading at the first thing it refuses', () => {
    // A DOCTYPE or an XML error on the first line ends the reading there, as a nesting too deep
    // does: nothing of the megabytes after it is read.
    const rest = '<a/>'.repeat(2_000_000);
    for (const [text, message] of [
      [`<!DOCTYPE model []><model>${rest}</model>`, 'A DOCTYPE is not allowed.'],
      [`<model><<${rest}</model>`, undefined],
    ] as const) {
      const started = performance.now();
      let failure: unknown;
      try {
        readXml(text);
      } catch (error: unknown) {
        failure = error;
      }
      expect(performance.now() - started).toBeLessThan(200);
      expect(failure).toBeInstanceOf(XmlReadError);
      expect((failure as XmlReadError).line).toBe(1);
      if (message !== undefined) {
        expect((failure as XmlReadError).message).toBe(message);
      }
    }
  });

  it('reads elements nested as deep as the limit, and refuses a level more at once (#290)', () => {
    const nested = (levels: number) => `${'<a>'.repeat(levels)}${'</a>'.repeat(levels)}`;
    let element = readXml(nested(MAX_XML_DEPTH));
    let levels = 1;
    while (element.children[0] !== undefined) {
      element = element.children[0];
      levels += 1;
    }
    expect(levels).toBe(MAX_XML_DEPTH);
    let failure: unknown;
    try {
      readXml(nested(MAX_XML_DEPTH + 1));
    } catch (error: unknown) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(XmlReadError);
    expect((failure as XmlReadError).message).toBe(
      'The document nests its elements deeper than 256 levels.',
    );
    expect((failure as XmlReadError).line).toBe(1);
    // Without the limit the cost grows with the square of the depth.
    const deep = nested(100_000);
    const started = performance.now();
    expect(() => parseExchangeXml(deep)).toThrow('deeper than 256 levels');
    expect(performance.now() - started).toBeLessThan(2000);
  }, 60_000);

  it('tells a document that nests deeper than the limit before it is validated (#360)', () => {
    const nested = (levels: number, inner = '') =>
      `${'<a>'.repeat(levels)}${inner}${'</a>'.repeat(levels)}`;
    expect(nestsTooDeep(nested(MAX_XML_DEPTH))).toBe(false);
    expect(nestsTooDeep(nested(MAX_XML_DEPTH - 1, '<b/>'))).toBe(false);
    expect(nestsTooDeep(nested(MAX_XML_DEPTH + 1))).toBe(true);
    expect(nestsTooDeep(nested(MAX_XML_DEPTH, '<b/>'))).toBe(true);
    // Elements beside one another, and text, comments, and CDATA between them, nest no deeper.
    const wide = `<r>${'<a><!-- c --><![CDATA[<x><y>]]>t</a>'.repeat(10_000)}</r>`;
    expect(nestsTooDeep(wide)).toBe(false);
    // A document that is not well-formed nests too deep only when it does before its error.
    expect(nestsTooDeep(`<a>${nested(MAX_XML_DEPTH)}`)).toBe(true);
    expect(nestsTooDeep(`<a></b>${nested(MAX_XML_DEPTH + 1)}`)).toBe(false);
    // Stopped at the limit, not at the end of the document.
    const started = performance.now();
    expect(nestsTooDeep(nested(100_000))).toBe(true);
    expect(performance.now() - started).toBeLessThan(200);
  });

  it('reads Archisurance and the kitchen sink back with every concept and view the format holds', () => {
    for (const original of [archisurance(), kitchenSink()]) {
      const first = writeExchangeXml(original, { language: 'en', organizations: true });
      const model = parseExchangeXml(first);
      expect(checkModel(model)).toEqual([]);
      const ids = (from: ArchimateModel) => {
        const found: string[] = [];
        visitModel(from, (object) => {
          if (/(Relationship|DiagramModel)$/.test(object.eClass) || 'archimateElement' in object) {
            found.push((object as { id: string }).id);
          }
        });
        return found.sort();
      };
      // Every relationship, ArchiMate view, and element object keeps its ID (with `id-` before a
      // leading digit); sketch views are left out.
      const sketches = new Set<string>();
      visitModel(original, (object) => {
        if (object.eClass === 'SketchModel') {
          sketches.add(object.id);
        }
      });
      const expected = ids(original)
        .filter((id) => !sketches.has(id))
        .map((id) => (/^\d/.test(id) ? `id-${id}` : id))
        .sort();
      expect(ids(model)).toEqual(expected);
      // A second round trip changes nothing more.
      const second = writeExchangeXml(model, { language: 'en', organizations: true });
      const third = writeExchangeXml(parseExchangeXml(second), {
        language: 'en',
        organizations: true,
      });
      expect(third).toBe(second);
    }
  });
});
