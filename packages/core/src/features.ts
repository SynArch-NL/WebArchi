// Features: the name and value pairs that Archi stores on model objects for properties that are
// not part of the ecore, such as `lineAlpha` or `legend`.
//
// Ported from Archi (MIT, see THIRD_PARTY_NOTICES.md): FeaturesEList.putString, getString, and
// getFeature (archi-master/com.archimatetool.model/src/com/archimatetool/model/impl/
// FeaturesEList.java).

import type { Feature } from './generated/model-types.ts';
import { createObject } from './model.ts';

/** The first feature with the given name, if any. */
export function getFeature(features: readonly Feature[], name: string): Feature | undefined {
  return features.find((feature) => feature.name === name);
}

/** The value of the first feature with the given name, or `defaultValue`. */
export function getFeatureValue(
  features: readonly Feature[],
  name: string,
  defaultValue: string,
): string {
  return getFeature(features, name)?.value ?? defaultValue;
}

/**
 * The features with `name` set to `value`: a value equal to `defaultValue` removes the feature;
 * an existing feature keeps its place with the new value; a new one is added at the end.
 */
export function putFeature(
  features: readonly Feature[],
  name: string,
  value: string,
  defaultValue = '',
): readonly Feature[] {
  const index = features.findIndex((feature) => feature.name === name);
  if (value === defaultValue) {
    return index < 0 ? features : features.filter((_, position) => position !== index);
  }
  if (index < 0) {
    return [...features, createObject('Feature', { name, value })];
  }
  const existing = features[index];
  return existing?.value === value
    ? features
    : features.map((feature, position) => (position === index ? { ...feature, value } : feature));
}
