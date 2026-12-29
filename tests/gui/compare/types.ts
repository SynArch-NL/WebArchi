// What the halves of the comparison with Archi's images give each other: Node reads the views and
// starts the browser (scripts/lib/reference-views.mjs, compare-views.ts), and the browser draws and
// compares them (page.ts).

import type { ModelReadModel, SceneImage, ViewInput, ViewReadModel } from '@webarchi/notation';

/** A view of a reference model as the app-api answers it, with what the web reads beside it. */
export interface ReferenceView {
  /** `<model>/<view ID>`, the name of Archi's image of it without its extension. */
  readonly key: string;
  readonly name: string;
  readonly view: ViewInput;
  readonly content: ViewReadModel;
  readonly model: ModelReadModel;
  /** The images that the view shows, by their path in the model, as data URLs. */
  readonly images: readonly (readonly [string, SceneImage])[];
}

/** How far a drawing is from Archi's image of the same view. */
export interface Difference {
  /** The pixels in which the two differ. */
  readonly differing: number;
  /** The pixels that are not white in either image: what the differing ones are a share of. */
  readonly drawn: number;
}

/** A view compared with Archi's image of it. */
export interface Comparison extends Difference {
  readonly archi: { readonly width: number; readonly height: number };
  readonly ours: { readonly width: number; readonly height: number };
}

/** A text of a view as the page draws it, with the font that it names. */
export interface DrawnText {
  readonly text: string;
  readonly font: string;
  /** `regular`, `bold`, `italic`, or `bold italic`. */
  readonly style: string;
}

/** What page.ts gives Node to call. Files go to and from the page as their bytes in base64. */
export interface PageFunctions {
  /**
   * Compares a view with Archi's image of it, a PNG file; answers our image too, and Archi's in
   * grey with the differing pixels in red.
   */
  compareView(
    view: ReferenceView,
    archiPng: string,
  ): Promise<Comparison & { readonly oursPng: string; readonly differencePng: string }>;
  /**
   * Draws a view in the page itself, so that the browser can say in which font it draws each text
   * (for an image it does not), and answers the texts, laid out, with the font that each names, in
   * the order of the document.
   */
  showView(view: ReferenceView): readonly DrawnText[];
}
