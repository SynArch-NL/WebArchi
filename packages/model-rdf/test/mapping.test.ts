// The details of the mapping (ADR-0007): IRIs, what is left out, the bounds and the lists of
// target connections, and the errors on storing and reading.

import {
  createModel,
  createObject,
  mapModel,
  topFolder,
  type ArchimateModel,
  type DiagramModelArchimateObject,
  type Folder,
} from '@webarchi/core';
import { describe, expect, it, vi } from 'vitest';

import {
  MAX_IMAGE_BYTES,
  ModelRdfError,
  decodeIriSegment,
  encodeIriSegment,
  fromHex,
  isModelId,
  modelIdOf,
  modelIri,
  modelToTriples,
  modelTripleCount,
  toHex,
  triplesToModel,
  type ModelRdfErrorCode,
  type RdfTriple,
} from '../src/index.ts';

const BASE = 'https://synarch.nl/id/';
const M = `${BASE}model/m1`;
const MDL = 'https://synarch.nl/ns/modelling#';
const XSD = 'http://www.w3.org/2001/XMLSchema#';
const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';

/** A small model with deterministic IDs: two elements, a relationship, and a view showing them. */
function smallModel(): ArchimateModel {
  let next = 0;
  const newId = () => `id${String(next++)}`;
  const model = createModel('Small', { newId });
  const actor = createObject('BusinessActor', {
    id: 'actor',
    name: 'Customer',
    properties: [createObject('Property', { key: 'segment', value: 'private' })],
  });
  const role = createObject('BusinessRole', { id: 'role', name: 'Client' });
  const assignment = createObject('AssignmentRelationship', {
    id: 'assignment',
    source: 'actor',
    target: 'role',
  });
  const connection = createObject('DiagramModelArchimateConnection', {
    id: 'line',
    archimateRelationship: 'assignment',
    source: 'actorFigure',
    target: 'roleFigure',
    bendpoints: [createObject('DiagramModelBendpoint', { startX: 5 })],
  });
  const actorFigure = createObject('DiagramModelArchimateObject', {
    id: 'actorFigure',
    archimateElement: 'actor',
    bounds: createObject('Bounds', { x: 10, y: 20, width: 120, height: 55 }),
    fillColor: '',
    sourceConnections: [connection],
  });
  const roleFigure = createObject('DiagramModelArchimateObject', {
    id: 'roleFigure',
    archimateElement: 'role',
    bounds: createObject('Bounds', { x: 200, y: 20, width: 120, height: 55 }),
    targetConnections: ['line'],
  });
  const view = createObject('ArchimateDiagramModel', {
    id: 'view',
    name: 'Main',
    children: [actorFigure, roleFigure],
  });
  const fill = (type: Folder['type'], elements: Folder['elements']) => (folder: Folder) =>
    folder.type === type ? { ...folder, elements } : folder;
  return {
    ...model,
    id: 'model',
    metadata: createObject('Metadata', {
      entries: [createObject('Property', { key: 'author', value: 'WebArchi' })],
    }),
    folders: model.folders
      .map(fill('business', [actor, role]))
      .map(fill('relations', [assignment]))
      .map(fill('diagrams', [view])),
  };
}

function store(model: ArchimateModel, images?: ReadonlyMap<string, Uint8Array>): RdfTriple[] {
  return modelToTriples(model, {
    baseIri: BASE,
    modelId: 'm1',
    ...(images === undefined ? {} : { images }),
  });
}

function objectsOf(triples: readonly RdfTriple[], subject: string, predicate: string): string[] {
  return triples
    .filter((triple) => triple.subject === subject && triple.predicate === predicate)
    .map((triple) => triple.object.value);
}

function errorCode(run: () => unknown): ModelRdfErrorCode | undefined {
  try {
    run();
  } catch (error: unknown) {
    if (error instanceof ModelRdfError) {
      return error.code;
    }
    throw error;
  }
  return undefined;
}

/** The model with every ArchiMate diagram object replaced. */
function mapDiagramObjects(
  model: ArchimateModel,
  transform: (object: DiagramModelArchimateObject) => Omit<DiagramModelArchimateObject, 'bounds'>,
): ArchimateModel {
  return mapModel(model, (object) =>
    object.eClass === 'DiagramModelArchimateObject' ? transform(object) : object,
  ) as ArchimateModel;
}

function viewObjects(model: ArchimateModel) {
  const view = topFolder(model, 'diagrams')?.elements[0];
  if (view?.eClass !== 'ArchimateDiagramModel') {
    throw new Error('the small model has a view');
  }
  return view.children as readonly DiagramModelArchimateObject[];
}

describe('IRIs', () => {
  it('give the model its IRI under the base, and refuse what cannot form one', () => {
    expect(modelIri(BASE, 'm1')).toBe(M);
    expect(errorCode(() => modelIri('https://synarch.nl/id', 'm1'))).toBe('InvalidModelIri');
    expect(errorCode(() => modelIri('id/', 'm1'))).toBe('InvalidModelIri');
    expect(errorCode(() => modelIri(BASE, 'a b'))).toBe('InvalidModelIri');
    expect(errorCode(() => modelIri(BASE, 'a/b'))).toBe('InvalidModelIri');
  });

  it('give back the model ID of a model IRI, and nothing for another IRI', () => {
    expect(modelIdOf(BASE, M)).toBe('m1');
    expect(modelIdOf(BASE, `${M}/concept/actor`)).toBeUndefined();
    expect(modelIdOf('https://example.org/', M)).toBeUndefined();
    expect(isModelId('3f2a-b.c_d~e')).toBe(true);
    expect(isModelId('a/b')).toBe(false);
    expect(isModelId('')).toBe(false);
  });

  it('percent-encode everything but the unreserved characters', () => {
    const id = "id-1 a/b?c#d%é!*'()~._";
    expect(encodeIriSegment(id)).toBe('id-1%20a%2Fb%3Fc%23d%25%C3%A9%21%2A%27%28%29~._');
    expect(decodeIriSegment(encodeIriSegment(id))).toBe(id);
  });

  it('name every resource by its kind and Archi ID, or by its owner and list', () => {
    const triples = store(smallModel(), new Map([['images/a b.png', new Uint8Array([1])]]));
    const subjects = new Set(triples.map((triple) => triple.subject));
    for (const subject of [
      M,
      `${M}/folder/id0`,
      `${M}/concept/actor`,
      `${M}/concept/actor/property/0`,
      `${M}/concept/assignment`,
      `${M}/view/view`,
      `${M}/component/actorFigure`,
      `${M}/component/line`,
      `${M}/component/line/bendpoint/0`,
      `${M}/metadata`,
      `${M}/metadata/entry/0`,
      `${M}/image/images%2Fa%20b.png`,
    ]) {
      expect(subjects, subject).toContain(subject);
    }
    expect(objectsOf(triples, M, `${MDL}archiId`)).toEqual(['model']);
    expect(objectsOf(triples, `${M}/concept/actor`, `${MDL}container`)).toEqual([
      `${M}/folder/id1`,
    ]);
  });
});

describe('what is stored', () => {
  it('leaves out defaults, delegated names, and the model version, but keeps empty text', () => {
    const triples = store(smallModel());
    const figure = `${M}/component/actorFigure`;
    expect(objectsOf(triples, figure, `${MDL}alpha`)).toEqual([]);
    expect(objectsOf(triples, figure, RDFS_LABEL)).toEqual([]);
    expect(objectsOf(triples, figure, `${MDL}fillColor`)).toEqual(['']);
    expect(objectsOf(triples, figure, `${MDL}x`)).toEqual(['10']);
    expect(objectsOf(triples, `${M}/component/line/bendpoint/0`, `${MDL}startY`)).toEqual([]);
    expect(objectsOf(triples, `${M}/folder/id1`, `${MDL}folderType`)).toEqual([
      `${MDL}FolderType-business`,
    ]);
    expect(triples.some((triple) => triple.predicate === `${MDL}version`)).toBe(false);
    expect(objectsOf(triples, `${M}/component/line`, `${MDL}targetPosition`)).toEqual(['0']);
  });

  it('stores images as hexadecimal bytes and refuses one above 8 MiB', () => {
    const bytes = new Uint8Array([0, 1, 127, 128, 255]);
    expect(toHex(bytes)).toBe('00017F80FF');
    expect(fromHex('00017f80ff')).toEqual(bytes);
    expect(fromHex('0')).toBeUndefined();
    expect(fromHex('zz')).toBeUndefined();
    const triples = store(smallModel(), new Map([['images/x.png', bytes]]));
    expect(objectsOf(triples, `${M}/image/images%2Fx.png`, `${MDL}imageData`)).toEqual([
      '00017F80FF',
    ]);
    const large = new Map([['images/large.png', new Uint8Array(MAX_IMAGE_BYTES + 1)]]);
    expect(errorCode(() => store(smallModel(), large))).toBe('ImageTooLarge');
  });

  it('stores an SVG image as its source, and every other image as its bytes', () => {
    const encode = (text: string) => new TextEncoder().encode(text);
    const svg = encode("<svg xmlns='http://www.w3.org/2000/svg'><title>Coffee ☕ 𝄞</title></svg>");
    const withByteOrderMark = new Uint8Array([0xef, 0xbb, 0xbf, ...encode('<svg/>')]);
    const notUtf8 = new Uint8Array([...encode('<svg>'), 0xff, ...encode('</svg>')]);
    const withNul = encode('<svg>\u0000</svg>');
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const images = new Map([
      ['images/a.svg', svg],
      ['images/b.SVG', withByteOrderMark],
      ['images/c.svg', notUtf8],
      ['images/d.svg', withNul],
      ['images/e.png', png],
    ]);
    const triples = store(smallModel(), images);
    const svgOf = (path: string) =>
      objectsOf(triples, `${M}/image/${encodeIriSegment(path)}`, `${MDL}imageSvg`);
    const dataOf = (path: string) =>
      objectsOf(triples, `${M}/image/${encodeIriSegment(path)}`, `${MDL}imageData`);
    expect(svgOf('images/a.svg')).toEqual([new TextDecoder().decode(svg)]);
    expect(svgOf('images/b.SVG')).toHaveLength(1);
    expect(dataOf('images/b.SVG')).toEqual([]);
    for (const path of ['images/c.svg', 'images/d.svg', 'images/e.png']) {
      expect(svgOf(path), path).toEqual([]);
      expect(dataOf(path), path).toHaveLength(1);
    }
    const read = triplesToModel(triples, M).images;
    for (const [path, bytes] of images) {
      expect(Buffer.compare(read.get(path) ?? new Uint8Array(), bytes), path).toBe(0);
    }
  });

  it('gives every diagram object bounds when it is read back, even without stored bounds', () => {
    const withoutBounds = mapDiagramObjects(smallModel(), (object) => {
      const { bounds, ...rest } = object;
      expect(bounds).toBeDefined();
      return rest;
    });
    const read = triplesToModel(store(withoutBounds), M).model;
    expect(viewObjects(read).map((object) => object.bounds)).toEqual([
      { eClass: 'Bounds', x: 0, y: 0, width: -1, height: -1 },
      { eClass: 'Bounds', x: 0, y: 0, width: -1, height: -1 },
    ]);
  });

  it('rebuilds the target connections from the connection targets', () => {
    // A stale entry and a missing one: the stored lists follow the connection targets.
    const stale = mapDiagramObjects(smallModel(), (object) => ({
      ...object,
      targetConnections: object.id === 'actorFigure' ? ['line'] : [],
    }));
    const read = triplesToModel(store(stale), M).model;
    expect(viewObjects(read).map((object) => object.targetConnections)).toEqual([[], ['line']]);
  });
});

describe('errors on storing', () => {
  it('refuse a duplicate Archi ID and a reference to an object the model lacks', () => {
    const model = smallModel();
    const duplicate = { ...model, id: 'actor' };
    expect(errorCode(() => store(duplicate))).toBe('DuplicateIri');
    const dangling = {
      ...model,
      folders: model.folders.map((folder) =>
        folder.type === 'relations'
          ? {
              ...folder,
              elements: [
                createObject('ServingRelationship', { id: 's', source: 'actor', target: 'gone' }),
              ],
            }
          : folder,
      ),
    };
    expect(errorCode(() => store(dangling))).toBe('UnresolvedReference');
  });

  it('refuse access and junction types outside their value lists', () => {
    const model = smallModel();
    const withConcept = (concept: Folder['elements'][number]): ArchimateModel => ({
      ...model,
      folders: model.folders.map((folder) =>
        folder.type === 'other' ? { ...folder, elements: [concept] } : folder,
      ),
    });
    expect(
      errorCode(() => store(withConcept(createObject('Junction', { id: 'j', type: 'xor' })))),
    ).toBe('UnknownValue');
    expect(
      errorCode(() =>
        store(
          withConcept(
            createObject('AccessRelationship', {
              id: 'r',
              source: 'actor',
              target: 'role',
              accessType: 7,
            }),
          ),
        ),
      ),
    ).toBe('UnknownValue');
  });
});

describe('the count of the triples (#358)', () => {
  /** The model with one more concept in its folder of other concepts. */
  const withOther = (concept: Folder['elements'][number]): ArchimateModel => {
    const model = smallModel();
    return {
      ...model,
      folders: model.folders.map((folder) =>
        folder.type === 'other' ? { ...folder, elements: [concept] } : folder,
      ),
    };
  };

  it('counts what the mapping gives', () => {
    const images = new Map([['images/x.png', new Uint8Array([1, 2, 3])]]);
    expect(modelTripleCount(smallModel())).toBe(store(smallModel()).length);
    expect(modelTripleCount(smallModel(), images)).toBe(store(smallModel(), images).length);
  });

  it('counts a model that the mapping refuses as though it stored what it refuses', () => {
    // Each refused model beside one that the mapping stores, which differs only in what it
    // refuses: an ID that no object can have, two objects with one ID, a reference to an object
    // that the model lacks, a value outside its list or its datatype, an image above 8 MiB.
    const relation = (target: string) =>
      withOther(createObject('ServingRelationship', { id: 's', source: 'actor', target }));
    const pairs: [string, ArchimateModel, ArchimateModel][] = [
      [
        'InvalidValue',
        withOther(createObject('BusinessActor', { id: 'a b', name: 'Bad' })),
        withOther(createObject('BusinessActor', { id: 'ab', name: 'Bad' })),
      ],
      ['DuplicateIri', { ...smallModel(), id: 'actor' }, smallModel()],
      ['UnresolvedReference', relation('gone'), relation('role')],
      [
        'UnknownValue',
        withOther(createObject('Junction', { id: 'j', type: 'xor' })),
        withOther(createObject('Junction', { id: 'j', type: 'or' })),
      ],
      [
        'InvalidValue',
        mapDiagramObjects(smallModel(), (object) => ({
          ...object,
          bounds: createObject('Bounds', { x: 2 ** 40, y: 1, width: 1, height: 1 }),
        })),
        mapDiagramObjects(smallModel(), (object) => ({
          ...object,
          bounds: createObject('Bounds', { x: 1, y: 1, width: 1, height: 1 }),
        })),
      ],
    ];
    for (const [code, refused, stored] of pairs) {
      expect(
        errorCode(() => store(refused)),
        code,
      ).toBe(code);
      expect(modelTripleCount(refused), code).toBe(store(stored).length);
    }
    const large = new Map([['images/large.png', new Uint8Array(MAX_IMAGE_BYTES + 1)]]);
    const small = new Map([['images/large.png', new Uint8Array(1)]]);
    expect(errorCode(() => store(smallModel(), large))).toBe('ImageTooLarge');
    expect(modelTripleCount(smallModel(), large)).toBe(store(smallModel(), small).length);
  });

  it('counts an entry of a list of connections that the mapping leaves out as one', () => {
    // The mapping stores the list of the connections that end at an object as the place of each
    // connection: a connection listed again, or listed at an object where it does not end, is
    // left out. A file can repeat one connection millions of times in some kilobytes, which the
    // import into a model runs over all the same, so the count holds every entry.
    const listing = (lists: Readonly<Record<string, string[]>>) =>
      mapDiagramObjects(smallModel(), (object) => {
        const targetConnections = lists[object.id];
        return targetConnections === undefined ? object : { ...object, targetConnections };
      });
    const stored = store(smallModel()).length;
    const repeated = listing({ roleFigure: Array.from({ length: 1_000 }, () => 'line') });
    expect(store(repeated)).toEqual(store(smallModel()));
    expect(modelTripleCount(repeated)).toBe(stored + 999);
    // Listed where it does not end: at the figure that it starts from.
    const elsewhere = listing({ actorFigure: ['line', 'line'] });
    expect(store(elsewhere)).toEqual(store(smallModel()));
    expect(modelTripleCount(elsewhere)).toBe(stored + 2);
    // As the model lists it, once at its target, it counts as the mapping gives it.
    expect(modelTripleCount(listing({ roleFigure: ['line'] }))).toBe(stored);
  });

  it('counts every entry of the lists of objects that share an ID, but of the first', () => {
    // Copies of the figure that the connection ends at, with its ID, each listing the connection:
    // the mapping keeps one list per ID, and refuses the model for the ID, but the import into a
    // model runs over every list. Before, an entry of a connection that ends at the ID was not
    // counted, so a file of thousands of figures with one ID, each listing the same thousands of
    // connections, was read within the count and held the thread of the requests for 2 s.
    const withCopies = (copies: number, targetConnections: readonly string[]) => {
      const role = viewObjects(smallModel()).find((object) => object.id === 'roleFigure');
      if (role === undefined) {
        throw new Error('the small model has the figure of the role');
      }
      const added = Array.from({ length: copies }, () => ({ ...role, targetConnections }));
      return mapModel(smallModel(), (object) =>
        object.eClass === 'ArchimateDiagramModel'
          ? { ...object, children: [...object.children, ...added] }
          : object,
      ) as ArchimateModel;
    };
    expect(errorCode(() => store(withCopies(3, ['line'])))).toBe('DuplicateIri');
    const unlisted = modelTripleCount(withCopies(3, []));
    expect(modelTripleCount(withCopies(3, ['line']))).toBe(unlisted + 3);
    expect(modelTripleCount(withCopies(3, ['line', 'line']))).toBe(unlisted + 6);
    // Without copies, the figure's own list counts as the mapping gives it.
    expect(modelTripleCount(withCopies(0, ['line']))).toBe(store(smallModel()).length);
  });
});

describe('the work of the lists (#450)', () => {
  /**
   * The entries that the walks of lists (`includes`, `some`, `indexOf`, `find`) look at while a
   * run maps: counted, not timed, so that a list walked per entry shows as work that grows with
   * the square of the entries.
   */
  function scanned(run: () => unknown): number {
    let entries = 0;
    const spies = (['includes', 'some', 'indexOf', 'find'] as const).map((name) => {
      const original = Reflect.get(Array.prototype, name) as (...args: unknown[]) => unknown;
      return vi.spyOn(Array.prototype, name).mockImplementation(function (
        this: unknown[],
        ...args: unknown[]
      ) {
        entries += this.length;
        return Reflect.apply(original, this, args);
      } as never);
    });
    try {
      run();
    } finally {
      for (const spy of spies) {
        spy.mockRestore();
      }
    }
    return entries;
  }

  /** The small model with `count` more connections from the actor's figure to the role's. */
  function withConnections(count: number, listed: boolean): ArchimateModel {
    const ids = Array.from({ length: count }, (_, index) => `extra${String(index)}`);
    const added = ids.map((id) =>
      createObject('DiagramModelConnection', { id, source: 'actorFigure', target: 'roleFigure' }),
    );
    return mapDiagramObjects(smallModel(), (object) =>
      object.id === 'actorFigure'
        ? { ...object, sourceConnections: [...object.sourceConnections, ...added] }
        : // Listed at the figure in reverse, or not listed, so that the mapping adds them.
          { ...object, targetConnections: listed ? ['line', ...ids].reverse() : ['line'] },
    );
  }

  it('stores and counts the connections that end at one object in work linear in them', () => {
    for (const listed of [true, false]) {
      const small = scanned(() => store(withConnections(2_000, listed)));
      const large = scanned(() => store(withConnections(4_000, listed)));
      // With `list.includes` per connection, twice the connections cost four times the work.
      expect(large, `listed: ${String(listed)}`).toBeLessThan(small * 2.5);
      expect(
        scanned(() => modelTripleCount(withConnections(4_000, listed))),
        `listed: ${String(listed)}`,
      ).toBeLessThan(scanned(() => modelTripleCount(withConnections(2_000, listed))) * 2.5);
    }
    // The same triples in the same order: the listed ones in their list's order.
    const read = triplesToModel(store(withConnections(3, true)), M).model;
    const role = viewObjects(read).find((object) => object.id === 'roleFigure');
    expect(role?.targetConnections).toEqual(['extra2', 'extra1', 'extra0', 'line']);
    const unlisted = triplesToModel(store(withConnections(3, false)), M).model;
    expect(
      viewObjects(unlisted).find((object) => object.id === 'roleFigure')?.targetConnections,
    ).toEqual(['line', 'extra0', 'extra1', 'extra2']);
  });

  it('reads the values of one predicate of a resource in work linear in them', () => {
    // A concept with many profiles: the reading drops a value that the triples give twice, which
    // was a walk of the values read before it, per value.
    const withProfiles = (count: number) => {
      const profiles = Array.from({ length: count }, (_, index) =>
        createObject('Profile', { id: `profile${String(index)}`, name: `P${String(index)}` }),
      );
      const model = mapModel(smallModel(), (object) =>
        object.eClass === 'BusinessActor'
          ? { ...object, profiles: profiles.map((profile) => profile.id) }
          : object,
      ) as ArchimateModel;
      return store({ ...model, profiles });
    };
    const small = withProfiles(2_000);
    const large = withProfiles(4_000);
    expect(scanned(() => triplesToModel(large, M))).toBeLessThan(
      scanned(() => triplesToModel(small, M)) * 2.5,
    );
    // A value given twice is one statement, and the values keep their order: also the first
    // value, which was read before the predicate had a second one ([a, b, c, b, a]).
    const twice = withProfiles(3);
    const repeated = ['/profile1', '/profile0'].map((end) => {
      const found = twice.filter((triple) => triple.object.value.endsWith(end));
      expect(found).toHaveLength(1);
      return found;
    });
    const read = triplesToModel([...twice, ...repeated.flat(), ...repeated.flat()], M).model;
    const concepts = topFolder(read, 'business')?.elements ?? [];
    expect(concepts.find((concept) => concept.id === 'actor')).toMatchObject({
      profiles: ['profile0', 'profile1', 'profile2'],
    });
  });
});

describe('errors on reading', () => {
  const triples = store(smallModel());
  const without = (subject: string, predicate: string) =>
    triples.filter((triple) => triple.subject !== subject || triple.predicate !== predicate);
  const literal = (value: string, datatype: string) =>
    ({ termType: 'literal', value, datatype: `${XSD}${datatype}` }) as const;
  const iri = (value: string) => ({ termType: 'iri', value }) as const;

  it('read the stored model and ignore triples outside the mapping or the model', () => {
    const extra: RdfTriple[] = [
      {
        subject: M,
        predicate: 'http://www.w3.org/ns/prov#generatedAtTime',
        object: literal('2026-10-09T10:00:00Z', 'dateTime'),
      },
      { subject: `${BASE}model/m2`, predicate: RDF_TYPE, object: iri(`${MDL}Model`) },
    ];
    expect(triplesToModel([...triples, ...extra], M).model.name).toBe('Small');
  });

  it('refuse a missing model, class, Archi ID, or position', () => {
    expect(errorCode(() => triplesToModel(triples, `${BASE}model/m2`))).toBe('ModelNotFound');
    expect(errorCode(() => triplesToModel(without(`${M}/concept/role`, RDF_TYPE), M))).toBe(
      'UnknownClass',
    );
    expect(errorCode(() => triplesToModel(without(`${M}/concept/role`, `${MDL}archiId`), M))).toBe(
      'MissingValue',
    );
    expect(errorCode(() => triplesToModel(without(`${M}/view/view`, `${MDL}archiId`), M))).toBe(
      'MissingValue',
    );
    expect(errorCode(() => triplesToModel(without(`${M}/concept/role`, `${MDL}position`), M))).toBe(
      'MissingValue',
    );
  });

  it('refuse a duplicate position, too many values, and values of the wrong datatype', () => {
    const moved = triples.map((triple) =>
      triple.subject === `${M}/concept/role` && triple.predicate === `${MDL}position`
        ? { ...triple, object: literal('0', 'int') }
        : triple,
    );
    expect(errorCode(() => triplesToModel(moved, M))).toBe('DuplicatePosition');
    const twoNames: RdfTriple[] = [
      ...triples,
      { subject: `${M}/concept/role`, predicate: RDFS_LABEL, object: literal('Other', 'string') },
    ];
    expect(errorCode(() => triplesToModel(twoNames, M))).toBe('TooManyValues');
    const wrongType = triples.map((triple) =>
      triple.predicate === `${MDL}x` ? { ...triple, object: literal('ten', 'int') } : triple,
    );
    expect(errorCode(() => triplesToModel(wrongType, M))).toBe('InvalidValue');
  });

  it('read a value given twice as one, and values that differ in datatype or term type as two', () => {
    // The duplicate check of the reading (#450) keeps the equivalence of RDF terms: an IRI by its
    // value, a literal by its datatype and its value, and an IRI never equal to a literal.
    const role = `${M}/concept/role`;
    const label = triples.find(
      (triple) => triple.subject === role && triple.predicate === RDFS_LABEL,
    );
    expect(label?.object.termType).toBe('literal');
    if (label === undefined) {
      return;
    }
    const name = label.object.value;
    const nameOf = (read: RdfTriple[]) =>
      topFolder(triplesToModel(read, M).model, 'business')?.elements.find(
        (concept) => concept.id === 'role',
      )?.name;
    // The first value of a single-valued predicate given again: one value, read as before.
    expect(nameOf([...triples, label, label])).toBe(name);
    // The same value under another datatype, or as an IRI: two values, too many for a name.
    const withName = (object: RdfTriple['object']) => [
      ...triples,
      { subject: role, predicate: RDFS_LABEL, object },
    ];
    expect(errorCode(() => triplesToModel(withName(literal(name, 'token')), M))).toBe(
      'TooManyValues',
    );
    expect(errorCode(() => triplesToModel(withName(iri(name)), M))).toBe('TooManyValues');
  });

  it('refuse a resource of the model that it does not reach or that is in no list', () => {
    const orphan: RdfTriple[] = [
      ...triples,
      { subject: `${M}/folder/lost`, predicate: RDF_TYPE, object: iri(`${MDL}Folder`) },
      { subject: `${M}/folder/lost`, predicate: `${MDL}model`, object: iri(M) },
      {
        subject: `${M}/folder/lost`,
        predicate: `${MDL}archiId`,
        object: literal('lost', 'string'),
      },
    ];
    expect(errorCode(() => triplesToModel(orphan, M))).toBe('UnexpectedResource');
    const misplaced: RdfTriple[] = [
      ...triples,
      {
        subject: `${M}/folder/id0/bendpoint/0`,
        predicate: RDF_TYPE,
        object: iri(`${MDL}DiagramModelBendpoint`),
      },
      { subject: `${M}/folder/id0/bendpoint/0`, predicate: `${MDL}model`, object: iri(M) },
      {
        subject: `${M}/folder/id0/bendpoint/0`,
        predicate: `${MDL}container`,
        object: iri(`${M}/folder/id0`),
      },
      {
        subject: `${M}/folder/id0/bendpoint/0`,
        predicate: `${MDL}position`,
        object: literal('0', 'int'),
      },
    ];
    expect(errorCode(() => triplesToModel(misplaced, M))).toBe('UnexpectedResource');
  });

  // A reference to a resource of another model: reference-outside-model.test.ts.
  it('refuse a reference to a resource that is not stored', () => {
    const outside = triples.map((triple) =>
      triple.predicate === `${MDL}archimateElement` && triple.object.value.endsWith('/actor')
        ? { ...triple, object: iri(`${BASE}model/m2/concept/actor`) }
        : triple,
    );
    expect(errorCode(() => triplesToModel(outside, M))).toBe('UnresolvedReference');
  });
});
