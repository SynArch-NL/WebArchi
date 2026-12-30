// The previews of an element class's figures (Archi's FigureImagePreviewFactory in
// archi-master/com.archimatetool.editor/src/com/archimatetool/editor/ui/), as both shells show them
// for the choice of a figure (DiagramFigureTypeSection): the notation's drawing of an object of the
// class with the figure, as an image of its SVG. The image holds its own background, as Archi's
// opaque PreviewFigure does, so that no place that shows it needs one (#655): white in every theme,
// as the canvas of a view is, because the names are black. Archi's is dark grey in its dark theme.

import { DEFAULT_NAMES } from '@webarchi/core';
import { buildScene, figurePreviewView, sceneSvgDocument } from '@webarchi/notation';

import { textMeasure } from './textMeasure.ts';

const TYPE_NAMES: Readonly<Record<string, string | undefined>> = DEFAULT_NAMES;

const previews = new Map<string, string>();

/** A preview of a figure as an image of its SVG drawing, made once per page. */
export function figurePreview(elementClass: string, figure: number): string {
  const key = `${elementClass}:${String(figure)}`;
  const known = previews.get(key);
  if (known !== undefined) {
    return known;
  }
  const { view, concepts } = figurePreviewView(
    elementClass,
    figure,
    TYPE_NAMES[elementClass] ?? elementClass,
  );
  const { markup } = sceneSvgDocument(buildScene(view, concepts, textMeasure()), {
    background: '#ffffff',
  });
  const preview = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  previews.set(key, preview);
  return preview;
}
