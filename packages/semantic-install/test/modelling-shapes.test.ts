// The SHACL Core shapes on the tool structure of model data (ADR-0007), validated as HealthyData
// does (test/shacl.ts), on the hand-made model of test/model-data.ts.

import { MAX_IMAGE_BYTES } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import { VALID_MODEL, int } from './model-data.ts';
import { violationsOf as validateData } from '../testing/shacl.ts';

const M = 'https://synarch.nl/id/model/m1';

async function violationsOf(extra: string) {
  return validateData(VALID_MODEL + extra);
}

/** The violation of one constraint of one shape on one focus node. */
function violation(focusNode: string, constraint: string, sourceShape: string): unknown {
  return expect.objectContaining({ focusNode, constraint, sourceShape });
}

describe('shapes of the tool structure', () => {
  it('require exactly one model per resource of a model', async () => {
    const violations = await violationsOf(`
      f:orphan a mdl:Folder ; mdl:container models:m1 ; mdl:position ${int(3)} ;
          mdl:archiId "orphan" .
      <${M}/component/assignmentLine/bendpoint/1> a mdl:DiagramModelBendpoint ;
          mdl:model models:m1, models:m2 ; mdl:container d:assignmentLine ; mdl:position ${int(1)} .
      models:m2 a mdl:Model ; mdl:archiId "m2" .
      <${M}/concept/role/feature/0> a mdl:Feature ; mdl:model c:actor ;
          mdl:container c:role ; mdl:position ${int(0)} .
      <${M}/image/images%2Flost.png> a mdl:Image ;
          mdl:imagePath "images/lost.png" ; mdl:imageData "00"^^xsd:hexBinary .
    `);
    expect(violations).toEqual(
      expect.arrayContaining([
        violation('f:orphan', 'MinCount', 'shape:ModelResource-model'),
        violation('d:assignmentLine/bendpoint/1', 'MaxCount', 'shape:ModelResource-model'),
        violation('c:role/feature/0', 'Class', 'shape:ModelResource-model'),
        violation('m:image/images%2Flost.png', 'MinCount', 'shape:ModelResource-model'),
      ]),
    );
    expect(violations).toHaveLength(4);
  });

  it('require one container per contained resource and one position from 0 in a list', async () => {
    const violations = await violationsOf(`
      f:loose a mdl:Folder ; mdl:model models:m1 ; mdl:position ${int(3)} ; mdl:archiId "loose" .
      c:unfiled a am:Node ; mdl:model models:m1 ; mdl:archiId "unfiled" .
      <${M}/concept/role/property/0> a mdl:Property ; mdl:model models:m1 ;
          mdl:container c:role, c:actor ; mdl:position ${int(-1)} .
      <${M}/concept/role/property/1> a mdl:Property ; mdl:model models:m1 ;
          mdl:container c:role ; mdl:position 1 .
      d:twice a mdl:DiagramModelGroup ; mdl:model models:m1 ; mdl:container v:main ;
          mdl:position ${int(5)}, ${int(6)} ; mdl:archiId "twice" .
      d:literal a mdl:DiagramModelGroup ; mdl:model models:m1 ; mdl:container "v:main" ;
          mdl:position ${int(7)} ; mdl:archiId "literal" .
    `);
    expect(violations).toEqual(
      expect.arrayContaining([
        violation('f:loose', 'MinCount', 'shape:Contained-container'),
        violation('c:unfiled', 'MinCount', 'shape:Contained-container'),
        violation('c:unfiled', 'MinCount', 'shape:ListMember-position'),
        violation('c:role/property/0', 'MaxCount', 'shape:Contained-container'),
        violation('c:role/property/0', 'MinInclusive', 'shape:ListMember-position'),
        violation('c:role/property/1', 'Datatype', 'shape:ListMember-position'),
        violation('d:twice', 'MaxCount', 'shape:ListMember-position'),
        violation('d:literal', 'NodeKind', 'shape:Contained-container'),
      ]),
    );
    expect(violations).toHaveLength(8);
  });

  it('need no position for the metadata, which is not in a list', async () => {
    expect(await violationsOf('')).toEqual([]);
    expect(VALID_MODEL).toMatch(
      /m:metadata a mdl:Metadata ; mdl:model models:m1 ; mdl:container models:m1 \./,
    );
  });

  it('require one non-empty Archi ID on the model and on every tool resource with one', async () => {
    const violations = await violationsOf(`
      models:m3 a mdl:Model .
      f:anonymous a mdl:Folder ; mdl:model models:m1 ; mdl:container models:m1 ;
          mdl:position ${int(3)} .
      v:blank a mdl:SketchModel ; mdl:model models:m1 ; mdl:container f:views ;
          mdl:position ${int(2)} ; mdl:archiId "" .
      d:twice a mdl:DiagramModelNote ; mdl:model models:m1 ; mdl:container v:main ;
          mdl:position ${int(5)} ; mdl:archiId "a", "b" .
    `);
    expect(violations).toEqual(
      expect.arrayContaining([
        violation('models:m3', 'MinCount', 'shape:Identifier-archiId'),
        violation('f:anonymous', 'MinCount', 'shape:Identifier-archiId'),
        violation('v:blank', 'MinLength', 'shape:Identifier-archiId'),
        violation('d:twice', 'MaxCount', 'shape:Identifier-archiId'),
      ]),
    );
    expect(violations).toHaveLength(4);
  });

  it('require the element, relationship, and ends of diagram components', async () => {
    const violations = await violationsOf(`
      d:empty a mdl:DiagramModelArchimateObject ; mdl:model models:m1 ; mdl:container v:main ;
          mdl:position ${int(5)} ; mdl:archiId "empty" .
      d:wrongElement a mdl:DiagramModelArchimateObject ; mdl:model models:m1 ;
          mdl:container v:main ; mdl:position ${int(6)} ; mdl:archiId "wrongElement" ;
          mdl:archimateElement c:assignment .
      d:loose a mdl:DiagramModelArchimateConnection ; mdl:model models:m1 ;
          mdl:container d:actorFigure ; mdl:position ${int(1)} ; mdl:archiId "loose" .
      d:toConcept a mdl:DiagramModelConnection ; mdl:model models:m1 ; mdl:container d:note ;
          mdl:position ${int(1)} ; mdl:archiId "toConcept" ; mdl:connectionSource d:note ;
          mdl:connectionTarget c:actor ; mdl:targetPosition ${int(0)} .
    `);
    expect(violations).toEqual(
      expect.arrayContaining([
        violation('d:empty', 'MinCount', 'shape:DiagramModelArchimateObject-archimateElement'),
        violation('d:wrongElement', 'Class', 'shape:DiagramModelArchimateObject-archimateElement'),
        violation(
          'd:loose',
          'MinCount',
          'shape:DiagramModelArchimateConnection-archimateRelationship',
        ),
        violation('d:loose', 'MinCount', 'shape:DiagramModelConnection-connectionSource'),
        violation('d:loose', 'MinCount', 'shape:DiagramModelConnection-connectionTarget'),
        violation('d:loose', 'MinCount', 'shape:DiagramModelConnection-targetPosition'),
        violation('d:toConcept', 'Class', 'shape:DiagramModelConnection-connectionTarget'),
      ]),
    );
    expect(violations).toHaveLength(7);
  });

  it('require the path of an image, and either its bytes or its SVG source', async () => {
    const violations = await violationsOf(`
      <${M}/image/images%2Fempty.png> a mdl:Image ; mdl:model models:m1 ;
          mdl:imagePath "images/empty.png" .
      <${M}/image/images%2Fboth.svg> a mdl:Image ; mdl:model models:m1 ;
          mdl:imagePath "images/both.svg" ; mdl:imageData "00"^^xsd:hexBinary ;
          mdl:imageSvg "<svg/>" .
      <${M}/image/images%2Firi.png> a mdl:Image ; mdl:model models:m1 ;
          mdl:imagePath "images/iri.png" ; mdl:imageData c:actor .
      <${M}/image/images%2Fnameless.svg> a mdl:Image ; mdl:model models:m1 ;
          mdl:imageSvg "<svg/>", "<svg></svg>" .
    `);
    expect(violations).toEqual(
      expect.arrayContaining([
        violation('m:image/images%2Fempty.png', 'Xone', 'shape:Image'),
        violation('m:image/images%2Fboth.svg', 'Xone', 'shape:Image'),
        violation('m:image/images%2Firi.png', 'NodeKind', 'shape:Image-imageData'),
        violation('m:image/images%2Fnameless.svg', 'MinCount', 'shape:Image-imagePath'),
        violation('m:image/images%2Fnameless.svg', 'MaxCount', 'shape:Image-imageSvg'),
      ]),
    );
    expect(violations).toHaveLength(5);
  });

  // The bytes are checked as a literal, not as xsd:hexBinary, until HealthyData's SHACL validation
  // takes a large value of that datatype (SynArch-NL/HealthyData#89; the revert is #ISSUE-revert):
  // rdf-validation 0.1.1 checks it with a pattern that overflows the stack from 4,194,288 bytes, and
  // HealthyData then refuses the write. The app-api writes only hexadecimal that it made from bytes,
  // and HealthyData checks the digits when it stores the value.
  it('take the bytes of an image of the largest size (8 MiB)', { timeout: 60_000 }, async () => {
    const hex = '89'.repeat(MAX_IMAGE_BYTES);
    expect(
      await violationsOf(`
        <${M}/image/images%2Flarge.png> a mdl:Image ; mdl:model models:m1 ;
            mdl:imagePath "images/large.png" ; mdl:imageData "${hex}"^^xsd:hexBinary .
      `),
    ).toEqual([]);
  });

  it('take a template: a model with a name, a description, a key thumbnail, and thumbnails', async () => {
    expect(
      await violationsOf(`
        models:m1 a mdl:Template ; dcterms:title "Template" ; dcterms:abstract "About it" ;
            mdl:keyThumbnail "Thumbnails/1.png" .
        <${M}/image/Thumbnails%2F1.png> a mdl:Image ; mdl:model models:m1 ;
            mdl:imagePath "Thumbnails/1.png" ; mdl:imageData "89504E47"^^xsd:hexBinary .
      `),
    ).toEqual([]);
    const violations = await violationsOf(`
      models:m1 a mdl:Template ; dcterms:title "One", "Two" ; dcterms:abstract f:business ;
          mdl:keyThumbnail "Thumbnails/1.png", "Thumbnails/2.png" .
    `);
    expect(violations).toEqual(
      expect.arrayContaining([
        violation('models:m1', 'MaxCount', 'shape:Template-title'),
        violation('models:m1', 'NodeKind', 'shape:Template-abstract'),
        violation('models:m1', 'MaxCount', 'shape:Template-keyThumbnail'),
      ]),
    );
    expect(violations).toHaveLength(3);
  });

  it('allow at most one name and one documentation per tool resource, as literals', async () => {
    const violations = await violationsOf(`
      f:named a mdl:Folder ; mdl:model models:m1 ; mdl:container models:m1 ;
          mdl:position ${int(3)} ; mdl:archiId "named" ; rdfs:label "One", "Two" ;
          dcterms:description f:business .
      <${M}/concept/role/feature/0> a mdl:Feature ; mdl:model models:m1 ;
          mdl:container c:role ; mdl:position ${int(0)} ; rdfs:label "a", "b" .
    `);
    expect(violations).toEqual(
      expect.arrayContaining([
        violation('f:named', 'MaxCount', 'shape:Nameable-label'),
        violation('f:named', 'NodeKind', 'shape:Documentable-description'),
        violation('c:role/feature/0', 'MaxCount', 'shape:Feature-label'),
      ]),
    );
    expect(violations).toHaveLength(3);
  });

  it('accept text with characters outside the Basic Multilingual Plane', async () => {
    // rdf-validation 0.1.1 refuses them as xsd:string, so the shapes do not check that datatype.
    const astral = String.fromCodePoint(0x1f600, 0x1d11e);
    expect(
      await violationsOf(`
        f:emoji a mdl:Folder ; mdl:model models:m1 ; mdl:container models:m1 ;
            mdl:position ${int(3)} ; mdl:archiId "emoji-${astral}" ; rdfs:label "${astral}" ;
            dcterms:description "${astral}" .
        <${M}/folder/emoji/property/0> a mdl:Property ; mdl:model models:m1 ;
            mdl:container f:emoji ; mdl:position ${int(0)} ; mdl:key "${astral}" ;
            mdl:value "${astral}" .
        d:sticky mdl:fillColor "${astral}" .
      `),
    ).toEqual([]);
  });

  it('check the other values on the resources that store them', async () => {
    const violations = await violationsOf(`
      d:styled a mdl:DiagramModelGroup ; mdl:model models:m1 ; mdl:container v:main ;
          mdl:position ${int(5)} ; mdl:archiId "styled" ;
          mdl:fillColor "#ffffff", "#000000" ; mdl:x "12" ; mdl:alpha 255 ; mdl:locked true .
      f:typed a mdl:Folder ; mdl:model models:m1 ; mdl:container models:m1 ;
          mdl:position ${int(3)} ; mdl:archiId "typed" ; mdl:folderType am:AccessType-read .
      c:specialized a am:Node ; mdl:model models:m1 ; mdl:archiId "specialized" ;
          mdl:container f:business ; mdl:position ${int(4)} ; mdl:profile p:customer, c:actor .
      d:badReference a mdl:DiagramModelReference ; mdl:model models:m1 ; mdl:container v:main ;
          mdl:position ${int(6)} ; mdl:archiId "badReference" ; mdl:referencedModel f:views .
    `);
    expect(violations).toEqual(
      expect.arrayContaining([
        violation('d:styled', 'MaxCount', 'shape:fillColor'),
        violation('d:styled', 'Datatype', 'shape:x'),
        violation('d:styled', 'Datatype', 'shape:alpha'),
        violation('f:typed', 'In', 'shape:folderType'),
        violation('c:specialized', 'MaxCount', 'shape:profile'),
        violation('c:specialized', 'Class', 'shape:profile'),
        violation('d:badReference', 'Class', 'shape:referencedModel'),
      ]),
    );
    // mdl:locked is no predicate of the mapping (no class has Lockable), so it has no shape.
    expect(violations).toHaveLength(7);
  });
});
