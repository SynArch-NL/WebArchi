// How the web app measures the text of figures: on a canvas, as Archi measures it with SWT;
// without one, approximately. One measure serves the views and the previews of figures.

import { APPROXIMATE_MEASURE, canvasMeasure, type TextMeasure } from '@webarchi/notation';

let measure: TextMeasure | undefined;

/** The measure of text, made once. */
export function textMeasure(): TextMeasure {
  if (measure === undefined) {
    const context = document.createElement('canvas').getContext('2d');
    measure = context === null ? APPROXIMATE_MEASURE : canvasMeasure(context);
  }
  return measure;
}
