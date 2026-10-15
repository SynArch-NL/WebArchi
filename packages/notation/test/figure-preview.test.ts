// The previews of an element's figures, with the cases of Archi's FigureImagePreviewFactoryTests
// that do not need SWT (archi-master/tests/com.archimatetool.editor.tests/src/com/archimatetool/
// editor/ui/FigureImagePreviewFactoryTests.java) and the special cases of getPreviewImage.

import { describe, expect, it } from 'vitest';

import {
  APPROXIMATE_MEASURE,
  FIGURE_PREVIEW_SIZE,
  buildScene,
  defaultFillColour,
  figurePreviewView,
} from '../src/index.ts';

const previewOf = (elementClass: string, figure: number) => {
  const { view, concepts } = figurePreviewView(elementClass, figure, 'Name');
  const [object] = buildScene(view, concepts, APPROXIMATE_MEASURE).objects;
  if (object === undefined) {
    throw new Error('No preview object');
  }
  return object;
};

describe('figurePreviewView (FigureImagePreviewFactory.getPreviewImage)', () => {
  it('draws the figure at 120 × 55 in the inbuilt colours, the line colour not derived', () => {
    const object = previewOf('BusinessProcess', 0);
    expect(object.bounds).toEqual({ x: 0, y: 0, ...FIGURE_PREVIEW_SIZE });
    expect(object.drawing.figureType).toBe(0);
    expect(object.style.fillColour).toBe(defaultFillColour('BusinessProcess'));
    expect(object.style.lineColour).toBe('#5c5c5c');
    expect(object.text).toBe('Name');
  });

  it('puts the text of figure 1 at the bottom for the elements whose shape is an icon', () => {
    expect(previewOf('BusinessActor', 1).style.textPosition).toBe(2);
    expect(previewOf('Goal', 1).style.textPosition).toBe(2);
    expect(previewOf('BusinessActor', 0).style.textPosition).toBe(0);
    expect(previewOf('BusinessProcess', 1).style.textPosition).toBe(0);
  });

  it('puts the text of a grouping’s figure 1 on the left', () => {
    expect(previewOf('Grouping', 1).style.textAlignment).toBe(1);
    expect(previewOf('Grouping', 0).style.textAlignment).toBe(2);
  });
});
