// The appearance defaults of a model. The figure and colour of a new element's object translate
// testCreateDiagramModelArchimateObject of Archi's ArchimateDiagramModelFactoryTests (archi-master/
// tests/com.archimatetool.editor.tests/src/com/archimatetool/editor/diagram/), with the model's
// default in place of the preference; the colours follow ColorFactory.setDefaultColors with
// "Save the default colours for elements in the model file" on.

import { describe, expect, it } from 'vitest';

import {
  APPEARANCE_FEATURES,
  DEFAULT_APPEARANCE_DEFAULTS,
  ELEMENT_TYPES,
  FIGURE_CLASSES,
  FILL_COLOUR_CLASSES,
  appearanceDefaultsOf,
  appearanceDefaultsProblem,
  colourClassOf,
  createObject,
  newComponent,
  newComponentFormats,
  providerFormats,
  withAppearanceDefaults,
  type AppearanceDefaults,
} from '../src/index.ts';

const create = (name: string, value: string) => createObject('Feature', { name, value });

const custom: AppearanceDefaults = {
  fillColours: {
    BusinessActor: '#eeeeee',
    DiagramModelNote: '#ffff00',
    DiagramModelLegend: '#00ffff',
  },
  elementLineColour: '#111111',
  connectionLineColour: '#222222',
  deriveElementLineColours: false,
  figures: { BusinessActor: 1, Goal: 1 },
};

describe('the classes of the defaults', () => {
  it('every element class, notes, groups, and legends have a colour; all but junctions a figure', () => {
    expect(FILL_COLOUR_CLASSES).toEqual([
      ...ELEMENT_TYPES,
      'DiagramModelNote',
      'DiagramModelGroup',
      'DiagramModelLegend',
    ]);
    expect(FIGURE_CLASSES).not.toContain('Junction');
    expect(FIGURE_CLASSES).toHaveLength(ELEMENT_TYPES.length - 1);
  });

  it('the colour class of a component (ColorFactory.getFillColorPreferenceKey)', () => {
    expect(colourClassOf({ eClass: 'DiagramModelArchimateObject', conceptType: 'Goal' })).toBe(
      'Goal',
    );
    expect(colourClassOf({ eClass: 'DiagramModelNote', legend: true })).toBe('DiagramModelLegend');
    expect(colourClassOf({ eClass: 'DiagramModelGroup' })).toBe('DiagramModelGroup');
  });
});

describe('the features of the defaults', () => {
  it('Archi’s defaults are stored as nothing', () => {
    expect(withAppearanceDefaults([], DEFAULT_APPEARANCE_DEFAULTS, create)).toEqual([]);
    expect(appearanceDefaultsOf([])).toEqual(DEFAULT_APPEARANCE_DEFAULTS);
  });

  it('a round trip through the features, after the model’s other features', () => {
    const other = create('modelFeature', 'value');
    const stale = create(APPEARANCE_FEATURES.figure('Unknown'), '1');
    const features = withAppearanceDefaults([stale, other], custom, create);
    expect(features[0]).toEqual(other);
    expect(features.map((feature) => feature.name)).toEqual([
      'modelFeature',
      'appearance.fillColour.BusinessActor',
      'appearance.fillColour.DiagramModelNote',
      'appearance.fillColour.DiagramModelLegend',
      'appearance.elementLineColour',
      'appearance.connectionLineColour',
      'appearance.deriveElementLineColours',
      'appearance.figure.BusinessActor',
      'appearance.figure.Goal',
    ]);
    expect(appearanceDefaultsOf(features)).toEqual(custom);
  });

  it('each keeps its place, so that the same defaults again change nothing (#570)', () => {
    const [before, after] = [create('before', '1'), create('after', '1')];
    const goal = create(APPEARANCE_FEATURES.figure('Goal'), '1');
    const line = create(APPEARANCE_FEATURES.elementLineColour, '#111111');
    const defaults = {
      ...DEFAULT_APPEARANCE_DEFAULTS,
      elementLineColour: '#111111',
      figures: { Goal: 1 },
    };
    const stored = [before, goal, after, line];
    expect(withAppearanceDefaults(stored, defaults, create)).toEqual(stored);
    // A second feature of the same default leaves, and one at Archi's default does.
    expect(
      withAppearanceDefaults(
        [...stored, goal],
        { ...defaults, elementLineColour: null, connectionLineColour: '#222222' },
        create,
      ),
    ).toEqual([before, create(APPEARANCE_FEATURES.connectionLineColour, '#222222'), goal, after]);
  });

  it('one that left comes back to its place among the others (#570)', () => {
    const [before, after] = [create('before', '1'), create('after', '1')];
    const all = {
      ...DEFAULT_APPEARANCE_DEFAULTS,
      fillColours: { BusinessActor: '#111111' },
      elementLineColour: '#222222',
      figures: { Goal: 1 },
    };
    const stored = [before, ...withAppearanceDefaults([], all, create), after];
    expect(stored).toHaveLength(5);
    for (const without of [
      { ...all, fillColours: {} },
      { ...all, elementLineColour: null },
      { ...all, figures: {} },
    ]) {
      const left = withAppearanceDefaults(stored, without, create);
      expect(left).toHaveLength(4);
      expect(withAppearanceDefaults(left, all, create)).toEqual(stored);
    }
    // Without another, at the end.
    expect(
      withAppearanceDefaults(
        [before, after],
        { ...all, fillColours: {}, elementLineColour: null },
        create,
      ),
    ).toEqual([before, after, create(APPEARANCE_FEATURES.figure('Goal'), '1')]);
  });

  it('values that are not defaults read as Archi’s', () => {
    const features = [
      create(APPEARANCE_FEATURES.fillColour('BusinessActor'), 'red'),
      create(APPEARANCE_FEATURES.fillColour('Unknown'), '#eeeeee'),
      create(APPEARANCE_FEATURES.figure('Goal'), '2'),
      create(APPEARANCE_FEATURES.figure('Junction'), '1'),
      create(APPEARANCE_FEATURES.deriveElementLineColours, 'no'),
    ];
    expect(appearanceDefaultsOf(features)).toEqual(DEFAULT_APPEARANCE_DEFAULTS);
  });

  it('appearanceDefaultsProblem refuses unknown classes and values', () => {
    expect(appearanceDefaultsProblem(custom)).toBeUndefined();
    expect(
      appearanceDefaultsProblem({ ...custom, fillColours: { DiagramModelReference: '#ffffff' } }),
    ).toBeTypeOf('string');
    expect(appearanceDefaultsProblem({ ...custom, fillColours: { Goal: 'blue' } })).toBeTypeOf(
      'string',
    );
    expect(appearanceDefaultsProblem({ ...custom, figures: { Junction: 1 } })).toBeTypeOf('string');
    expect(appearanceDefaultsProblem({ ...custom, figures: { Goal: 2 } })).toBeTypeOf('string');
    expect(appearanceDefaultsProblem({ ...custom, elementLineColour: '#12' })).toBeTypeOf('string');
  });
});

describe('newComponentFormats (ArchimateDiagramModelFactory, ColorFactory.setDefaultColors)', () => {
  it('testCreateDiagramModelArchimateObject: the figure and the fill colour of the class', () => {
    expect(
      newComponentFormats(
        { eClass: 'DiagramModelArchimateObject', conceptType: 'BusinessProcess' },
        {
          ...DEFAULT_APPEARANCE_DEFAULTS,
          figures: { BusinessProcess: 1 },
          fillColours: { BusinessProcess: '#ededed' },
        },
      ),
    ).toEqual({ figure: 1, fillColor: '#ededed' });
  });

  it('Archi’s defaults give nothing', () => {
    for (const eClass of [
      'DiagramModelArchimateObject',
      'DiagramModelGroup',
      'DiagramModelNote',
      'DiagramModelReference',
      'DiagramModelArchimateConnection',
      'DiagramModelConnection',
    ]) {
      expect(
        newComponentFormats({ eClass, conceptType: 'BusinessActor' }, DEFAULT_APPEARANCE_DEFAULTS),
      ).toEqual({});
    }
  });

  it('the model’s colours and derived line colours for objects, its line colour for connections', () => {
    expect(
      newComponentFormats(
        { eClass: 'DiagramModelArchimateObject', conceptType: 'BusinessActor' },
        custom,
      ),
    ).toEqual({
      figure: 1,
      deriveElementLineColor: false,
      fillColor: '#eeeeee',
      lineColor: '#111111',
    });
    expect(newComponentFormats({ eClass: 'DiagramModelNote', legend: true }, custom)).toEqual({
      deriveElementLineColor: false,
      fillColor: '#00ffff',
      lineColor: '#111111',
    });
    // A view reference has no colour of its own in Archi's preferences.
    expect(newComponentFormats({ eClass: 'DiagramModelReference' }, custom)).toEqual({
      deriveElementLineColor: false,
      lineColor: '#111111',
    });
    expect(newComponentFormats({ eClass: 'DiagramModelConnection' }, custom)).toEqual({
      lineColor: '#222222',
    });
    expect(newComponentFormats({ eClass: 'DiagramModelImage' }, custom)).toEqual({});
  });
});

describe('providerFormats and newComponent (ArchimateDiagramModelFactory with the UI providers)', () => {
  it('testGetNewObjectNote, testGetNewObjectGroup: a note, a legend, a group, and a grouping align to the left', () => {
    expect(providerFormats({ eClass: 'DiagramModelNote' })).toEqual({ textAlignment: 1 });
    expect(providerFormats({ eClass: 'DiagramModelNote', legend: true })).toEqual({
      textAlignment: 1,
    });
    expect(providerFormats({ eClass: 'DiagramModelGroup' })).toEqual({ textAlignment: 1 });
    expect(
      providerFormats({ eClass: 'DiagramModelArchimateObject', conceptType: 'Grouping' }),
    ).toEqual({ textAlignment: 1 });
    // Elements and connections take the stored defaults: centre and top.
    for (const kind of [
      { eClass: 'DiagramModelArchimateObject', conceptType: 'BusinessActor' },
      { eClass: 'DiagramModelArchimateConnection', conceptType: 'ServingRelationship' },
      { eClass: 'DiagramModelReference' },
      { eClass: 'DiagramModelImage' },
    ]) {
      expect(providerFormats(kind)).toEqual({});
    }
  });

  it('writes both onto the new component, as the model stores them', () => {
    const object = { eClass: 'DiagramModelArchimateObject', id: 'o', archimateElement: 'e' };
    expect(
      newComponent(
        object,
        { eClass: 'DiagramModelArchimateObject', conceptType: 'BusinessActor' },
        custom,
      ),
    ).toEqual({
      ...object,
      type: 1,
      fillColor: '#eeeeee',
      lineColor: '#111111',
      features: [{ eClass: 'Feature', name: 'deriveElementLineColor', value: 'false' }],
    });
    const note = { eClass: 'DiagramModelNote', id: 'n' };
    expect(newComponent(note, { eClass: 'DiagramModelNote' }, DEFAULT_APPEARANCE_DEFAULTS)).toEqual(
      { ...note, textAlignment: 1 },
    );
    // Archi's defaults leave an element's object as it is.
    expect(
      newComponent(
        object,
        { eClass: 'DiagramModelArchimateObject', conceptType: 'BusinessActor' },
        DEFAULT_APPEARANCE_DEFAULTS,
      ),
    ).toEqual(object);
  });
});
