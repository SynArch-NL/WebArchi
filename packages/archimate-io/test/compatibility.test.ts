// Archi's compatibility handlers, with the cases of FixDefaultSizesHandlerTests,
// ArchiMate2To3HandlerTests, and OutlineOpacityHandlerTests, and models of older versions.

import { createObject, indexModel, type ArchimateModel, type ModelObject } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import { COMPATIBILITY_HANDLERS, fixCompatibility } from '../src/compatibility.ts';
import { parseArchimateXml } from '../src/parse.ts';
import { readArchiTestModel } from './archi-test-models.ts';

const NAMESPACES =
  'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate"';

/** A model of the given version with the given top folders. */
function model(version: string, folders: string): ArchimateModel {
  let next = 0;
  return parseArchimateXml(
    `<archimate:model ${NAMESPACES} name="Old" id="m1" version="${version}">${folders}</archimate:model>`,
    { newId: () => `new-${String(++next)}` },
  ).model;
}

/** A model of the given version with elements a1 to a7 and a view v1 with `children`. */
function viewModel(version: string, children: string): ArchimateModel {
  return model(
    version,
    `<folder name="Business" id="f1" type="business">
       <element xsi:type="archimate:BusinessActor" id="a1"/>
       <element xsi:type="archimate:Junction" id="a2"/>
       <element xsi:type="archimate:Grouping" id="a3"/>
       <element xsi:type="archimate:BusinessObject" id="a4"/>
       <element xsi:type="archimate:Contract" id="a5"/>
       <element xsi:type="archimate:Node" id="a6"/>
       <element xsi:type="archimate:Value" id="a7"/>
     </folder>
     <folder name="Views" id="f2" type="diagrams">
       <element xsi:type="archimate:ArchimateDiagramModel" name="View" id="v1">${children}</element>
     </folder>`,
  );
}

function fixed(original: ArchimateModel): ArchimateModel {
  let next = 0;
  return fixCompatibility(original, { newId: () => `added-${String(++next)}` }).model;
}

function objectById(target: ArchimateModel, id: string): ModelObject | undefined {
  return indexModel(target).byId.get(id);
}

function handler(name: string) {
  const result = COMPATIBILITY_HANDLERS.find((item) => item.name === name);
  if (result === undefined) {
    throw new Error(`no handler ${name}`);
  }
  return result;
}

describe('the handlers', () => {
  it('run in the order of Archi', () => {
    expect(COMPATIBILITY_HANDLERS.map((item) => item.name)).toEqual([
      'FixDefaultSizesHandler',
      'Archimate2To3Handler',
      'DefaultTextAlignmentHandler',
      'OutlineOpacityHandler',
      'Archimate32Handler',
    ]);
  });

  it.each([
    [
      'FixDefaultSizesHandler',
      ['1.1.0', '2.0.0', '2.1.0', '2.3.0'],
      ['3.0.0', '3.1.0', '3.1.1', '4.0.0', '4.0.1', '4.1.0', '4.1.1', '4.2.0', '5.0.0'],
    ],
    [
      'Archimate2To3Handler',
      [
        '1.1.0',
        '2.0.0',
        '2.1.0',
        '2.3.0',
        '3.0.0',
        '3.1.0',
        '3.2.0',
        '3.2.1',
        '3.3.0',
        '3.3.1',
        '3.3.2',
      ],
      ['4.0.0', '4.0.1', '4.1.0', '4.1.1', '4.2.0', '5.0.0'],
    ],
    ['DefaultTextAlignmentHandler', ['3.3.2', '4.0.0', '4.3.9'], ['4.4.0', '4.5.0', '5.0.0']],
    [
      'OutlineOpacityHandler',
      ['4.0.1', '4.4.0'],
      ['2.3.0', '2.6.0', '3.0.0', '3.1.1', '4.0.0', '4.4.1', '4.5.0', '4.6.0', '4.7.1', '5.0.0'],
    ],
    ['Archimate32Handler', ['4.0.0', '4.9.9'], ['5.0.0', '5.1.0']],
  ])('%s applies to the versions of Archi', (name, applies, doesNotApply) => {
    for (const version of applies) {
      expect(handler(name).appliesTo(version), version).toBe(true);
    }
    for (const version of doesNotApply) {
      expect(handler(name).appliesTo(version), version).toBe(false);
    }
  });

  it('apply by the version of the model and leave a current model as it is', () => {
    expect(fixCompatibility(model('2.0.0', '')).applied).toEqual([
      'FixDefaultSizesHandler',
      'Archimate2To3Handler',
      'DefaultTextAlignmentHandler',
      'Archimate32Handler',
    ]);
    expect(fixCompatibility(model('4.4.0', '')).applied).toEqual([
      'OutlineOpacityHandler',
      'Archimate32Handler',
    ]);
    // A model without a version counts as version 0, as in Archi.
    expect(fixCompatibility(model('', '')).applied).toHaveLength(4);

    const archisurance = parseArchimateXml(readArchiTestModel('archisurance')).model;
    const result = fixCompatibility(archisurance);
    expect(result.applied).toEqual([]);
    expect(result.model).toBe(archisurance);
  });
});

describe('FixDefaultSizesHandler', () => {
  it('sizes a group around its children (testGetNewSize_Group)', () => {
    const result = fixed(
      viewModel(
        '2.0.0',
        `<child xsi:type="archimate:Group" id="g1"><bounds x="0" y="0" width="-1" height="-1"/>
           <child xsi:type="archimate:Note" id="n1"><bounds x="300" y="114" width="-1" height="-1"/></child>
         </child>`,
      ),
    );
    expect(objectById(result, 'g1')).toMatchObject({ bounds: { width: 495, height: 204 } });
    expect(objectById(result, 'n1')).toMatchObject({
      bounds: { x: 300, y: 114, width: 185, height: 80 },
    });
  });

  it('sizes nested ArchiMate objects with the legacy size (testGetNewSize_ArchiMateElement_Nested)', () => {
    const result = fixed(
      viewModel(
        '2.0.0',
        `<child xsi:type="archimate:DiagramObject" id="d1" archimateElement="a1"><bounds x="0" y="0" width="-1" height="-1"/>
           <child xsi:type="archimate:DiagramObject" id="d2" archimateElement="a1"><bounds x="300" y="120" width="-1" height="-1"/></child>
         </child>`,
      ),
    );
    expect(objectById(result, 'd1')).toMatchObject({ bounds: { width: 430, height: 185 } });
    expect(objectById(result, 'd2')).toMatchObject({ bounds: { width: 120, height: 55 } });
  });

  it('uses the default size of every kind of object, and keeps a set size', () => {
    const result = fixed(
      viewModel(
        '2.0.0',
        `<child xsi:type="archimate:DiagramObject" id="junction" archimateElement="a2"><bounds/></child>
         <child xsi:type="archimate:Note" id="note"><bounds width="23" height="23"/></child>
         <child xsi:type="archimate:Note" id="legend"><bounds/><feature name="legend" value="x"/></child>
         <child xsi:type="archimate:Group" id="group"><bounds width="150"/></child>
         <child xsi:type="archimate:DiagramModelReference" id="reference" model="v1"><bounds/></child>
         <child xsi:type="archimate:SketchModelSticky" id="sticky"><bounds/></child>
         <child xsi:type="archimate:SketchModelActor" id="actor"><bounds/></child>
         <child xsi:type="archimate:DiagramModelImage" id="image"><bounds/></child>
         <child xsi:type="archimate:Group" id="withImage"><bounds/>
           <child xsi:type="archimate:DiagramModelImage" id="inner"><bounds x="400" y="0"/></child>
         </child>
         <child xsi:type="archimate:Note" id="noBounds"/>`,
      ),
    );
    const size = (id: string) => {
      const object = objectById(result, id) as { bounds?: { width: number; height: number } };
      return object.bounds === undefined ? undefined : [object.bounds.width, object.bounds.height];
    };
    expect(size('junction')).toEqual([15, 15]);
    expect(size('note')).toEqual([23, 23]);
    expect(size('legend')).toEqual([210, 320]);
    // Only a width is not enough: both are replaced.
    expect(size('group')).toEqual([400, 140]);
    expect(size('reference')).toEqual([120, 55]);
    expect(size('sticky')).toEqual([135, 70]);
    expect(size('actor')).toEqual([75, 100]);
    // An image keeps -1 by -1 (the size of the image), but counts as 200 by 150 in a group.
    expect(size('image')).toEqual([-1, -1]);
    expect(size('inner')).toEqual([-1, -1]);
    expect(size('withImage')).toEqual([610, 160]);
    expect(size('noBounds')).toBeUndefined();
  });
});

describe('Archimate2To3Handler', () => {
  it('keeps a Connectors folder that is itself the target folder, where Archi loses it', () => {
    const result = fixed(
      model(
        '3.1.1',
        `<folder name="Connectors" id="c" type="other">
           <element xsi:type="archimate:Junction" id="junction"/>
         </folder>`,
      ),
    );
    const other = result.folders.filter((folder) => folder.type === 'other');
    expect(other.map((folder) => [folder.id, folder.name])).toEqual([['c', 'Connectors']]);
    expect(other[0]?.elements.map((element) => element.id)).toEqual(['junction']);
  });

  it('converts the folders of an ArchiMate 2 model', () => {
    const result = fixed(
      model(
        '3.1.1',
        `<folder name="Business" id="b" type="business">
           <folder name="Sub" id="bs">
             <element xsi:type="archimate:Location" id="loc2"/>
           </folder>
           <element xsi:type="archimate:Location" id="loc1"/>
           <element xsi:type="archimate:Meaning" id="meaning"/>
           <element xsi:type="archimate:BusinessActor" id="actor"/>
           <element xsi:type="archimate:Value" id="value"/>
         </folder>
         <folder name="Application" id="a" type="application"/>
         <folder name="Technology" id="t" type="technology"/>
         <folder name="Relations" id="r" type="relations">
           <element xsi:type="archimate:AssociationRelationship" id="rel1" source="actor" target="actor"/>
         </folder>
         <folder name="Connectors" id="c">
           <folder name="Kept" id="cs"/>
           <element xsi:type="archimate:Junction" id="junction"/>
         </folder>
         <folder name="Derived Relations" id="d">
           <element xsi:type="archimate:ServingRelationship" id="rel2" source="actor" target="actor"/>
         </folder>
         <folder name="Views" id="v" type="diagrams"/>`,
      ),
    );
    expect(result.folders.map((folder) => [folder.name, folder.id])).toEqual([
      ['Strategy', 'added-1'],
      ['Business', 'b'],
      ['Application', 'a'],
      ['Technology & Physical', 't'],
      ['Motivation', 'added-2'],
      ['Implementation & Migration', 'added-3'],
      ['Other', 'added-4'],
      ['Relations', 'r'],
      ['Views', 'v'],
    ]);
    const folder = (id: string) => result.folders.find((item) => item.id === id);
    expect(folder('b')?.elements.map((element) => element.id)).toEqual(['actor']);
    expect(folder('b')?.folders[0]?.elements).toEqual([]);
    expect(folder('added-4')?.elements.map((element) => element.id)).toEqual([
      'junction',
      'loc2',
      'loc1',
    ]);
    expect(folder('added-4')?.folders.map((item) => item.id)).toEqual(['cs']);
    expect(folder('added-2')?.elements.map((element) => element.id)).toEqual(['meaning', 'value']);
    expect(folder('r')?.elements.map((element) => element.id)).toEqual(['rel1', 'rel2']);
  });
});

describe('Archimate2To3Handler on large folders', () => {
  // 150,000 objects: more than the default 5 seconds on a loaded machine.
  it('moves more elements than a function call takes arguments', () => {
    const base = model(
      '3.0.0',
      '<folder name="Business" id="b" type="business"><folder name="Sub" id="s"/></folder>',
    );
    const locations = Array.from({ length: 150_000 }, (_, index) =>
      createObject('Location', { id: `l${String(index)}` }),
    );
    const big: ArchimateModel = {
      ...base,
      folders: base.folders.map((folder) =>
        folder.type === 'business'
          ? { ...folder, folders: folder.folders.map((sub) => ({ ...sub, elements: locations })) }
          : folder,
      ),
    };
    const result = fixCompatibility(big).model;
    expect(result.folders.find((folder) => folder.type === 'other')?.elements).toHaveLength(
      150_000,
    );
  }, 30_000);
});

describe('DefaultTextAlignmentHandler', () => {
  it('aligns the centred label of groups and groupings to the left', () => {
    const result = fixed(
      viewModel(
        '4.3.0',
        `<child xsi:type="archimate:Group" id="g1"><bounds width="10" height="10"/></child>
         <child xsi:type="archimate:Group" id="g2" textAlignment="4"><bounds width="10" height="10"/></child>
         <child xsi:type="archimate:DiagramObject" id="d1" archimateElement="a3"><bounds width="10" height="10"/></child>
         <child xsi:type="archimate:DiagramObject" id="d2" archimateElement="a1"><bounds width="10" height="10"/></child>`,
      ),
    );
    expect(objectById(result, 'g1')).toMatchObject({ textAlignment: 1 });
    expect(objectById(result, 'g2')).toMatchObject({ textAlignment: 4 });
    expect(objectById(result, 'd1')).toMatchObject({ textAlignment: 1 });
    expect(objectById(result, 'd2')).toMatchObject({ textAlignment: 2 });
  });
});

describe('OutlineOpacityHandler', () => {
  it('gives the outline the opacity of the fill (testSetDefaultOutlineOpacity)', () => {
    const result = fixed(
      viewModel(
        '4.4.0',
        `<child xsi:type="archimate:DiagramObject" id="d1" archimateElement="a1" alpha="100"><bounds/></child>
         <child xsi:type="archimate:Note" id="n1"><bounds/><feature name="lineAlpha" value="50"/></child>
         <child xsi:type="archimate:Group" id="g1" alpha="0"><bounds/><feature name="x" value="1"/><feature name="lineAlpha" value="50"/></child>`,
      ),
    );
    expect(objectById(result, 'd1')).toMatchObject({
      alpha: 100,
      features: [{ name: 'lineAlpha', value: '100' }],
    });
    // The default opacity of 255 needs no feature.
    expect(objectById(result, 'n1')).toMatchObject({ alpha: 255, features: [] });
    expect(objectById(result, 'g1')).toMatchObject({
      features: [
        { name: 'x', value: '1' },
        { name: 'lineAlpha', value: '0' },
      ],
    });
  });
});

describe('Archimate32Handler', () => {
  it('swaps the figure of the elements whose figures were swapped, in the views folder', () => {
    const children = `
      <child xsi:type="archimate:DiagramObject" id="d4" archimateElement="a4"><bounds/></child>
      <child xsi:type="archimate:DiagramObject" id="d5" archimateElement="a5" type="1"><bounds/></child>
      <child xsi:type="archimate:DiagramObject" id="d6" archimateElement="a6"><bounds/></child>
      <child xsi:type="archimate:DiagramObject" id="d7" archimateElement="a7"><bounds/></child>
      <child xsi:type="archimate:DiagramObject" id="d1" archimateElement="a1"><bounds/></child>`;
    const original = viewModel('4.9.0', children);
    const withSecondViews = {
      ...original,
      folders: [
        ...original.folders,
        { ...original.folders[1], id: 'second' } as ArchimateModel['folders'][number],
      ],
    };
    const result = fixed(withSecondViews);
    const views = (folderId: string) =>
      result.folders
        .find((folder) => folder.id === folderId)
        ?.elements.flatMap((view) => ('children' in view ? view.children : []))
        .map((object) => [object.id, 'type' in object ? object.type : undefined]);
    expect(views('f2')).toEqual([
      ['d4', 1],
      ['d5', 0],
      ['d6', 1],
      ['d7', 1],
      ['d1', 0],
    ]);
    // Only the first views folder, as in Archi.
    expect(views('second')).toEqual([
      ['d4', 0],
      ['d5', 1],
      ['d6', 0],
      ['d7', 0],
      ['d1', 0],
    ]);
  });
});
