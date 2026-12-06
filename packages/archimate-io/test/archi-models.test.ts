// The parser on the models of Archi's own test suites: every model Archi opens is read without
// problems and completely, and the compatibility models give the outcome of Archi's
// ModelCompatibilityTests.

import { indexModel, type ModelObject } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import { ArchimateParseError, type ArchimateIssue } from '../src/index.ts';
import {
  classForXmlName,
  xmlFeatureOrder,
  xmlFeatures,
  xmlFormOf,
  xmlNameOf,
} from '../src/xml-mapping.ts';
import { parseArchimateXml } from '../src/parse.ts';
import {
  rawAttributes,
  readArchiTestModel,
  unescapeXml,
  type ArchiTestModel,
} from './archi-test-models.ts';

const READABLE_MODELS: readonly ArchiTestModel[] = [
  'archisurance',
  'copySnapshot',
  'deleteHandler',
  'findReplace',
  'testModel1',
  'importer',
];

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

type Tag =
  | { readonly kind: 'object'; readonly name: string; readonly object: ModelObject }
  | { readonly kind: 'text'; readonly name: string; readonly text: string };

/**
 * The start tags and text elements that the model stands for, in the order in which Archi writes
 * them ({@link xmlFeatureOrder}).
 */
function modelTags(object: ModelObject, name: string, tags: Tag[] = []): Tag[] {
  tags.push({ kind: 'object', name, object });
  const values = object as unknown as Readonly<Record<string, unknown>>;
  for (const feature of xmlFeatureOrder(object.eClass)) {
    if (xmlFormOf(feature) !== 'element') {
      continue;
    }
    const value = values[feature.name];
    if (feature.kind === 'attribute') {
      if (typeof value === 'string' && value !== feature.defaultValue) {
        tags.push({ kind: 'text', name: xmlNameOf(feature), text: value });
      }
    } else {
      const children = Array.isArray(value) ? value : value === undefined ? [] : [value];
      for (const child of children as ModelObject[]) {
        modelTags(child, xmlNameOf(feature), tags);
      }
    }
  }
  return tags;
}

interface FileTag {
  readonly name: string;
  readonly text?: string;
  readonly attributes?: ReadonlyMap<string, string>;
}

/**
 * The start tags and text elements of the file, read with a regular expression rather than an
 * XML parser, so the parser under test is compared with the text itself.
 */
function fileTags(xml: string): FileTag[] {
  // XML reads every line end as a line feed.
  const normalised = xml.replace(/\r\n?/g, '\n');
  const pattern =
    /<(documentation|purpose|content)>([\s\S]*?)<\/\1>|<([\w:]+)((?:\s+[\w:]+="[^"]*")*)\s*\/?>/g;
  return [...normalised.matchAll(pattern)].map((match) =>
    match[1] !== undefined
      ? { name: match[1], text: unescapeXml(match[2] ?? '') }
      : { name: match[3] ?? '', attributes: rawAttributes(match[4] ?? '') },
  );
}

/** Checks that an object has the class and attribute values of its start tag, and defaults otherwise. */
function expectAttributes(object: ModelObject, attributes: ReadonlyMap<string, string>) {
  const xsiType = attributes.get('xsi:type');
  if (xsiType !== undefined) {
    expect(classForXmlName(xsiType.replace(/^archimate:/, ''))?.name).toBe(object.eClass);
  }
  const values = object as unknown as Readonly<Record<string, unknown>>;
  const features = xmlFeatures(object.eClass);
  for (const [name, text] of attributes) {
    if (name === 'xsi:type' || name === 'xmlns' || name.startsWith('xmlns:')) {
      continue;
    }
    const feature = features.attributes.get(name);
    expect(feature, `${object.eClass}.${name}`).toBeDefined();
    const value = feature === undefined ? undefined : values[feature.name];
    expect(Array.isArray(value) ? value.join(' ') : String(value), `${object.eClass}.${name}`).toBe(
      text,
    );
  }
  for (const [name, feature] of features.attributes) {
    if (attributes.has(name) || name !== xmlNameOf(feature)) {
      continue;
    }
    const value = values[feature.name];
    if (feature.kind === 'reference') {
      expect(value === undefined || (Array.isArray(value) && value.length === 0)).toBe(true);
    } else {
      expect(value ?? null, `${object.eClass}.${name}`).toBe(feature.defaultValue);
    }
  }
}

describe('the models of Archi tests that Archi opens', () => {
  it.each(READABLE_MODELS)('reads %s without problems and completely', (name) => {
    const xml = readArchiTestModel(name);
    const { model, warnings } = parseArchimateXml(xml);
    expect(warnings).toEqual([]);

    const expected = fileTags(xml);
    const actual = modelTags(model, 'archimate:model');
    expect(actual.map((tag) => tag.name)).toEqual(expected.map((tag) => tag.name));
    actual.forEach((tag, position) => {
      const fileTag = expected[position];
      if (tag.kind === 'text') {
        expect(tag.text).toBe(fileTag?.text);
      } else {
        expectAttributes(tag.object, fileTag?.attributes ?? new Map());
      }
    });
  });

  it('reads the contents of Archisurance', () => {
    const { model } = parseArchimateXml(readArchiTestModel('archisurance'));
    const index = indexModel(model);

    expect(model).toMatchObject({ name: 'Archisurance', id: '11f5304f', version: '5.0.0' });
    expect(model.folders.map((folder) => folder.type)).toEqual([
      'strategy',
      'business',
      'application',
      'technology',
      'motivation',
      'implementation_migration',
      'other',
      'relations',
      'diagrams',
    ]);
    expect(index.duplicateIds).toEqual([]);

    // Every reference of the views points to an object of the model.
    for (const object of index.byId.values()) {
      if (object.eClass === 'DiagramModelArchimateObject') {
        expect(index.byId.get(object.archimateElement ?? '')).toBeDefined();
      }
      if (object.eClass === 'DiagramModelReference') {
        expect(index.byId.get(object.referencedModel ?? '')?.eClass).toBe('ArchimateDiagramModel');
      }
      if (object.eClass === 'DiagramModelArchimateConnection') {
        expect(index.byId.get(object.archimateRelationship ?? '')).toBeDefined();
        expect(index.byId.get(object.source ?? '')).toBeDefined();
        expect(index.byId.get(object.target ?? '')).toBeDefined();
      }
    }
  });

  it('rejects models with a canvas, like Archi without the canvas plug-in', () => {
    for (const name of ['archisuranceWithCanvas', 'reportsWithCanvas'] as const) {
      const errors = issuesOf(readArchiTestModel(name)).filter(
        (issue) => issue.severity === 'error',
      );
      expect(errors[0]).toMatchObject({
        code: 'UnknownPackage',
        message: "Package with uri 'http://www.archimatetool.com/archimate/canvas' not found.",
      });
      // A view reference to the canvas is then unresolved, as in Archi.
      for (const error of errors.slice(1)) {
        expect(error.code).toBe('UnresolvedReference');
      }
    }
  });
});

describe("Archi's compatibility models (ModelCompatibilityTests)", () => {
  it('reads compatibility_test1 with two unknown features and a later model version', () => {
    const { model, warnings } = parseArchimateXml(readArchiTestModel('compatibility1'));
    expect(model.version).toBe('10.0.0');
    expect(warnings.map((warning) => [warning.code, warning.message])).toEqual([
      ['UnknownFeature', "Feature 'something' not found."],
      ['UnknownFeature', "Feature 'somethingelse' not found."],
      [
        'LaterModelVersion',
        'The model was saved with model version 10.0.0, later than 5.0.0; it may not be read completely.',
      ],
    ]);
    expect(model.folders).toEqual([]);
  });

  it('rejects compatibility_test2 for its unknown package and class', () => {
    expect(issuesOf(readArchiTestModel('compatibility2'))).toEqual([
      expect.objectContaining({
        code: 'UnknownPackage',
        severity: 'error',
        message: "Package with uri 'http://www.archimatetool.com/Bogus' not found.",
      }),
      expect.objectContaining({
        code: 'UnknownClass',
        severity: 'error',
        message: "Class 'model' is not found or is abstract.",
      }),
    ]);
  });

  it('rejects compatibility_test3 for its three unknown classes', () => {
    const xml = readArchiTestModel('compatibility3');
    expect(() => parseArchimateXml(xml)).toThrow(
      [
        "Class 'Bogus1' is not found or is abstract.",
        "Class 'Bogus2' is not found or is abstract.",
        "Class 'Bogus3' is not found or is abstract.",
      ].join('\n'),
    );
    expect(issuesOf(xml).map((issue) => issue.code)).toEqual([
      'UnknownClass',
      'UnknownClass',
      'UnknownClass',
    ]);
  });
});
