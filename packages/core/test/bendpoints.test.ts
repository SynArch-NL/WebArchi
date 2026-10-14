// The bendpoints of Archi's connection commands. The inverted bendpoints translate
// InvertConnectionCommandTests (archi-master/tests/com.archimatetool.editor.tests/src/com/
// archimatetool/editor/diagram/commands/InvertConnectionCommandTests.java); the bendpoints of a
// circular connection follow CreateDiagramConnectionCommand, which Archi does not test.

import { describe, expect, it } from 'vitest';

import { circularConnectionBendpoints, invertedBendpoints } from '../src/index.ts';

const bendpoint = (startX: number, startY: number, endX: number, endY: number) => ({
  startX,
  startY,
  endX,
  endY,
});

describe('invertedBendpoints (Archi InvertConnectionCommandTests)', () => {
  it('reverses the bendpoints and swaps their offsets', () => {
    expect(invertedBendpoints([bendpoint(1, 2, 3, 4), bendpoint(5, 6, 7, 8)])).toEqual([
      bendpoint(7, 8, 5, 6),
      bendpoint(3, 4, 1, 2),
    ]);
    expect(invertedBendpoints([bendpoint(9, 10, 11, 12), bendpoint(13, 14, 15, 16)])).toEqual([
      bendpoint(15, 16, 13, 14),
      bendpoint(11, 12, 9, 10),
    ]);
  });

  it('restores them when inverted again', () => {
    const bendpoints = [bendpoint(1, 2, 3, 4), bendpoint(5, 6, 7, 8), bendpoint(-9, 0, 9, -1)];
    expect(invertedBendpoints(invertedBendpoints(bendpoints))).toEqual(bendpoints);
    expect(invertedBendpoints([])).toEqual([]);
  });
});

describe('circularConnectionBendpoints (CreateDiagramConnectionCommand)', () => {
  it('loops at 60% of the size, at least 100 wide and 60 high', () => {
    // 0.6 × 120 = 72 < 100; 0.6 × 55 = 33 < 60.
    expect(circularConnectionBendpoints(120, 55)).toEqual([
      bendpoint(0, 60, 0, 60),
      bendpoint(100, 60, 100, 60),
      bendpoint(100, 0, 100, 0),
    ]);
    // 0.6 × 401 = 240.6 and 0.6 × 211 = 126.6, truncated.
    expect(circularConnectionBendpoints(401, 211)).toEqual([
      bendpoint(0, 126, 0, 126),
      bendpoint(240, 126, 240, 126),
      bendpoint(240, 0, 240, 0),
    ]);
  });

  it('takes 100 and 60 for a default size', () => {
    expect(circularConnectionBendpoints(-1, -1)).toEqual(circularConnectionBendpoints(100, 60));
  });
});
