import { LEGACY_TYPE_NAMES, createObject, indexModel, type ModelObject } from '@webarchi/core';
import { nestedFoldersModel, nestedFoldersXml } from '@webarchi/core/testing';
import { describe, expect, it } from 'vitest';

import {
  ArchimateParseError,
  MAX_XML_DEPTH,
  serializeArchimateXml,
  type ArchimateIssue,
} from '../src/index.ts';
import { parseArchimateXml } from '../src/parse.ts';

const NAMESPACES =
  'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate"';

function modelXml(body: string, attributes = 'name="Test" id="m1" version="5.0.0"'): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<archimate:model ${NAMESPACES} ${attributes}>\n${body}\n</archimate:model>\n`;
}

/** A model whose business folder holds the given elements. */
function folderXml(elements: string): string {
  return modelXml(`<folder name="Business" id="f1" type="business">${elements}</folder>`);
}

/** A model with one business actor `a1`, one relationship `r1`, and a view `v1` with `body`. */
function viewXml(body: string): string {
  return modelXml(
    `<folder name="Business" id="f1" type="business">
       <element xsi:type="archimate:BusinessActor" name="Actor" id="a1"/>
       <element xsi:type="archimate:BusinessRole" name="Role" id="a2"/>
       <element xsi:type="archimate:AssignmentRelationship" id="r1" source="a1" target="a2"/>
     </folder>
     <folder name="Views" id="f2" type="diagrams">
       <element xsi:type="archimate:ArchimateDiagramModel" name="View" id="v1">${body}</element>
     </folder>`,
  );
}

function objectById(xml: string, id: string): ModelObject | undefined {
  return indexModel(parseArchimateXml(xml).model).byId.get(id);
}

function warningsOf(xml: string): [string, string][] {
  return parseArchimateXml(xml).warnings.map((warning) => [warning.code, warning.message]);
}

function issuesOf(xml: string): readonly ArchimateIssue[] {
  try {
    parseArchimateXml(xml);
  } catch (error) {
    if (error instanceof ArchimateParseError) {
      return error.issues;
    }
    throw error;
  }
  throw new Error('expected an ArchimateParseError');
}

function errorsOf(xml: string): [string, string][] {
  return issuesOf(xml)
    .filter((issue) => issue.severity === 'error')
    .map((issue) => [issue.code, issue.message]);
}

/** The problem of a file that nests deeper than the reader takes. */
const TOO_DEEP = ['NestingTooDeep', 'The file nests its elements deeper than 256 levels.'];

describe('parseArchimateXml', () => {
  it('reads objects with the defaults of the metamodel', () => {
    const xml = viewXml(
      '<child xsi:type="archimate:DiagramObject" id="d1" archimateElement="a1"><bounds x="10" y="20"/></child>',
    );
    const { model, warnings } = parseArchimateXml(xml);
    expect(warnings).toEqual([]);
    expect(model).toMatchObject({ eClass: 'ArchimateModel', name: 'Test', id: 'm1', purpose: '' });

    const index = indexModel(model);
    expect(index.byId.get('a1')).toEqual(
      createObject('BusinessActor', { name: 'Actor', id: 'a1' }),
    );
    expect(index.byId.get('r1')).toEqual(
      createObject('AssignmentRelationship', { id: 'r1', source: 'a1', target: 'a2' }),
    );
    expect(index.byId.get('d1')).toEqual(
      createObject('DiagramModelArchimateObject', {
        id: 'd1',
        archimateElement: 'a1',
        bounds: createObject('Bounds', { x: 10, y: 20 }),
      }),
    );
    const diagramObject = index.byId.get('d1');
    expect(diagramObject).toMatchObject({ alpha: 255, textAlignment: 2, lineWidth: 1 });
    expect(diagramObject !== undefined && 'fillColor' in diagramObject).toBe(false);
  });

  it('reads text elements, properties, features, profiles, and metadata', () => {
    const xml = modelXml(
      `<folder name="Business" id="f1" type="business">
         <element xsi:type="archimate:BusinessActor" name="A &amp; B&#xA;C" id="a1" profiles="p1">
           <documentation>Line 1&#xD;
Line 2 &lt;b&gt; <![CDATA[<raw> & text]]></documentation>
           <property key="k1" value="v1"/>
           <property key="k2"/>
           <feature name="lineStyle" value="2"/>
         </element>
       </folder>
       <purpose>Why</purpose>
       <metadata><entry key="mk" value="mv"/></metadata>
       <profile name="Customer" id="p1" conceptType="BusinessActor"/>`,
    );
    const { model, warnings } = parseArchimateXml(xml);
    expect(warnings).toEqual([]);
    expect(model.purpose).toBe('Why');
    expect(model.metadata).toEqual(
      createObject('Metadata', { entries: [createObject('Property', { key: 'mk', value: 'mv' })] }),
    );
    expect(model.profiles).toEqual([
      createObject('Profile', { name: 'Customer', id: 'p1', conceptType: 'BusinessActor' }),
    ]);
    expect(indexModel(model).byId.get('a1')).toEqual(
      createObject('BusinessActor', {
        name: 'A & B\nC',
        id: 'a1',
        profiles: ['p1'],
        documentation: 'Line 1\r\nLine 2 <b> <raw> & text',
        properties: [
          createObject('Property', { key: 'k1', value: 'v1' }),
          createObject('Property', { key: 'k2' }),
        ],
        features: [createObject('Feature', { name: 'lineStyle', value: '2' })],
      }),
    );
  });

  it('ignores the name of ArchiMate diagram objects and connections, as Archi does', () => {
    const xml = viewXml(
      `<child xsi:type="archimate:DiagramObject" id="d1" name="Not stored" archimateElement="a1">
         <sourceConnection xsi:type="archimate:Connection" id="c1" name="Not stored" source="d1" target="d1" archimateRelationship="r1"/>
       </child>
       <child xsi:type="archimate:Note" id="n1" name="Stored"/>`,
    );
    expect(warningsOf(xml)).toEqual([]);
    expect(objectById(xml, 'd1')).toMatchObject({ name: '' });
    expect(objectById(xml, 'c1')).toMatchObject({ name: '' });
    expect(objectById(xml, 'n1')).toMatchObject({ name: 'Stored' });
  });

  it('reads a line end in an attribute as a space, as XML prescribes', () => {
    expect(
      objectById(folderXml('<element xsi:type="archimate:Node" name="a\nb" id="n1"/>'), 'n1'),
    ).toMatchObject({ name: 'a b' });
  });

  it('keeps the order of contained objects', () => {
    const { model } = parseArchimateXml(
      modelXml(
        `<folder name="Business" id="f1" type="business">
           <folder name="Sub" id="f3"/>
           <element xsi:type="archimate:BusinessActor" id="a2"/>
           <element xsi:type="archimate:BusinessActor" id="a1"/>
         </folder>
         <folder name="Other" id="f2" type="other"/>`,
      ),
    );
    expect(model.folders.map((folder) => folder.id)).toEqual(['f1', 'f2']);
    expect(model.folders[0]?.folders.map((folder) => folder.type)).toEqual(['user']);
    expect(model.folders[0]?.elements.map((element) => element.id)).toEqual(['a2', 'a1']);
  });

  describe('legacy names (ConverterExtendedMetadata)', () => {
    it.each(Object.entries(LEGACY_TYPE_NAMES))('reads %s as %s', (legacyName, className) => {
      const xml = folderXml(`<element xsi:type="archimate:${legacyName}" id="x1"/>`);
      expect(objectById(xml, 'x1')?.eClass).toBe(className);
    });

    it('keeps an OrJunction an or-junction, where Archi makes it an and-junction', () => {
      const xml = folderXml(
        `<element xsi:type="archimate:OrJunction" id="j1"/>
         <element xsi:type="archimate:AndJunction" id="j2"/>`,
      );
      expect(objectById(xml, 'j1')).toMatchObject({ eClass: 'Junction', type: 'or' });
      expect(objectById(xml, 'j2')).toMatchObject({ eClass: 'Junction', type: '' });
    });

    it('reads the relationship attribute of a connection as its relationship', () => {
      const xml = viewXml(
        `<child xsi:type="archimate:DiagramObject" id="d1" targetConnections="c1" archimateElement="a1">
           <sourceConnection xsi:type="archimate:Connection" id="c1" source="d1" target="d1" relationship="r1"/>
           <sourceConnection id="c2" source="d1" target="d1" relationship="r1"/>
         </child>`,
      );
      expect(objectById(xml, 'c1')).toMatchObject({ archimateRelationship: 'r1' });
      expect(objectById(xml, 'c2')?.eClass).toBe('DiagramModelConnection');
      expect(warningsOf(xml)).toEqual([['UnknownFeature', "Feature 'relationship' not found."]]);
    });
  });

  describe('values', () => {
    it('reads integers as Java does and keeps the default for an illegal one', () => {
      const xml = viewXml(
        `<child xsi:type="archimate:DiagramObject" id="d1" archimateElement="a1" alpha="+100" lineWidth="abc" textAlignment="1.5">
           <bounds x="-5" y="99999999999" width=" 7"/>
         </child>`,
      );
      expect(objectById(xml, 'd1')).toMatchObject({
        alpha: 100,
        lineWidth: 1,
        textAlignment: 2,
        bounds: { x: -5, y: 0, width: -1, height: -1 },
      });
      expect(warningsOf(xml)).toEqual([
        ['IllegalValue', "Value 'abc' is not legal for 'lineWidth'."],
        ['IllegalValue', "Value '1.5' is not legal for 'textAlignment'."],
        ['IllegalValue', "Value '99999999999' is not legal for 'y'."],
        ['IllegalValue', "Value ' 7' is not legal for 'width'."],
      ]);
    });

    it('reads booleans in any case and enum literals exactly', () => {
      const xml = modelXml(
        `<folder name="Relations" id="f1" type="Relations">
           <element xsi:type="archimate:BusinessActor" id="a1"/>
           <element xsi:type="archimate:AssociationRelationship" id="r1" source="a1" target="a1" directed="TRUE"/>
           <element xsi:type="archimate:AssociationRelationship" id="r2" source="a1" target="a1" directed="yes"/>
         </folder>`,
      );
      expect(objectById(xml, 'f1')).toMatchObject({ type: 'user' });
      expect(objectById(xml, 'r1')).toMatchObject({ directed: true });
      expect(objectById(xml, 'r2')).toMatchObject({ directed: false });
      expect(warningsOf(xml)).toEqual([
        ['IllegalValue', "Value 'Relations' is not legal for 'type'."],
        ['IllegalValue', "Value 'yes' is not legal for 'directed'."],
      ]);
    });
  });

  describe('unknown features', () => {
    it('leaves out unknown attributes and elements with their content, with warnings', () => {
      const xml = folderXml(
        `<element xsi:type="archimate:BusinessActor" id="a1" color="red" xml:lang="en">
           <something><element xsi:type="archimate:Bogus" id="x"/></something>
           <archimate:property key="k"/>
           <documentation>a<b>skipped</b>c</documentation>
         </element>`,
      );
      expect(objectById(xml, 'a1')).toEqual(
        createObject('BusinessActor', { id: 'a1', documentation: 'ac' }),
      );
      expect(warningsOf(xml)).toEqual([
        ['UnknownFeature', "Feature 'color' not found."],
        ['UnknownFeature', "Feature 'xml:lang' not found."],
        ['UnknownFeature', "Feature 'something' not found."],
        ['UnknownFeature', "Feature 'archimate:property' not found."],
        ['UnknownFeature', "Feature 'b' not found."],
      ]);
    });

    it('accepts features only in the form in which Archi writes them', () => {
      const xml = viewXml(
        `<child xsi:type="archimate:DiagramObject" id="d1" documentation="as attribute">
           <archimateElement>a1</archimateElement>
           <name>as element</name>
         </child>`,
      );
      expect(warningsOf(xml)).toEqual([
        ['UnknownFeature', "Feature 'documentation' not found."],
        ['UnknownFeature', "Feature 'archimateElement' not found."],
        ['UnknownFeature', "Feature 'name' not found."],
      ]);
    });

    it('reports text directly in the element of an object, which is left out (issue #326)', () => {
      // EMF, and so Archi, drops it without a word.
      const xml = folderXml(
        `lost
         <element xsi:type="archimate:Node" id="n1" name="N">also <![CDATA[lost]]> here
           <documentation>kept</documentation> and <property key="k">in a property</property>
         </element>`,
      );
      expect(warningsOf(xml)).toEqual([
        ['UnexpectedText', "Text directly in 'folder' is left out."],
        // Once for an element, however many pieces its text comes in.
        ['UnexpectedText', "Text directly in 'element' is left out."],
        ['UnexpectedText', "Text directly in 'property' is left out."],
      ]);
      expect(objectById(xml, 'n1')).toMatchObject({ name: 'N', documentation: 'kept' });
      const [warning] = parseArchimateXml(xml).warnings;
      expect(warning).toMatchObject({ severity: 'warning' });
      expect(warning?.line).toBeGreaterThan(0);
    });

    it('reports no text for the white space between elements, nor for the text of a feature', () => {
      const xml = folderXml(
        `
         <element xsi:type="archimate:Node" id="n1">\t\r\n
           <documentation> text of a feature </documentation>
         </element>
        `,
      );
      expect(warningsOf(xml)).toEqual([]);
      expect(warningsOf(modelXml('<purpose>p</purpose>'))).toEqual([]);
    });

    it('reports the line and column of a problem', () => {
      const [warning] = parseArchimateXml(
        folderXml('\n<element xsi:type="archimate:Node" id="n1" bogus="1"/>'),
      ).warnings;
      expect(warning).toMatchObject({ code: 'UnknownFeature', severity: 'warning', line: 4 });
      expect(warning?.column).toBeGreaterThan(0);
    });
  });

  describe('references', () => {
    it('resolves references after the whole file is read, also forward ones', () => {
      const xml = viewXml(
        `<child xsi:type="archimate:DiagramObject" id="d1" targetConnections="c2 c1" archimateElement="a1">
           <sourceConnection xsi:type="archimate:Connection" id="c1" source="d1" target="d1" archimateRelationship="r1"/>
           <sourceConnection id="c2" source="d1" target="d2"/>
         </child>
         <child xsi:type="archimate:DiagramModelReference" id="d2" model="v1"/>`,
      );
      expect(objectById(xml, 'd1')).toMatchObject({ targetConnections: ['c2', 'c1'] });
      expect(objectById(xml, 'c2')).toMatchObject({ source: 'd1', target: 'd2' });
      expect(objectById(xml, 'd2')).toMatchObject({ referencedModel: 'v1' });
    });

    it('rejects a reference to an ID that no object has', () => {
      const xml = folderXml(
        '<element xsi:type="archimate:ServingRelationship" id="r1" source="a1" target="a1"/>',
      );
      expect(errorsOf(xml)).toEqual([
        ['UnresolvedReference', "Unresolved reference 'a1'."],
        ['UnresolvedReference', "Unresolved reference 'a1'."],
      ]);
    });

    it('leaves out a reference to an object of the wrong class, with a warning', () => {
      const xml = viewXml(
        '<child xsi:type="archimate:DiagramObject" id="d1" archimateElement="r1" targetConnections="a1"/>',
      );
      const diagramObject = objectById(xml, 'd1');
      expect(diagramObject).toMatchObject({ targetConnections: [] });
      expect(diagramObject !== undefined && 'archimateElement' in diagramObject).toBe(false);
      expect(warningsOf(xml)).toEqual([
        [
          'IllegalValue',
          "Value 'r1' is not legal for 'archimateElement': it refers to a AssignmentRelationship.",
        ],
        [
          'IllegalValue',
          "Value 'a1' is not legal for 'targetConnections': it refers to a BusinessActor.",
        ],
      ]);
    });

    it('keeps the last of several IDs for a single reference, and nothing for an empty one', () => {
      const xml = viewXml(
        `<child xsi:type="archimate:DiagramObject" id="d1" archimateElement="a2 a1"/>
         <child xsi:type="archimate:DiagramObject" id="d2" archimateElement=""/>`,
      );
      expect(objectById(xml, 'd1')).toMatchObject({ archimateElement: 'a1' });
      expect(
        objectById(xml, 'd2') !== undefined && 'archimateElement' in (objectById(xml, 'd2') ?? {}),
      ).toBe(false);
    });

    it('checks the class of a duplicate ID against its last object, as EMF does', () => {
      const xml = viewXml(
        `<child xsi:type="archimate:DiagramObject" id="d1" archimateElement="a1"/>
         <child xsi:type="archimate:Note" id="a1"/>`,
      );
      // The relationship r1 of viewXml refers to a1 as well.
      expect(warningsOf(xml)).toEqual([
        ['IllegalValue', "Value 'a1' is not legal for 'source': it refers to a DiagramModelNote."],
        [
          'IllegalValue',
          "Value 'a1' is not legal for 'archimateElement': it refers to a DiagramModelNote.",
        ],
      ]);
    });
  });

  describe('classes', () => {
    it('leaves out an object of a class that its container cannot hold, and references to it', () => {
      const xml = viewXml(
        `<child xsi:type="archimate:BusinessActor" id="b9"><property key="k"/></child>
         <child xsi:type="archimate:DiagramObject" id="d1" archimateElement="b9"/>`,
      );
      const { model } = parseArchimateXml(xml);
      expect(indexModel(model).byId.has('b9')).toBe(false);
      expect(warningsOf(xml)).toEqual([
        [
          'IllegalValue',
          "Value 'BusinessActor' is not legal: 'child' cannot hold a BusinessActor.",
        ],
        [
          'IllegalValue',
          "Value 'b9' is not legal for 'archimateElement': the object was left out.",
        ],
      ]);
      expect(warningsOf(folderXml('<element xsi:type="archimate:Bounds"/>'))).toEqual([
        ['IllegalValue', "Value 'Bounds' is not legal: 'element' cannot hold a Bounds."],
      ]);
    });

    it('rejects unknown and abstract classes, and classes named by their ecore name', () => {
      const xml = folderXml(
        `<element xsi:type="archimate:Bogus" id="x1"/>
         <element xsi:type="archimate:ArchimateElement" id="x2"/>
         <element xsi:type="archimate:DiagramModelArchimateObject" id="x3"/>
         <element id="x4"/>`,
      );
      expect(errorsOf(xml)).toEqual([
        ['UnknownClass', "Class 'Bogus' is not found or is abstract."],
        ['UnknownClass', "Class 'ArchimateElement' is not found or is abstract."],
        ['UnknownClass', "Class 'DiagramModelArchimateObject' is not found or is abstract."],
        ['UnknownClass', "Class 'EObject' is not found or is abstract."],
      ]);
      expect(errorsOf(viewXml('<child id="d1"/>'))).toEqual([
        ['UnknownClass', "Class 'DiagramModelObject' is not found or is abstract."],
      ]);
    });

    it('rejects a class of another package or an undeclared prefix', () => {
      const xml = folderXml(
        `<element xmlns:canvas="http://www.archimatetool.com/archimate/canvas" xsi:type="canvas:CanvasModel" id="c1"/>
         <element xsi:type="other:Thing" id="c2"/>`,
      );
      expect(errorsOf(xml)).toEqual([
        [
          'UnknownPackage',
          "Package with uri 'http://www.archimatetool.com/archimate/canvas' not found.",
        ],
        ['UnknownPackage', "Class 'other:Thing' is not found: the prefix 'other' is not declared."],
      ]);
    });
  });

  describe('the root element', () => {
    it('rejects a root that is not a model', () => {
      expect(errorsOf(`<archimate:Folder ${NAMESPACES} id="f1"/>`)).toEqual([
        ['NotAModel', "The file holds a 'Folder' instead of a model."],
      ]);
      expect(errorsOf(`<archimate:Bogus ${NAMESPACES}/>`)).toEqual([
        ['UnknownClass', "Class 'Bogus' is not found or is abstract."],
      ]);
      expect(errorsOf('<model name="Test"/>')).toEqual([
        ['UnknownPackage', "Package with uri '' not found."],
        ['UnknownClass', "Class 'model' is not found or is abstract."],
      ]);
    });
  });

  describe('XML errors', () => {
    it.each([
      ['an empty text', ''],
      ['text that is not XML', 'PK\u0003\u0004 not a model'],
      ['unclosed elements', modelXml('<folder id="f1">')],
      ['an undefined entity', modelXml('<purpose>&nbsp;</purpose>')],
    ])('rejects %s', (_, xml) => {
      const issues = issuesOf(xml);
      expect(issues.at(-1)).toMatchObject({ code: 'XmlError', severity: 'error' });
      expect(issues.at(-1)?.message).toMatch(/^The file is not well-formed XML: /);
    });

    it('rejects a DOCTYPE, as Archi does', () => {
      const xml = `<?xml version="1.0"?>\n<!DOCTYPE model [<!ENTITY x "y">]>\n${modelXml('').replace(/^<\?xml[^>]*>\n/, '')}`;
      expect(errorsOf(xml)).toEqual([['XmlError', 'A DOCTYPE is not allowed in a model file.']]);
    });

    it('reads a model that nests as deep as the limit, and rejects one a level deeper', () => {
      // The model, its folder Other, and the folders inside it: two levels more than the folders.
      const atLimit = serializeArchimateXml(nestedFoldersModel(MAX_XML_DEPTH - 2));
      let folder = parseArchimateXml(atLimit).model.folders.find((item) => item.type === 'other');
      let levels = 0;
      while (folder?.folders[0] !== undefined) {
        folder = folder.folders[0];
        levels += 1;
      }
      expect(levels).toBe(MAX_XML_DEPTH - 2);
      expect(errorsOf(serializeArchimateXml(nestedFoldersModel(MAX_XML_DEPTH - 1)))).toEqual([
        TOO_DEEP,
      ]);
    });

    it('rejects a file of a hundred thousand nested elements at once (#290)', () => {
      // Without the limit the cost grows with the square of the depth: this file, 4.6 MB of
      // XML and some kilobytes as an archive, kept the reader busy for most of a minute.
      const xml = nestedFoldersXml(100_000);
      const started = performance.now();
      const errors = errorsOf(xml);
      expect(performance.now() - started).toBeLessThan(2000);
      expect(errors).toEqual([TOO_DEEP]);
    }, 60_000);

    it('counts every open element: what it leaves out, and what a refused root holds', () => {
      // The limit is on the document, not on the model: content that the reader skips nests as
      // deep, and costs as much to read.
      const levels = 100_000;
      const nested = `${'<bogus>'.repeat(levels)}${'</bogus>'.repeat(levels)}`;
      const skipped = issuesOf(folderXml(nested));
      expect(skipped.map((issue) => issue.code)).toEqual(['UnknownFeature', 'NestingTooDeep']);
      const foreign = issuesOf(
        `<?xml version="1.0"?><canvas:model xmlns:canvas="http://www.archimatetool.com/canvas">${nested}</canvas:model>`,
      );
      expect(foreign.at(-1)?.code).toBe('NestingTooDeep');
      // A text element holds no elements; one inside it is left out, and counted.
      const inText = issuesOf(
        folderXml(
          `<element xsi:type="archimate:BusinessActor" id="a1"><documentation>${nested}</documentation></element>`,
        ),
      );
      expect(inText.at(-1)?.code).toBe('NestingTooDeep');
    }, 60_000);

    it('keeps the problems found before the XML error', () => {
      const issues = issuesOf(folderXml('<element xsi:type="archimate:Node" id="n1" bogus="1"/><'));
      expect(issues.map((issue) => issue.code)).toEqual(['UnknownFeature', 'XmlError']);
    });
  });

  describe('the model version', () => {
    it.each(['5.0.0', '4.9', '', 'not a version'])(
      'reads version "%s" without a warning',
      (version) => {
        expect(warningsOf(modelXml('', `name="T" id="m1" version="${version}"`))).toEqual([]);
      },
    );

    it('warns about a later model version', () => {
      expect(warningsOf(modelXml('', 'name="T" id="m1" version="5.1"'))).toEqual([
        [
          'LaterModelVersion',
          'The model was saved with model version 5.1, later than 5.0.0; it may not be read completely.',
        ],
      ]);
    });
  });

  it('gives an object without an ID a new one, as Archi does', () => {
    const { model } = parseArchimateXml(modelXml('<folder name="F"/>'), { newId: () => 'new-id' });
    expect(model.folders[0]?.id).toBe('new-id');
    expect(parseArchimateXml(modelXml('<folder name="F"/>')).model.folders[0]?.id).toMatch(
      /^id-[0-9a-f]{32}$/,
    );
  });
});
