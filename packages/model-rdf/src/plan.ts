// The stored features of each class with their mapping, worked out once per class, so that
// mapping a large model does not look up every feature of every object again.

import {
  RDF_FEATURES,
  allFeatures,
  isDelegatedFeature,
  type ModelFeature,
  type RdfFeatureMapping,
} from '@webarchi/core';

export interface FeaturePlan {
  readonly feature: ModelFeature;
  readonly mapping: RdfFeatureMapping;
  /** For a value list: the value as Archi stores it (as a string), by the IRI of the value. */
  readonly valuesByIri: ReadonlyMap<string, string> | undefined;
}

const plans = new Map<string, readonly FeaturePlan[]>();

export function featureMapping(feature: ModelFeature): RdfFeatureMapping {
  const mapping = RDF_FEATURES[`${feature.owner}.${feature.name}`];
  if (mapping === undefined) {
    throw new Error(`The RDF mapping has no entry for ${feature.owner}.${feature.name}`);
  }
  return mapping;
}

/**
 * The features of a class that hold data, in the order of Archi's files: without the transient
 * and the delegated ones (`DELEGATED_FEATURES`).
 */
export function featurePlan(className: string): readonly FeaturePlan[] {
  let plan = plans.get(className);
  if (plan === undefined) {
    plan = allFeatures(className)
      .filter(
        (feature) => feature.transient !== true && !isDelegatedFeature(className, feature.name),
      )
      .map((feature) => {
        const mapping = featureMapping(feature);
        return {
          feature,
          mapping,
          valuesByIri:
            mapping.kind === 'value'
              ? new Map(Object.entries(mapping.values).map(([value, iri]) => [iri, value]))
              : undefined,
        };
      });
    plans.set(className, plan);
  }
  return plan;
}
