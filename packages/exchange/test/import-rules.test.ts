// Rules of the exchange import that a one-line change broke unnoticed (issue #325), each with the
// values expected written out: a relationship between an element and an element nested in it gets
// a connection only when the view draws none, the name of an element, a relationship, the model,
// and a view is normalised, and the line width of a connection is held to Archi's bounds
// (XMLModelImporter.addNestedConnections, getChildElementText with normalise, and the "Line width"
// of addConnectionStyle).

import { describe, expect, it } from 'vitest';

import {
  checkModel,
  visitModel,
  type ArchimateModel,
  type DiagramModelArchimateObject,
  type ModelObject,
} from '@webarchi/core';

import { parseExchangeXml } from '../src/index.ts';
import { sequentialIds } from './support.ts';

const HEAD =
  '<?xml version="1.0" encoding="UTF-8"?><model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="m">';

const file = (body: string): string => `${HEAD}${body}</model>`;

function byId(model: ArchimateModel, id: string): Record<string, unknown> {
  let found: ModelObject | undefined;
  visitModel(model, (object) => {
    if ((object as { id?: string }).id === id) {
      found ??= object;
    }
  });
  if (found === undefined) {
    throw new Error(`no object ${id}`);
  }
  return found as unknown as Record<string, unknown>;
}

/** The ID of an object that the import makes itself. */
const NEW_ID = expect.stringMatching(/^new-\d+$/) as unknown as string;

describe('the connections of nested elements in an exchange file', () => {
  const ELEMENTS = `<name>M</name><elements>
      <element identifier="a" xsi:type="BusinessActor"><name>A</name></element>
      <element identifier="b" xsi:type="BusinessRole"><name>B</name></element>
    </elements>`;
  /** A view with the node of `a` holding the node of `b`, and the given connections. */
  const nested = (relationships: string, connections: string) =>
    parseExchangeXml(
      file(`${ELEMENTS}<relationships>${relationships}</relationships>
      <views><diagrams><view identifier="v" xsi:type="Diagram"><name>V</name>
        <node identifier="na" elementRef="a" xsi:type="Element" x="0" y="0" w="300" h="200">
          <node identifier="nb" elementRef="b" xsi:type="Element" x="20" y="40" w="100" h="50"/>
        </node>
        ${connections}
      </view></diagrams></views>`),
      { newId: sequentialIds() },
    );
  const connectionsOf = (model: ArchimateModel, id: string) =>
    (byId(model, id) as unknown as DiagramModelArchimateObject).sourceConnections.map(
      (connection) => ({
        id: connection.id,
        relationship: (connection as { archimateRelationship?: string }).archimateRelationship,
        target: connection.target,
      }),
    );

  it('adds no second connection for a relationship from the outer to the nested element that the view draws', () => {
    const model = nested(
      '<relationship identifier="r" source="a" target="b" xsi:type="Assignment"/>',
      '<connection identifier="x" relationshipRef="r" xsi:type="Relationship" source="na" target="nb"/>',
    );
    expect(checkModel(model)).toEqual([]);
    expect(connectionsOf(model, 'na')).toEqual([{ id: 'x', relationship: 'r', target: 'nb' }]);
    expect(connectionsOf(model, 'nb')).toEqual([]);
    expect(byId(model, 'nb').targetConnections).toEqual(['x']);
  });

  it('adds no second connection for a relationship from the nested to the outer element that the view draws', () => {
    const model = nested(
      '<relationship identifier="r" source="b" target="a" xsi:type="Association"/>',
      '<connection identifier="x" relationshipRef="r" xsi:type="Relationship" source="nb" target="na"/>',
    );
    expect(checkModel(model)).toEqual([]);
    expect(connectionsOf(model, 'nb')).toEqual([{ id: 'x', relationship: 'r', target: 'na' }]);
    expect(connectionsOf(model, 'na')).toEqual([]);
    expect(byId(model, 'na').targetConnections).toEqual(['x']);
  });

  it('adds one connection each way for the relationships that the view does not draw', () => {
    const model = nested(
      `<relationship identifier="r" source="a" target="b" xsi:type="Assignment"/>
       <relationship identifier="s" source="b" target="a" xsi:type="Association"/>`,
      '',
    );
    expect(checkModel(model)).toEqual([]);
    expect(connectionsOf(model, 'na')).toEqual([{ id: NEW_ID, relationship: 'r', target: 'nb' }]);
    expect(connectionsOf(model, 'nb')).toEqual([{ id: NEW_ID, relationship: 's', target: 'na' }]);
  });

  it('adds a connection only for the one of two relationships that the view does not draw', () => {
    const model = nested(
      `<relationship identifier="r" source="a" target="b" xsi:type="Assignment"/>
       <relationship identifier="s" source="a" target="b" xsi:type="Association"/>`,
      '<connection identifier="x" relationshipRef="s" xsi:type="Relationship" source="na" target="nb"/>',
    );
    expect(connectionsOf(model, 'na')).toEqual([
      { id: 'x', relationship: 's', target: 'nb' },
      { id: NEW_ID, relationship: 'r', target: 'nb' },
    ]);
  });
});

describe('a name in an exchange file', () => {
  /** A file whose model, element, relationship, and view each have a name with white space to drop. */
  const model = parseExchangeXml(
    `${HEAD}<name>  The
      model\t name </name><elements>
        <element identifier="a" xsi:type="BusinessActor"><name>  Front
          office\t desk </name><documentation> Two
  lines </documentation></element>
        <element identifier="b" xsi:type="BusinessRole"><name>B</name></element>
      </elements>
      <relationships>
        <relationship identifier="r" source="a" target="b" xsi:type="Assignment"><name>  is
          assigned\t to </name></relationship>
      </relationships>
      <views><diagrams><view identifier="v" xsi:type="Diagram"><name>  The
        whole\t view </name></view></diagrams></views></model>`,
  );

  it('of an element is trimmed, with every run of white space inside it as one space', () => {
    expect(byId(model, 'a')).toMatchObject({
      name: 'Front office desk',
      // The documentation keeps its white space.
      documentation: ' Two\n  lines ',
    });
  });

  it('of a relationship is trimmed, with every run of white space inside it as one space', () => {
    expect(byId(model, 'r').name).toBe('is assigned to');
  });

  it('of the model is trimmed, with every run of white space inside it as one space', () => {
    expect(model.name).toBe('The model name');
  });

  it('of a view is trimmed, with every run of white space inside it as one space', () => {
    expect(byId(model, 'v').name).toBe('The whole view');
  });
});

describe('the line width of a connection in an exchange file', () => {
  /** The line width that the import gives a connection whose style has the attribute as written. */
  const imported = (attribute: string) => {
    const model = parseExchangeXml(
      file(`<name>M</name><elements>
        <element identifier="a" xsi:type="BusinessActor"><name>A</name></element>
        <element identifier="b" xsi:type="BusinessRole"><name>B</name></element>
      </elements>
      <relationships><relationship identifier="r" source="a" target="b" xsi:type="Assignment"/></relationships>
      <views><diagrams><view identifier="v" xsi:type="Diagram"><name>V</name>
        <node identifier="na" elementRef="a" xsi:type="Element" x="0" y="0" w="100" h="50"/>
        <node identifier="nb" elementRef="b" xsi:type="Element" x="300" y="0" w="100" h="50"/>
        <connection identifier="x" relationshipRef="r" xsi:type="Relationship" source="na" target="nb">
          <style ${attribute}><lineColor r="0" g="0" b="0"/></style>
        </connection>
      </view></diagrams></views>`),
    );
    return byId(model, 'x').lineWidth;
  };

  // Archi: below zero becomes 1, above 3 becomes 3, and zero stays.
  it.each([
    ['lineWidth="-5"', 1],
    ['lineWidth="-1"', 1],
    ['lineWidth="0"', 0],
    ['lineWidth="1"', 1],
    ['lineWidth="2"', 2],
    ['lineWidth="3"', 3],
    ['lineWidth="4"', 3],
    ['lineWidth="5"', 3],
    ['lineWidth="100"', 3],
    // Without the attribute: the width of a new connection.
    ['', 1],
  ])('<style %s> gives %i', (attribute, expected) => {
    expect(imported(attribute)).toBe(expected);
  });
});
