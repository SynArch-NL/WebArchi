// How the classes and features of the metamodel appear in a .archimate file: the XML name of a
// class or feature, whether a feature is an XML attribute or a child element, and the legacy
// names of older models. The parser and the serialiser share these lookups.
//
// Based on Archi (MIT, see THIRD_PARTY_NOTICES.md): the legacy names of ConverterExtendedMetadata
// (archi-master/com.archimatetool.model/src/com/archimatetool/model/util/
// ConverterExtendedMetadata.java), through the generated LEGACY_TYPE_NAMES and
// LEGACY_ATTRIBUTE_NAMES. The XML form follows EMF's XML mapping with extended metadata, built
// from its behaviour; no EMF (EPL) code is used.

import {
  LEGACY_ATTRIBUTE_NAMES,
  LEGACY_TYPE_NAMES,
  METAMODEL_CLASSES,
  allFeatures,
  getMetamodelClass,
  isDelegatedFeature,
  type MetamodelClass,
  type ModelFeature,
} from '@webarchi/core';

/** An XML attribute or a child element. */
export type XmlForm = 'attribute' | 'element';

/** The name of a class or feature in a .archimate file. */
export function xmlNameOf(item: { readonly name: string; readonly xmlName?: string }): string {
  return item.xmlName ?? item.name;
}

/**
 * How Archi writes a feature: containment references and attributes of the kind `element` as
 * child elements; other attributes, and references to other objects (by ID), as XML attributes.
 */
export function xmlFormOf(feature: ModelFeature): XmlForm {
  if (feature.kind === 'reference') {
    return feature.containment === true ? 'element' : 'attribute';
  }
  return feature.xmlKind === 'element' ? 'element' : 'attribute';
}

const classesByXmlName: ReadonlyMap<string, MetamodelClass> = new Map(
  METAMODEL_CLASSES.map((metamodelClass) => [xmlNameOf(metamodelClass), metamodelClass]),
);
const legacyTypeNames: ReadonlyMap<string, string> = new Map(Object.entries(LEGACY_TYPE_NAMES));

/**
 * The class for an `xsi:type` or element name of Archi's namespace, legacy names first (as
 * ConverterExtendedMetadata does). Only XML names match: `DiagramObject`, not
 * `DiagramModelArchimateObject`. The class may be abstract.
 */
export function classForXmlName(name: string): MetamodelClass | undefined {
  const legacyClass = legacyTypeNames.get(name);
  return legacyClass !== undefined ? getMetamodelClass(legacyClass) : classesByXmlName.get(name);
}

/** The classes that a containment or reference may hold. */
export function allowedClassesOf(feature: ModelFeature & { readonly kind: 'reference' }) {
  return feature.allowedTypes ?? [feature.type];
}

const featureOrderCache = new Map<string, readonly ModelFeature[]>();

/**
 * The features of a class in the order in which Archi writes them: first the features without an
 * XML kind in their ecore annotation, then those with one, each group in the order of
 * `allFeatures`. Files saved by Archi show this order, for example `bounds` (no kind) before
 * `feature`, `sourceConnection`, and `child` (kind `element`). Transient and delegated features
 * (`DELEGATED_FEATURES`) are left out.
 */
export function xmlFeatureOrder(className: string): readonly ModelFeature[] {
  const cached = featureOrderCache.get(className);
  if (cached !== undefined) {
    return cached;
  }
  const features = allFeatures(className).filter(
    (feature) => feature.transient !== true && !isDelegatedFeature(className, feature.name),
  );
  const result = [
    ...features.filter((feature) => feature.xmlKind === undefined),
    ...features.filter((feature) => feature.xmlKind !== undefined),
  ];
  featureOrderCache.set(className, result);
  return result;
}

export interface XmlFeatures {
  /**
   * Features written as XML attributes, by XML name, in the order of {@link xmlFeatureOrder};
   * legacy attribute names follow.
   */
  readonly attributes: ReadonlyMap<string, ModelFeature>;
  /** Features written as child elements, by XML name, in the order of {@link xmlFeatureOrder}. */
  readonly elements: ReadonlyMap<string, ModelFeature>;
}

const xmlFeatureCache = new Map<string, XmlFeatures>();

/** The features of a class by the XML name of the form in which Archi writes them. */
export function xmlFeatures(className: string): XmlFeatures {
  const cached = xmlFeatureCache.get(className);
  if (cached !== undefined) {
    return cached;
  }
  const attributes = new Map<string, ModelFeature>();
  const elements = new Map<string, ModelFeature>();
  const features = xmlFeatureOrder(className);
  for (const feature of features) {
    if (feature.kind === 'attribute' && feature.many) {
      throw new Error(`${className}.${feature.name}: many-valued attributes are not supported`);
    }
    const target = xmlFormOf(feature) === 'attribute' ? attributes : elements;
    const name = xmlNameOf(feature);
    if (target.has(name)) {
      throw new Error(`${className}: two features with the XML name ${name}`);
    }
    target.set(name, feature);
  }
  for (const legacy of LEGACY_ATTRIBUTE_NAMES) {
    const feature = features.find((item) => item.name === legacy.featureName);
    if (legacy.className === className && feature !== undefined) {
      attributes.set(legacy.xmlName, feature);
    }
  }
  const result = { attributes, elements };
  xmlFeatureCache.set(className, result);
  return result;
}
