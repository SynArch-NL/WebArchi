// @vitest-environment happy-dom

// The touch gestures of the engine (touch-shell-plan §2.9, issue #169): the pure parts of
// `touch.ts`, and the gestures of `dom.ts` from sequences of pointer events of a finger, a pen,
// and a mouse.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  APPROXIMATE_MEASURE,
  bendpointFrom,
  buildScene,
  endReferences,
  withBendpoints,
  type Scene,
  type SceneConcept,
  type ViewNode,
} from '@webarchi/notation';

import {
  CONNECT_HANDLE_OFFSET,
  DOUBLE_TAP_MS,
  LONG_PRESS_MS,
  MAX_SCALE,
  MIN_SCALE,
  beyondRest,
  bendpointHandleAt,
  bendpointHandles,
  connectHandlePosition,
  endHandleAt,
  handleAt,
  isDoubleTap,
  labelBox,
  mountDiagram,
  pinchViewport,
  showsHandle,
  type ConnectHandleGesture,
  type Diagram,
  type DiagramOptions,
  type DiagramPress,
  type DiagramTarget,
  type TouchOptions,
} from '../src/index.ts';

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

const CONCEPTS: ReadonlyMap<string, SceneConcept> = new Map([
  ['actor', { type: 'BusinessActor', name: 'Customer' }],
  ['role', { type: 'BusinessRole', name: 'Insurant' }],
  ['service', { type: 'BusinessService', name: 'Claims' }],
  ['serves', { type: 'ServingRelationship', name: '' }],
]);

function element(
  id: string,
  archimateElement: string,
  bounds: ReturnType<typeof at>,
  extra: Partial<ViewNode> = {},
): ViewNode {
  return { eClass: 'DiagramModelArchimateObject', id, archimateElement, bounds, ...extra };
}

// In happy-dom the diagram lies at (0, 0) and is not zoomed, so client and model points agree.
// The service serves the role along a vertical line at x = 560, from y = 300 up to y = 95.
const scene: Scene = buildScene(
  {
    id: 'v',
    children: [
      element('a', 'actor', at(0, 0, 300, 200)),
      element('r', 'role', at(500, 40, 120, 55)),
      element('s', 'service', at(500, 300, 120, 55), {
        sourceConnections: [
          {
            eClass: 'DiagramModelArchimateConnection',
            id: 'c',
            source: 's',
            target: 'r',
            archimateRelationship: 'serves',
          },
        ],
      }),
    ],
  },
  CONCEPTS,
  APPROXIMATE_MEASURE,
);

let mounted: Diagram | undefined;
// A frame comes at once here, so that every pointer move is handled as it is sent; the moves taken
// together per frame have tests of their own (frames.test.ts).
beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    run(performance.now());
    return 0;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  mounted?.destroy();
  mounted = undefined;
  vi.useRealTimers();
});

function mount(touch: TouchOptions, extra: Partial<DiagramOptions> = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const changes: Scene[] = [];
  const selections: DiagramTarget[][] = [];
  mounted = mountDiagram(host, scene, {
    connectRules: {
      canStart: (id) => id === 's',
      canConnect: (_source, target) => target === 'r',
    },
    onChange: (changed) => changes.push(changed),
    grid: { size: 12, snap: false, visible: false, guides: false },
    touch,
    ...extra,
  });
  const diagram = mounted;
  const layers = [...(diagram.svg.firstElementChild?.children ?? [])];
  return {
    diagram,
    changes,
    selections,
    objects: layers[0],
    feedback: layers[2],
    selectionLayer: layers[3],
  };
}

type Kind = 'touch' | 'pen' | 'mouse';

function fire(
  diagram: Diagram,
  type: string,
  x: number,
  y: number,
  pointerType: Kind = 'touch',
  pointerId = 1,
) {
  diagram.svg.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId,
      pointerType,
      isPrimary: pointerId === 1,
      button: 0,
      clientX: x,
      clientY: y,
    }),
  );
}

/** A press, a move in steps, and a release of one pointer. */
function dragWith(
  diagram: Diagram,
  from: { x: number; y: number },
  to: { x: number; y: number },
  pointerType: Kind = 'touch',
) {
  fire(diagram, 'pointerdown', from.x, from.y, pointerType);
  for (let step = 1; step <= 4; step += 1) {
    fire(
      diagram,
      'pointermove',
      from.x + ((to.x - from.x) * step) / 4,
      from.y + ((to.y - from.y) * step) / 4,
      pointerType,
    );
  }
  fire(diagram, 'pointerup', to.x, to.y, pointerType);
}

const tap = (diagram: Diagram, x: number, y: number, pointerType: Kind = 'touch') => {
  fire(diagram, 'pointerdown', x, y, pointerType);
  fire(diagram, 'pointerup', x, y, pointerType);
};

const transformOf = (objects: Element | undefined, index: number) =>
  objects?.children[index]?.getAttribute('transform');

describe('the pure parts of touch', () => {
  it('tells a pinch that moves on from fingers at rest (#267)', () => {
    const view = { x: -750, y: -500, k: 2 };
    const between = { x: 750, y: 500 };
    // A finger's jitter of a third of a pixel: the point between them moves by a sixth, and the scale
    // by a little, though the view's own place moves by more than a pixel for it.
    const jitter = { x: 750 - 750 * 2 * 0.9985 + 0.15, y: 500 - 500 * 2 * 0.9985, k: 2 * 0.9985 };
    expect(Math.abs(jitter.x - view.x)).toBeGreaterThan(1);
    expect(beyondRest(view, jitter, between)).toBe(false);
    // Two pixels of the place, or two hundredths of the scale, are a move on.
    expect(beyondRest(view, { ...view, x: view.x + 2 }, between)).toBe(true);
    expect(beyondRest(view, { x: 750 - 750 * 2.04, y: 500 - 500 * 2.04, k: 2.04 }, between)).toBe(
      true,
    );
  });

  it('pinches around the centre of the fingers, within the limits of the scale', () => {
    const start = {
      viewport: { x: 10, y: 20, k: 1 },
      a: { x: 100, y: 100 },
      b: { x: 200, y: 100 },
    };
    // Twice as far apart, and their centre 50 to the right: the model point (140, 80) under the
    // first centre (150, 100) lies under the new centre (200, 100) at twice the scale.
    expect(pinchViewport(start, { x: 100, y: 100 }, { x: 300, y: 100 })).toEqual({
      x: 200 - 140 * 2,
      y: 100 - 80 * 2,
      k: 2,
    });
    expect(pinchViewport(start, { x: 0, y: 0 }, { x: 10_000, y: 0 }).k).toBe(MAX_SCALE);
    expect(pinchViewport(start, { x: 150, y: 100 }, { x: 150.001, y: 100 }).k).toBe(MIN_SCALE);
    // Fingers on one spot keep the scale.
    expect(pinchViewport(start, { x: 5, y: 5 }, { x: 5, y: 5 }).k).toBe(1);
  });

  it('takes a second tap soon and near enough as a double tap', () => {
    const first = { time: 1000, at: { x: 100, y: 100 } };
    expect(isDoubleTap(first, { time: 1000 + DOUBLE_TAP_MS, at: { x: 120, y: 120 } })).toBe(true);
    expect(isDoubleTap(first, { time: 1001 + DOUBLE_TAP_MS, at: { x: 100, y: 100 } })).toBe(false);
    expect(isDoubleTap(first, { time: 1100, at: { x: 131, y: 100 } })).toBe(false);
    expect(isDoubleTap(undefined, first)).toBe(false);
  });

  it('leaves out the side handles that large targets would make overlap the corners', () => {
    const small = at(0, 0, 120, 55);
    expect(showsHandle('n', small, 1, true)).toBe(true);
    expect(showsHandle('e', small, 1, true)).toBe(false);
    expect(showsHandle('ne', small, 1, true)).toBe(true);
    expect(showsHandle('e', small, 2, true)).toBe(true);
    expect(showsHandle('e', small, 1, false)).toBe(true);
  });

  it('puts the connect handle beside an object and across the middle of a line', () => {
    expect(connectHandlePosition(scene, 'r', 1)).toEqual({
      x: 620 + CONNECT_HANDLE_OFFSET,
      y: 40 - CONNECT_HANDLE_OFFSET,
    });
    expect(connectHandlePosition(scene, 'r', 2)).toEqual({
      x: 620 + CONNECT_HANDLE_OFFSET / 2,
      y: 40 - CONNECT_HANDLE_OFFSET / 2,
    });
    // The line is vertical, so the handle lies to its right.
    const line = scene.connections[0]?.points ?? [];
    const position = connectHandlePosition(scene, 'c', 1);
    expect(position?.x).toBeCloseTo((line[0]?.x ?? 0) + CONNECT_HANDLE_OFFSET);
    expect(connectHandlePosition(scene, 'missing', 1)).toBeUndefined();
  });
});

describe('the touch gestures of the engine', () => {
  it('pinches with two fingers around their centre, and moves the view with them', () => {
    const { diagram } = mount({ pinch: true });
    fire(diagram, 'pointerdown', 700, 500, 'touch', 1);
    fire(diagram, 'pointerdown', 800, 500, 'touch', 2);
    fire(diagram, 'pointermove', 900, 500, 'touch', 2);
    // Twice as far apart, centred at (800, 500): the model point (750, 500) lies there.
    expect(diagram.viewport()).toEqual({ x: 800 - 750 * 2, y: 500 - 500 * 2, k: 2 });
    fire(diagram, 'pointermove', 750, 500, 'touch', 1);
    // 150 apart, centred at (825, 500).
    const { x, y, k } = diagram.viewport();
    expect(k).toBeCloseTo(1.5);
    expect(x).toBeCloseTo(825 - 750 * 1.5);
    expect(y).toBeCloseTo(500 - 500 * 1.5);
    fire(diagram, 'pointerup', 750, 500, 'touch', 1);
    fire(diagram, 'pointerup', 900, 500, 'touch', 2);
    expect(diagram.selection().ids).toEqual([]);
  });

  it('ends a drag of one finger when a second one comes, and moves nothing', () => {
    const { diagram, changes, objects } = mount({ pinch: true });
    const before = transformOf(objects, 1);
    fire(diagram, 'pointerdown', 560, 60, 'touch', 1);
    fire(diagram, 'pointermove', 600, 90, 'touch', 1);
    expect(transformOf(objects, 1)).not.toBe(before);
    fire(diagram, 'pointerdown', 700, 500, 'touch', 2);
    expect(transformOf(objects, 1)).toBe(before);
    fire(diagram, 'pointerup', 600, 90, 'touch', 1);
    // One finger left of the pinch starts nothing.
    fire(diagram, 'pointermove', 720, 520, 'touch', 2);
    fire(diagram, 'pointerup', 720, 520, 'touch', 2);
    expect(transformOf(objects, 1)).toBe(before);
    expect(diagram.viewport()).toEqual({ x: 0, y: 0, k: 1 });
    expect(changes).toHaveLength(0);
    // Once all fingers are lifted, a finger drags again.
    dragWith(diagram, { x: 560, y: 60 }, { x: 580, y: 60 });
    expect(changes).toHaveLength(1);
  });

  it('without the pinch, two fingers do not zoom', () => {
    const { diagram } = mount({});
    fire(diagram, 'pointerdown', 700, 500, 'touch', 1);
    fire(diagram, 'pointerdown', 800, 500, 'touch', 2);
    fire(diagram, 'pointermove', 900, 500, 'touch', 2);
    expect(diagram.viewport().k).toBe(1);
  });

  it('reports a long press with what lies under it, and leaves the rest of it out', () => {
    vi.useFakeTimers();
    const presses: DiagramPress[] = [];
    // With large targets, as the touch shell has them, a finger's jitter starts no drag.
    const { diagram, changes } = mount({
      largeTargets: true,
      onLongPress: (press) => presses.push(press),
    });
    fire(diagram, 'pointerdown', 560, 60);
    fire(diagram, 'pointermove', 565, 64);
    vi.advanceTimersByTime(LONG_PRESS_MS - 1);
    expect(presses).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(presses).toEqual([
      { target: { id: 'r', kind: 'object' }, at: { x: 560, y: 60 }, client: { x: 560, y: 60 } },
    ]);
    fire(diagram, 'pointermove', 640, 120);
    fire(diagram, 'pointerup', 640, 120);
    expect(changes).toHaveLength(0);
    expect(diagram.scene().objects[1]?.bounds).toEqual(at(500, 40, 120, 55));
  });

  it('reports no long press once a drag has started, even within the tolerance of a tap', () => {
    vi.useFakeTimers();
    const presses: DiagramPress[] = [];
    const { diagram, changes } = mount({ onLongPress: (press) => presses.push(press) });
    // Without large targets a finger's drag starts at once: a small move held still stays a move.
    fire(diagram, 'pointerdown', 560, 60);
    fire(diagram, 'pointermove', 566, 60);
    vi.advanceTimersByTime(LONG_PRESS_MS * 2);
    fire(diagram, 'pointerup', 566, 60);
    expect(presses).toHaveLength(0);
    expect(changes[0]?.objects[1]?.bounds.x).toBe(506);
  });

  it('reports no long press after a move beyond a tap, a release, or of a mouse', () => {
    vi.useFakeTimers();
    const presses: DiagramPress[] = [];
    const { diagram } = mount({ onLongPress: (press) => presses.push(press) });
    fire(diagram, 'pointerdown', 700, 500);
    fire(diagram, 'pointermove', 711, 500);
    vi.advanceTimersByTime(LONG_PRESS_MS * 2);
    fire(diagram, 'pointerup', 711, 500);
    tap(diagram, 700, 500);
    vi.advanceTimersByTime(LONG_PRESS_MS * 2);
    fire(diagram, 'pointerdown', 700, 500, 'mouse');
    vi.advanceTimersByTime(LONG_PRESS_MS * 2);
    fire(diagram, 'pointerup', 700, 500, 'mouse');
    fire(diagram, 'pointerdown', 700, 500, 'pen');
    vi.advanceTimersByTime(LONG_PRESS_MS);
    fire(diagram, 'pointerup', 700, 500, 'pen');
    expect(presses.map((press) => press.target)).toEqual([undefined]);
  });

  it('reports a double tap of a finger, and not two taps too slow, too far, or of a mouse', () => {
    vi.useFakeTimers();
    const taps: DiagramPress[] = [];
    const { diagram } = mount({ onDoubleTap: (press) => taps.push(press) });
    tap(diagram, 700, 500);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    tap(diagram, 705, 505);
    expect(taps).toEqual([
      { target: undefined, at: { x: 705, y: 505 }, client: { x: 705, y: 505 } },
    ]);
    tap(diagram, 700, 500);
    vi.advanceTimersByTime(DOUBLE_TAP_MS + 1);
    tap(diagram, 700, 500);
    vi.advanceTimersByTime(DOUBLE_TAP_MS + 1);
    tap(diagram, 700, 500);
    tap(diagram, 740, 500);
    vi.advanceTimersByTime(DOUBLE_TAP_MS + 1);
    tap(diagram, 560, 60, 'mouse');
    tap(diagram, 560, 60, 'mouse');
    expect(taps).toHaveLength(1);
    vi.advanceTimersByTime(DOUBLE_TAP_MS + 1);
    tap(diagram, 560, 60, 'pen');
    tap(diagram, 560, 60, 'pen');
    expect(taps.at(-1)?.target).toEqual({ id: 'r', kind: 'object' });
  });

  it("leaves a finger's double click out when it reports the double tap", () => {
    const opened: DiagramTarget[] = [];
    const { diagram } = mount(
      { onDoubleTap: () => undefined },
      { onOpen: (target) => opened.push(target) },
    );
    // Away from the label, so that the double click opens and does not edit.
    const doubleClick = () =>
      diagram.svg.dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true, button: 0, clientX: 510, clientY: 90 }),
      );
    tap(diagram, 510, 90);
    doubleClick();
    expect(opened).toHaveLength(0);
    tap(diagram, 510, 90, 'mouse');
    doubleClick();
    expect(opened).toEqual([{ id: 'r', kind: 'object' }]);
  });

  it('moves the view with a finger from the background or what is not selected, and taps select', () => {
    const { diagram, changes, objects } = mount({ panOnDrag: true });
    dragWith(diagram, { x: 700, y: 500 }, { x: 640, y: 470 });
    expect(diagram.viewport()).toEqual({ x: -60, y: -30, k: 1 });
    expect(diagram.selection().ids).toEqual([]);
    const before = transformOf(objects, 1);
    // The window's (520, 60) is the model's (580, 90), on the role.
    dragWith(diagram, { x: 520, y: 60 }, { x: 560, y: 100 });
    expect(diagram.viewport()).toEqual({ x: -20, y: 10, k: 1 });
    expect(transformOf(objects, 1)).toBe(before);
    expect(diagram.selection().ids).toEqual([]);
    // A tap selects on its release; then a drag of the selected object moves it.
    fire(diagram, 'pointerdown', 520, 70);
    expect(diagram.selection().ids).toEqual([]);
    fire(diagram, 'pointerup', 524, 68);
    expect(diagram.selection().ids).toEqual(['r']);
    dragWith(diagram, { x: 520, y: 70 }, { x: 560, y: 70 });
    expect(changes).toHaveLength(1);
    expect(changes[0]?.objects[1]?.bounds.x).toBe(540);
    // A tap on the background selects nothing.
    tap(diagram, 700, 500);
    expect(diagram.selection().ids).toEqual([]);
  });

  it('keeps the marquee and the drag of a mouse, and pans for a reader with a finger', () => {
    const { diagram } = mount({ panOnDrag: true });
    dragWith(diagram, { x: 480, y: 20 }, { x: 640, y: 120 }, 'mouse');
    expect(diagram.selection().ids).toEqual(['r']);
    expect(diagram.viewport()).toEqual({ x: 0, y: 0, k: 1 });
    mounted?.destroy();
    const selected: (DiagramTarget | undefined)[] = [];
    const reader = mount(
      { panOnDrag: true },
      { readOnly: true, onSelect: (target) => selected.push(target) },
    );
    dragWith(reader.diagram, { x: 560, y: 60 }, { x: 600, y: 60 });
    expect(reader.diagram.viewport()).toEqual({ x: 40, y: 0, k: 1 });
    expect(selected).toEqual([]);
    tap(reader.diagram, 560, 60);
    tap(reader.diagram, 700, 500);
    expect(selected).toEqual([{ id: 'r', kind: 'object' }, undefined]);
    expect(transformOf(reader.objects, 1)).toBe('translate(500 40)');
  });

  it('gives a finger large handles and hit areas, and a mouse those of a mouse', () => {
    const { diagram, changes, selectionLayer } = mount({ largeTargets: true });
    // 10 pixels beside the line: a finger selects the connection, a mouse misses it.
    tap(diagram, 570, 200, 'mouse');
    expect(diagram.selection().ids).toEqual([]);
    tap(diagram, 570, 200);
    expect(diagram.selection().ids).toEqual(['c']);
    diagram.select(['r']);
    const handles = selectionLayer?.querySelectorAll('[data-handle]') ?? [];
    // The role is 55 high, too low for the handles of its sides; its corners and its top and
    // bottom handles stay, drawn at 10 pixels.
    expect(handles).toHaveLength(6);
    expect(handles[0]?.getAttribute('width')).toBe('10');
    // 15 pixels from the bottom right corner: a finger resizes, a mouse does not reach it.
    dragWith(diagram, { x: 635, y: 110 }, { x: 665, y: 140 }, 'mouse');
    expect(changes).toHaveLength(0);
    diagram.select(['r']);
    // A finger's jitter, within the tolerance of a tap, resizes nothing.
    dragWith(diagram, { x: 635, y: 110 }, { x: 639, y: 113 });
    expect(changes).toHaveLength(0);
    dragWith(diagram, { x: 635, y: 110 }, { x: 665, y: 140 });
    expect(changes[0]?.objects[1]?.bounds).toEqual(at(500, 40, 150, 85));
  });

  it('starts a drag of a finger only beyond the tolerance of a tap, with large targets', () => {
    const { diagram, changes } = mount({ largeTargets: true });
    diagram.select(['r']);
    // The press lies 20 pixels inside the top edge, within a finger's reach of the top handle
    // but inside the role, where the handle reaches no further than a mouse's: it drags.
    dragWith(diagram, { x: 560, y: 60 }, { x: 566, y: 64 });
    expect(changes).toHaveLength(0);
    dragWith(diagram, { x: 560, y: 60 }, { x: 590, y: 60 });
    expect(changes[0]?.objects[1]?.bounds.x).toBe(530);
    // A mouse moves at once, as before.
    dragWith(diagram, { x: 560, y: 60 }, { x: 562, y: 60 }, 'mouse');
    expect(changes).toHaveLength(2);
  });

  it('draws the connect handle where a connection may start, and reports its tap and drag', () => {
    const gestures: ConnectHandleGesture[] = [];
    const { diagram, selectionLayer, feedback } = mount({
      onConnectHandle: (gesture) => gestures.push(gesture),
    });
    const handle = () => selectionLayer?.querySelector('[data-connect-handle]');
    diagram.select(['r']);
    expect(handle()).toBeNull();
    diagram.select(['s']);
    expect(handle()?.getAttribute('data-connect-handle')).toBe('s');
    const plus = { x: 620 + CONNECT_HANDLE_OFFSET, y: 300 - CONNECT_HANDLE_OFFSET };
    tap(diagram, plus.x, plus.y, 'mouse');
    fire(diagram, 'pointerdown', plus.x, plus.y);
    fire(diagram, 'pointermove', 580, 70);
    expect(feedback?.querySelector('[data-connect-target="r"]')).not.toBeNull();
    fire(diagram, 'pointerup', 580, 70);
    dragWith(diagram, plus, { x: 800, y: 500 });
    dragWith(diagram, plus, { x: 150, y: 100 });
    expect(gestures).toEqual([
      { kind: 'tap', sourceId: 's' },
      {
        kind: 'drag',
        sourceId: 's',
        targetId: 'r',
        allowed: true,
        at: { x: 580, y: 70 },
        client: { x: 580, y: 70 },
      },
      {
        kind: 'drag',
        sourceId: 's',
        allowed: false,
        at: { x: 800, y: 500 },
        client: { x: 800, y: 500 },
      },
      {
        kind: 'drag',
        sourceId: 's',
        targetId: 'a',
        allowed: false,
        at: { x: 150, y: 100 },
        client: { x: 150, y: 100 },
      },
    ]);
    expect(diagram.selection().ids).toEqual(['s']);
    diagram.setFrozen(true);
    expect(handle()).toBeNull();
    diagram.setFrozen(false);
    diagram.setTouch({});
    expect(handle()).toBeNull();
  });
});

describe('the touch gestures after the review of #181', () => {
  it('lets a finger reach a handle of the selection that lies nearer than the connect handle', () => {
    const gestures: ConnectHandleGesture[] = [];
    const { diagram, changes } = mount(
      { largeTargets: true, onConnectHandle: (gesture) => gestures.push(gesture) },
      {
        connectRules: {
          canStart: (id) => id === 'c',
          canConnect: () => false,
        },
      },
    );
    diagram.select(['c']);
    const [from, to] = scene.connections[0]?.points ?? [];
    const middle = {
      x: ((from?.x ?? 0) + (to?.x ?? 0)) / 2,
      y: ((from?.y ?? 0) + (to?.y ?? 0)) / 2,
    };
    const plus = connectHandlePosition(scene, 'c', 1) ?? { x: 0, y: 0 };
    // Both lie within a finger's reach of the middle; the creation handle under it is nearer.
    expect(Math.hypot(plus.x - middle.x, plus.y - middle.y)).toBeLessThan(22);
    dragWith(diagram, middle, { x: middle.x - 60, y: middle.y });
    expect(changes[0]?.connections[0]?.bendpoints).toHaveLength(1);
    expect(gestures).toHaveLength(0);
    diagram.update(scene);
    diagram.select(['c']);
    tap(diagram, plus.x, plus.y);
    expect(gestures).toEqual([{ kind: 'tap', sourceId: 'c' }]);
  });

  it('forgets a finger whose capture was lost without its release', () => {
    const { diagram, changes } = mount({ pinch: true });
    fire(diagram, 'pointerdown', 700, 500, 'touch', 1);
    diagram.svg.dispatchEvent(
      new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 1, pointerType: 'touch' }),
    );
    // The next finger is alone: it drags, and does not pinch with the lost one.
    fire(diagram, 'pointerdown', 560, 60, 'touch', 2);
    fire(diagram, 'pointermove', 600, 60, 'touch', 2);
    fire(diagram, 'pointerup', 600, 60, 'touch', 2);
    expect(diagram.viewport().k).toBe(1);
    expect(changes[0]?.objects[1]?.bounds.x).toBe(540);
  });

  it('forgets the long press of a finger that is gone, or of a diagram that is', () => {
    vi.useFakeTimers();
    const presses: DiagramPress[] = [];
    const { diagram } = mount({ onLongPress: (press) => presses.push(press) });
    // On the connection, which it selects: a press that begins no gesture.
    fire(diagram, 'pointerdown', 560, 240);
    fire(diagram, 'pointercancel', 560, 240);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(presses).toHaveLength(0);
    fire(diagram, 'pointerdown', 560, 60, 'touch', 2);
    diagram.destroy();
    mounted = undefined;
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(presses).toHaveLength(0);
  });

  it("leaves the label's edit to a shell that takes a finger's double tap", () => {
    const edits: DiagramTarget[] = [];
    const taps: DiagramPress[] = [];
    const { diagram } = mount(
      { onDoubleTap: (press) => taps.push(press) },
      { onEdit: (target) => edits.push(target) },
    );
    const role = scene.objects[1];
    const box = role === undefined ? at(0, 0, 0, 0) : labelBox(scene, role);
    const label = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    tap(diagram, label.x, label.y);
    tap(diagram, label.x, label.y);
    expect(taps.map((press) => press.target)).toEqual([{ id: 'r', kind: 'object' }]);
    expect(edits).toHaveLength(0);
    // A mouse's click on the label of the selected role edits it, as before.
    tap(diagram, label.x, label.y, 'mouse');
    expect(edits).toEqual([{ id: 'r', kind: 'object' }]);
  });

  it('undoes what the first finger selected when a pinch takes its place', () => {
    const { diagram } = mount({ pinch: true });
    diagram.select(['s']);
    fire(diagram, 'pointerdown', 560, 60, 'touch', 1);
    expect(diagram.selection().ids).toEqual(['r']);
    fire(diagram, 'pointerdown', 700, 500, 'touch', 2);
    expect(diagram.selection().ids).toEqual(['s']);
    fire(diagram, 'pointerup', 560, 60, 'touch', 1);
    fire(diagram, 'pointerup', 700, 500, 'touch', 2);
    mounted?.destroy();
    const selected: (DiagramTarget | undefined)[] = [];
    const reader = mount({ pinch: true }, { readOnly: true, onSelect: (t) => selected.push(t) });
    reader.diagram.select(['s']);
    fire(reader.diagram, 'pointerdown', 560, 60, 'touch', 1);
    fire(reader.diagram, 'pointerdown', 700, 500, 'touch', 2);
    expect(selected).toEqual([
      { id: 'r', kind: 'object' },
      { id: 's', kind: 'object' },
    ]);
    fire(reader.diagram, 'pointerup', 560, 60, 'touch', 1);
    fire(reader.diagram, 'pointerup', 700, 500, 'touch', 2);
    mounted?.destroy();
    // Read-only without `onSelect`, the selection tool stays (#300): the first finger selected by
    // it, and the pinch puts the selection back as for an editor.
    const withTool = mount({ pinch: true }, { readOnly: true });
    withTool.diagram.select(['s']);
    fire(withTool.diagram, 'pointerdown', 560, 60, 'touch', 1);
    expect(withTool.diagram.selection().ids).toEqual(['r']);
    fire(withTool.diagram, 'pointerdown', 700, 500, 'touch', 2);
    expect(withTool.diagram.selection().ids).toEqual(['s']);
  });

  it('takes a new gesture of a pointer after its long press and a pinch', () => {
    vi.useFakeTimers();
    const presses: DiagramPress[] = [];
    const { diagram, changes } = mount({
      pinch: true,
      largeTargets: true,
      onLongPress: (press) => presses.push(press),
    });
    fire(diagram, 'pointerdown', 700, 500, 'touch', 1);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(presses).toHaveLength(1);
    fire(diagram, 'pointerdown', 800, 500, 'touch', 2);
    fire(diagram, 'pointerup', 700, 500, 'touch', 1);
    fire(diagram, 'pointerup', 800, 500, 'touch', 2);
    dragWith(diagram, { x: 560, y: 60 }, { x: 600, y: 60 });
    expect(changes[0]?.objects[1]?.bounds.x).toBe(540);
  });

  it('decides a press on the connect handle by what is drawn', () => {
    let starts = true;
    const gestures: ConnectHandleGesture[] = [];
    const touch = { onConnectHandle: (gesture: ConnectHandleGesture) => gestures.push(gesture) };
    const { diagram, selectionLayer } = mount(touch, {
      connectRules: { canStart: (id) => starts && id === 's', canConnect: () => false },
    });
    diagram.select(['s']);
    const plus = connectHandlePosition(scene, 's', 1) ?? { x: 0, y: 0 };
    starts = false;
    tap(diagram, plus.x, plus.y, 'mouse');
    expect(gestures).toEqual([{ kind: 'tap', sourceId: 's' }]);
    diagram.setTouch(touch);
    expect(selectionLayer?.querySelector('[data-connect-handle]')).toBeNull();
    tap(diagram, plus.x, plus.y, 'mouse');
    expect(gestures).toHaveLength(1);
  });

  it('shows the connect handle of what is selected once the rules let it, and takes it away (#575)', () => {
    let starts = false;
    const { diagram, selectionLayer } = mount(
      { onConnectHandle: () => undefined },
      { connectRules: { canStart: () => starts, canConnect: () => false } },
    );
    const handleOf = () =>
      selectionLayer?.querySelector('[data-connect-handle]')?.getAttribute('data-connect-handle') ??
      undefined;
    diagram.select(['s']);
    expect(handleOf()).toBeUndefined();
    starts = true;
    diagram.rulesChanged();
    expect(handleOf()).toBe('s');
    expect(diagram.selection().ids).toEqual(['s']);
    starts = false;
    diagram.rulesChanged();
    expect(handleOf()).toBeUndefined();
  });

  it('goes on with a long press when the rules change meanwhile (#575)', () => {
    vi.useFakeTimers();
    const presses: DiagramPress[] = [];
    const { diagram } = mount({ onLongPress: (press) => presses.push(press) });
    fire(diagram, 'pointerdown', 560, 320);
    diagram.rulesChanged();
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(presses).toMatchObject([{ target: { id: 's' } }]);
  });
});

describe('the touch gestures after the external review of #181', () => {
  it('ends a pinch when the gesture is cancelled, and the fingers start nothing until lifted', () => {
    const { diagram } = mount({ pinch: true });
    fire(diagram, 'pointerdown', 700, 500, 'touch', 1);
    fire(diagram, 'pointerdown', 800, 500, 'touch', 2);
    fire(diagram, 'pointermove', 900, 500, 'touch', 2);
    const pinched = diagram.viewport();
    expect(pinched.k).toBe(2);
    diagram.cancel();
    fire(diagram, 'pointermove', 1000, 500, 'touch', 2);
    fire(diagram, 'pointermove', 650, 500, 'touch', 1);
    expect(diagram.viewport()).toEqual(pinched);
    fire(diagram, 'pointerup', 650, 500, 'touch', 1);
    fire(diagram, 'pointerup', 1000, 500, 'touch', 2);
    // setMode and setFrozen cancel it as well.
    fire(diagram, 'pointerdown', 700, 500, 'touch', 1);
    fire(diagram, 'pointerdown', 800, 500, 'touch', 2);
    diagram.setMode('select');
    fire(diagram, 'pointermove', 900, 500, 'touch', 2);
    expect(diagram.viewport()).toEqual(pinched);
  });

  it('ends a pinch when the browser takes one of its fingers or a third one away', () => {
    for (const gone of [1, 2, 3]) {
      const { diagram } = mount({ pinch: true });
      fire(diagram, 'pointerdown', 700, 500, 'touch', 1);
      fire(diagram, 'pointerdown', 800, 500, 'touch', 2);
      fire(diagram, 'pointerdown', 400, 500, 'touch', 3);
      fire(diagram, 'pointermove', 900, 500, 'touch', 2);
      const pinched = diagram.viewport();
      expect(pinched.k).toBe(2);
      fire(diagram, 'pointercancel', 400, 500, 'touch', gone);
      fire(diagram, 'pointermove', 1000, 500, 'touch', 2);
      fire(diagram, 'pointermove', 650, 500, 'touch', 1);
      expect(diagram.viewport()).toEqual(pinched);
      diagram.destroy();
    }
  });

  it('takes the next tap once the browser took both fingers of a pinch away', () => {
    const { diagram } = mount({ pinch: true });
    fire(diagram, 'pointerdown', 700, 500, 'touch', 1);
    fire(diagram, 'pointerdown', 800, 500, 'touch', 2);
    fire(diagram, 'pointercancel', 700, 500, 'touch', 1);
    fire(diagram, 'pointercancel', 800, 500, 'touch', 2);
    fire(diagram, 'pointerdown', 560, 60, 'touch', 3);
    fire(diagram, 'pointerup', 560, 60, 'touch', 3);
    expect(diagram.selection().ids).toEqual(['r']);
  });

  it('takes no tap on the connect handle as a tap of a double tap', () => {
    const taps: DiagramPress[] = [];
    const gestures: ConnectHandleGesture[] = [];
    const { diagram } = mount({
      onDoubleTap: (press) => taps.push(press),
      onConnectHandle: (gesture) => gestures.push(gesture),
    });
    diagram.select(['s']);
    const plus = connectHandlePosition(scene, 's', 1) ?? { x: 0, y: 0 };
    tap(diagram, plus.x, plus.y);
    tap(diagram, plus.x, plus.y);
    expect(gestures).toHaveLength(2);
    expect(taps).toHaveLength(0);
  });

  it('takes no drag that moved an object as a tap of a double tap', () => {
    vi.useFakeTimers();
    const taps: DiagramPress[] = [];
    const { diagram, changes } = mount({ onDoubleTap: (press) => taps.push(press) });
    // Without large targets a finger's drag moves at once: two short drags are two moves.
    dragWith(diagram, { x: 560, y: 60 }, { x: 565, y: 60 });
    dragWith(diagram, { x: 565, y: 60 }, { x: 570, y: 60 });
    expect(changes).toHaveLength(2);
    expect(taps).toHaveLength(0);
    // Two taps on the moved role are a double tap.
    tap(diagram, 570, 60);
    tap(diagram, 570, 60);
    expect(taps.map((press) => press.target)).toEqual([{ id: 'r', kind: 'object' }]);
  });
});

describe('the touch gestures after the second external review of #181', () => {
  it('takes the nearest of overlapping handles on a small figure', () => {
    const small = buildScene(
      { id: 'v', children: [element('tiny', 'role', at(100, 100, 20, 20))] },
      CONCEPTS,
      APPROXIMATE_MEASURE,
    );
    const selection = { ids: ['tiny'], primary: 'tiny' };
    // Every corner lies within a finger's reach of 22 from the others.
    expect(handleAt(small, selection, { x: 120, y: 120 }, 22)).toEqual({
      id: 'tiny',
      direction: 'se',
    });
    expect(handleAt(small, selection, { x: 99, y: 121 }, 22)?.direction).toBe('sw');
    expect(handleAt(small, selection, { x: 100, y: 100 }, 22)?.direction).toBe('nw');
  });

  it("drags the connect handle onto a connection within a finger's reach of its line", () => {
    const gestures: ConnectHandleGesture[] = [];
    const { diagram } = mount(
      { largeTargets: true, onConnectHandle: (gesture) => gestures.push(gesture) },
      { connectRules: { canStart: (id) => id === 'a', canConnect: (_s, t) => t === 'c' } },
    );
    diagram.select(['a']);
    const plus = connectHandlePosition(scene, 'a', 1) ?? { x: 0, y: 0 };
    // 8 pixels beside the vertical line at x = 560: within a finger's 12, beyond a mouse's 4.
    dragWith(diagram, plus, { x: 568, y: 200 });
    dragWith(diagram, plus, { x: 568, y: 200 }, 'mouse');
    expect(gestures.map((gesture) => gesture.kind === 'drag' && gesture.targetId)).toEqual([
      'c',
      undefined,
    ]);
  });

  it("moves a connection's end onto another connection within a finger's reach", () => {
    const two = buildScene(
      {
        id: 'v',
        children: [
          element('a', 'actor', at(0, 0, 300, 200), {
            sourceConnections: [
              {
                eClass: 'DiagramModelArchimateConnection',
                id: 'other',
                source: 'a',
                target: 'r',
                archimateRelationship: 'serves',
              },
            ],
          }),
          element('r', 'role', at(500, 40, 120, 55)),
          element('s', 'service', at(500, 300, 120, 55), {
            sourceConnections: [
              {
                eClass: 'DiagramModelArchimateConnection',
                id: 'c',
                source: 's',
                target: 'r',
                archimateRelationship: 'serves',
              },
            ],
          }),
        ],
      },
      CONCEPTS,
      APPROXIMATE_MEASURE,
    );
    const moved: { connectionId: string; end: string; componentId: string }[] = [];
    const host = document.createElement('div');
    document.body.append(host);
    mounted = mountDiagram(host, two, {
      onChange: () => undefined,
      canReconnect: (_connection, _end, component) => component === 'other',
      onReconnect: (reconnect) => moved.push(reconnect),
      touch: { largeTargets: true },
    });
    const diagram = mounted;
    const line = two.connections.find((each) => each.id === 'other')?.points ?? [];
    const [start, end] = [line[0] ?? { x: 0, y: 0 }, line.at(-1) ?? { x: 0, y: 0 }];
    // 8 pixels below the middle of the other connection's line.
    const near = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 + 8 };
    const source = two.connections.find((each) => each.id === 'c')?.points[0] ?? { x: 0, y: 0 };
    diagram.select(['c']);
    dragWith(diagram, source, near, 'mouse');
    expect(moved).toHaveLength(0);
    diagram.select(['c']);
    dragWith(diagram, source, near);
    expect(moved).toEqual([{ connectionId: 'c', end: 'source', componentId: 'other' }]);
  });
});

describe('the touch gestures after the third external review of #181', () => {
  const withoutService = buildScene(
    {
      id: 'v',
      children: [
        element('a', 'actor', at(0, 0, 300, 200)),
        element('r', 'role', at(500, 40, 120, 55)),
      ],
    },
    CONCEPTS,
    APPROXIMATE_MEASURE,
  );

  it('ends a press on the connect handle without a report when its source goes', () => {
    const gestures: ConnectHandleGesture[] = [];
    const { diagram, feedback } = mount({ onConnectHandle: (gesture) => gestures.push(gesture) });
    diagram.select(['s']);
    const plus = connectHandlePosition(scene, 's', 1) ?? { x: 0, y: 0 };
    fire(diagram, 'pointerdown', plus.x, plus.y);
    diagram.update(withoutService);
    fire(diagram, 'pointerup', plus.x, plus.y);
    diagram.update(scene);
    diagram.select(['s']);
    fire(diagram, 'pointerdown', plus.x, plus.y);
    fire(diagram, 'pointermove', 580, 70);
    diagram.update(withoutService);
    expect(feedback?.querySelector('[data-connect-line]')).toBeNull();
    fire(diagram, 'pointermove', 590, 70);
    fire(diagram, 'pointerup', 590, 70);
    expect(gestures).toHaveLength(0);
  });

  it('takes no pan as a tap of a double tap, even when it comes back to its start', () => {
    vi.useFakeTimers();
    const taps: DiagramPress[] = [];
    const { diagram } = mount({ panOnDrag: true, onDoubleTap: (press) => taps.push(press) });
    for (let pan = 0; pan < 2; pan += 1) {
      fire(diagram, 'pointerdown', 700, 500);
      fire(diagram, 'pointermove', 740, 500);
      fire(diagram, 'pointermove', 704, 500);
      fire(diagram, 'pointerup', 704, 500);
    }
    expect(taps).toHaveLength(0);
  });

  it('takes a tap on what left the scene since its press as a tap on the background', () => {
    const withoutRole = buildScene(
      { id: 'v', children: [element('a', 'actor', at(0, 0, 300, 200))] },
      CONCEPTS,
      APPROXIMATE_MEASURE,
    );
    const { diagram } = mount({ panOnDrag: true });
    fire(diagram, 'pointerdown', 560, 60);
    diagram.update(withoutRole);
    fire(diagram, 'pointerup', 560, 60);
    expect(diagram.selection().ids).toEqual([]);
    mounted?.destroy();
    const selected: (DiagramTarget | undefined)[] = [];
    const reader = mount(
      { panOnDrag: true },
      { readOnly: true, onSelect: (target) => selected.push(target) },
    );
    fire(reader.diagram, 'pointerdown', 560, 60);
    reader.diagram.update(withoutRole);
    fire(reader.diagram, 'pointerup', 560, 60);
    expect(selected).toEqual([undefined]);
  });

  it('ends a pinch when the touch options no longer allow it', () => {
    const { diagram } = mount({ pinch: true });
    fire(diagram, 'pointerdown', 700, 500, 'touch', 1);
    fire(diagram, 'pointerdown', 800, 500, 'touch', 2);
    diagram.setTouch({});
    fire(diagram, 'pointermove', 900, 500, 'touch', 2);
    expect(diagram.viewport()).toEqual({ x: 0, y: 0, k: 1 });
  });

  it('reports a long press in the select mode only', () => {
    vi.useFakeTimers();
    const presses: DiagramPress[] = [];
    const { diagram } = mount({ onLongPress: (press) => presses.push(press) });
    diagram.setMode('create');
    fire(diagram, 'pointerdown', 700, 500);
    vi.advanceTimersByTime(LONG_PRESS_MS * 2);
    fire(diagram, 'pointerup', 700, 500);
    expect(presses).toHaveLength(0);
  });

  it("limits a finger's reach of a connection's end inside the object it meets", () => {
    const moved: string[] = [];
    const host = document.createElement('div');
    document.body.append(host);
    const changes: Scene[] = [];
    mounted = mountDiagram(host, scene, {
      onChange: (changed) => changes.push(changed),
      canReconnect: () => true,
      onReconnect: (reconnect) => moved.push(reconnect.end),
      touch: { largeTargets: true },
    });
    const diagram = mounted;
    const source = scene.connections[0]?.points[0] ?? { x: 0, y: 0 };
    diagram.select(['c']);
    // 15 pixels inside the service, below the end: the service is dragged, not the end.
    dragWith(diagram, { x: source.x, y: source.y + 15 }, { x: source.x + 40, y: source.y + 15 });
    expect(moved).toHaveLength(0);
    expect(changes[0]?.objects[2]?.bounds.x).toBe(540);
    // 15 pixels outside it, above the end: the end moves.
    diagram.update(scene);
    diagram.select(['c']);
    dragWith(diagram, { x: source.x, y: source.y - 15 }, { x: 150, y: 100 });
    expect(moved).toEqual(['source']);
  });

  it('drops a waiting long press when the touch options change', () => {
    vi.useFakeTimers();
    const presses: DiagramPress[] = [];
    const { diagram, changes } = mount({
      largeTargets: true,
      onLongPress: (press) => presses.push(press),
    });
    fire(diagram, 'pointerdown', 560, 60);
    diagram.setTouch({ largeTargets: true });
    vi.advanceTimersByTime(LONG_PRESS_MS * 2);
    // The press goes on as a drag of the role, which the long press does not cancel.
    fire(diagram, 'pointermove', 600, 60);
    fire(diagram, 'pointerup', 600, 60);
    expect(presses).toHaveLength(0);
    expect(changes[0]?.objects[1]?.bounds.x).toBe(540);
  });
});

describe('the touch gestures after the fourth external review of #181', () => {
  it('takes no press as a tap once it moved beyond a tap, though it ends near its start', () => {
    vi.useFakeTimers();
    const taps: DiagramPress[] = [];
    const { diagram } = mount({ onDoubleTap: (press) => taps.push(press) });
    // Without panOnDrag a finger on the background draws a marquee.
    for (let marquee = 0; marquee < 2; marquee += 1) {
      fire(diagram, 'pointerdown', 700, 500);
      fire(diagram, 'pointermove', 740, 500);
      fire(diagram, 'pointermove', 704, 500);
      fire(diagram, 'pointerup', 704, 500);
    }
    expect(taps).toHaveLength(0);
  });

  it("takes the nearest of a connection's overlapping end handles", () => {
    const selection = { ids: ['c'], primary: 'c' };
    const [source, target] = [
      scene.connections[0]?.points[0] ?? { x: 0, y: 0 },
      scene.connections[0]?.points.at(-1) ?? { x: 0, y: 0 },
    ];
    // Both ends within a reach of 150, the source nearer.
    const between = { x: source.x, y: source.y - 90 };
    expect(Math.abs(between.y - target.y)).toBeLessThanOrEqual(150);
    expect(endHandleAt(scene, selection, between, 150)?.end).toBe('source');
  });

  it('takes the nearest end handle of all selected connections', () => {
    const two = buildScene(
      {
        id: 'v',
        children: [
          element('a', 'actor', at(0, 0, 300, 200), {
            sourceConnections: [
              {
                eClass: 'DiagramModelArchimateConnection',
                id: 'first',
                source: 'a',
                target: 'r',
                archimateRelationship: 'serves',
              },
            ],
          }),
          element('r', 'role', at(500, 40, 120, 55)),
          element('s', 'service', at(500, 300, 120, 55), {
            sourceConnections: [
              {
                eClass: 'DiagramModelArchimateConnection',
                id: 'second',
                source: 's',
                target: 'r',
                archimateRelationship: 'serves',
              },
            ],
          }),
        ],
      },
      CONCEPTS,
      APPROXIMATE_MEASURE,
    );
    const ends = (id: string) => two.connections.find((each) => each.id === id)?.points ?? [];
    const firstTarget = ends('first').at(-1) ?? { x: 0, y: 0 };
    const secondTarget = ends('second').at(-1) ?? { x: 0, y: 0 };
    // Both targets meet the role; a point next to the first's is within reach of both.
    const near = { x: firstTarget.x + 2, y: firstTarget.y };
    expect(Math.abs(near.x - secondTarget.x)).toBeLessThanOrEqual(150);
    // The second is selected last, so it came first before; now the nearer one wins.
    const selection = { ids: ['first', 'second'], primary: 'second' };
    expect(endHandleAt(two, selection, near, 150)?.connectionId).toBe('first');
  });

  it('starts the gesture of the nearest handle of a connection where their reaches overlap', () => {
    const moved: string[] = [];
    const changes: Scene[] = [];
    const host = document.createElement('div');
    document.body.append(host);
    mounted = mountDiagram(host, scene, {
      onChange: (changed) => changes.push(changed),
      canReconnect: () => true,
      onReconnect: (reconnect) => moved.push(reconnect.end),
      touch: { largeTargets: true },
    });
    const diagram = mounted;
    // At a fifth of the size a finger reaches 110 units: the source end and the creation handle in
    // the middle of the line overlap.
    diagram.zoomTo(0.2);
    expect(diagram.viewport()).toEqual({ x: 0, y: 0, k: 0.2 });
    diagram.select(['c']);
    const [source, target] = [
      scene.connections[0]?.points[0] ?? { x: 0, y: 0 },
      scene.connections[0]?.points.at(-1) ?? { x: 0, y: 0 },
    ];
    const middle = { x: (source.x + target.x) / 2, y: (source.y + target.y) / 2 };
    // Nearer to the middle than to the source end, and within reach of both.
    const press = { x: middle.x, y: middle.y + 20 };
    expect(Math.abs(press.y - source.y)).toBeLessThan(110);
    dragWith(
      diagram,
      { x: press.x * 0.2, y: press.y * 0.2 },
      { x: press.x * 0.2 - 20, y: press.y * 0.2 },
    );
    expect(moved).toHaveLength(0);
    expect(changes[0]?.connections[0]?.bendpoints).toHaveLength(1);
  });
});

describe("the nearest handle, after the agent's review of 4913eb0", () => {
  const twoLines = buildScene(
    {
      id: 'v',
      children: [
        element('a', 'actor', at(0, 0, 300, 200), {
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'first',
              source: 'a',
              target: 'r',
              archimateRelationship: 'serves',
            },
          ],
        }),
        element('r', 'role', at(500, 40, 120, 55)),
        element('s', 'service', at(500, 300, 120, 55), {
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'second',
              source: 's',
              target: 'r',
              archimateRelationship: 'serves',
            },
          ],
        }),
      ],
    },
    CONCEPTS,
    APPROXIMATE_MEASURE,
  );
  const handlesOf = (inScene: Scene, id: string) => {
    const connection = inScene.connections.find((each) => each.id === id);
    return connection === undefined ? [] : bendpointHandles(inScene, connection);
  };

  it('takes a nearer creation handle over a move handle, and across selected connections', () => {
    const line = scene.connections[0];
    const references = line === undefined ? undefined : endReferences(scene, line);
    const bent =
      references === undefined
        ? scene
        : withBendpoints(scene, 'c', [
            bendpointFrom(references.from, references.to, { x: 640, y: 200 }),
          ]);
    const create = handlesOf(bent, 'c').find((handle) => handle.kind === 'create');
    const move = handlesOf(bent, 'c').find((handle) => handle.kind === 'move');
    const point = create?.at ?? { x: 0, y: 0 };
    // The move handle lies within the reach too; before, it came first.
    expect(Math.abs(point.x - (move?.at.x ?? 0))).toBeLessThanOrEqual(200);
    expect(bendpointHandleAt(bent, { ids: ['c'], primary: 'c' }, point, 200)).toEqual(create);
    const firstMiddle = handlesOf(twoLines, 'first')[0]?.at ?? { x: 0, y: 0 };
    const selection = { ids: ['first', 'second'], primary: 'second' };
    expect(bendpointHandleAt(twoLines, selection, firstMiddle, 300)?.connectionId).toBe('first');
  });

  it('keeps the old order between equally near handles', () => {
    const [source, target] = [
      scene.connections[0]?.points[0] ?? { x: 0, y: 0 },
      scene.connections[0]?.points.at(-1) ?? { x: 0, y: 0 },
    ];
    const middle = { x: source.x, y: (source.y + target.y) / 2 };
    expect(endHandleAt(scene, { ids: ['c'], primary: 'c' }, middle, 150)?.end).toBe('target');
    const touching = buildScene(
      {
        id: 'v',
        children: [
          element('left', 'role', at(0, 0, 100, 100)),
          element('right', 'role', at(100, 0, 100, 100)),
        ],
      },
      CONCEPTS,
      APPROXIMATE_MEASURE,
    );
    // The corner they share: the last selected object's handle.
    expect(
      handleAt(touching, { ids: ['left', 'right'], primary: 'right' }, { x: 100, y: 0 }, 6),
    ).toEqual({ id: 'right', direction: 'nw' });
  });

  describe('on a view at a tenth of its size, where a mouse reaches 60 units', () => {
    const mountSmall = (reconnects = true) => {
      const moved: string[] = [];
      const changes: Scene[] = [];
      const host = document.createElement('div');
      document.body.append(host);
      mounted = mountDiagram(host, scene, {
        onChange: (changed) => changes.push(changed),
        ...(reconnects
          ? {
              canReconnect: () => true,
              onReconnect: (reconnect: { readonly end: string }) => moved.push(reconnect.end),
            }
          : {}),
      });
      mounted.zoomTo(0.1);
      mounted.select(['r', 'c']);
      return { diagram: mounted, moved, changes };
    };
    const client = (x: number, y: number) => ({ x: x * 0.1, y: y * 0.1 });

    it('resizes where the resize handle is nearer than an end, and shows its cursor', () => {
      const { diagram, moved, changes } = mountSmall();
      // The bottom left corner of the role is 21 away, the end of the line 40.
      const press = client(520, 100);
      fire(diagram, 'pointermove', press.x, press.y, 'mouse');
      expect(diagram.svg.style.cursor).toBe('nesw-resize');
      dragWith(diagram, press, { x: press.x - 2, y: press.y + 2 }, 'mouse');
      expect(moved).toHaveLength(0);
      expect(changes[0]?.objects[1]?.bounds.height).toBeGreaterThan(55);
    });

    it('moves the end where it is nearer than the creation handle', () => {
      const { diagram, moved } = mountSmall();
      // 20 from the source end, outside the service; the middle of the line is 82 away. An end has
      // no cursor of its own, and neither does it show that of the farther handle.
      const press = client(560, 280);
      fire(diagram, 'pointermove', press.x, press.y, 'mouse');
      expect(diagram.svg.style.cursor).toBe('');
      dragWith(diagram, press, client(150, 100), 'mouse');
      expect(moved).toEqual(['source']);
    });

    it('takes an end before a resize handle at the same point', () => {
      const { diagram, moved } = mountSmall();
      // The line's target end meets the middle of the role's bottom edge.
      const end = scene.connections[0]?.points.at(-1) ?? { x: 0, y: 0 };
      const press = client(end.x, end.y);
      fire(diagram, 'pointermove', press.x, press.y, 'mouse');
      expect(diagram.svg.style.cursor).toBe('');
      dragWith(diagram, press, client(150, 100), 'mouse');
      expect(moved).toEqual(['target']);
    });

    it('shows the cursor of the handle that a press takes', () => {
      // Without reconnecting, so that the line's end, which meets the role's bottom handle, is no
      // handle: 43 from that handle, 60 from the creation handle in the line's middle.
      const { diagram, changes } = mountSmall(false);
      const hover = client(560, 138);
      fire(diagram, 'pointermove', hover.x, hover.y, 'mouse');
      expect(diagram.svg.style.cursor).toBe('ns-resize');
      dragWith(diagram, hover, { x: hover.x, y: hover.y + 2 }, 'mouse');
      expect(changes[0]?.objects[1]?.bounds.height).toBeGreaterThan(55);
    });
  });
});

describe('the classic behaviour without touch options', () => {
  let changes: Scene[];
  let diagram: Diagram;
  beforeEach(() => {
    ({ diagram, changes } = mount({}));
  });

  it('takes a finger as the left mouse button: a drag moves at once, the background marquees', () => {
    dragWith(diagram, { x: 560, y: 60 }, { x: 562, y: 61 });
    expect(changes).toHaveLength(1);
    dragWith(diagram, { x: 700, y: 250 }, { x: 480, y: 20 });
    expect(diagram.selection().ids).toEqual(['r']);
    expect(diagram.viewport()).toEqual({ x: 0, y: 0, k: 1 });
  });
});

describe('selecting several, and the double click on the background (#171)', () => {
  it('lets taps of a finger add and take out, and a drag of the selection move it', () => {
    const { diagram, changes } = mount({ panOnDrag: true, multiSelect: true });
    tap(diagram, 560, 60);
    tap(diagram, 560, 320);
    expect(diagram.selection().ids).toEqual(['r', 's']);
    // A drag of a selected object moves the whole selection.
    dragWith(diagram, { x: 560, y: 60 }, { x: 600, y: 60 });
    expect(changes).toHaveLength(1);
    expect(changes[0]?.objects.map((each) => each.bounds.x)).toEqual([0, 540, 540]);
    expect(diagram.selection().ids).toEqual(['r', 's']);
    // A tap on a selected object takes it out.
    tap(diagram, 600, 60);
    expect(diagram.selection().ids).toEqual(['s']);
    // A drag on what is not selected still moves the view.
    dragWith(diagram, { x: 100, y: 100 }, { x: 140, y: 100 });
    expect(diagram.viewport()).toEqual({ x: 40, y: 0, k: 1 });
    expect(changes).toHaveLength(1);
    expect(diagram.selection().ids).toEqual(['s']);
  });

  it('draws a marquee of a finger on the background that adds, and a tap there keeps all', () => {
    const { diagram } = mount({ panOnDrag: true, multiSelect: true });
    tap(diagram, 100, 100);
    expect(diagram.selection().ids).toEqual(['a']);
    dragWith(diagram, { x: 480, y: 20 }, { x: 640, y: 120 });
    expect(diagram.selection().ids).toEqual(['a', 'r']);
    expect(diagram.viewport()).toEqual({ x: 0, y: 0, k: 1 });
    tap(diagram, 700, 500);
    expect(diagram.selection().ids).toEqual(['a', 'r']);
  });

  it('keeps the mouse as it is, and the finger once the option is off', () => {
    const { diagram } = mount({ panOnDrag: true, multiSelect: true });
    tap(diagram, 560, 60, 'mouse');
    tap(diagram, 560, 320, 'mouse');
    expect(diagram.selection().ids).toEqual(['s']);
    diagram.setTouch({ panOnDrag: true });
    tap(diagram, 560, 60);
    expect(diagram.selection().ids).toEqual(['r']);
    dragWith(diagram, { x: 700, y: 500 }, { x: 640, y: 470 });
    expect(diagram.viewport()).toEqual({ x: -60, y: -30, k: 1 });
    expect(diagram.selection().ids).toEqual(['r']);
  });

  it('reports a double click of the mouse on the background, and not on an object', () => {
    const presses: DiagramPress[] = [];
    const opened: DiagramTarget[] = [];
    const { diagram } = mount(
      {},
      { onOpenBackground: (press) => presses.push(press), onOpen: (target) => opened.push(target) },
    );
    const doubleClick = (x: number, y: number) =>
      diagram.svg.dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true, button: 0, clientX: x, clientY: y }),
      );
    tap(diagram, 700, 500, 'mouse');
    doubleClick(700, 500);
    tap(diagram, 510, 90, 'mouse');
    doubleClick(510, 90);
    expect(presses).toEqual([
      { target: undefined, at: { x: 700, y: 500 }, client: { x: 700, y: 500 } },
    ]);
    expect(opened).toEqual([{ id: 'r', kind: 'object' }]);
    diagram.setMode('create');
    doubleClick(700, 500);
    expect(presses).toHaveLength(1);
  });
});
