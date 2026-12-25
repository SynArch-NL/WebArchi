// The names of the Open Group Exchange Format and their mapping to Archi's classes and viewpoints.
// Ported from Archi (MIT, see THIRD_PARTY_NOTICES.md):
//   org.opengroup.archimate.xmlexchange/…/IXMLExchangeGlobals.java   namespaces and names
//   org.opengroup.archimate.xmlexchange/…/XMLTypeMapper.java         concept and viewpoint names

import { xmlRootStart } from '@webarchi/core';

/** The namespace of the exchange format; version 3.1 of the format keeps the one of 3.0. */
export const ARCHIMATE3_NAMESPACE = 'http://www.opengroup.org/xsd/archimate/3.0/';
export const ARCHIMATE3_SCHEMA_LOCATION =
  'http://www.opengroup.org/xsd/archimate/3.1/archimate3_Diagram.xsd';
export const XSI_NAMESPACE = 'http://www.w3.org/2001/XMLSchema-instance';
export const DC_NAMESPACE = 'http://purl.org/dc/elements/1.1/';
export const DC_SCHEMA_LOCATION = 'http://www.opengroup.org/xsd/archimate/3.1/dc.xsd';

/**
 * The Dublin Core terms of the metadata, in the order of Archi's export dialog
 * (`ExportToXMLPageMetadata`), which is the order in which the exporter writes them.
 */
export const DUBLIN_CORE_TERMS = [
  'title',
  'creator',
  'subject',
  'description',
  'publisher',
  'contributor',
  'date',
  'type',
  'format',
  'identifier',
  'source',
  'language',
  'relation',
  'coverage',
  'rights',
] as const;

export type DublinCoreTerm = (typeof DUBLIN_CORE_TERMS)[number];

/** The concept names of the exchange format with Archi's classes (`ElementsMapping`). */
const CONCEPT_NAMES: readonly (readonly [string, string])[] = [
  ['Capability', 'Capability'],
  ['CourseOfAction', 'CourseOfAction'],
  ['Resource', 'Resource'],
  ['ValueStream', 'ValueStream'],
  ['BusinessActor', 'BusinessActor'],
  ['BusinessCollaboration', 'BusinessCollaboration'],
  ['BusinessEvent', 'BusinessEvent'],
  ['BusinessFunction', 'BusinessFunction'],
  ['BusinessInteraction', 'BusinessInteraction'],
  ['BusinessInterface', 'BusinessInterface'],
  ['BusinessObject', 'BusinessObject'],
  ['BusinessProcess', 'BusinessProcess'],
  ['BusinessRole', 'BusinessRole'],
  ['BusinessService', 'BusinessService'],
  ['Contract', 'Contract'],
  ['Product', 'Product'],
  ['Representation', 'Representation'],
  ['ApplicationCollaboration', 'ApplicationCollaboration'],
  ['ApplicationComponent', 'ApplicationComponent'],
  ['ApplicationEvent', 'ApplicationEvent'],
  ['ApplicationFunction', 'ApplicationFunction'],
  ['ApplicationInteraction', 'ApplicationInteraction'],
  ['ApplicationInterface', 'ApplicationInterface'],
  ['ApplicationProcess', 'ApplicationProcess'],
  ['ApplicationService', 'ApplicationService'],
  ['DataObject', 'DataObject'],
  ['Artifact', 'Artifact'],
  ['CommunicationNetwork', 'CommunicationNetwork'],
  ['Device', 'Device'],
  ['Node', 'Node'],
  ['Path', 'Path'],
  ['SystemSoftware', 'SystemSoftware'],
  ['TechnologyCollaboration', 'TechnologyCollaboration'],
  ['TechnologyInteraction', 'TechnologyInteraction'],
  ['TechnologyInterface', 'TechnologyInterface'],
  ['TechnologyEvent', 'TechnologyEvent'],
  ['TechnologyFunction', 'TechnologyFunction'],
  ['TechnologyProcess', 'TechnologyProcess'],
  ['TechnologyService', 'TechnologyService'],
  ['DistributionNetwork', 'DistributionNetwork'],
  ['Equipment', 'Equipment'],
  ['Facility', 'Facility'],
  ['Material', 'Material'],
  ['Assessment', 'Assessment'],
  ['Constraint', 'Constraint'],
  ['Driver', 'Driver'],
  ['Goal', 'Goal'],
  ['Outcome', 'Outcome'],
  ['Meaning', 'Meaning'],
  ['Principle', 'Principle'],
  ['Requirement', 'Requirement'],
  ['Stakeholder', 'Stakeholder'],
  ['Value', 'Value'],
  ['Deliverable', 'Deliverable'],
  ['Gap', 'Gap'],
  ['ImplementationEvent', 'ImplementationEvent'],
  ['Plateau', 'Plateau'],
  ['WorkPackage', 'WorkPackage'],
  ['Grouping', 'Grouping'],
  ['Location', 'Location'],
  ['Assignment', 'AssignmentRelationship'],
  ['Access', 'AccessRelationship'],
  ['Association', 'AssociationRelationship'],
  ['Composition', 'CompositionRelationship'],
  ['Aggregation', 'AggregationRelationship'],
  ['Serving', 'ServingRelationship'],
  ['Triggering', 'TriggeringRelationship'],
  ['Flow', 'FlowRelationship'],
  ['Realization', 'RealizationRelationship'],
  ['Specialization', 'SpecializationRelationship'],
  ['Influence', 'InfluenceRelationship'],
  ['AndJunction', 'Junction'],
  ['OrJunction', 'Junction'],
];

const CLASS_OF_NAME: ReadonlyMap<string, string> = new Map(CONCEPT_NAMES);
const NAME_OF_CLASS: ReadonlyMap<string, string> = new Map(
  CONCEPT_NAMES.filter(([, eClass]) => eClass !== 'Junction').map(([name, eClass]) => [
    eClass,
    name,
  ]),
);

/** The class of a concept name of the exchange format, or `undefined` for an unknown name. */
export function conceptClassOf(name: string): string | undefined {
  return CLASS_OF_NAME.get(name);
}

/**
 * The name of a concept in the exchange format (`getArchimateConceptName`): a Junction is an
 * `OrJunction` or an `AndJunction` by its type.
 */
export function conceptNameOf(eClass: string, junctionType?: string): string | undefined {
  if (eClass === 'Junction') {
    return junctionType === 'or' ? 'OrJunction' : 'AndJunction';
  }
  return NAME_OF_CLASS.get(eClass);
}

/**
 * Archi's viewpoint IDs with their names in the exchange format (`ViewPointsMapping`); '' is no
 * viewpoint. "Application Platform", "Goal Contribution", and "Principles" have no viewpoint in
 * Archi.
 */
const VIEWPOINT_NAMES: readonly (readonly [string, string])[] = [
  ['', ''],
  ['organization', 'Organization'],
  ['information_structure', 'Information Structure'],
  ['technology', 'Technology'],
  ['layered', 'Layered'],
  ['physical', 'Physical'],
  ['product', 'Product'],
  ['application_structure', 'Application Structure'],
  ['application_usage', 'Application Usage'],
  ['technology_usage', 'Technology Usage'],
  ['business_process_cooperation', 'Business Process Cooperation'],
  ['application_cooperation', 'Application Cooperation'],
  ['service_realization', 'Service Realization'],
  ['implementation_deployment', 'Implementation and Deployment'],
  ['goal_realization', 'Goal Realization'],
  ['requirements_realization', 'Requirements Realization'],
  ['motivation', 'Motivation'],
  ['strategy', 'Strategy'],
  ['capability', 'Capability Map'],
  ['outcome_realization', 'Outcome Realization'],
  ['resource', 'Resource Map'],
  ['project', 'Project'],
  ['migration', 'Migration'],
  ['implementation_migration', 'Implementation and Migration'],
  ['stakeholder', 'Stakeholder'],
  ['value_stream', 'Value Stream'],
];

const NAME_OF_VIEWPOINT: ReadonlyMap<string, string> = new Map(VIEWPOINT_NAMES);
const VIEWPOINT_OF_NAME: ReadonlyMap<string, string> = new Map(
  VIEWPOINT_NAMES.map(([id, name]) => [name, id]),
);

/** The exchange name of a viewpoint ID, or `undefined` for one that Archi does not map. */
export function viewpointNameOf(viewpointId: string): string | undefined {
  return NAME_OF_VIEWPOINT.get(viewpointId);
}

/** The viewpoint ID of an exchange name, '' (none) for an unknown name (`getViewpointID`). */
export function viewpointIdOf(name: string): string {
  return VIEWPOINT_OF_NAME.get(name) ?? '';
}

/** An attribute of a start tag: its name, and its value in double or in single quotes. */
const ATTRIBUTE = /\s([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/**
 * Whether XML text is an exchange file: its root element is `model` in the namespace of the
 * format, with or without a prefix. Only the start of the text is read.
 */
export function isExchangeXml(text: string): boolean {
  const head = text.slice(0, 64 * 1024);
  // Behind the declaration, comments, processing instructions, and white space.
  const root = xmlRootStart(head);
  const start = /^<([\w.-]+:)?model[\s/>]/.exec(head.slice(root));
  if (start === null) {
    return false;
  }
  const tagEnd = text.indexOf('>', root + start[0].length - 1);
  const tag = text.slice(root, tagEnd < 0 ? undefined : tagEnd);
  const prefix = start[1]?.slice(0, -1);
  const declaration = prefix === undefined ? 'xmlns' : `xmlns:${prefix}`;
  for (const [, name, double, single] of tag.matchAll(ATTRIBUTE)) {
    if (name === declaration) {
      return (double ?? single) === ARCHIMATE3_NAMESPACE;
    }
  }
  return false;
}
