// How the web app measures the text of figures: on a canvas, as Archi measures it with SWT;
// without one, approximately. One measure serves the views and the previews of figures. It keeps
// what it measured (performance plan D5); when the document has loaded fonts, a new measure
// measures again with them. What it measured are the texts of a user's views, so it is forgotten
// when the user's session ends (#301, browserStorage.ts), and the next use makes a new one.

import { APPROXIMATE_MEASURE, canvasMeasure, type TextMeasure } from '@webarchi/notation';

import { forgetAtSessionEnd } from '../browserStorage.ts';

let measure: TextMeasure | undefined;
/** Whether a measure waits for the document's fonts: one listener, however often a measure is made. */
let awaitsFonts = false;

forgetAtSessionEnd(() => {
  measure = undefined;
});

/** The measure of text, made once and kept until fonts load or the session ends. */
export function textMeasure(): TextMeasure {
  if (measure === undefined) {
    const context = document.createElement('canvas').getContext('2d');
    measure = context === null ? APPROXIMATE_MEASURE : canvasMeasure(context);
    if ('fonts' in document && !awaitsFonts) {
      awaitsFonts = true;
      document.fonts.addEventListener(
        'loadingdone',
        () => {
          awaitsFonts = false;
          measure = undefined;
        },
        { once: true },
      );
    }
  }
  return measure;
}
