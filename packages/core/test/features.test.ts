// Features, with the cases of Archi's FeaturesEListTests for putString and getString.

import { describe, expect, it } from 'vitest';

import {
  createObject,
  getFeature,
  getFeatureValue,
  putFeature,
  type Feature,
} from '../src/index.ts';

const feature = (name: string, value: string): Feature => createObject('Feature', { name, value });

describe('putFeature (FeaturesEListTests)', () => {
  it('adds a feature', () => {
    expect(putFeature([], 'name1', 'value1')).toEqual([feature('name1', 'value1')]);
  });

  it('changes the value of an existing feature in its place', () => {
    const features = [feature('a', '1'), feature('name1', 'value1'), feature('b', '2')];
    const changed = putFeature(features, 'name1', 'value2');
    expect(changed.map((item) => [item.name, item.value])).toEqual([
      ['a', '1'],
      ['name1', 'value2'],
      ['b', '2'],
    ]);
    expect(putFeature(changed, 'name1', 'value2')).toBe(changed);
  });

  it('removes the feature, or does not add it, for the default value', () => {
    const features = putFeature([], 'name1', 'value', 'default');
    expect(features).toEqual([feature('name1', 'value')]);
    expect(putFeature(features, 'name1', 'default', 'default')).toEqual([]);
    expect(putFeature([], 'name1', 'default', 'default')).toEqual([]);
    // The default of the default value is the empty string.
    expect(putFeature(features, 'name1', '')).toEqual([]);
  });

  it('stores numbers and booleans as their text (putInt, putBoolean)', () => {
    expect(putFeature([], 'name1', String(1), String(0))).toEqual([feature('name1', '1')]);
    expect(putFeature([], 'name1', String(1), String(1))).toEqual([]);
    expect(putFeature([], 'name1', String(true), String(false))).toEqual([
      feature('name1', 'true'),
    ]);
  });

  it('acts on the first feature of a name', () => {
    const features = [feature('x', '1'), feature('x', '2')];
    expect(putFeature(features, 'x', '3').map((item) => item.value)).toEqual(['3', '2']);
    expect(putFeature(features, 'x', '').map((item) => item.value)).toEqual(['2']);
  });
});

describe('getFeature and getFeatureValue', () => {
  it('give the first feature of a name, or the default value', () => {
    const features = [feature('x', '1'), feature('x', '2')];
    expect(getFeature(features, 'x')?.value).toBe('1');
    expect(getFeature(features, 'y')).toBeUndefined();
    expect(getFeatureValue(features, 'x', 'default')).toBe('1');
    expect(getFeatureValue(features, 'y', 'default')).toBe('default');
  });
});
