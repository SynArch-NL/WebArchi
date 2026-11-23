// @vitest-environment happy-dom

// The touch gestures of the engine (touch-shell-plan §2.9, issue #169): the pure parts of
// `touch.ts`, and the gestures of `dom.ts` from sequences of pointer events of a finger, a pen,
// and a mouse.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  APPROXIMATE_MEASURE,
  buildScene,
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
  connectHandlePosition,
  isDoubleTap,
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
afterEach(() => {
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
    const { diagram, changes } = mount({ onLongPress: (press) => presses.push(press) });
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
