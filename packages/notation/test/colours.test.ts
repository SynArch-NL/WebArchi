import { describe, expect, it } from 'vitest';

import {
  darkerColour,
  defaultFillColour,
  defaultLineColour,
  derivedLineColour,
  formatColour,
  parseColour,
} from '../src/index.ts';

describe("Archi's default colours", () => {
  it('gives each layer its fill colour', () => {
    expect(defaultFillColour('BusinessProcess')).toBe('#ffffb5');
    expect(defaultFillColour('ApplicationComponent')).toBe('#b5ffff');
    expect(defaultFillColour('Node')).toBe('#c9e7b7');
    expect(defaultFillColour('Goal')).toBe('#ccccff');
    expect(defaultFillColour('Capability')).toBe('#f5deaa');
    expect(defaultFillColour('WorkPackage')).toBe('#ffe0e0');
    expect(defaultFillColour('Location')).toBe('#edcfe2');
    expect(defaultFillColour('Junction')).toBe('#000000');
  });

  it('gives the other diagram objects theirs', () => {
    expect(defaultFillColour('DiagramModelGroup')).toBe('#d2d7d7');
    expect(defaultFillColour('DiagramModelNote')).toBe('#ffffff');
    expect(defaultFillColour('SomethingElse')).toBe('#ffffff');
  });

  it('draws connections and junctions in black, other lines in dark grey', () => {
    expect(defaultLineColour('DiagramModelArchimateConnection')).toBe('#000000');
    expect(defaultLineColour('ServingRelationship')).toBe('#000000');
    expect(defaultLineColour('Junction')).toBe('#000000');
    expect(defaultLineColour('BusinessActor')).toBe('#5c5c5c');
  });
});

describe('colours computed as Java computes them', () => {
  it('reads and writes the #rrggbb form', () => {
    expect(parseColour('#FFFF80')).toEqual({ red: 255, green: 255, blue: 128 });
    expect(parseColour('red')).toBeUndefined();
    expect(parseColour(undefined)).toBeUndefined();
    expect(formatColour({ red: 1, green: 171, blue: 255 })).toBe('#01abff');
  });

  it('derives the line colour at 0.7 of the fill colour, truncated', () => {
    expect(derivedLineColour('#ffffb5')).toBe('#b2b27e');
    expect(derivedLineColour('#ffff80')).toBe('#b2b259');
    expect(derivedLineColour('not a colour')).toBe('not a colour');
  });

  it('multiplies in single precision, as an int times a float does in Java', () => {
    // 210 * 0.9f is 189 in single precision, but 188.99999499 in double precision.
    expect(210 * Math.fround(0.9)).toBeLessThan(189);
    expect(darkerColour('#d2d7d7')).toBe('#bdc1c1');
    expect(darkerColour('#d2d7d7', 2)).toBe('#d2d7d7');
  });
});
