// @vitest-environment happy-dom

// Which part of the view the screen shows (ADR-0012, "The parts"; #317), from the outside of the
// engine: what the host hears of the viewport, what sets it (a scroll, a pinch on a trackpad, the
// mouse through d3-zoom, and the calls of the host), what is drawn again for it, and the page during
// a pinch that shows its viewport as a picture. The moves of a pinch frame by frame, and what follows
// the view under a pointer, are in `frames.test.ts`.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  APPROXIMATE_MEASURE,
  buildScene,
  sceneExtent,
  type SceneConcept,
  type ViewNode,
} from '@webarchi/notation';

import {
  fitViewport,
  MAX_SCALE,
  MIN_SCALE,
  mountDiagram,
  PINCH_REFRESH_MS,
  PINCH_SETTLE_MS,
  PINCH_TRANSFORM_FROM,
  type Diagram,
  type DiagramOptions,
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

/** Small objects within the drawing of the others, up to the number from which a pinch shows one. */
const fillers = Array.from({ length: PINCH_TRANSFORM_FROM - 3 }, (_, index) =>
  element(
    `f${String(index)}`,
    at(320 + (index % 15) * 10, 220 + Math.floor(index / 15) * 10, 5, 5),
  ),
);
const scene = buildScene(
  {
    id: 'v',
    children: [
      element('a', at(0, 0, 300, 200)),
      element('r', at(500, 40, 120, 55), {
        sourceConnections: [
          {
            eClass: 'DiagramModelArchimateConnection',
            id: 'c',
            source: 'r',
            target: 's',
            archimateRelationship: 'serves',
          },
        ],
      }),
      element('s', at(500, 300, 120, 55)),
      ...fillers,
    ],
  },
  new Map<string, SceneConcept>([
    ...['a', 'r', 's', ...fillers.map(({ id }) => id)].map((id): [string, SceneConcept] => [
      id,
      { type: 'BusinessActor', name: '' },
    ]),
    ['serves', { type: 'ServingRelationship', name: '' }],
  ]),
  APPROXIMATE_MEASURE,
);

let mounted: Diagram | undefined;
let frames: (() => void)[] = [];
beforeEach(() => {
  frames = [];
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', (asked: number) => {
    frames[asked - 1] = () => undefined;
  });
});
afterEach(() => {
  mounted?.destroy();
  mounted = undefined;
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const frame = () => {
  const due = frames;
  frames = [];
  for (const run of due) {
    run();
  }
};

/** A diagram that the user can change, in a host of a size, whose place on the screen is (0, 0). */
function mount(options: Partial<DiagramOptions> = {}, width = 800, height = 600) {
  const host = document.createElement('div');
  Object.defineProperty(host, 'clientWidth', { value: width });
  Object.defineProperty(host, 'clientHeight', { value: height });
  document.body.append(host);
  const viewports: Viewport[] = [];
  const diagram = mountDiagram(host, scene, {
    onChange: () => undefined,
    onViewport: (viewport) => viewports.push(viewport),
    touch: { pinch: true },
    ...options,
  });
  mounted = diagram;
  const { svg } = diagram;
  svg.getBoundingClientRect = () => new DOMRect(0, 0, width, height);
  // The test DOM has no SVG points that d3 can use: d3 then takes the place of a pointer from the
  // element's rectangle and border, as in a browser without them.
  Object.defineProperty(svg, 'createSVGPoint', { value: undefined });
  Object.defineProperty(svg, 'clientLeft', { value: 0 });
  Object.defineProperty(svg, 'clientTop', { value: 0 });
  const stage = svg.parentElement;
  const root = svg.firstElementChild;
  if (stage === null || root === null) {
    throw new Error('no drawing in the host');
  }
  return { diagram, host, svg, stage, root, viewports };
}

type Place = readonly [x: number, y: number];
/** What a browser tells of a scroll, beside its place. */
type Scroll = Partial<
  Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey' | 'metaKey' | 'shiftKey'>
>;
/**
 * A scroll at the place (100, 50), or at another one; answers the event. A wheel is an event of the
 * mouse too in a browser, which the test DOM's own class for it is not.
 */
const scroll = (svg: Element, told: Scroll, [clientX, clientY]: Place = [100, 50]) => {
  const { deltaX = 0, deltaY = 0, deltaMode = 0, ...keys } = told;
  const event = Object.assign(
    new MouseEvent('wheel', {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX,
      clientY,
      ...keys,
    }),
    { deltaX, deltaY, deltaMode },
  );
  svg.dispatchEvent(event);
  return event;
};
/** An event of a pinch on a trackpad in Safari on a Mac, at the place (100, 50); answers it. */
const trackpad = (svg: Element, type: 'gesturestart' | 'gesturechange', scale: number) => {
  const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
    scale,
    clientX: 100,
    clientY: 50,
  });
  svg.dispatchEvent(event);
  return event;
};

/** A drag by a button of the mouse, as the mouse events that d3-zoom listens to. */
const mouseDrag = (svg: Element, button: number, from: [number, number], to: [number, number]) => {
  const init = ([clientX, clientY]: [number, number]) => ({
    bubbles: true,
    cancelable: true,
    view: window,
    button,
    clientX,
    clientY,
  });
  svg.dispatchEvent(new MouseEvent('mousedown', init(from)));
  window.dispatchEvent(new MouseEvent('mousemove', init(to)));
  window.dispatchEvent(new MouseEvent('mouseup', init(to)));
};

const finger = (svg: Element, type: string, pointerId: number, x: number, y: number) =>
  svg.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId,
      pointerType: 'touch',
      clientX: x,
      clientY: y,
    }),
  );
/** Two fingers press, and begin a pinch. */
const pinch = (svg: Element, a: Place, b: Place) => {
  finger(svg, 'pointerdown', 1, ...a);
  finger(svg, 'pointerdown', 2, ...b);
};
/** Both fingers move, and their frame comes. */
const fingersTo = (svg: Element, a: Place, b: Place) => {
  finger(svg, 'pointermove', 1, ...a);
  finger(svg, 'pointermove', 2, ...b);
  frame();
};

describe('what the host hears of the viewport', () => {
  it('is every change of it once, also of one side or of the scale alone', () => {
    const { diagram, viewports } = mount();
    diagram.panTo({ x: 0, y: 0 });
    diagram.panTo({ x: 10, y: 0 });
    diagram.panTo({ x: 10, y: 5 });
    diagram.panTo({ x: 0, y: 0 });
    // The model's (0, 0) is in the centre, so the scale alone changes.
    diagram.zoomTo(2);
    diagram.zoomTo(2);
    diagram.panTo({ x: 0, y: 0 });
    expect(viewports).toEqual([
      { x: 400, y: 300, k: 1 },
      { x: 390, y: 300, k: 1 },
      { x: 390, y: 295, k: 1 },
      { x: 400, y: 300, k: 1 },
      { x: 400, y: 300, k: 2 },
    ]);
  });

  it('comes after the drawing for it: its place, the grid, and the handles', () => {
    const heard: unknown[] = [];
    const drawing = ({ svg }: Diagram) => ({
      root: svg.firstElementChild?.getAttribute('transform'),
      grid: [svg.style.backgroundPosition, svg.style.backgroundSize],
      handle: svg.querySelector('[data-handle]')?.getAttribute('width'),
    });
    const { diagram } = mount({
      grid: { size: 12, snap: false, visible: true, guides: false },
      onViewport: () => {
        heard.push(mounted === undefined ? undefined : drawing(mounted));
      },
    });
    diagram.select(['r']);
    // The model's (0, 0) is in the centre of the screen.
    diagram.panTo({ x: 0, y: 0 });
    diagram.zoomTo(2);
    expect(heard).toEqual([
      {
        root: 'translate(400,300) scale(1)',
        grid: ['400px 300px', '12px 12px'],
        handle: '6',
      },
      {
        root: 'translate(400,300) scale(2)',
        grid: ['400px 300px', '24px 24px'],
        handle: '3',
      },
    ]);
  });
});

describe('a scroll (#686)', () => {
  /** An editor's diagram, or a viewer's: a scroll does the same in both. */
  const mountFor = (who: string) =>
    mount(who === 'a viewer' ? { readOnly: true, onSelect: () => undefined } : {});
  /** The model's point under (100, 50), where each scroll here is made. */
  const under = ({ x, y, k }: Viewport) => ({ x: (100 - x) / k, y: (50 - y) / k });

  it.each(['an editor', 'a viewer'])(
    'moves the view by as much as it scrolls, both ways, at the same scale, for %s',
    (who) => {
      const { diagram, svg } = mountFor(who);
      diagram.zoomTo(2);
      const { x, y } = diagram.viewport();
      scroll(svg, { deltaX: 30, deltaY: 40 });
      expect(diagram.viewport()).toEqual({ x: x - 30, y: y - 40, k: 2 });
      scroll(svg, { deltaX: -50 });
      scroll(svg, { deltaY: -60 });
      expect(diagram.viewport()).toEqual({ x: x + 20, y: y + 20, k: 2 });
    },
  );

  it('moves the view sideways with Shift, also where the browser leaves that to the page', () => {
    const { diagram, svg } = mount();
    scroll(svg, { deltaY: 40, shiftKey: true });
    expect(diagram.viewport()).toEqual({ x: -40, y: 0, k: 1 });
    // A browser that turns it sideways itself, and two fingers that scroll at a slant.
    scroll(svg, { deltaX: 40, shiftKey: true });
    scroll(svg, { deltaX: 10, deltaY: 5, shiftKey: true });
    expect(diagram.viewport()).toEqual({ x: -90, y: -5, k: 1 });
  });

  it('counts a line as 25 pixels, and a page as the part of the screen for the view', () => {
    const { diagram, svg } = mount();
    scroll(svg, { deltaX: 1, deltaY: 3, deltaMode: 1 });
    expect(diagram.viewport()).toEqual({ x: -25, y: -75, k: 1 });
    scroll(svg, { deltaX: 1, deltaY: 1, deltaMode: 2 });
    expect(diagram.viewport()).toEqual({ x: -825, y: -675, k: 1 });
  });

  it.each(['an editor', 'a viewer'])(
    'zooms around the pointer with Cmd, within the limits of the scale, for %s',
    (who) => {
      const { diagram, svg } = mountFor(who);
      scroll(svg, { deltaY: -500, metaKey: true });
      expect(diagram.viewport()).toEqual({ x: -100, y: -50, k: 2 });
      scroll(svg, { deltaY: -5000, metaKey: true });
      expect(diagram.viewport()).toEqual({ x: -700, y: -350, k: MAX_SCALE });
      scroll(svg, { deltaY: 50_000, metaKey: true });
      expect(diagram.viewport()).toEqual({ x: 90, y: 45, k: MIN_SCALE });
    },
  );

  it('zooms with Ctrl as far as the fingers of a pinch on a trackpad went, around them', () => {
    const { diagram, svg } = mount();
    diagram.panTo({ x: 130, y: 70 });
    const held = under(diagram.viewport());
    // As Chromium tells of fingers that spread to one and a half times their distance, in ten steps.
    for (let step = 0; step < 10; step += 1) {
      scroll(svg, { deltaY: (-100 * Math.log(1.5)) / 10, ctrlKey: true });
    }
    expect(diagram.viewport().k).toBeCloseTo(1.5, 10);
    expect(under(diagram.viewport()).x).toBeCloseTo(held.x, 10);
    expect(under(diagram.viewport()).y).toBeCloseTo(held.y, 10);
    // Sideways, it does nothing.
    const before = diagram.viewport();
    scroll(svg, { deltaX: 40, ctrlKey: true });
    expect(diagram.viewport().k).toBe(before.k);
    expect(diagram.viewport().x).toBeCloseTo(before.x, 10);
  });

  it.each([
    ['100 pixels', { deltaY: 100 }],
    ['120 pixels', { deltaY: 120 }],
    ['three lines', { deltaY: 3, deltaMode: 1 }],
  ])('zooms by about a sixth with Ctrl or Cmd for a notch of a wheel of %s', (_, notch) => {
    for (const key of ['ctrlKey', 'metaKey'] as const) {
      const { diagram, svg } = mount();
      scroll(svg, { ...notch, deltaY: -notch.deltaY, [key]: true });
      expect(diagram.viewport().k).toBeGreaterThan(1.1);
      expect(diagram.viewport().k).toBeLessThan(1.2);
      // And back by a notch the other way.
      scroll(svg, { ...notch, [key]: true });
      expect(diagram.viewport().k).toBeCloseTo(1, 10);
      diagram.destroy();
      mounted = undefined;
    }
  });

  it('leaves the page where it is, also where the view goes no further', () => {
    const { diagram, svg } = mount();
    expect(scroll(svg, { deltaX: 30 }).defaultPrevented).toBe(true);
    expect(scroll(svg, { deltaY: 30 }).defaultPrevented).toBe(true);
    diagram.zoomTo(MAX_SCALE);
    expect(scroll(svg, { deltaY: -30, ctrlKey: true }).defaultPrevented).toBe(true);
    expect(diagram.viewport().k).toBe(MAX_SCALE);
  });

  it('is told to the host once, also where a press of the mouse would move the view', () => {
    // On the background of a viewer, and with the space bar held: d3-zoom, which follows the mouse
    // there, takes no wheel.
    const reader = mountFor('a viewer');
    scroll(reader.svg, { deltaX: 30, deltaY: 40 }, [700, 500]);
    expect(reader.viewports).toEqual([{ x: -30, y: -40, k: 1 }]);
    reader.diagram.destroy();
    const editor = mount();
    editor.host.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    scroll(editor.svg, { deltaX: 30, deltaY: 40 });
    expect(editor.viewports).toEqual([{ x: -30, y: -40, k: 1 }]);
  });
});

describe('a scroll over what the host page shows over the drawing (#686)', () => {
  /** The host's area with a bar over the drawing, which holds a button. */
  function mountWithBar(own = 'visible') {
    const area = document.createElement('section');
    const bar = document.createElement('div');
    const button = document.createElement('button');
    bar.style.overflowX = own;
    bar.append(button);
    const made = mount({ area });
    area.append(made.host, bar);
    document.body.append(area);
    // More in the bar than fits, which scrolls only where the bar's style says so.
    Object.defineProperty(bar, 'scrollWidth', { value: 300 });
    Object.defineProperty(bar, 'clientWidth', { value: 200 });
    return { ...made, button };
  }

  it('moves and zooms the view as one over the drawing does, once, and not the page', () => {
    const { svg, button, viewports } = mountWithBar();
    trackpad(button, 'gesturestart', 1);
    expect(trackpad(button, 'gesturechange', 2).defaultPrevented).toBe(true);
    expect(scroll(button, { deltaX: 30, deltaY: 40 }).defaultPrevented).toBe(true);
    scroll(svg, { deltaX: 30, deltaY: 40 });
    expect(viewports).toEqual([
      { x: -100, y: -50, k: 2 },
      { x: -130, y: -90, k: 2 },
      { x: -160, y: -130, k: 2 },
    ]);
  });

  it('is that of a bar that scrolls itself, but with Ctrl it zooms the view there too', () => {
    const { button, viewports } = mountWithBar('auto');
    expect(scroll(button, { deltaX: 30 }).defaultPrevented).toBe(false);
    expect(viewports).toEqual([]);
    expect(scroll(button, { deltaY: 10, ctrlKey: true }).defaultPrevented).toBe(true);
    expect(viewports).toHaveLength(1);
  });

  it('changes nothing once the diagram is destroyed, also where the area stays', () => {
    const { diagram, button, viewports } = mountWithBar();
    diagram.destroy();
    mounted = undefined;
    expect(scroll(button, { deltaX: 30 }).defaultPrevented).toBe(false);
    expect(viewports).toEqual([]);
  });
});

describe('a pinch on a trackpad that comes as events of its own, as in Safari on a Mac (#686)', () => {
  it('zooms around the pointer by the scale since it began, and keeps the page as it is', () => {
    const { diagram, svg } = mount();
    expect(trackpad(svg, 'gesturestart', 1).defaultPrevented).toBe(true);
    expect(trackpad(svg, 'gesturechange', 1.5).defaultPrevented).toBe(true);
    expect(diagram.viewport()).toEqual({ x: -50, y: -25, k: 1.5 });
    trackpad(svg, 'gesturechange', 2);
    expect(diagram.viewport()).toEqual({ x: -100, y: -50, k: 2 });
    // The next pinch begins at the scale that this one left.
    trackpad(svg, 'gesturestart', 1);
    trackpad(svg, 'gesturechange', 0.5);
    expect(diagram.viewport()).toEqual({ x: 0, y: 0, k: 1 });
  });

  it('is left to the fingers on a screen, which pinch by their own events', () => {
    const { diagram, svg } = mount();
    finger(svg, 'pointerdown', 1, 90, 50);
    finger(svg, 'pointerdown', 2, 110, 50);
    expect(trackpad(svg, 'gesturestart', 1).defaultPrevented).toBe(false);
    expect(trackpad(svg, 'gesturechange', 2).defaultPrevented).toBe(false);
    expect(diagram.viewport()).toEqual({ x: 0, y: 0, k: 1 });
  });
});

describe('the mouse', () => {
  const EMPTY = [700, 500] as const;
  const ON_OBJECT = [150, 100] as const;
  it.each([
    ['an editor', 'the middle button', EMPTY, true],
    ['an editor', 'the middle button', ON_OBJECT, true],
    ['an editor', 'the main button', EMPTY, false],
    ['an editor', 'the main button and the space bar', EMPTY, true],
    ['an editor', 'the main button and the space bar', ON_OBJECT, true],
    ['an editor', 'the right button and the space bar', EMPTY, false],
    ['a viewer', 'the main button', EMPTY, true],
    ['a viewer', 'the main button', ON_OBJECT, false],
    ['a viewer', 'the main button and the space bar', EMPTY, true],
    ['a viewer', 'the main button and the space bar', ON_OBJECT, true],
    ['a viewer', 'the middle button', EMPTY, false],
    ['a viewer', 'the right button', EMPTY, false],
  ] as const)('%s drags with %s from %j: the view moves is %s', (who, held, from, moves) => {
    const { diagram, svg, host } = mount(
      who === 'a viewer' ? { readOnly: true, onSelect: () => undefined } : {},
    );
    if (held.includes('space bar')) {
      host.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    }
    const button = held.includes('middle') ? 1 : held.includes('right') ? 2 : 0;
    mouseDrag(svg, button, [...from], [from[0] - 30, from[1] + 20]);
    expect(diagram.viewport()).toEqual(moves ? { x: -30, y: 20, k: 1 } : { x: 0, y: 0, k: 1 });
  });

  it('goes on moving the view from where a scroll during the drag took it', () => {
    const { diagram, svg } = mount();
    const init = (clientX: number, clientY: number) => ({
      bubbles: true,
      cancelable: true,
      view: window,
      button: 1,
      clientX,
      clientY,
    });
    svg.dispatchEvent(new MouseEvent('mousedown', init(700, 500)));
    window.dispatchEvent(new MouseEvent('mousemove', init(690, 500)));
    scroll(svg, { deltaY: 40 });
    window.dispatchEvent(new MouseEvent('mousemove', init(680, 500)));
    expect(diagram.viewport()).toEqual({ x: -20, y: -40, k: 1 });
    window.dispatchEvent(new MouseEvent('mouseup', init(680, 500)));
  });

  it('leaves the touches of fingers to the engine, which d3-zoom would take as well', () => {
    // As on a screen that takes touches, for which d3-zoom listens to their events too.
    const touchable = vi.spyOn(navigator, 'maxTouchPoints', 'get').mockReturnValue(5);
    const { diagram, svg } = mount({ readOnly: true, onSelect: () => undefined });
    touchable.mockRestore();
    const touches = (type: string, moved: number) => {
      const both = [700 - moved, 760 + moved].map((clientX, identifier) => ({
        identifier,
        clientX,
        clientY: 500,
      }));
      svg.dispatchEvent(
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
          touches: both,
          changedTouches: both,
        }),
      );
    };
    touches('touchstart', 0);
    touches('touchmove', 30);
    touches('touchend', 30);
    expect(diagram.viewport()).toEqual({ x: 0, y: 0, k: 1 });
  });

  it('changes nothing of a diagram that is destroyed, nor does a scroll or a trackpad', () => {
    const { diagram, host, svg, stage, viewports } = mount();
    diagram.destroy();
    mounted = undefined;
    expect(host.children).toHaveLength(0);
    expect(stage.children).toHaveLength(0);
    scroll(svg, { deltaY: -500 });
    trackpad(svg, 'gesturechange', 2);
    mouseDrag(svg, 1, [700, 500], [650, 460]);
    expect(viewports).toEqual([]);
  });
});

describe('what is drawn again for the viewport', () => {
  it('is the handles for a new scale, and not for a new place', () => {
    const { diagram, root } = mount();
    diagram.select(['c']);
    const handles = () => [...(root.children[3]?.querySelectorAll('[data-handle]') ?? [])];
    const drawn = handles();
    expect(drawn).toHaveLength(2);
    expect(drawn[0]?.getAttribute('width')).toBe('6');
    diagram.panTo({ x: 40, y: 30 });
    // The same nodes: a move of the view makes nothing again.
    expect(handles().every((handle, index) => handle === drawn[index])).toBe(true);
    diagram.zoomTo(2);
    expect(handles()).toHaveLength(2);
    expect(handles()[0]?.getAttribute('width')).toBe('3');
  });
});

describe('a pinch that shows its viewport as a picture', () => {
  /** What the pinch changes of the SVG element's own place and size. */
  const box = (svg: SVGSVGElement) => ({
    position: svg.style.position,
    left: svg.style.left,
    top: svg.style.top,
    width: svg.style.width,
    height: svg.style.height,
    viewBox: svg.getAttribute('viewBox'),
  });
  const OWN = { position: '', left: '', top: '', width: '', height: '', viewBox: null };

  it('draws half the screen beyond it on each side, and gives the place back', () => {
    const { svg } = mount();
    expect(box(svg)).toEqual(OWN);
    pinch(svg, [300, 300], [500, 300]);
    expect(box(svg)).toEqual(OWN);
    fingersTo(svg, [250, 300], [550, 300]);
    expect(box(svg)).toEqual({
      position: 'relative',
      left: '-400px',
      top: '-300px',
      width: '1600px',
      height: '1200px',
      viewBox: '-400 -300 1600 1200',
    });
    finger(svg, 'pointerup', 1, 250, 300);
    expect(box(svg)).toEqual(OWN);
  });

  it.each([
    ['of 400.4 by 300.3', 400.4, 300.3, { viewBox: '-200 -150 800 600', width: '800px' }],
    // Half of it is no whole number of pixels.
    ['of 801 by 601', 801, 601, { viewBox: '-401 -301 1603 1203', width: '1603px' }],
  ])('counts a screen %s in whole pixels', (_, width, height, drawn) => {
    const { svg } = mount({}, width, height);
    pinch(svg, [150, 150], [250, 150]);
    fingersTo(svg, [125, 150], [275, 150]);
    expect(box(svg)).toMatchObject(drawn);
  });

  // The fingers take the drawing to 0.6 of its scale, and what was at the left edge of the screen
  // to `x`. Its margin reaches 0.6 of its width further to the left, and again to the right.
  it.each([
    // The right end is at 400.1: beyond a screen of 400 pixels, and not beyond one of 400.4.
    ['of its size', 400.4, 300.3, 40.1],
    // The left end is at -0.15 with a margin of 201 pixels, and would be at 0.15 with one of 200.5.
    ['of the margin', 401, 301, 120.45],
  ])('covers the screen or not by the whole pixels %s', (_, width, height, x) => {
    const { svg, stage } = mount({}, width, height);
    pinch(svg, [100, 150], [300, 150]);
    fingersTo(svg, [x + 60, 150], [x + 180, 150]);
    // It covers the screen, so the picture is shown.
    expect(stage.style.transform).toMatch(/scale\(0\.6\)$/);
  });

  it.each([
    ['size', 0, 0],
    ['height', 800, 0],
    ['width', 0, 600],
  ])('draws nothing beyond a host without a %s', (_, width, height) => {
    const { svg, stage } = mount({}, width, height);
    // Around the corner of the host, where the picture still covers a screen of no size.
    pinch(svg, [-50, 0], [50, 0]);
    fingersTo(svg, [-100, 0], [100, 0]);
    expect(stage.style.transform).toMatch(/scale\(2\)$/);
    expect(box(svg)).toEqual(OWN);
  });

  it('moves and scales the drawing from the viewport that is set', () => {
    const { diagram, svg, stage, root, viewports } = mount();
    diagram.zoomTo(2);
    diagram.panTo({ x: 100, y: 100 });
    const set = { x: 200, y: 100, k: 2 };
    expect(diagram.viewport()).toEqual(set);
    viewports.length = 0;
    pinch(svg, [300, 300], [500, 300]);
    fingersTo(svg, [250, 300], [550, 300]);
    // Half as large again, with the model's (100, 100) still in the middle of the screen.
    expect(diagram.viewport()).toEqual({ x: 100, y: 0, k: 3 });
    expect(viewports).toEqual([{ x: 100, y: 0, k: 3 }]);
    expect(root.getAttribute('transform')).toBe('translate(200,100) scale(2)');
    expect(stage.style.transform).toBe('translate(-200px, -150px) scale(1.5)');
  });

  it('shows the picture for PINCH_REFRESH_MS, however long the page is open', () => {
    vi.advanceTimersByTime(PINCH_REFRESH_MS * 10);
    const { svg, stage, root } = mount();
    const before = root.getAttribute('transform');
    pinch(svg, [300, 300], [500, 300]);
    fingersTo(svg, [290, 300], [510, 300]);
    // The fingers move on too soon for a rest, up to the end of the time.
    let since = 0;
    for (const time of [16, 100, 190, 280, PINCH_REFRESH_MS - 1]) {
      vi.advanceTimersByTime(time - since);
      since = time;
      fingersTo(svg, [290 - time / 10, 300], [510 + time / 10, 300]);
      expect(stage.style.transform).toMatch(/scale\(1\.\d+\)$/);
      expect(root.getAttribute('transform')).toBe(before);
    }
    vi.advanceTimersByTime(PINCH_REFRESH_MS - since);
    fingersTo(svg, [220, 300], [580, 300]);
    expect(stage.style.transform).toBe('');
    expect(root.getAttribute('transform')).toMatch(/scale\(1\.8\)$/);
  });

  it.each([
    ['left', 1, 0],
    ['right', -1, 0],
    ['top', 0, 1],
    ['bottom', 0, -1],
  ] as const)(
    'sets the viewport once the picture leaves the %s of the screen bare',
    (_, dx, dy) => {
      const { svg, stage, root } = mount();
      pinch(svg, [300, 300], [500, 300]);
      const move = (x: number, y: number) => {
        fingersTo(svg, [300 + x, 300 + y], [500 + x, 300 + y]);
      };
      // Both fingers move as far as the drawing reaches beyond the screen, and then a pixel more.
      move(dx * 400, dy * 300);
      expect(stage.style.transform).toBe(
        `translate(${String(dx * 400)}px, ${String(dy * 300)}px) scale(1)`.replaceAll(
          '-0px',
          '0px',
        ),
      );
      expect(root.getAttribute('transform')).toBeNull();
      move(dx * 401, dy * 301);
      expect(stage.style.transform).toBe('');
      expect(root.getAttribute('transform')).toBe(
        `translate(${String(dx * 401)},${String(dy * 301)}) scale(1)`.replaceAll('-0', '0'),
      );
    },
  );

  it.each<[string, Place, Place, Place, Place]>([
    ['beside', [200, 300], [600, 300], [198.5, 300], [601.5, 300]],
    ['above', [300, 100], [300, 500], [300, 98.5], [300, 501.5]],
  ])(
    'takes a finger %s another at rest by the point between them, not by where one of them is',
    (_, a, b, laterA, laterB) => {
      const { svg, stage, viewports } = mount();
      pinch(svg, a, b);
      // Each finger went further than a pixel, and the point between them nowhere.
      fingersTo(svg, laterA, laterB);
      expect(stage.style.transform).toBe('');
      expect(viewports).toEqual([]);
    },
  );

  it('is set after a rest, also when the host moved the view since it began', () => {
    const { diagram, svg, stage, root } = mount();
    pinch(svg, [300, 300], [500, 300]);
    fingersTo(svg, [200, 300], [600, 300]);
    const pinched = diagram.viewport();
    diagram.panTo({ x: 300, y: 300 });
    // The fingers, held still, bring back the viewport of the pinch, and rest.
    fingersTo(svg, [200.2, 300], [600.2, 300]);
    expect(diagram.viewport().x).toBeCloseTo(pinched.x, 0);
    expect(stage.style.transform).not.toBe('');
    vi.advanceTimersByTime(PINCH_SETTLE_MS);
    expect(stage.style.transform).toBe('');
    expect(root.getAttribute('transform')).toMatch(/^translate\(-399\.8/);
  });
});

describe('the calls of the host that move the view', () => {
  // The object `r` lies at (500, 40) and is 120 by 55; the screen shows 800 by 600.
  it.each([
    ['left', 900, 67.5, 1, 0],
    ['right', 220, 67.5, -1, 0],
    ['top', 560, 340, 0, 1],
    ['bottom', 560, -205, 0, -1],
  ] as const)(
    'reveal an object that is cut off at the %s, and leave one that just fits',
    (_, x, y, dx, dy) => {
      const { diagram } = mount();
      diagram.panTo({ x, y });
      const fits = diagram.viewport();
      diagram.reveal('r');
      expect(diagram.viewport()).toEqual(fits);
      diagram.panTo({ x: x + dx, y: y + dy });
      diagram.reveal('r');
      expect(diagram.viewport()).toEqual({ x: 400 - 560, y: 300 - 67.5, k: 1 });
    },
  );

  it('zoom no further out than the smallest scale', () => {
    const { diagram } = mount();
    diagram.zoomTo(MIN_SCALE / 100);
    expect(diagram.viewport().k).toBe(MIN_SCALE);
  });

  it('fit the whole view into the width and the height of the host', () => {
    const extent = sceneExtent(scene);
    const wide = mount({}, 2000, 200);
    wide.diagram.fit();
    expect(wide.diagram.viewport()).toEqual(fitViewport(extent, 2000, 200));
    wide.diagram.destroy();
    const high = mount({}, 200, 2000);
    high.diagram.fit();
    expect(high.diagram.viewport()).toEqual(fitViewport(extent, 200, 2000));
    expect(high.diagram.viewport()).not.toEqual(wide.diagram.viewport());
  });
});
