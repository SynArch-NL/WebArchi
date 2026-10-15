// The options of a legend, with the cases of Archi's LegendOptionsTests, FeatureOptionsTests,
// and the legend tests of DiagramModelNoteTests (archi-master/tests/com.archimatetool.model.tests/
// src/com/archimatetool/model/impl/). FeatureOptions' own value map (setValue, getValue) has no
// counterpart: the options are a plain value here.

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_LEGEND_OPTIONS,
  LEGEND_COLORS_CORE,
  LEGEND_COLORS_NONE,
  LEGEND_COLORS_USER,
  LEGEND_ROWS_PER_COLUMN_DEFAULT,
  LEGEND_ROWS_PER_COLUMN_MAX,
  LEGEND_ROWS_PER_COLUMN_MIN,
  LEGEND_SORT_CATEGORY,
  LEGEND_SORT_NAME,
  LEGEND_WIDTH_OFFSET_MAX,
  LEGEND_WIDTH_OFFSET_MIN,
  clampLegendOptions,
  componentKindOf,
  isValidLegendOptions,
  legendOptionsString,
  parseFeatureBoolean,
  parseFeatureInteger,
  parseFeatureString,
  parseLegendOptions,
  readFormat,
  type LegendOptions,
} from '../src/index.ts';

const allOff: LegendOptions = {
  elements: false,
  relations: false,
  specializationElements: false,
  specializationRelations: false,
  rowsPerColumn: 14,
  widthOffset: 2,
  colorScheme: LEGEND_COLORS_NONE,
  sortMethod: LEGEND_SORT_NAME,
};

describe('LegendOptions (LegendOptionsTests)', () => {
  it('defaultOptions', () => {
    expect(DEFAULT_LEGEND_OPTIONS).toEqual({
      elements: true,
      relations: true,
      specializationElements: true,
      specializationRelations: true,
      rowsPerColumn: LEGEND_ROWS_PER_COLUMN_DEFAULT,
      widthOffset: 0,
      colorScheme: LEGEND_COLORS_CORE,
      sortMethod: LEGEND_SORT_CATEGORY,
    });
  });

  it('defaultOptionsWithNote: no feature, or a value that is not one, gives the defaults', () => {
    expect(parseLegendOptions(undefined)).toEqual(DEFAULT_LEGEND_OPTIONS);
    expect(parseLegendOptions('bogus')).toEqual(DEFAULT_LEGEND_OPTIONS);
  });

  it('builder: the options as set', () => {
    expect(parseLegendOptions(legendOptionsString(allOff))).toEqual(allOff);
  });

  it('bounds: every number is clamped', () => {
    expect(
      clampLegendOptions({
        ...DEFAULT_LEGEND_OPTIONS,
        rowsPerColumn: LEGEND_ROWS_PER_COLUMN_MIN - 1,
        widthOffset: LEGEND_WIDTH_OFFSET_MIN - 1,
        colorScheme: LEGEND_COLORS_NONE - 1,
        sortMethod: LEGEND_SORT_NAME - 1,
      }),
    ).toMatchObject({
      rowsPerColumn: LEGEND_ROWS_PER_COLUMN_MIN,
      widthOffset: LEGEND_WIDTH_OFFSET_MIN,
      colorScheme: LEGEND_COLORS_NONE,
      sortMethod: LEGEND_SORT_NAME,
    });
    expect(
      clampLegendOptions({
        ...DEFAULT_LEGEND_OPTIONS,
        rowsPerColumn: LEGEND_ROWS_PER_COLUMN_MAX + 1,
        widthOffset: LEGEND_WIDTH_OFFSET_MAX + 1,
        colorScheme: LEGEND_COLORS_USER + 1,
        sortMethod: LEGEND_SORT_CATEGORY + 1,
      }),
    ).toMatchObject({
      rowsPerColumn: LEGEND_ROWS_PER_COLUMN_MAX,
      widthOffset: LEGEND_WIDTH_OFFSET_MAX,
      colorScheme: LEGEND_COLORS_USER,
      sortMethod: LEGEND_SORT_CATEGORY,
    });
    // A stored value beyond the bounds is clamped when it is read.
    expect(parseLegendOptions('display=15,rows=500,offset=-900,color=7,sort=-3')).toMatchObject({
      rowsPerColumn: LEGEND_ROWS_PER_COLUMN_MAX,
      widthOffset: LEGEND_WIDTH_OFFSET_MIN,
      colorScheme: LEGEND_COLORS_USER,
      sortMethod: LEGEND_SORT_NAME,
    });
  });

  it('toFeatureString', () => {
    expect(legendOptionsString(DEFAULT_LEGEND_OPTIONS)).toBe(
      'display=15,rows=15,offset=0,color=1,sort=1',
    );
    expect(legendOptionsString(allOff)).toBe('display=0,rows=14,offset=2,color=0,sort=0');
  });

  it('isValidLegendOptions: integers within their bounds only', () => {
    expect(isValidLegendOptions(DEFAULT_LEGEND_OPTIONS)).toBe(true);
    expect(isValidLegendOptions(allOff)).toBe(true);
    expect(isValidLegendOptions({ ...allOff, rowsPerColumn: 0 })).toBe(false);
    expect(isValidLegendOptions({ ...allOff, widthOffset: 201 })).toBe(false);
    expect(isValidLegendOptions({ ...allOff, colorScheme: 3 })).toBe(false);
    expect(isValidLegendOptions({ ...allOff, sortMethod: 1.5 })).toBe(false);
  });
});

describe('FeatureOptions (FeatureOptionsTests)', () => {
  it('parseInteger', () => {
    expect(parseFeatureInteger('something=else,key=10,something=else', 'key', 1)).toBe(10);
    expect(parseFeatureInteger('something=else,key=-10,something=else', 'key', 10)).toBe(-10);
    expect(parseFeatureInteger('something=else,key=-20,something=else', 'key', 1)).toBe(-20);
    expect(parseFeatureInteger('something=else,bogus=10,something=else', 'key', 1)).toBe(1);
    // Beyond a Java int, Integer.parseInt fails and gives the default.
    expect(parseFeatureInteger('key=99999999999', 'key', 3)).toBe(3);
  });

  it('parseBoolean', () => {
    expect(parseFeatureBoolean('something=else,key=true,something=else', 'key', false)).toBe(true);
    expect(parseFeatureBoolean('something=else,key=false,something=else', 'key', true)).toBe(false);
    expect(parseFeatureBoolean('something=else,key=bogus,something=else', 'key', true)).toBe(true);
    expect(parseFeatureBoolean('something=else,key=bogus,something=else', 'key', false)).toBe(
      false,
    );
    expect(parseFeatureBoolean('something=else,bogus=true,something=else', 'key', true)).toBe(true);
    expect(parseFeatureBoolean('something=else,bogus=false,something=else', 'key', false)).toBe(
      false,
    );
  });

  it('parseString', () => {
    expect(parseFeatureString('something=else,key=value,something=else', 'key', '')).toBe('value');
    expect(parseFeatureString('something=else,bogus=value,something=else', 'key', 'alt')).toBe(
      'alt',
    );
  });
});

describe('DiagramModelNote (DiagramModelNoteTests)', () => {
  const note = (features: { name: string; value: string }[]) => ({
    eClass: 'DiagramModelNote',
    features,
  });

  it('testIsLegend: a note with the feature legend is one', () => {
    expect(componentKindOf(note([])).legend).toBeUndefined();
    expect(componentKindOf(note([{ name: 'legend', value: '' }])).legend).toBe(true);
    // Only a note can be a legend.
    expect(
      componentKindOf({ eClass: 'DiagramModelGroup', features: [{ name: 'legend', value: '' }] })
        .legend,
    ).toBeUndefined();
  });

  it('testLegendOptions: the options of a legend are those of its feature', () => {
    const legend = note([{ name: 'legend', value: 'display=0,rows=14,offset=2,color=0,sort=0' }]);
    expect(readFormat(legend, componentKindOf(legend), 'legend')).toEqual(allOff);
  });
});
