// @vitest-environment happy-dom

// The engine during a drag (performance plan, phase E; #74): the pointer moves taken together and
// handled once per frame, the last one before a release (E1); no new scene for the same snapped
// place, with the container under the pointer worked out for every move (E2); and the handles of
// the selection kept while their object moves (E5). A pinch shows its view once per frame by a
// transform of the drawing, and sets it when the fingers rest or lift (#267), and every
// `PINCH_REFRESH_MS` while they move (#274), in a view of `PINCH_TRANSFORM_FROM` objects or more;
// a smaller view is set in every frame (#271). What a pointer drags follows a scroll of the view under
// it, in the next frame (#686), and so does what the rules of connections say there once they change
// (#575).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  APPROXIMATE_MEASURE,
  buildScene,
  moveObject,
  type Scene,
  type ViewNode,
} from '@webarchi/notation';

import {
  DEFAULT_GRID,
  LONG_PRESS_MS,
  MOVES_MEASURE,
  PINCH_REFRESH_MS,
  PINCH_SETTLE_MS,
  PINCH_TRANSFORM_FROM,
  UPDATE_MEASURE,
  mountDiagram,
  type ConnectionDrawn,
  type ConnectRules,
  type Diagram,
  type DiagramOptions,
  type DiagramPress,
  type TouchOptions,
  type Viewport,
} from '../src/index.ts';

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

const element = (
  id: string,
  bounds: ReturnType<typeof at>,
  extra: Partial<ViewNode> = {},
): ViewNode => ({
  eClass: 'DiagramModelArchimateObject',
  id,
  archimateElement: id,
  bounds,
  ...extra,
});

// In happy-dom the diagram lies at (0, 0) and is not zoomed, so client and model points agree.
const children: ViewNode[] = [
  element('a', at(0, 0, 300, 200), {
    children: [element('r', at(20, 40, 120, 55))],
  }),
  element('r2', at(500, 40, 120, 55), {
    sourceConnections: [
      {
        eClass: 'DiagramModelArchimateConnection',
        id: 'c1',
        source: 'r2',
        target: 's',
        archimateRelationship: 'serves',
      },
    ],
  }),
  element('s', at(500, 300, 120, 55)),
];
const concepts = new Map([
  ['a', { type: 'BusinessActor', name: 'Customer' }],
  ['r', { type: 'BusinessRole', name: 'Insurant' }],
  ['r2', { type: 'BusinessRole', name: 'Client' }],
  ['s', { type: 'BusinessService', name: 'Claims' }],
  ['serves', { type: 'ServingRelationship', name: '' }],
]);
const scene = buildScene({ id: 'v', children }, concepts, APPROXIMATE_MEASURE);

/**
 * The same view with small objects added between the others, up to `PINCH_TRANSFORM_FROM`, from
 * which a pinch shows its view by a transform (#271). They lie within the drawing of the four, so
 * that its bounds stay the same.
 */
const crowded = (() => {
  const fillers = Array.from({ length: PINCH_TRANSFORM_FROM - 4 }, (_, index) =>
    element(
      `f${String(index)}`,
      at(320 + (index % 15) * 10, 100 + Math.floor(index / 15) * 20, 5, 5),
    ),
  );
  return buildScene(
    { id: 'v', children: [...children, ...fillers] },
    new Map([
      ...concepts,
      ...fillers.map((filler) => [filler.id, { type: 'BusinessActor', name: '' }] as const),
    ]),
    APPROXIMATE_MEASURE,
  );
})();

/** The frames asked for and not run yet; `frame()` runs them as the browser would. */
let frames: FrameRequestCallback[] = [];
let mounted: Diagram | undefined;
beforeEach(() => {
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    frames.push(run);
    return frames.length;
  });
  vi.stubGlobal('cancelAnimationFrame', (asked: number) => {
    frames[asked - 1] = () => undefined;
  });
});
afterEach(() => {
  mounted?.destroy();
  mounted = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const frame = () => {
  const due = frames;
  frames = [];
  for (const run of due) {
    run(performance.now());
  }
};

function mount(
  grid = {},
  extra: {
    readonly connectRules?: ConnectRules;
    readonly longPresses?: DiagramPress[];
    readonly connected?: (ConnectionDrawn | undefined)[];
    readonly touch?: TouchOptions;
    readonly viewports?: Viewport[];
    readonly scene?: Scene;
    readonly reconnect?: Pick<DiagramOptions, 'canReconnect' | 'onReconnect'>;
  } = {},
) {
  const host = document.createElement('div');
  document.body.append(host);
  const changes: Scene[] = [];
  const { longPresses, connected, viewports } = extra;
  mounted = mountDiagram(host, extra.scene ?? scene, {
    onChange: (changed) => changes.push(changed),
    grid: { ...DEFAULT_GRID, snap: false, visible: false, guides: false, ...grid },
    ...(extra.connectRules === undefined ? {} : { connectRules: extra.connectRules }),
    ...extra.reconnect,
    ...(connected === undefined
      ? {}
      : { onConnect: (drawn: ConnectionDrawn | undefined) => connected.push(drawn) }),
    ...(longPresses === undefined && extra.touch === undefined
      ? {}
      : {
          touch: {
            ...extra.touch,
            ...(longPresses === undefined
              ? {}
              : { onLongPress: (press: DiagramPress) => longPresses.push(press) }),
          },
        }),
    ...(viewports === undefined
      ? {}
      : { onViewport: (viewport: Viewport) => viewports.push(viewport) }),
  });
  const [, , feedback, selection] = [...(mounted.svg.firstElementChild?.children ?? [])];
  return { diagram: mounted, changes, feedback, selection };
}

function fire(
  diagram: Diagram,
  type: string,
  x: number,
  y: number,
  pointerType = 'mouse',
  pointerId = 1,
) {
  diagram.svg.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId,
      isPrimary: pointerId === 1,
      pointerType,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      clientX: x,
      clientY: y,
    }),
  );
}

/** A scroll at a place, with Cmd one that zooms; an event of the mouse, as in a browser. */
const scroll = (
  diagram: Diagram,
  deltaX: number,
  deltaY: number,
  [clientX, clientY] = [0, 0],
  metaKey = false,
) =>
  diagram.svg.dispatchEvent(
    Object.assign(
      new MouseEvent('wheel', { bubbles: true, cancelable: true, clientX, clientY, metaKey }),
      { deltaX, deltaY, deltaMode: 0 },
    ),
  );

const boundsOf = (diagram: Diagram, id: string) =>
  diagram.scene().objects.find((object) => object.id === id)?.bounds;

describe('the moves of a pinch (#267)', () => {
  /**
   * Two fingers pressed at (700, 500) and (800, 500), with what the view does from then on: in the
   * view with `PINCH_TRANSFORM_FROM` objects, where a pinch shows its view by the transform, or in
   * the one with four (#271).
   */
  const pinchStarted = (hostOverflow = '', view: Scene = crowded) => {
    // The test's clock: a pinch catches up after PINCH_REFRESH_MS of it (#274), and only then.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const viewports: Viewport[] = [];
    const { diagram } = mount(
      {},
      {
        touch: { pinch: true },
        viewports,
        scene: view,
      },
    );
    const stage = diagram.svg.parentElement;
    const host = stage?.parentElement;
    if (!stage || !host) {
      throw new Error('no element around the SVG element');
    }
    host.style.overflow = hostOverflow;
    // happy-dom lays nothing out: the host of 400 by 300 that a browser would give (#276).
    Object.defineProperty(host, 'clientWidth', { configurable: true, get: () => 400 });
    Object.defineProperty(host, 'clientHeight', { configurable: true, get: () => 300 });
    // The diagram's place at the pinch's start, as a browser gives it: the host's area.
    const area = vi
      .spyOn(diagram.svg, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 0, 400, 300));
    fire(diagram, 'pointerdown', 700, 500, 'touch', 1);
    fire(diagram, 'pointerdown', 800, 500, 'touch', 2);
    area.mockRestore();
    frame();
    viewports.length = 0;
    const root = diagram.svg.firstElementChild;
    return { diagram, viewports, root, stage, host, before: root?.getAttribute('transform') };
  };
  /** Moves of both fingers to a distance apart around (750, 500), and their frame. */
  const spread = (diagram: Diagram, half: number) => {
    fire(diagram, 'pointermove', 750 - half, 500, 'touch', 1);
    fire(diagram, 'pointermove', 750 + half, 500, 'touch', 2);
    frame();
  };
  /** Twice as far apart, centred at (750, 500), where the model point (750, 500) stays. */
  const twice = { x: 750 - 750 * 2, y: 500 - 500 * 2, k: 2 };

  it('set the view in every frame in a view below PINCH_TRANSFORM_FROM objects (#271)', () => {
    const { diagram, viewports, root, stage, host } = pinchStarted('', scene);
    expect(diagram.scene().objects.length).toBeLessThan(PINCH_TRANSFORM_FROM);
    const place = vi.spyOn(diagram.svg, 'getBoundingClientRect');
    spread(diagram, 100);
    // Set at once, once per frame for both fingers, as sharp as the drawing: no transform, no
    // layer, and no read of the diagram's place.
    expect(viewports).toEqual([twice]);
    expect(root?.getAttribute('transform')).toBe('translate(-750,-500) scale(2)');
    expect(stage.style.transform).toBe('');
    expect(stage.style.willChange).toBe('');
    expect(host.style.overflow).toBe('');
    expect(place).not.toHaveBeenCalled();
    spread(diagram, 50);
    expect(viewports).toEqual([twice, { x: 0, y: 0, k: 1 }]);
    fire(diagram, 'pointerup', 700, 500, 'touch', 1);
    expect(viewports).toEqual([twice, { x: 0, y: 0, k: 1 }]);
    fire(diagram, 'pointerup', 800, 500, 'touch', 2);
  });

  it('show the view once per frame, from both fingers, by a transform of the drawing', () => {
    expect(crowded.objects).toHaveLength(PINCH_TRANSFORM_FROM);
    const { diagram, viewports, root, stage, host, before } = pinchStarted();
    const place = vi.spyOn(diagram.svg, 'getBoundingClientRect');
    fire(diagram, 'pointermove', 650, 500, 'touch', 1);
    fire(diagram, 'pointermove', 850, 500, 'touch', 2);
    // One frame is asked for, and the view waits for it.
    expect(frames).toHaveLength(1);
    expect(viewports).toHaveLength(0);
    frame();
    // One view for both fingers, which the host follows.
    expect(viewports).toEqual([twice]);
    expect(diagram.viewport()).toEqual(twice);
    // The drawing keeps its own view and is laid out as it was: the diagram's own element, which
    // holds the SVG element, is transformed from the view that is set to the one that the pinch
    // shows, as a layer of its own, the host holds it within, and the diagram's place is not read.
    expect(root?.getAttribute('transform')).toBe(before);
    expect(stage.style.transform).toBe('translate(-750px, -500px) scale(2)');
    expect(stage.style.transformOrigin).toBe('0 0');
    expect(stage.style.willChange).toBe('transform');
    expect(host.style.overflow).toBe('hidden');
    // The SVG element reaches half the host beyond it on each side, its viewBox keeping the
    // drawing in place, for a pinch that zooms out (#276).
    expect(diagram.svg.getAttribute('viewBox')).toBe('-200 -150 800 600');
    expect(diagram.svg.style.left).toBe('-200px');
    expect(diagram.svg.style.top).toBe('-150px');
    expect(diagram.svg.style.width).toBe('800px');
    expect(diagram.svg.style.height).toBe('600px');
    expect(place).not.toHaveBeenCalled();
    // The next frame takes the next moves, again once.
    spread(diagram, 50);
    spread(diagram, 100);
    expect(viewports).toEqual([twice, { x: 0, y: 0, k: 1 }, twice]);
    // The pinch ends when a finger lifts: its view is set, once for the host, and the element and
    // the host are as they were.
    fire(diagram, 'pointerup', 650, 500, 'touch', 1);
    expect(diagram.viewport()).toEqual(twice);
    expect(root?.getAttribute('transform')).toBe('translate(-750,-500) scale(2)');
    expect(viewports).toEqual([twice, { x: 0, y: 0, k: 1 }, twice]);
    expect(stage.style.transform).toBe('');
    expect(stage.style.transformOrigin).toBe('');
    expect(stage.style.willChange).toBe('');
    expect(host.style.overflow).toBe('');
    expect(diagram.svg.getAttribute('viewBox')).toBeNull();
    fire(diagram, 'pointerup', 850, 500, 'touch', 2);
  });

  it('find the model point under a finger from the view that the pinch shows', () => {
    const { diagram } = pinchStarted();
    spread(diagram, 100);
    // As the browser gives it: the SVG element, half the host beyond it on each side (#276), where
    // the transform takes it, twice its size.
    vi.spyOn(diagram.svg, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(-750 - 2 * 200, -500 - 2 * 150, 2 * 800, 2 * 600),
    );
    expect(diagram.pointAt({ x: 750, y: 500 })).toEqual({ x: 750, y: 500 });
    expect(diagram.pointAt({ x: 850, y: 600 })).toEqual({ x: 800, y: 550 });
    fire(diagram, 'pointercancel', 650, 500, 'touch', 1);
    fire(diagram, 'pointercancel', 850, 500, 'touch', 2);
  });

  it('set the view once the fingers rest, keep the layer, and go on from it', () => {
    const { diagram, root, stage, before } = pinchStarted();
    spread(diagram, 100);
    // A finger's jitter, and a frame of it, is no change: the wait goes on.
    vi.advanceTimersByTime(PINCH_SETTLE_MS - 50);
    fire(diagram, 'pointermove', 650.3, 500, 'touch', 1);
    frame();
    vi.advanceTimersByTime(49);
    expect(root?.getAttribute('transform')).toBe(before);
    vi.advanceTimersByTime(1);
    expect(root?.getAttribute('transform')).not.toBe(before);
    expect(stage.style.transform).toBe('');
    // The layer stays while the pinch lasts, and the drawing beyond the box with it.
    expect(stage.style.willChange).toBe('transform');
    expect(diagram.svg.getAttribute('viewBox')).toBe('-200 -150 800 600');
    // The pinch goes on from the view that is set: three times the fingers' first distance.
    spread(diagram, 150);
    expect(diagram.viewport().k).toBeCloseTo(3);
    expect(stage.style.transform).toMatch(/scale\(1\.5\d*\)$/);
    // A real change starts the wait again.
    vi.advanceTimersByTime(PINCH_SETTLE_MS - 1);
    spread(diagram, 120);
    vi.advanceTimersByTime(PINCH_SETTLE_MS - 1);
    expect(stage.style.transform).not.toBe('');
    vi.advanceTimersByTime(1);
    expect(stage.style.transform).toBe('');
    fire(diagram, 'pointercancel', 630, 500, 'touch', 1);
    expect(stage.style.willChange).toBe('');
    fire(diagram, 'pointercancel', 870, 500, 'touch', 2);
  });

  it('catch up while the fingers move, once PINCH_REFRESH_MS have passed (#274)', () => {
    const { diagram, root, stage, before } = pinchStarted();
    // Moves that change the view every 50 ms: no rest, so only the catch-up sets the view.
    const set: (string | null | undefined)[] = [];
    let half = 100;
    for (let elapsed = 0; elapsed < PINCH_REFRESH_MS; elapsed += 50) {
      spread(diagram, half);
      // Two pixels a step: past the rest's limit, within the margin around fingers right of the
      // host (#276).
      half += 2;
      set.push(root?.getAttribute('transform'));
      vi.advanceTimersByTime(50);
    }
    // Shown by the transform until then: the drawing kept its view.
    expect(new Set(set)).toEqual(new Set([before]));
    expect(stage.style.transform).not.toBe('');
    // The frame after PINCH_REFRESH_MS sets the view, and the layer stays.
    spread(diagram, half);
    const caughtUp = root?.getAttribute('transform');
    expect(caughtUp).not.toBe(before);
    expect(stage.style.transform).toBe('');
    expect(stage.style.willChange).toBe('transform');
    // The next frame shows the view by the transform again, from the view that is set.
    vi.advanceTimersByTime(16);
    spread(diagram, half + 2);
    expect(root?.getAttribute('transform')).toBe(caughtUp);
    expect(stage.style.transform).not.toBe('');
    fire(diagram, 'pointercancel', 750 - half - 2, 500, 'touch', 1);
    fire(diagram, 'pointercancel', 750 + half + 2, 500, 'touch', 2);
  });

  it('count the catch-up from the first frame shown, not from the view set before a hold', () => {
    const { diagram, root, stage } = pinchStarted();
    spread(diagram, 100);
    // The fingers rest: the view is set.
    vi.advanceTimersByTime(PINCH_SETTLE_MS);
    const rested = root?.getAttribute('transform');
    expect(stage.style.transform).toBe('');
    // Held still for longer than PINCH_REFRESH_MS, the fingers move on: the first frame shows the
    // view by the transform, and does not lay the drawing out at once.
    vi.advanceTimersByTime(PINCH_REFRESH_MS * 2);
    spread(diagram, 130);
    expect(root?.getAttribute('transform')).toBe(rested);
    expect(stage.style.transform).not.toBe('');
    fire(diagram, 'pointercancel', 620, 500, 'touch', 1);
    fire(diagram, 'pointercancel', 880, 500, 'touch', 2);
  });

  it('show nothing and set nothing again for the jitter of fingers at rest (#274)', () => {
    const { diagram, viewports, root, stage } = pinchStarted();
    spread(diagram, 100);
    vi.advanceTimersByTime(PINCH_SETTLE_MS);
    const rested = root?.getAttribute('transform');
    const heard = viewports.length;
    // Half a second of a finger's jitter of a third of a pixel, a frame every 50 ms.
    for (let jitter = 0; jitter < 10; jitter++) {
      fire(diagram, 'pointermove', 650 + (jitter % 2) * 0.3, 500, 'touch', 1);
      frame();
      vi.advanceTimersByTime(50);
    }
    expect(root?.getAttribute('transform')).toBe(rested);
    expect(stage.style.transform).toBe('');
    expect(viewports).toHaveLength(heard);
    expect(vi.getTimerCount()).toBe(0);
    fire(diagram, 'pointercancel', 650, 500, 'touch', 1);
    fire(diagram, 'pointercancel', 850, 500, 'touch', 2);
  });

  it('set the view at once when the drawing with its margin no longer covers it (#276)', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { diagram } = mount({}, { touch: { pinch: true }, scene: crowded });
    const stage = diagram.svg.parentElement;
    const root = diagram.svg.firstElementChild;
    // Fingers around the middle of a host of 400 by 300, at (150, 150) and (250, 150).
    const area = vi
      .spyOn(diagram.svg, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 0, 400, 300));
    fire(diagram, 'pointerdown', 150, 150, 'touch', 1);
    fire(diagram, 'pointerdown', 250, 150, 'touch', 2);
    area.mockRestore();
    const before = root?.getAttribute('transform');
    const fingers = (centre: number, half: number) => {
      fire(diagram, 'pointermove', centre - half, 150, 'touch', 1);
      fire(diagram, 'pointermove', centre + half, 150, 'touch', 2);
      frame();
    };
    // To half the fingers' distance, around the middle: the margin of half the host covers it.
    fingers(200, 25);
    expect(root?.getAttribute('transform')).toBe(before);
    expect(stage?.style.transform).toMatch(/scale\(0\.5\)$/);
    // To two fifths: no longer covered, so the view is set in this frame.
    fingers(200, 20);
    expect(root?.getAttribute('transform')).toBe('translate(120,90) scale(0.4)');
    expect(stage?.style.transform).toBe('');
    fire(diagram, 'pointercancel', 180, 150, 'touch', 1);
    fire(diagram, 'pointercancel', 220, 150, 'touch', 2);
    diagram.destroy();
    mounted = undefined;

    // A zoom out to six tenths that also moves 80 px to the right: its scale alone is covered,
    // but the drawing's left edge would come into the host, so the view is set.
    const second = mount({}, { touch: { pinch: true }, scene: crowded });
    const secondRoot = second.diagram.svg.firstElementChild;
    const secondArea = vi
      .spyOn(second.diagram.svg, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 0, 400, 300));
    fire(second.diagram, 'pointerdown', 150, 150, 'touch', 1);
    fire(second.diagram, 'pointerdown', 250, 150, 'touch', 2);
    secondArea.mockRestore();
    fire(second.diagram, 'pointermove', 250, 150, 'touch', 1);
    fire(second.diagram, 'pointermove', 310, 150, 'touch', 2);
    frame();
    expect(secondRoot?.getAttribute('transform')).toBe('translate(160,60) scale(0.6)');
    expect(second.diagram.svg.parentElement?.style.transform).toBe('');
    fire(second.diagram, 'pointercancel', 250, 150, 'touch', 1);
    fire(second.diagram, 'pointercancel', 310, 150, 'touch', 2);
  });

  it('keep the grid on the drawing while the SVG element reaches beyond the host (#276)', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const viewports: Viewport[] = [];
    const { diagram } = mount(
      { visible: true },
      { touch: { pinch: true }, viewports, scene: crowded },
    );
    const area = vi
      .spyOn(diagram.svg, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 0, 400, 300));
    fire(diagram, 'pointerdown', 700, 500, 'touch', 1);
    fire(diagram, 'pointerdown', 800, 500, 'touch', 2);
    area.mockRestore();
    expect(diagram.svg.style.backgroundPosition).toBe('0px 0px');
    spread(diagram, 100);
    // The SVG element begins 200 and 150 before the host: its background moves with it.
    expect(diagram.svg.style.backgroundPosition).toBe('200px 150px');
    fire(diagram, 'pointerup', 650, 500, 'touch', 1);
    expect(diagram.svg.style.backgroundPosition).toBe('-750px -500px');
    fire(diagram, 'pointerup', 850, 500, 'touch', 2);
  });

  it('set the shown view before the host zooms from it, or a scroll moves it', () => {
    const { diagram, root, stage, host } = pinchStarted();
    spread(diagram, 100);
    // The host of 400 by 300: its centre is the model point (475, 325) of the view that the pinch
    // shows, about which the view takes the new scale.
    diagram.zoomTo(1.5);
    expect(diagram.viewport()).toEqual({ x: 200 - 475 * 1.5, y: 150 - 325 * 1.5, k: 1.5 });
    expect(stage.style.transform).toBe('');
    spread(diagram, 100);
    expect(stage.style.transform).not.toBe('');
    scroll(diagram, 30, 40);
    expect(root?.getAttribute('transform')).toBe('translate(-780,-540) scale(2)');
    expect(stage.style.transform).toBe('');
    // The fingers are the pinch's: nothing takes the view back to them before they move, neither the
    // view that is set nor the picture of one.
    frame();
    expect(root?.getAttribute('transform')).toBe('translate(-780,-540) scale(2)');
    expect(stage.style.transform).toBe('');
    // With Cmd it zooms from the view that the pinch shows, whose scale is 3 by now, and not from the
    // one that was set before.
    spread(diagram, 150);
    expect(stage.style.transform).not.toBe('');
    expect(diagram.viewport().k).toBe(3);
    scroll(diagram, 0, 500, [0, 0], true);
    expect(diagram.viewport().k).toBe(1.5);
    expect(stage.style.transform).toBe('');
    fire(diagram, 'pointercancel', 600, 500, 'touch', 1);
    fire(diagram, 'pointercancel', 900, 500, 'touch', 2);
    expect(host.style.overflow).toBe('');
  });

  it('set the shown view before the host moves it to a point, or to an object', () => {
    const { diagram, stage } = pinchStarted();
    spread(diagram, 100);
    // At the scale that the pinch shows, not the one from before it: 2.
    diagram.panTo({ x: 500, y: 300 });
    expect(diagram.viewport()).toEqual({ x: 200 - 500 * 2, y: 150 - 300 * 2, k: 2 });
    expect(stage.style.transform).toBe('');
    diagram.destroy();
    mounted = undefined;

    const second = pinchStarted();
    spread(second.diagram, 100);
    // The actor fills the view from before the pinch, and lies outside the one that it shows.
    second.diagram.reveal('a');
    expect(second.diagram.viewport()).toEqual({ x: 200 - 150 * 2, y: 150 - 100 * 2, k: 2 });
    expect(second.stage.style.transform).toBe('');
  });

  it('end by cancel() and setMode() with the view shown set, and the host as it was', () => {
    const first = pinchStarted('auto');
    spread(first.diagram, 100);
    first.diagram.cancel();
    expect(first.root?.getAttribute('transform')).toBe('translate(-750,-500) scale(2)');
    expect(first.stage.style.transform).toBe('');
    expect(first.stage.style.willChange).toBe('');
    expect(first.host.style.overflow).toBe('auto');
    expect(first.diagram.svg.getAttribute('viewBox')).toBeNull();
    first.diagram.destroy();
    mounted = undefined;

    const second = pinchStarted();
    spread(second.diagram, 100);
    expect(second.diagram.svg.getAttribute('viewBox')).toBe('-200 -150 800 600');
    second.diagram.setMode('select');
    expect(second.root?.getAttribute('transform')).toBe('translate(-750,-500) scale(2)');
    expect(second.stage.style.transform).toBe('');
    expect(second.stage.style.willChange).toBe('');
    expect(second.host.style.overflow).toBe('');
    expect(second.diagram.svg.getAttribute('viewBox')).toBeNull();
  });

  it('end with the host as it was when the touch options drop the pinch or the diagram goes', () => {
    const first = pinchStarted('auto');
    spread(first.diagram, 100);
    first.diagram.setTouch({});
    expect(first.diagram.svg.getAttribute('viewBox')).toBeNull();
    expect(first.diagram.viewport()).toEqual(twice);
    expect(first.root?.getAttribute('transform')).toBe('translate(-750,-500) scale(2)');
    expect(first.stage.style.transform).toBe('');
    expect(first.stage.style.willChange).toBe('');
    expect(first.host.style.overflow).toBe('auto');
    first.diagram.destroy();
    mounted = undefined;

    const second = pinchStarted('scroll');
    spread(second.diagram, 100);
    expect(second.diagram.svg.getAttribute('viewBox')).toBe('-200 -150 800 600');
    second.diagram.destroy();
    mounted = undefined;
    expect(second.host.style.overflow).toBe('scroll');
    expect(second.diagram.svg.getAttribute('viewBox')).toBeNull();
    expect(second.host.children).toHaveLength(0);
    // No wait is left to set a view on the diagram that went.
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the pointer moves of a drag (E1)', () => {
  it('handles the moves of a frame together, at the last one, and times them', () => {
    const { diagram } = mount();
    diagram.select(['r2']);
    fire(diagram, 'pointerdown', 560, 60);
    performance.clearMeasures(MOVES_MEASURE);
    fire(diagram, 'pointermove', 570, 60);
    fire(diagram, 'pointermove', 580, 70);
    fire(diagram, 'pointermove', 590, 80);
    // One frame is asked for, and nothing moves before it comes.
    expect(frames).toHaveLength(1);
    expect(boundsOf(diagram, 'r2')).toEqual(at(500, 40, 120, 55));
    frame();
    expect(boundsOf(diagram, 'r2')).toEqual(at(530, 60, 120, 55));
    expect(performance.getEntriesByName(MOVES_MEASURE)).toHaveLength(1);
    fire(diagram, 'pointerup', 590, 80);
  });

  it('handles the waiting moves before a release, which ends the drag where they took it', () => {
    const { diagram, changes } = mount();
    diagram.select(['r2']);
    fire(diagram, 'pointerdown', 560, 60);
    fire(diagram, 'pointermove', 600, 100);
    fire(diagram, 'pointerup', 600, 100);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.objects.find((object) => object.id === 'r2')?.bounds).toEqual(
      at(540, 80, 120, 55),
    );
    // The frame asked for finds nothing left to do.
    frame();
    expect(changes).toHaveLength(1);
  });

  it('handles the waiting moves before a scroll, at the view they were made in', () => {
    const { diagram } = mount();
    diagram.select(['r2']);
    fire(diagram, 'pointerdown', 560, 60);
    fire(diagram, 'pointermove', 590, 80);
    scroll(diagram, 0, -100);
    // The move was handled where the view was, before the scroll moved it.
    expect(boundsOf(diagram, 'r2')).toEqual(at(530, 60, 120, 55));
    fire(diagram, 'pointercancel', 590, 80);
  });

  it('takes a drag that moved and came back before its frame as no click', () => {
    const { diagram } = mount();
    diagram.select(['r2', 's'], 's');
    // A plain press on a selected object waits for the release to select it alone, unless the
    // drag moves the objects first: here away and back, both before the frame.
    fire(diagram, 'pointerdown', 560, 60);
    fire(diagram, 'pointermove', 600, 60);
    fire(diagram, 'pointermove', 560, 60);
    fire(diagram, 'pointerup', 560, 60);
    // Both stay selected; the press made r2 the primary one.
    expect(diagram.selection()).toEqual({ ids: ['r2', 's'], primary: 'r2' });
  });

  it("takes a finger's move of the view that came back before its frame as no tap", () => {
    const { diagram } = mount({}, { touch: { panOnDrag: true } });
    diagram.select(['s']);
    fire(diagram, 'pointerdown', 560, 60, 'touch');
    fire(diagram, 'pointermove', 600, 60, 'touch');
    fire(diagram, 'pointermove', 560, 60, 'touch');
    fire(diagram, 'pointerup', 560, 60, 'touch');
    expect(diagram.selection().ids).toEqual(['s']);
  });

  it('weighs the passed moves by the grid: one that moves the objects is no click', () => {
    const { diagram } = mount({ snap: true, size: 12 });
    diagram.select(['a', 's'], 's');
    // a lies on the grid: 40 to the right and back before the frame moved it, so no click.
    fire(diagram, 'pointerdown', 250, 150);
    fire(diagram, 'pointermove', 290, 150);
    fire(diagram, 'pointermove', 250, 150);
    fire(diagram, 'pointerup', 250, 150);
    expect(diagram.selection().ids).toEqual(['a', 's']);
    // 3 to the right and back stays on the same place of the grid: a click, which selects a alone.
    fire(diagram, 'pointerdown', 250, 150);
    fire(diagram, 'pointermove', 253, 150);
    fire(diagram, 'pointermove', 250, 150);
    fire(diagram, 'pointerup', 250, 150);
    expect(diagram.selection().ids).toEqual(['a']);
  });

  it('takes a move beyond the slop that a frame took together with one back, as a drag', () => {
    const { diagram, changes } = mount();
    diagram.select(['r2']);
    fire(diagram, 'pointerdown', 560, 60);
    fire(diagram, 'pointermove', 600, 60);
    fire(diagram, 'pointermove', 561, 60);
    fire(diagram, 'pointerup', 561, 60);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.objects.find((object) => object.id === 'r2')?.bounds).toEqual(
      at(501, 40, 120, 55),
    );
  });

  it('takes a pen that moved beyond the slop as no long press, before its frame comes', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const longPresses: DiagramPress[] = [];
    const { diagram } = mount({}, { longPresses });
    diagram.select(['r2']);
    fire(diagram, 'pointerdown', 560, 60, 'pen');
    // Within a tap, but beyond the drag's slop: the drag has started, though no frame came yet.
    fire(diagram, 'pointermove', 565, 60, 'pen');
    vi.advanceTimersByTime(LONG_PRESS_MS + 100);
    expect(longPresses).toHaveLength(0);
    frame();
    expect(boundsOf(diagram, 'r2')).toEqual(at(505, 40, 120, 55));
    fire(diagram, 'pointerup', 565, 60, 'pen');
  });

  it('reports a move that fails after the event that took it, which still runs', () => {
    const failed = new Error('a rule failed');
    const later: (() => void)[] = [];
    vi.stubGlobal('setTimeout', (run: () => void) => {
      later.push(run);
      return 0;
    });
    const { diagram } = mount(
      {},
      {
        connectRules: {
          canStart: () => {
            throw failed;
          },
          canConnect: () => false,
        },
      },
    );
    diagram.setMode('connect');
    // Over r2, the connect tool asks the rules for the cursor: they fail.
    fire(diagram, 'pointermove', 560, 60);
    // A press on the background takes the move first, and still selects nothing.
    fire(diagram, 'pointerdown', 700, 500);
    fire(diagram, 'pointerup', 700, 500);
    expect(diagram.selection().ids).toEqual([]);
    const thrown = later.map((run) => {
      try {
        run();
        return undefined;
      } catch (error) {
        return error;
      }
    });
    expect(thrown).toContain(failed);
  });

  it('ends a gesture whose move fails without its result', () => {
    const failed = new Error('a rule failed');
    const later: (() => void)[] = [];
    vi.stubGlobal('setTimeout', (run: () => void) => {
      later.push(run);
      return 0;
    });
    const connected: (ConnectionDrawn | undefined)[] = [];
    let failing = false;
    const { diagram, feedback } = mount(
      {},
      {
        connected,
        connectRules: {
          canStart: () => true,
          canConnect: () => {
            if (failing) {
              throw failed;
            }
            return false;
          },
        },
      },
    );
    diagram.setMode('connect');
    // From r2 to s: the release takes the move, whose rules fail.
    fire(diagram, 'pointerdown', 560, 60);
    failing = true;
    fire(diagram, 'pointermove', 560, 320);
    fire(diagram, 'pointerup', 560, 320);
    expect(connected).toHaveLength(0);
    expect(feedback?.children).toHaveLength(0);
    expect(
      later.some((run) => {
        try {
          run();
          return false;
        } catch (error) {
          return error === failed;
        }
      }),
    ).toBe(true);
  });

  it('drops the waiting moves when it is destroyed', () => {
    const viewports: Viewport[] = [];
    const { diagram } = mount({}, { touch: { panOnDrag: true }, viewports });
    // A finger's move of the view, which the host would hear of in its frame.
    fire(diagram, 'pointerdown', 700, 500, 'touch');
    fire(diagram, 'pointermove', 600, 400, 'touch');
    diagram.destroy();
    mounted = undefined;
    frame();
    expect(viewports).toHaveLength(0);
  });
});

describe('a scroll of the view under a pointer (#686)', () => {
  it('keeps the object that is dragged under the pointer, in the next frame', () => {
    const { diagram, changes } = mount();
    diagram.select(['r2']);
    fire(diagram, 'pointerdown', 560, 60);
    fire(diagram, 'pointermove', 590, 80);
    frame();
    expect(boundsOf(diagram, 'r2')).toEqual(at(530, 60, 120, 55));
    scroll(diagram, 100, 200);
    // The view went on by (100, 200) under the pointer, and so does the object with it.
    expect(diagram.viewport()).toEqual({ x: -100, y: -200, k: 1 });
    frame();
    expect(boundsOf(diagram, 'r2')).toEqual(at(630, 260, 120, 55));
    // A zoom around the pointer moves nothing under it, and one around another place does.
    scroll(diagram, 0, -500, [590, 80], true);
    frame();
    expect(diagram.viewport().k).toBe(2);
    expect(boundsOf(diagram, 'r2')).toEqual(at(630, 260, 120, 55));
    expect(changes).toEqual([]);
    fire(diagram, 'pointerup', 590, 80);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.objects.find(({ id }) => id === 'r2')?.bounds).toEqual(
      at(630, 260, 120, 55),
    );
  });

  it('drops the object under the pointer when the release comes before that frame', () => {
    const { diagram, changes } = mount();
    diagram.select(['r2']);
    fire(diagram, 'pointerdown', 560, 60);
    fire(diagram, 'pointermove', 590, 80);
    scroll(diagram, 100, 200);
    fire(diagram, 'pointerup', 590, 80);
    expect(changes[0]?.objects.find(({ id }) => id === 'r2')?.bounds).toEqual(
      at(630, 260, 120, 55),
    );
  });

  it('moves no object that is pressed and was not dragged', () => {
    const { diagram, changes } = mount();
    diagram.select(['r2']);
    fire(diagram, 'pointerdown', 560, 60);
    scroll(diagram, 100, 200);
    frame();
    fire(diagram, 'pointerup', 560, 60);
    expect(boundsOf(diagram, 'r2')).toEqual(at(500, 40, 120, 55));
    expect(changes).toEqual([]);
  });

  it('takes the marquee and the line of a connection on to the pointer', () => {
    const { diagram, feedback } = mount(
      {},
      { connectRules: { canStart: () => true, canConnect: () => false } },
    );
    fire(diagram, 'pointerdown', 700, 400);
    fire(diagram, 'pointermove', 740, 430);
    frame();
    scroll(diagram, 100, 200);
    frame();
    const marquee = feedback?.querySelector('[data-marquee]');
    expect(marquee?.getAttribute('width')).toBe('140');
    expect(marquee?.getAttribute('height')).toBe('230');
    fire(diagram, 'pointercancel', 740, 430);
    // Between its two clicks a connection has no pointer of its own.
    diagram.setMode('connect');
    fire(diagram, 'pointerdown', 460, 120);
    fire(diagram, 'pointerup', 460, 120);
    fire(diagram, 'pointermove', 700, 400);
    frame();
    scroll(diagram, 10, 20);
    frame();
    const line = feedback?.querySelector('[data-connect-line]');
    expect([line?.getAttribute('x2'), line?.getAttribute('y2')]).toEqual(['810', '620']);
  });

  it('leaves the view where the scroll took it while a finger moves the view', () => {
    const { diagram } = mount({}, { touch: { panOnDrag: true } });
    fire(diagram, 'pointerdown', 700, 500, 'touch');
    fire(diagram, 'pointermove', 660, 500, 'touch');
    frame();
    scroll(diagram, 0, 50);
    frame();
    expect(diagram.viewport()).toEqual({ x: -40, y: -50, k: 1 });
    fire(diagram, 'pointercancel', 660, 500, 'touch');
  });

  it('shows the cursor of what comes to lie under the pointer', () => {
    const { diagram } = mount();
    diagram.select(['s']);
    fire(diagram, 'pointermove', 620, 455);
    frame();
    expect(diagram.svg.style.cursor).toBe('');
    // Its south-east handle, at (620, 355).
    scroll(diagram, 0, -100);
    frame();
    expect(diagram.svg.style.cursor).toBe('nwse-resize');
  });

  it('asks for no frame while no pointer came to the diagram', () => {
    const { diagram } = mount();
    scroll(diagram, 30, 40);
    expect(frames).toEqual([]);
  });

  it.each([
    ['a mouse that left the drawing', 'mouse', ['pointerleave']],
    ['a finger that was lifted', 'touch', ['pointerup', 'pointerleave']],
  ])('does not go by the last place of %s', (_who, pointerType, gone) => {
    const { diagram } = mount();
    diagram.select(['s']);
    fire(diagram, 'pointermove', 620, 455, pointerType);
    frame();
    for (const type of gone) {
      fire(diagram, type, 620, 455, pointerType);
    }
    // The south-east handle of s comes to lie there, as in the test above, but no pointer is there.
    scroll(diagram, 0, -100);
    frame();
    expect(diagram.svg.style.cursor).toBe('');
  });

  it('goes by the last place of a pointer when another one is gone', () => {
    const { diagram } = mount();
    diagram.select(['s']);
    fire(diagram, 'pointermove', 100, 500, 'touch', 2);
    fire(diagram, 'pointermove', 620, 455);
    fire(diagram, 'pointerleave', 100, 500, 'touch', 2);
    frame();
    scroll(diagram, 0, -100);
    frame();
    expect(diagram.svg.style.cursor).toBe('nwse-resize');
  });
});

describe('the same snapped place (E2)', () => {
  it('builds no new scene, but follows the container under the pointer, which the release takes', () => {
    const { diagram, changes, feedback } = mount({ snap: true, size: 12 });
    diagram.select(['r2']);
    fire(diagram, 'pointerdown', 560, 60);
    // r2's left edge at 485, snapped to 480.
    fire(diagram, 'pointermove', 545, 60);
    frame();
    const shown = diagram.scene();
    expect(boundsOf(diagram, 'r2')?.x).toBe(480);
    // Within the same step of the grid the scene stays the same object.
    fire(diagram, 'pointermove', 543, 61);
    frame();
    expect(diagram.scene()).toBe(shown);
    expect(feedback?.querySelector('[data-drop-target]')).toBeNull();
    // Into a: the pointer crosses the edge of a at 300 within one step of the grid of r2's place.
    fire(diagram, 'pointermove', 302, 130);
    frame();
    const before = diagram.scene();
    fire(diagram, 'pointermove', 299, 131);
    frame();
    expect(diagram.scene()).toBe(before);
    expect(feedback?.querySelector('[data-drop-target]')?.getAttribute('data-drop-target')).toBe(
      'a',
    );
    fire(diagram, 'pointerup', 299, 131);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.objects.find((object) => object.id === 'r2')?.parentId).toBe('a');
  });
});

describe('a nudge during a drag', () => {
  it('changes nothing, so the drag builds no new scene at the same place (#477)', () => {
    const { diagram } = mount({ snap: true, size: 12 });
    diagram.select(['r2']);
    fire(diagram, 'pointerdown', 560, 60);
    fire(diagram, 'pointermove', 585, 60);
    frame();
    expect(boundsOf(diagram, 'r2')?.x).toBe(528);
    const dragged = diagram.scene();
    diagram.nudge(12, 0);
    expect(diagram.scene()).toBe(dragged);
    // The same snapped place: the drag keeps the scene it shows.
    fire(diagram, 'pointermove', 586, 61);
    frame();
    expect(diagram.scene()).toBe(dragged);
    fire(diagram, 'pointercancel', 586, 61);
  });
});

describe('the handles of the selection (E5)', () => {
  it('moves the border and handles of a selected object with it, without making them again', () => {
    const { diagram, selection } = mount();
    diagram.select(['r2']);
    const before = [...(selection?.children ?? [])];
    expect(before).toHaveLength(9);
    fire(diagram, 'pointerdown', 560, 60);
    fire(diagram, 'pointermove', 590, 80);
    frame();
    const after = [...(selection?.children ?? [])];
    expect(after.every((node, index) => node === before[index])).toBe(true);
    // The border at the new place, and the handle at its top left corner.
    expect(after[0]?.getAttribute('x')).toBe('530');
    expect(after[0]?.getAttribute('y')).toBe('60');
    expect(after[1]?.getAttribute('x')).toBe('527');
    fire(diagram, 'pointerup', 590, 80);
  });

  it('moves the connect handle with its component, without making it again', () => {
    const { diagram, selection } = mount(
      {},
      {
        touch: { onConnectHandle: () => undefined },
        connectRules: { canStart: () => true, canConnect: () => false },
      },
    );
    diagram.select(['r2']);
    const handle = () => selection?.querySelector('[data-connect-handle]');
    const before = handle();
    // 20 pixels beside and above the top right corner of r2, which is at (620, 40).
    expect(before?.getAttribute('transform')).toBe('translate(640 20)');
    fire(diagram, 'pointerdown', 560, 60);
    fire(diagram, 'pointermove', 590, 80);
    frame();
    expect(handle()).toBe(before);
    expect(before?.getAttribute('transform')).toBe('translate(670 40)');
  });

  it('draws them again when the object changes more than its place', () => {
    const { diagram, selection } = mount();
    diagram.select(['r2']);
    const [border] = [...(selection?.children ?? [])];
    diagram.select(['r2', 's'], 's');
    // r2 is no longer the primary selection: its handles are drawn light.
    expect(selection?.firstElementChild).not.toBe(border);
    expect(selection?.querySelectorAll('[data-handle="secondary"]')).toHaveLength(8);
  });
});

describe('the update of a scene (performance plan D6)', () => {
  it('reports a drag with the time stamp of its release', () => {
    const ended: (number | undefined)[] = [];
    const host = document.createElement('div');
    document.body.append(host);
    mounted = mountDiagram(host, scene, {
      onChange: (_changed, _before, endedAt) => ended.push(endedAt),
      grid: { ...DEFAULT_GRID, snap: false, visible: false, guides: false },
    });
    const diagram = mounted;
    diagram.select(['r2']);
    fire(diagram, 'pointerdown', 560, 60);
    fire(diagram, 'pointermove', 590, 80);
    frame();
    let released: number | undefined;
    diagram.svg.addEventListener('pointerup', (event) => {
      released = event.timeStamp;
    });
    fire(diagram, 'pointerup', 590, 80);
    expect(ended).toHaveLength(1);
    expect(ended[0]).toBe(released);
  });

  it('times the update of a scene taken into use, keeping the latest', () => {
    const { diagram } = mount();
    performance.clearMeasures(UPDATE_MEASURE);
    diagram.update(moveObject(diagram.scene(), 'r2', 12, 0));
    diagram.update(moveObject(diagram.scene(), 'r2', 12, 0));
    expect(performance.getEntriesByName(UPDATE_MEASURE)).toHaveLength(1);
    expect(boundsOf(diagram, 'r2')).toEqual(at(524, 40, 120, 55));
  });

  it('times a scene held during a drag when the drag ends and takes it', () => {
    const { diagram } = mount();
    diagram.select(['r2']);
    fire(diagram, 'pointerdown', 560, 60);
    performance.clearMeasures(UPDATE_MEASURE);
    // A press without a move: the scene from outside waits for the gesture's end.
    diagram.update(moveObject(diagram.scene(), 's', 0, 12));
    expect(performance.getEntriesByName(UPDATE_MEASURE)).toHaveLength(0);
    fire(diagram, 'pointerup', 560, 60);
    expect(performance.getEntriesByName(UPDATE_MEASURE)).toHaveLength(1);
  });
});

describe('a change of the rules of connections under a pointer that rests (#575)', () => {
  /** Rules that allow nothing until they are `read`, and everything from then on. */
  const late = () => {
    const rules = { read: false };
    const allows = () => rules.read;
    return { rules, allows, connectRules: { canStart: allows, canConnect: allows } };
  };

  it("shows a tool's cursor over what may start a connection, and where none may", () => {
    const { rules, connectRules } = late();
    const { diagram } = mount({}, { connectRules });
    diagram.setMode('connect');
    fire(diagram, 'pointermove', 560, 320);
    frame();
    expect(diagram.svg.style.cursor).toBe('not-allowed');
    rules.read = true;
    diagram.rulesChanged();
    frame();
    expect(diagram.svg.style.cursor).toBe('crosshair');
    rules.read = false;
    diagram.rulesChanged();
    frame();
    expect(diagram.svg.style.cursor).toBe('not-allowed');
  });

  it.each(['in the next frame', 'at a release before that frame'])(
    'lets the end of a connection that is dragged go where it is, %s',
    (when) => {
      const { rules, allows } = late();
      const moved: unknown[] = [];
      const { diagram, feedback } = mount(
        {},
        { reconnect: { canReconnect: allows, onReconnect: (end) => moved.push(end) } },
      );
      diagram.select(['c1']);
      const from = diagram.scene().connections[0]?.points[0] ?? { x: 0, y: 0 };
      fire(diagram, 'pointerdown', from.x, from.y);
      fire(diagram, 'pointermove', 40, 20);
      frame();
      expect(feedback?.querySelector('[data-connect-target]')).toBeNull();
      rules.read = true;
      diagram.rulesChanged();
      if (when === 'in the next frame') {
        frame();
        expect(feedback?.querySelector('[data-connect-target="a"]')).not.toBeNull();
        expect(diagram.svg.style.cursor).toBe('crosshair');
      }
      fire(diagram, 'pointerup', 40, 20);
      expect(moved).toEqual([{ connectionId: 'c1', end: 'source', componentId: 'a' }]);
    },
  );

  it('asks for no frame while no pointer is over the diagram', () => {
    const { diagram } = mount();
    diagram.rulesChanged();
    fire(diagram, 'pointermove', 560, 320);
    fire(diagram, 'pointerleave', 560, 320);
    frame();
    diagram.rulesChanged();
    expect(frames).toEqual([]);
  });
});
