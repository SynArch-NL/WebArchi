// The viewport presenter: which part of the view the screen shows (ADR-0012, "The parts"). It sets
// the viewport, and during a pinch of a large view it shows one as a picture of the drawing, which
// it sets now and then (ADR-0012, "The pinch"). Internal to the package: not in `index.ts`.
//
// What it owns, and which of its functions writes it. Nothing outside this file does:
// - `viewport`, the viewport that is set: only the function that hears d3-zoom. The mouse reaches it
//   through d3-zoom itself, everything else, also the wheel, through `setViewport`;
// - `shown`, the viewport that a pinch shows as a picture, with its times (`shownSince`, `rest`):
//   `showViewport`, and `unshow`, which ends it;
// - `reported`, the viewport that the host heard of last: `report`;
// - `layer`, whether the picture has its layer, and how far the drawing reaches beyond the screen
//   then: `show` and `end` of the picture (`createPicture`);
// - on the page: the stage, the transform of the root group, and while the picture has its layer the
//   place and the size of the SVG element and the `overflow` of the host. Without the layer, the SVG
//   element is as large as the stage, by the `width` and `height` of 100% that `mountDiagram` makes
//   it with.
//
// Which way the calls go: the engine (`dom.ts`) calls the presenter. The presenter knows no scene,
// no selection, no gesture, and no tool. It calls back the three functions that it is given:
// `mouseMoves`, to ask whether a press of the mouse moves the view, and `redraw` and `onViewport`,
// to say that the viewport changed.

import { select } from 'd3-selection';
import { zoom, zoomIdentity, type D3ZoomEvent, type ZoomTransform } from 'd3-zoom';

import type { Bounds, Point } from '@webarchi/notation';

import {
  PINCH_MARGIN,
  PINCH_REFRESH_MS,
  PINCH_SETTLE_MS,
  PINCH_TRANSFORM_FROM,
  beyondRest,
  pinchViewport,
  type PinchStart,
} from './touch.ts';
import {
  IDENTITY,
  MAX_SCALE,
  MIN_SCALE,
  fitViewport,
  toModel,
  zoomedAround,
  type Viewport,
} from './viewport.ts';
import { wheelScroll, wheelZoom, zooms, type Wheel } from './wheel.ts';

/** What the presenter works on, and what it calls. */
export interface ViewportPresenterOptions {
  /** The element that the shell gives, whose size is that of the screen's part for the diagram. */
  readonly host: HTMLElement;
  /** The SVG element, which the presenter puts into the host, and its root group. */
  readonly svg: SVGSVGElement;
  readonly root: SVGGElement;
  /** Whether a press of the mouse moves the view, which d3-zoom then follows until its release. */
  readonly mouseMoves: (event: MouseEvent) => boolean;
  /**
   * Draws again what is drawn for the viewport: the grid, as the place of the viewport or the reach
   * of the drawing changed, and the handles too when the scale did.
   */
  readonly redraw: (scaled: boolean) => void;
  /** Hears of every new viewport on the screen, once, after it was drawn for. */
  readonly onViewport: (viewport: Viewport) => void;
}

/** Where a pinch began: its fingers and the viewport, and the diagram's place on the screen then. */
export interface PinchOrigin {
  readonly start: PinchStart;
  readonly place: DOMRect;
}

export interface ViewportPresenter {
  /** The viewport that is set, which everything is drawn for. */
  readonly viewport: Viewport;
  /** The viewport on the screen: the one that a pinch shows, else the one that is set. */
  readonly onScreen: Viewport;
  /** How far the SVG element reaches beyond the host on each side: nowhere but during a pinch. */
  readonly margin: Point;
  /** A point of the window in the model's coordinates. */
  readonly modelPoint: (client: Point) => Point;
  /** Sets the viewport, which also ends the picture that a pinch shows. */
  readonly setViewport: (next: Viewport) => void;
  /** Sets the viewport that a pinch shows, if it shows one. */
  readonly settleShown: () => void;
  /**
   * A scroll at a place in the window moves the view, or zooms around the place with Ctrl or Cmd
   * (`wheel.ts`).
   */
  readonly scroll: (wheel: Wheel, client: Point) => void;
  /** Zooms by a factor around a place in the window. */
  readonly zoomBy: (factor: number, client: Point) => void;
  /** Where a pinch of two fingers begins, from their places in the window. */
  readonly pinchFrom: (a: Point, b: Point) => PinchOrigin;
  /** The fingers of a pinch went to these places in the window, in a view of so many objects. */
  readonly pinchTo: (origin: PinchOrigin, a: Point, b: Point, objects: number) => void;
  /** The pinch is over: the viewport that it shows is set, and the page is as before it. */
  readonly endPinch: () => void;
  /** Takes the drawing out of the host, and ends the wait of a pinch and what d3-zoom hears on it. */
  readonly destroy: () => void;
}

/** No margin of the SVG element beyond the host. */
const NO_MARGIN: Point = { x: 0, y: 0 };

/** A point of the window from the top left of a rectangle on the screen. */
const offsetIn = (client: Point, rect: DOMRect): Point => ({
  x: client.x - rect.left,
  y: client.y - rect.top,
});

/**
 * The SVG element reaches `margin` beyond the host on each side, with a `viewBox` that keeps the
 * drawing where it was, so that a pinch that zooms out shows the drawing there (#276). A box
 * that is drawn whole and clipped, unlike an overflow left visible, gives the browser a fixed
 * area to keep, rather than one it paints again as the view moves.
 */
function drawBeyond(svg: SVGSVGElement, width: number, height: number): Point {
  if (width <= 0 || height <= 0) {
    return NO_MARGIN;
  }
  const margin = { x: Math.round(width * PINCH_MARGIN), y: Math.round(height * PINCH_MARGIN) };
  const outer = { width: width + 2 * margin.x, height: height + 2 * margin.y };
  svg.style.position = 'relative';
  svg.style.left = `${String(-margin.x)}px`;
  svg.style.top = `${String(-margin.y)}px`;
  svg.style.width = `${String(outer.width)}px`;
  svg.style.height = `${String(outer.height)}px`;
  svg.setAttribute(
    'viewBox',
    `${String(-margin.x)} ${String(-margin.y)} ${String(outer.width)} ${String(outer.height)}`,
  );
  return margin;
}

/** The SVG element within the host again, as without a pinch. */
function drawWithin(svg: SVGSVGElement): void {
  svg.style.position = '';
  svg.style.left = '';
  svg.style.top = '';
  svg.style.width = '';
  svg.style.height = '';
  svg.removeAttribute('viewBox');
}

/**
 * The stage, the element around the drawing, by which a pinch shows a viewport as a picture: the
 * drawing for the viewport that is set, moved and scaled as it was painted. It writes the page
 * only; which viewport it shows and for how long is the presenter's.
 */
function createPicture(host: HTMLElement, svg: SVGSVGElement, redraw: (scaled: boolean) => void) {
  // The diagram's own element in the host, which holds the SVG element. A pinch shows its view by
  // a transform of it, which the browser applies to the drawing as painted; the same transform of
  // the SVG element would lay the whole drawing out again, its labels with it, in every frame
  // (#267).
  const stage = host.ownerDocument.createElement('div');
  stage.style.width = '100%';
  stage.style.height = '100%';
  stage.append(svg);
  host.append(stage);

  /**
   * The layer of `stage` while a pinch lasts, from its first shown view to its end, with the
   * host's own overflow to give back: a rest or a catch-up within the pinch sets the view and keeps
   * the layer (#274). Meanwhile the SVG element reaches `margin` beyond the host on each side, half
   * the host, so that a pinch that zooms out shows the drawing there instead of an empty margin;
   * its `viewBox` keeps the drawing where it was (#276).
   */
  let layer:
    | {
        readonly overflow: string;
        /** The margin that `drawBeyond` made, none when the host had no size. */
        readonly margin: Point;
      }
    | undefined;
  /**
   * Whether the drawing with its margin covers the whole area under the view that a pinch would
   * show by the transform: its scale and its move together, as the fingers both spread and move
   * (#276). The margin is the layer's, or the one it would make.
   */
  const covers = (next: Viewport, viewport: Viewport, area: DOMRect) => {
    const width = Math.round(area.width);
    const height = Math.round(area.height);
    const margin = layer?.margin ?? {
      x: Math.round(width * PINCH_MARGIN),
      y: Math.round(height * PINCH_MARGIN),
    };
    const scale = next.k / viewport.k;
    const x = next.x - scale * viewport.x;
    const y = next.y - scale * viewport.y;
    return (
      x - scale * margin.x <= 0 &&
      y - scale * margin.y <= 0 &&
      x + scale * (width + margin.x) >= width &&
      y + scale * (height + margin.y) >= height
    );
  };
  /** Shows `next` by a transform of the drawing, which is that of `viewport`. */
  const show = (next: Viewport, viewport: Viewport, area: DOMRect) => {
    const scale = next.k / viewport.k;
    if (layer === undefined) {
      // The area's size from the pinch's start: a read of the host here would lay it out.
      const width = Math.round(area.width);
      const height = Math.round(area.height);
      const overflow = host.style.overflow;
      // A larger drawing stays within the diagram's place, over nothing beside it.
      host.style.overflow = 'hidden';
      const margin = drawBeyond(svg, width, height);
      layer = { overflow, margin };
      redraw(false);
      stage.style.willChange = 'transform';
      stage.style.transformOrigin = '0 0';
    }
    stage.style.transform = `translate(${String(next.x - scale * viewport.x)}px, ${String(next.y - scale * viewport.y)}px) scale(${String(scale)})`;
  };
  /** The drawing where its own viewport has it. The layer stays, for the pinch to go on. */
  const clear = () => {
    stage.style.transform = '';
  };
  /** Ends the layer: the stage, the SVG element, and the host as they were. */
  const end = () => {
    if (layer !== undefined) {
      stage.style.willChange = '';
      stage.style.transformOrigin = '';
      host.style.overflow = layer.overflow;
      layer = undefined;
      drawWithin(svg);
      redraw(false);
    }
  };
  /** Takes the drawing out of the host. */
  const remove = () => {
    svg.remove();
    stage.remove();
  };
  return {
    /** The margin of the SVG element beyond the host: the layer's, or none. */
    get margin() {
      return layer?.margin ?? NO_MARGIN;
    },
    covers,
    show,
    clear,
    end,
    remove,
  };
}

/**
 * d3-zoom on the SVG element. It listens to the mouse, which moves the view where `mouseMoves` says
 * so. `zoomed` hears of each new viewport, also of one that `setViewport` sets.
 */
function listenToZoom(
  host: HTMLElement,
  svg: SVGSVGElement,
  mouseMoves: (event: MouseEvent) => boolean,
  zoomed: (transform: ZoomTransform) => void,
) {
  const zoomBehaviour = zoom<SVGSVGElement, unknown>()
    .scaleExtent([MIN_SCALE, MAX_SCALE])
    // The area is the host's, which the SVG fills.
    .extent(() => [
      [0, 0],
      [host.clientWidth, host.clientHeight],
    ])
    .filter((event: Event) => event instanceof MouseEvent && mouseMoves(event))
    .on('zoom', (event: D3ZoomEvent<SVGSVGElement, unknown>) => {
      zoomed(event.transform);
    });
  const selection = select(svg);
  selection.call(zoomBehaviour);
  // d3's zoom also zooms in on a double click that its filter lets through, as a viewer's on the
  // background and anyone's with the space bar held: a default of the library that no gesture of
  // the diagram asks for. A double click is the diagram's own (`onDoubleClick` in `dom.ts`), and
  // never zooms (#300).
  selection.on('dblclick.zoom', null);
  // It would zoom at every wheel. A scroll moves the view, and zooms with Ctrl or Cmd only, which the
  // presenter does itself (`scroll`, #686).
  selection.on('wheel.zoom', null);
  const setViewport = (next: Viewport) => {
    zoomBehaviour.transform(selection, zoomIdentity.translate(next.x, next.y).scale(next.k));
  };
  const stopZoom = () => {
    selection.on('.zoom', null);
  };
  return { setViewport, stopZoom };
}

/** Puts the drawing into its host, and shows the part of the view that its viewport says. */
export function createViewportPresenter(options: ViewportPresenterOptions): ViewportPresenter {
  const { host, svg, root, mouseMoves, redraw, onViewport } = options;
  const picture = createPicture(host, svg, redraw);

  let viewport: Viewport = IDENTITY;
  /**
   * The view that a pinch shows by a transform of the diagram's own element (`stage`) until it sets
   * it (#267). A change of the drawing's scale lays the whole drawing out again, its labels with
   * it, in every frame; a transform of the element moves and scales the drawing as it was painted.
   */
  let shown: Viewport | undefined;
  /**
   * The view at which the wait for the fingers' rest began, and the wait, after which the view that
   * a pinch shows is set. A change of the view beyond `PINCH_REST`, at the point between the
   * fingers, starts the wait again; a finger's jitter, or a move of another pointer, does not.
   */
  let rest: { readonly from: Viewport; readonly timer: ReturnType<typeof setTimeout> } | undefined;
  /**
   * When the drawing began to show a pinch's view by the transform, since the view was last set:
   * from then on, `PINCH_REFRESH_MS` later, the pinch catches up (#274).
   */
  let shownSince = 0;
  /** The view that the host heard of last, so that it hears each view once. */
  let reported: Viewport | undefined;
  const report = (next: Viewport) => {
    if (reported?.x === next.x && reported.y === next.y && reported.k === next.k) {
      return;
    }
    reported = next;
    onViewport(next);
  };
  /** Ends the transform of a shown view: the drawing shows the view that is set. */
  const unshow = () => {
    shown = undefined;
    if (rest !== undefined) {
      clearTimeout(rest.timer);
      rest = undefined;
    }
    picture.clear();
  };
  /** Ends a pinch's layer: the diagram's element and its host as they were. */
  const unlayer = () => {
    unshow();
    picture.end();
  };
  /**
   * A point of the window in the coordinates of the area, which the view that is set transforms.
   * While a pinch shows its view, `stage` scales the SVG element on the screen, whose own units
   * stay those of the view that is set (#267).
   */
  const localOf = (client: Point): Point => {
    const { x, y } = offsetIn(client, svg.getBoundingClientRect());
    const scale = shown === undefined ? 1 : shown.k / viewport.k;
    // During a pinch the SVG element reaches the layer's margin beyond the host (#276).
    const { margin } = picture;
    return { x: x / scale - margin.x, y: y / scale - margin.y };
  };
  const modelPoint = (client: Point): Point => toModel(viewport, localOf(client));

  const { setViewport, stopZoom } = listenToZoom(host, svg, mouseMoves, (transform) => {
    // A view that is set ends the transform by which a pinch showed one; the layer stays while
    // the pinch lasts (#267).
    if (shown !== undefined) {
      unshow();
    }
    const scaled = transform.k !== viewport.k;
    viewport = { x: transform.x, y: transform.y, k: transform.k };
    root.setAttribute('transform', transform.toString());
    redraw(scaled);
    report(viewport);
  });
  /** Sets the view that a pinch shows, once: the drawing is laid out again for it (#267). */
  const settleShown = () => {
    if (shown !== undefined) {
      setViewport(shown);
    }
  };
  // Each starts from the view on the screen, which a pinch may show without having set it (#267).
  const zoomBy = (factor: number, client: Point) => {
    settleShown();
    setViewport(zoomedAround(viewport, localOf(client), viewport.k * factor));
  };
  const scroll = (wheel: Wheel, client: Point) => {
    if (zooms(wheel)) {
      zoomBy(wheelZoom(wheel, host.clientHeight), client);
      return;
    }
    settleShown();
    const { x, y } = wheelScroll(wheel, { width: host.clientWidth, height: host.clientHeight });
    setViewport({ x: viewport.x - x, y: viewport.y - y, k: viewport.k });
  };
  /**
   * Shows a pinch's view by a transform of the diagram's element from the view that is set, so
   * that the browser moves and scales the drawing as it was painted, without laying it out again
   * (#267). The element is a layer of its own meanwhile, which the browser moves without painting
   * it again. The host follows the view (`onScreen`, `onViewport`); the view is set once the
   * fingers rest, when the pinch catches up while they move (`pinchTo`, #274), or when it ends.
   */
  const showViewport = (next: Viewport, between: Point, area: DOMRect) => {
    if (shown === undefined) {
      shownSince = performance.now();
    }
    shown = next;
    picture.show(next, viewport, area);
    if (rest === undefined || beyondRest(rest.from, next, between)) {
      if (rest !== undefined) {
        clearTimeout(rest.timer);
      }
      rest = {
        from: next,
        timer: setTimeout(() => {
          rest = undefined;
          settleShown();
        }, PINCH_SETTLE_MS),
      };
    }
    report(next);
  };
  const pinchFrom = (a: Point, b: Point): PinchOrigin => {
    // The diagram's place for the whole pinch: its element is transformed while it lasts.
    const rect = svg.getBoundingClientRect();
    return {
      start: { viewport, a: offsetIn(a, rect), b: offsetIn(b, rect) },
      place: rect,
    };
  };
  /**
   * The moves of a pinch's frame together (#267): the view changes once, from both fingers. A
   * large view shows it by a transform until the fingers rest or lift, or until `PINCH_REFRESH_MS`
   * have passed since it was last set (#274); a smaller one is set at once (#271). The diagram's
   * place is the one of the pinch's start: a read of it in the frame would lay out the drawing, and
   * the transform moves it.
   */
  const pinchTo = ({ start, place }: PinchOrigin, a: Point, b: Point, objects: number) => {
    const localA = offsetIn(a, place);
    const localB = offsetIn(b, place);
    const next = pinchViewport(start, localA, localB);
    const between = { x: (localA.x + localB.x) / 2, y: (localA.y + localB.y) / 2 };
    if (objects < PINCH_TRANSFORM_FROM) {
      // A smaller view is set in every frame, as sharp as the drawing, within a frame (#271).
      setViewport(next);
    } else if (shown === undefined && !beyondRest(viewport, next, between)) {
      // Fingers at rest after the view was set, whose jitter moves nothing: nothing to show, and
      // no wait to start again (#274).
    } else if (
      (shown !== undefined && performance.now() - shownSince >= PINCH_REFRESH_MS) ||
      !picture.covers(next, viewport, place)
    ) {
      // A pinch that goes on catches up, and so does one whose view the drawing with its margin
      // no longer covers, as it zooms out or moves (#276): its view is set in this frame, and
      // shown by the transform again from the next (#274).
      setViewport(next);
    } else {
      showViewport(next, between, place);
    }
  };

  return {
    get viewport() {
      return viewport;
    },
    get onScreen() {
      return shown ?? viewport;
    },
    get margin() {
      return picture.margin;
    },
    modelPoint,
    setViewport,
    settleShown,
    scroll,
    zoomBy,
    pinchFrom,
    pinchTo,
    endPinch() {
      settleShown();
      unlayer();
    },
    destroy() {
      unlayer();
      stopZoom();
      picture.remove();
    },
  };
}

/** The calls of the host that move the view, as `Diagram` in `dom.ts` describes them. */
export interface ViewportCalls {
  /** Shows a part of the model whole. */
  readonly fit: (extent: Bounds) => void;
  readonly zoomTo: (scale: number) => void;
  readonly panTo: (centre: Point) => void;
  /** Moves the view to bounds in the model that are not wholly in it; without bounds, nowhere. */
  readonly reveal: (bounds: Bounds | undefined) => void;
}

/**
 * The calls of the host that move the view: each works out a viewport and sets it through the
 * presenter. All but `fit` start from the viewport on the screen, so they first set the one that a
 * pinch shows. They keep nothing.
 */
export function viewportCalls(host: HTMLElement, presenter: ViewportPresenter): ViewportCalls {
  const { setViewport, settleShown } = presenter;
  /** The point of the model in the centre of the area. */
  const centreOfView = (): Point =>
    toModel(presenter.viewport, { x: host.clientWidth / 2, y: host.clientHeight / 2 });
  const panTo = (centre: Point, k = presenter.viewport.k) => {
    setViewport({
      x: host.clientWidth / 2 - centre.x * k,
      y: host.clientHeight / 2 - centre.y * k,
      k,
    });
  };
  return {
    reveal(bounds) {
      // From the view on the screen, which a pinch may show without having set it (#267).
      settleShown();
      if (bounds === undefined) {
        return;
      }
      const { viewport } = presenter;
      const topLeft = toModel(viewport, { x: 0, y: 0 });
      const bottomRight = toModel(viewport, { x: host.clientWidth, y: host.clientHeight });
      const inView =
        bounds.x >= topLeft.x &&
        bounds.y >= topLeft.y &&
        bounds.x + bounds.width <= bottomRight.x &&
        bounds.y + bounds.height <= bottomRight.y;
      if (!inView) {
        panTo({ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 });
      }
    },
    zoomTo(scale) {
      settleShown();
      panTo(centreOfView(), Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale)));
    },
    panTo(centre) {
      settleShown();
      panTo(centre);
    },
    fit(extent) {
      setViewport(fitViewport(extent, host.clientWidth, host.clientHeight));
    },
  };
}
