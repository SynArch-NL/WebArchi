// Find and replace, with the cases of Archi's AbstractFindReplaceProviderTests,
// DiagramEditorFindReplaceProviderTests, and TreeModelViewerFindReplaceProviderTests
// (archi-master/tests/com.archimatetool.editor.tests/src/com/archimatetool/editor/{ui/findreplace,
// diagram,views/tree}/). Their model testFindReplace.archimate is rebuilt here: its view
// "FindMe 10", and its model tree in the order that Archi's tree sorts it. The cases of the tree's
// order and of Archisurance run against the app-api's find, which orders the model's tree itself
// (workset 6 of iteration 14). testIsAll, testIsCaseSensitive, and testIsForward test the getters
// of Archi's parameter bits, which this port takes as options instead.

import { describe, expect, it } from 'vitest';

import {
  canFind,
  canReplace,
  findNext,
  matchesFindText,
  matchesInTree,
  matchesInView,
  replacedText,
  viewFindCandidates,
  type AnyDiagramModel,
  type TreeFindCandidate,
  type ViewFindCandidate,
} from '../src/index.ts';

type Fields = Record<string, unknown>;

describe('the text to find (Archi AbstractFindReplaceProviderTests)', () => {
  it('testCanFind and testCanFindAll: a text that is not empty', () => {
    expect(canFind('')).toBe(false);
    expect(canFind(undefined)).toBe(false);
    expect(canFind('Hello')).toBe(true);
  });

  it('testCanReplace and testCanReplaceAll: a text to find and a replacement', () => {
    expect(canReplace('', undefined)).toBe(false);
    expect(canReplace(undefined, '')).toBe(false);
    expect(canReplace('Hello', undefined)).toBe(false);
    expect(canReplace('Hello', '')).toBe(true);
    expect(canReplace('Hello', 'There')).toBe(true);
  });

  it('testGetReplacedString', () => {
    expect(replacedText('Hello World', 'z', 'zzz')).toBe('Hello World');
    expect(replacedText('Hello World', 'o', 'z')).toBe('Hellz Wzrld');
    expect(replacedText('Hello World', 'O', 'z')).toBe('Hellz Wzrld');
    expect(replacedText('Hello World', 'O', 'z', { caseSensitive: true })).toBe('Hello World');

    const special = 'Hello (World \\b *. \\\\';
    expect(replacedText(special, 'O', 'z', { caseSensitive: true })).toBe(special);
    expect(replacedText(special, 'O', 'z')).toBe('Hellz (Wzrld \\b *. \\\\');

    expect(replacedText('Business Actor (copy)', ' (copy)', '')).toBe('Business Actor');
    expect(replacedText('Some vixe\ntext', 'vixe', 'nice')).toBe('Some nice\ntext');
  });

  // testGetSearchStringPattern checks the Java pattern itself; these check what it matches.
  it('testGetSearchStringPattern: a literal text, anywhere, over lines', () => {
    const find = 'Hello ( C \\ *. World';
    expect(matchesFindText(`x ${find} y`, find)).toBe(true);
    expect(matchesFindText(`line\n${find.toLowerCase()}\nline`, find)).toBe(true);
    expect(matchesFindText('Hello  C  World', find)).toBe(false);
  });

  it('testGetSearchStringPattern: Whole Word and Case Sensitive', () => {
    expect(matchesFindText('Find Finder', 'find', { wholeWord: true })).toBe(true);
    expect(matchesFindText('Finder', 'find', { wholeWord: true })).toBe(false);
    expect(matchesFindText('Customer’s Bank', 'customer', { wholeWord: true })).toBe(true);
    expect(matchesFindText("Customer's Bank", 'Customer', { wholeWord: true })).toBe(true);
    expect(matchesFindText('Find', 'find', { wholeWord: true, caseSensitive: true })).toBe(false);
    expect(matchesFindText('Actor (copy)', '(copy)', { wholeWord: true })).toBe(false);
  });

  it('matches nothing in an empty or missing text', () => {
    expect(matchesFindText(undefined, 'a')).toBe(false);
    expect(matchesFindText('', 'a')).toBe(false);
    expect(matchesFindText('abc', '')).toBe(false);
  });
});

describe('a replace (deviations from Archi)', () => {
  it('takes the letters of every script as word characters with Whole Word', () => {
    expect(matchesFindText('Café Bar', 'Café', { wholeWord: true })).toBe(true);
    expect(matchesFindText('Één klant', 'één', { wholeWord: true })).toBe(true);
    expect(matchesFindText('Coördinatie', 'Co', { wholeWord: true })).toBe(false);
    // A letter with a combining mark of its own.
    expect(matchesFindText('Cördinatie', 'Co', { wholeWord: true })).toBe(false);
    expect(matchesFindText('Zürich Büro', 'büro', { wholeWord: true })).toBe(true);
    expect(replacedText('Café Cafés', 'Café', 'Bar', { wholeWord: true })).toBe('Bar Cafés');
    // A text that starts or ends with another character needs a word character beside it, as
    // with `\b`.
    expect(matchesFindText('Actor (copy)', '(copy)', { wholeWord: true })).toBe(false);
    expect(matchesFindText('a-b', '-', { wholeWord: true })).toBe(true);
    expect(matchesFindText('a - b', '-', { wholeWord: true })).toBe(false);
  });

  it('replaces whole words only with Whole Word, where Archi replaces every occurrence', () => {
    expect(replacedText('Find Finder', 'Find', 'X', { wholeWord: true })).toBe('X Finder');
    expect(replacedText('Find Finder', 'Find', 'X')).toBe('X Xer');
  });

  it('inserts the replacement as typed, where Archi reads $ and \\ in it', () => {
    expect(replacedText('a-b', '-', '$1')).toBe('a$1b');
    expect(replacedText('a-b', '-', '$&\\')).toBe('a$&\\b');
  });
});

// The view "FindMe 10" of testFindReplace.archimate.
const NAMES: Record<string, string> = {
  b3b3a0b2: 'FindMe 1',
  '44cb6838': 'FindMe 2',
  '2f8182cb': 'FindMe 3',
  '30005633': 'FindMe 4',
  '27b50268': 'Business Role',
  '7f1e32de': 'Application Component',
  '9d271a81': 'FindMe 9',
};
const diagramObject = (id: string, concept: string, extra: Fields = {}): Fields => ({
  eClass: 'DiagramModelArchimateObject',
  id,
  archimateElement: concept,
  children: [],
  sourceConnections: [],
  ...extra,
});
const FIND_ME_10 = {
  eClass: 'ArchimateDiagramModel',
  id: '6a346079',
  name: 'FindMe 10',
  children: [
    diagramObject('75169540', 'b3b3a0b2', {
      sourceConnections: [
        {
          eClass: 'DiagramModelArchimateConnection',
          id: 'd5138494',
          source: '75169540',
          target: 'c76c0d2a',
          archimateRelationship: '9d271a81',
          sourceConnections: [],
        },
      ],
      children: [diagramObject('c1c958bd', '44cb6838')],
    }),
    diagramObject('c76c0d2a', '2f8182cb'),
    {
      eClass: 'DiagramModelGroup',
      id: 'a3039807',
      name: 'Group',
      children: [diagramObject('18e44c2a', '27b50268'), diagramObject('7c9e914b', '30005633')],
      sourceConnections: [],
    },
    diagramObject('022e1fa8', '7f1e32de'),
  ],
} as unknown as AnyDiagramModel;
const SOURCE = { conceptName: (id: string) => NAMES[id], viewName: () => undefined };

/** The name of a component of the view, for the assertions. */
const shown = (candidate: ViewFindCandidate | undefined) => candidate?.text;

describe('the search of a view (Archi DiagramEditorFindReplaceProviderTests)', () => {
  const all = viewFindCandidates(FIND_ME_10, SOURCE, { includeRelations: true });
  const withoutRelations = viewFindCandidates(FIND_ME_10, SOURCE);

  it('searches each object, the connections that start at it, and then its children', () => {
    expect(all.map(shown)).toEqual([
      'FindMe 1',
      'FindMe 9',
      'FindMe 2',
      'FindMe 3',
      'Group',
      'Business Role',
      'FindMe 4',
      'Application Component',
    ]);
    expect(withoutRelations.map(shown)).not.toContain('FindMe 9');
  });

  it('testFind: the first match forward', () => {
    const found = findNext(all, (item) => matchesInView(item, 'FindMe'), undefined, {
      forward: true,
      wrap: true,
    });
    expect(shown(found)).toBe('FindMe 1');
  });

  it('testFindAll: with relations, case sensitive, and without relations', () => {
    expect(all.filter((item) => matchesInView(item, 'findme'))).toHaveLength(5);
    expect(all.filter((item) => matchesInView(item, 'findme', { caseSensitive: true }))).toEqual(
      [],
    );
    expect(withoutRelations.filter((item) => matchesInView(item, 'FindMe'))).toHaveLength(4);
  });

  for (const forward of [true, false]) {
    it(`testFindNextElement_${forward ? 'Forward' : 'Backward'}_NotFound`, () => {
      expect(
        findNext(all, (item) => matchesInView(item, 'FindMex'), undefined, {
          forward,
          wrap: true,
        }),
      ).toBeUndefined();
    });
  }

  it('testFindNextElement_Forward_CaseSensitive: in order, then again from the first', () => {
    const matches = (item: ViewFindCandidate) =>
      matchesInView(item, 'Find', { caseSensitive: true });
    const order: (string | undefined)[] = [];
    let from: string | undefined;
    for (let step = 0; step < 6; step++) {
      const found = findNext(all, matches, from, { forward: true, wrap: true });
      order.push(shown(found));
      from = found?.id;
    }
    expect(order).toEqual(['FindMe 1', 'FindMe 9', 'FindMe 2', 'FindMe 3', 'FindMe 4', 'FindMe 1']);
  });

  it('testFindNextElement_Backward_NotCaseSensitive: in reverse, then again from the last', () => {
    const matches = (item: ViewFindCandidate) => matchesInView(item, 'find');
    const order: (string | undefined)[] = [];
    let from: string | undefined;
    for (let step = 0; step < 6; step++) {
      const found = findNext(all, matches, from, { forward: false, wrap: true });
      order.push(shown(found));
      from = found?.id;
    }
    expect(order).toEqual(['FindMe 4', 'FindMe 3', 'FindMe 2', 'FindMe 9', 'FindMe 1', 'FindMe 4']);
  });

  it('reads a note by its text, a view reference by its view, and skips a hidden connection', () => {
    const view = {
      eClass: 'ArchimateDiagramModel',
      id: 'v',
      children: [
        {
          eClass: 'DiagramModelNote',
          id: 'note',
          name: 'not this',
          content: 'Find me\nhere',
          children: [],
          sourceConnections: [
            { eClass: 'DiagramModelConnection', id: 'line', name: 'Find', sourceConnections: [] },
          ],
        },
        {
          eClass: 'DiagramModelReference',
          id: 'reference',
          referencedModel: 'other',
          sourceConnections: [],
        },
      ],
    } as unknown as AnyDiagramModel;
    const candidates = viewFindCandidates(
      view,
      {
        ...SOURCE,
        viewName: (id) => (id === 'other' ? 'Find view' : undefined),
        hidden: () => true,
      },
      { includeRelations: true },
    );

    expect(candidates.map(shown)).toEqual(['Find me\nhere', 'Find', 'Find view']);
    expect(candidates.filter((item) => matchesInView(item, 'find')).map((item) => item.id)).toEqual(
      ['note', 'reference'],
    );
  });

  it('starts at the beginning when the selection is not searched', () => {
    const found = findNext(withoutRelations, (item) => matchesInView(item, 'FindMe'), 'd5138494', {
      forward: true,
      wrap: true,
    });
    expect(shown(found)).toBe('FindMe 1');
  });
});

// The model tree of testFindReplace.archimate in the order of Archi's tree.
const node = (
  id: string,
  kind: TreeFindCandidate['kind'],
  name: string,
  folderType?: string,
): TreeFindCandidate => ({ id, kind, name, ...(folderType === undefined ? {} : { folderType }) });
const TREE: readonly TreeFindCandidate[] = [
  node('cd65c1fd', 'model', 'FindMe 0'),
  node('strategy', 'folder', 'Strategy', 'strategy'),
  node('0c8b0515', 'folder', 'Business', 'business'),
  node('04081912', 'folder', 'f1', 'user'),
  node('c24a37d0', 'folder', '1', 'user'),
  node('27b50268', 'element', 'Business Role'),
  node('b3b3a0b2', 'element', 'FindMe 1'),
  node('44cb6838', 'element', 'FindMe 2'),
  node('38f66001', 'folder', '2', 'user'),
  node('2f8182cb', 'element', 'FindMe 3'),
  node('30005633', 'element', 'FindMe 4'),
  node('01d3a91a', 'folder', 'Application', 'application'),
  node('7f1e32de', 'element', 'Application Component'),
  node('796b2c1d', 'element', 'FindMe 5'),
  node('b1b02884', 'element', 'FindMe 6'),
  node('a6414d86', 'folder', 'Technology & Physical', 'technology'),
  node('4575392a', 'folder', 'Motivation', 'motivation'),
  node('db95a2b5', 'element', 'FindMe 7'),
  node('b9270ad8', 'folder', 'Implementation & Migration', 'implementation_migration'),
  node('b77bc390', 'folder', 'Other', 'other'),
  node('503c4cf4', 'element', 'FindMe 8'),
  node('bb382708', 'folder', 'Relations', 'relations'),
  node('f04f5133', 'folder', 'New Folder', 'user'),
  node('9d271a81', 'relationship', 'FindMe 9'),
  node('84172b06', 'folder', 'Views', 'diagrams'),
  node('6a346079', 'view', 'FindMe 10'),
  node('2b0cb580', 'view', 'Z View'),
];
const FIND_ME = Array.from({ length: 11 }, (_, index) => `FindMe ${index}`);

/** The names that Find Next selects one after another, until it finds nothing. */
function walk(
  find: string,
  options: Parameters<typeof matchesInTree>[2],
  forward: boolean,
  from?: string,
) {
  const names: string[] = [];
  let at = from;
  for (;;) {
    const found = findNext(TREE, (item) => matchesInTree(item, find, options), at, {
      forward,
      wrap: false,
    });
    if (found === undefined) {
      return names;
    }
    names.push(found.name ?? '');
    at = found.id;
  }
}

describe('the search of the model tree (Archi TreeModelViewerFindReplaceProviderTests)', () => {
  const relations = { includeRelations: true };

  it('testFind: the first match forward', () => {
    const found = findNext(TREE, (item) => matchesInTree(item, 'FindMe'), undefined, {
      forward: true,
      wrap: false,
    });
    expect(found?.name).toBe('FindMe 0');
  });

  it('testFindAll: case sensitive or not', () => {
    expect(TREE.filter((item) => matchesInTree(item, 'findme', relations))).toHaveLength(11);
    expect(
      TREE.filter((item) => matchesInTree(item, 'findme', { ...relations, caseSensitive: true })),
    ).toEqual([]);
  });

  for (const forward of [true, false]) {
    it(`testFindNextElement_${forward ? 'Forward' : 'Backward'}_NotFound`, () => {
      expect(walk('FindMex', relations, forward)).toEqual([]);
      expect(walk('FindMex', relations, forward, '2b0cb580')).toEqual([]);
    });
  }

  it('testFindNextElement_Forward_CaseSensitive and _NotCaseSensitive_1: no wrapping around', () => {
    expect(walk('Find', { ...relations, caseSensitive: true }, true)).toEqual(FIND_ME);
    expect(walk('findme', relations, true)).toEqual(FIND_ME);
  });

  it('testFindNextElement_Backward_CaseSensitive and _NotCaseSensitive_1: from "Z View"', () => {
    const reversed = [...FIND_ME].reverse();
    expect(walk('Find', { ...relations, caseSensitive: true }, false, '2b0cb580')).toEqual(
      reversed,
    );
    expect(walk('findme', relations, false, '2b0cb580')).toEqual(reversed);
  });

  it('testGetAllMatchingElements: relations only with Include Relations', () => {
    expect(
      TREE.filter((item) => matchesInTree(item, 'Find', { caseSensitive: true })),
    ).toHaveLength(10);
    expect(TREE.filter((item) => matchesInTree(item, 'Business Role'))).toHaveLength(1);
  });

  it('testGetAllMatchingElements_CaseSensitive_WholeWord: whole words only', () => {
    const options = { ...relations, caseSensitive: true, wholeWord: true };
    expect(TREE.filter((item) => matchesInTree(item, 'FindMe', options))).toHaveLength(11);
    expect(TREE.filter((item) => matchesInTree(item, 'Business Role', options))).toHaveLength(1);
    for (const find of ['Find', 'Business Rol', 'Busines']) {
      expect(TREE.filter((item) => matchesInTree(item, find, options))).toEqual([]);
    }
  });

  it('testGetAllMatchingElements_NotCaseSensitive_WholeWord', () => {
    const options = { ...relations, wholeWord: true };
    expect(TREE.filter((item) => matchesInTree(item, 'findMe', options))).toHaveLength(11);
    expect(TREE.filter((item) => matchesInTree(item, 'BusIness rolE', options))).toHaveLength(1);
    for (const find of ['find', 'busIness rol', 'busines']) {
      expect(TREE.filter((item) => matchesInTree(item, find, options))).toEqual([]);
    }
  });

  it('matches user folders with Include Folders only, and never the top-level folders', () => {
    expect(TREE.filter((item) => matchesInTree(item, 'Folder')).map((item) => item.name)).toEqual(
      [],
    );
    expect(
      TREE.filter((item) => matchesInTree(item, 'o', { includeFolders: true }))
        .filter((item) => item.kind === 'folder')
        .map((item) => item.name),
    ).toEqual(['New Folder']);
  });
});
