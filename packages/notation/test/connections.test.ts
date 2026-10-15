import { describe, expect, it } from 'vitest';

import {
  connectionStyle,
  decorationPoints,
  decorationShape,
  drawConnection,
  lineConnectionType,
  lineConnectionTypeValue,
  svgMarkup,
} from '../src/index.ts';

describe('the figure of each relationship type', () => {
  it('gives each type its dashes and decorations', () => {
    const style = (eClass: string) => connectionStyle({ eClass });
    expect(style('ServingRelationship')).toMatchObject({
      target: { closed: false, scaleX: 7, scaleY: 3 },
    });
    expect(style('ServingRelationship').dash).toBeUndefined();
    expect(style('RealizationRelationship')).toMatchObject({
      dash: '2',
      target: { fill: 'white', scaleX: 10, scaleY: 7 },
    });
    expect(style('AssignmentRelationship')).toMatchObject({
      source: { ball: true },
      target: { closed: true, fill: 'line' },
    });
    expect(style('TriggeringRelationship')).toMatchObject({
      target: { closed: true, fill: 'line' },
    });
    expect(style('FlowRelationship')).toMatchObject({ dash: '6 3', target: { closed: true } });
    expect(style('AggregationRelationship')).toMatchObject({
      source: { fill: 'white', scaleX: 5, scaleY: 3 },
    });
    expect(style('CompositionRelationship')).toMatchObject({ source: { fill: 'line' } });
    expect(style('SpecializationRelationship')).toMatchObject({ target: { fill: 'white' } });
    expect(style('InfluenceRelationship')).toMatchObject({
      dash: '6 3',
      target: { closed: false },
    });
    expect(style('AssociationRelationship')).toEqual({});
    expect(style('Unknown')).toEqual({});
    expect(connectionStyle(undefined)).toEqual({});
  });

  it('draws a directed association with a half arrow', () => {
    expect(
      connectionStyle({ eClass: 'AssociationRelationship', directed: true }).target,
    ).toMatchObject({
      scaleX: 9,
      scaleY: 4,
    });
  });

  it('puts the arrows of an access relationship where its access type says', () => {
    const access = (accessType?: number) =>
      connectionStyle({
        eClass: 'AccessRelationship',
        ...(accessType === undefined ? {} : { accessType }),
      });
    const ends = (accessType?: number) => {
      const style = access(accessType);
      return [style.source !== undefined, style.target !== undefined];
    };
    expect(ends()).toEqual([false, true]); // write, the default
    expect(ends(0)).toEqual([false, true]);
    expect(ends(1)).toEqual([true, false]); // read
    expect(ends(2)).toEqual([false, false]); // unspecified
    expect(ends(3)).toEqual([true, true]); // read and write
    expect(access().dash).toBe('2');
  });

  it('leaves out the arrows at a junction that hides them', () => {
    expect(
      connectionStyle({ eClass: 'TriggeringRelationship' }, false, true).target,
    ).toBeUndefined();
    expect(connectionStyle({ eClass: 'AssignmentRelationship' }, true, true)).toEqual({
      source: undefined,
      target: undefined,
    });
    // The diamond of an aggregation stays.
    expect(connectionStyle({ eClass: 'AggregationRelationship' }, true, true).source).toBeDefined();
  });
});

function defined<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error('Expected a value');
  }
  return value;
}

describe('decorations along the line', () => {
  const arrow = defined(connectionStyle({ eClass: 'ServingRelationship' }).target);

  it('turns the template along the last segment', () => {
    // An open arrow: from one barb through the tip to the other.
    expect(decorationPoints(arrow, { x: 100, y: 0 }, { x: 0, y: 0 })).toEqual([
      { x: 93, y: 3 },
      { x: 100, y: 0 },
      { x: 93, y: -3 },
    ]);
    const down = decorationPoints(arrow, { x: 0, y: 100 }, { x: 0, y: 0 }).map((point) => ({
      x: Math.round(point.x * 1000) / 1000 + 0,
      y: Math.round(point.y * 1000) / 1000 + 0,
    }));
    expect(down).toEqual([
      { x: -3, y: 93 },
      { x: 0, y: 100 },
      { x: 3, y: 93 },
    ]);
  });

  it('draws the ball of an assignment 3 pixels back from the end', () => {
    const ball = defined(connectionStyle({ eClass: 'AssignmentRelationship' }).source);
    expect(
      decorationShape(ball, { x: 0, y: 0 }, { x: 100, y: 0 }, '#000000').attributes,
    ).toMatchObject({
      cx: 3,
      cy: 0,
      r: 3.5,
      fill: '#000000',
    });
  });

  it('draws a connection with its dashes and decorations, on the pixels Archi draws', () => {
    const flow = connectionStyle({ eClass: 'FlowRelationship' });
    const markup = svgMarkup(
      drawConnection(
        [
          { x: 0, y: 0 },
          { x: 50, y: 0 },
          { x: 50, y: 40 },
        ],
        flow,
        '#000000',
        1,
      ),
    );
    expect(markup).toBe(
      '<g stroke="#000000" stroke-width="1">' +
        '<polyline points="0.5,0.5 50.5,0.5 50.5,40.5" fill="none" stroke-dasharray="6 3"/>' +
        '<polygon points="50.5,40.5 47.5,33.5 53.5,33.5" fill="#000000" stroke="#000000"/></g>',
    );
  });
});

describe('lineConnectionTypeValue (DiagramConnectionLineStyleSection)', () => {
  it('writes the bits that lineConnectionType reads', () => {
    expect(lineConnectionTypeValue({ lineStyle: 'solid', source: 'none', target: 'none' })).toBe(0);
    expect(lineConnectionTypeValue({ lineStyle: 'dashed', source: 'hollow', target: 'fill' })).toBe(
      2 | 32 | 1,
    );
    expect(lineConnectionTypeValue({ lineStyle: 'dotted', source: 'line', target: 'line' })).toBe(
      4 | 128 | 64,
    );
    for (const value of [0, 2, 4, 1, 16, 64, 8, 32, 128, 2 | 16 | 8, 4 | 64 | 32]) {
      expect(lineConnectionTypeValue(lineConnectionType(value))).toBe(value);
    }
  });
});
