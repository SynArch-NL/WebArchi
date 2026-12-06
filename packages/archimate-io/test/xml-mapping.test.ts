import { METAMODEL_CLASSES } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import {
  classForXmlName,
  xmlFeatureOrder,
  xmlFeatures,
  xmlFormOf,
  xmlNameOf,
} from '../src/xml-mapping.ts';

const CONCRETE_CLASSES = METAMODEL_CLASSES.filter(
  (metamodelClass) => !metamodelClass.abstract && !metamodelClass.interface,
);

describe('the XML mapping', () => {
  it('has unique XML names for the features of every concrete class', () => {
    for (const metamodelClass of CONCRETE_CLASSES) {
      expect(() => xmlFeatures(metamodelClass.name), metamodelClass.name).not.toThrow();
    }
  });

  it('finds classes by their XML name and legacy name only', () => {
    expect(classForXmlName('model')?.name).toBe('ArchimateModel');
    expect(classForXmlName('DiagramObject')?.name).toBe('DiagramModelArchimateObject');
    expect(classForXmlName('Connection')?.name).toBe('DiagramModelArchimateConnection');
    expect(classForXmlName('Group')?.name).toBe('DiagramModelGroup');
    expect(classForXmlName('BusinessActor')?.name).toBe('BusinessActor');
    expect(classForXmlName('UsedByRelationship')?.name).toBe('ServingRelationship');
    expect(classForXmlName('DiagramModel')?.name).toBe('ArchimateDiagramModel');
    expect(classForXmlName('DiagramModelArchimateObject')).toBeUndefined();
    expect(classForXmlName('ArchimateModel')).toBeUndefined();
    expect(classForXmlName('constructor')).toBeUndefined();
    expect(classForXmlName('toString')).toBeUndefined();
  });

  it('gives every feature the XML name and form in which Archi writes it', () => {
    const reference = xmlFeatures('DiagramModelReference');
    expect(reference.attributes.get('model')?.name).toBe('referencedModel');
    expect(reference.elements.get('bounds')?.name).toBe('bounds');

    const diagramObject = xmlFeatures('DiagramModelArchimateObject');
    expect([...diagramObject.attributes.keys()]).toContain('targetConnections');
    expect([...diagramObject.elements.keys()]).toEqual([
      'bounds',
      'feature',
      'sourceConnection',
      'child',
    ]);

    const concept = xmlFeatures('BusinessActor');
    expect([...concept.attributes.keys()]).toEqual(['name', 'id', 'profiles']);
    expect([...concept.elements.keys()]).toEqual(['feature', 'documentation', 'property']);

    expect([...xmlFeatures('ArchimateModel').elements.keys()]).toEqual([
      'metadata',
      'folder',
      'feature',
      'property',
      'purpose',
      'profile',
    ]);
  });

  it('maps the legacy relationship attribute of an ArchiMate connection only', () => {
    expect(
      xmlFeatures('DiagramModelArchimateConnection').attributes.get('relationship')?.name,
    ).toBe('archimateRelationship');
    expect(xmlFeatures('DiagramModelConnection').attributes.has('relationship')).toBe(false);
  });

  it('writes features without an XML kind before those with one', () => {
    for (const metamodelClass of CONCRETE_CLASSES) {
      const kinds = xmlFeatureOrder(metamodelClass.name).map(
        (feature) => feature.xmlKind !== undefined,
      );
      expect(kinds, metamodelClass.name).toEqual([...kinds].sort((a, b) => Number(a) - Number(b)));
    }
    const folder = xmlFeatureOrder('Folder');
    expect(folder.map((feature) => `${xmlNameOf(feature)}:${xmlFormOf(feature)}`)).toEqual([
      'name:attribute',
      'id:attribute',
      'type:attribute',
      'feature:element',
      'folder:element',
      'documentation:element',
      'property:element',
      'element:element',
    ]);
  });
});
