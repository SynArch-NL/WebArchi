// @vitest-environment happy-dom

// What keeps its size on the screen, at whatever scale the view is shown (ADR-0012, "What always
// holds"; #317): the lines that a gesture draws, and how close a press or a drag has to come. The
// engine reads the scale of the moment for each of them. So a test looks at one diagram at one scale
// and then at another, neither of them that of the mount: a scale that is read once and kept is
// wrong in the first or in the second.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  APPROXIMATE_MEASURE,
  bendpointFrom,
  buildScene,
  endReferences,
  withBendpoints,
  type Point,
  type Scene,
  type SceneConcept,
  type ViewNode,
} from '@webarchi/notation';

import {
  mountDiagram,
  toScreen,
  type Diagram,
  type DiagramMode,
  type DiagramOptions,
} from '../src/index.ts';

const SCALES = [2, 0.5];

const element = (
  id: string,
  [x, y, width, height]: readonly [number, number, number, number],
  extra: Partial<ViewNode> = {},
): ViewNode => ({
  eClass: 'DiagramModelArchimateObject',
  id,
  archimateElement: id,
  bounds: { x, y, width, height },
  ...extra,
});

/** `s` serves `r` along a vertical line at x = 560, from y = 300 up to y = 95. */
const straight: Scene = buildScene(
  {
    id: 'v',
    children: [
      element('a', [0, 0, 300, 200]),
      element('r', [500, 40, 120, 55]),
      element('s', [500, 300, 120, 55], {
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
  new Map<string, SceneConcept>([
    ...['a', 'r', 's'].map((id): [string, SceneConcept] => [
      id,
      { type: 'BusinessActor', name: '' },
    ]),
    ['serves', { type: 'ServingRelationship', name: '' }],
  ]),
  APPROXIMATE_MEASURE,
);
/** The same with three bendpoints: the middle one at (600, 200), its neighbours at x = 560. */
const bent: Scene = (() => {
  const connection = straight.connections[0];
  const references = connection === undefined ? undefined : endReferences(straight, connection);
  if (references === undefined) {
    throw new Error('no connection to bend');
  }
  const { from, to } = references;
  const places = [
    { x: 560, y: 250 },
    { x: 600, y: 200 },
    { x: 560, y: 150 },
  ];
  return withBendpoints(
    straight,
    'c',
    places.map((place) => bendpointFrom(from, to, place)),
  );
})();

/** What a case works with: the diagram, and the pointer in pixels of the screen. */
interface Hand {
  readonly diagram: Diagram;
  /** Where a point of the model is on the screen, and so many pixels right of it and below it. */
  readonly on: (x: number, y: number, right?: number, down?: number) => Point;
  readonly press: (at: Point) => void;
  readonly move: (at: Point) => void;
  readonly release: (at: Point) => void;
  /** Presses, moves, and releases; without a move for a click or a tap. */
  readonly drag: (from: Point, to?: Point) => void;
  /** What the host heard of since the diagram was shown anew (`again`). */
  readonly heard: readonly string[];
}

interface Case {
  readonly scene?: Scene;
  readonly mode?: DiagramMode;
  readonly select?: readonly string[];
  readonly pointerType?: 'touch' | 'mouse';
  /** Its options, which `hear` tells what the host heard of. */
  readonly options?: (hear: (what: string) => void) => Partial<DiagramOptions>;
}

let mounted: Diagram | undefined;
beforeEach(() => {
  // A frame comes at once here; the moves taken together are in `frames.test.ts`.
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
    run();
    return 0;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  mounted?.destroy();
  mounted = undefined;
  document.body.replaceChildren();
});

/** Mounts the diagram of a case, and gives a way to show it anew at a scale. */
function mount({ scene = straight, mode, select = [], pointerType = 'mouse', options }: Case) {
  const host = document.createElement('div');
  document.body.append(host);
  const heard: string[] = [];
  const diagram = mountDiagram(host, scene, {
    grid: { size: 12, snap: false, visible: false, guides: false },
    connectRules: { canStart: () => true, canConnect: () => true },
    onChange: () => undefined,
    onCreate: ({ bounds }) => heard.push(bounds.width === 0 ? 'a click' : 'a size'),
    ...(pointerType === 'touch' ? { touch: { largeTargets: true } } : {}),
    ...options?.((what) => heard.push(what)),
  });
  mounted = diagram;
  if (mode !== undefined) {
    diagram.setMode(mode);
  }
  const fire = (type: string, { x, y }: Point) => {
    diagram.svg.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType,
        clientX: x,
        clientY: y,
      }),
    );
  };
  const hand: Hand = {
    diagram,
    on(x, y, right = 0, down = 0) {
      const place = toScreen(diagram.viewport(), { x, y });
      return { x: place.x + right, y: place.y + down };
    },
    press: (at) => {
      fire('pointerdown', at);
    },
    move: (at) => {
      fire('pointermove', at);
    },
    release: (at) => {
      fire('pointerup', at);
    },
    drag(from, to) {
      hand.press(from);
      if (to !== undefined) {
        hand.move(to);
      }
      hand.release(to ?? from);
    },
    heard,
  };
  /** The scene as it was, with the selection of the case, at a scale. */
  const again = (scale: number) => {
    diagram.update(scene);
    diagram.zoomTo(scale);
    diagram.panTo({ x: 30, y: 20 });
    diagram.select(select);
    heard.length = 0;
  };
  return { ...hand, hand, again };
}

const boundsOf = ({ diagram }: Hand, id: string) =>
  diagram.scene().objects.find((object) => object.id === id)?.bounds;

describe('the lines that a gesture draws', () => {
  interface Drawn extends Case {
    readonly name: string;
    /** Where the gesture begins and where it is, in the model. */
    readonly from: readonly [number, number];
    readonly to: readonly [number, number];
    readonly line: string;
    /** How wide it is on the screen, in pixels, and its dashes. */
    readonly width: number;
    readonly dashes?: readonly number[];
  }
  const drawn: readonly Drawn[] = [
    {
      name: 'a marquee',
      from: [100, 400],
      to: [300, 500],
      line: '[data-marquee]',
      width: 1,
      dashes: [3, 2],
    },
    {
      name: 'the rectangle of a new object',
      mode: 'create',
      from: [100, 400],
      to: [300, 500],
      line: '[data-creation]',
      width: 1,
      dashes: [3, 2],
    },
    {
      name: 'the container that takes a drop',
      from: [560, 60],
      to: [150, 100],
      line: '[data-drop-target="a"]',
      width: 2,
    },
    {
      name: 'a guide',
      options: () => ({ grid: { size: 12, snap: false, visible: false, guides: true } }),
      from: [560, 60],
      to: [560, 460],
      line: '[data-guide="x"]',
      width: 1,
    },
    {
      name: 'the line of a new connection',
      mode: 'connect',
      from: [560, 60],
      to: [400, 400],
      line: '[data-connect-line]',
      width: 1,
    },
    {
      name: 'the object that takes a new connection',
      mode: 'connect',
      from: [560, 60],
      to: [150, 100],
      line: 'rect[data-connect-target="a"]',
      width: 2,
    },
    {
      name: 'the connection that takes a new connection',
      mode: 'connect',
      from: [150, 100],
      to: [560, 200],
      line: 'polyline[data-connect-target="c"]',
      width: 2,
    },
  ];

  it.each(drawn)('are as wide at every scale: $name', (each) => {
    const { diagram, on, press, move, again } = mount(each);
    for (const scale of SCALES) {
      again(scale);
      press(on(...each.from));
      move(on(...each.to));
      const line = diagram.svg.querySelector(each.line);
      const pixels = (name: string) =>
        (line?.getAttribute(name) ?? '')
          .split(' ')
          .filter((length) => length !== '')
          .map((length) => Number(length) * scale);
      expect({
        scale,
        width: pixels('stroke-width'),
        dashes: pixels('stroke-dasharray'),
      }).toEqual({ scale, width: [each.width], dashes: each.dashes ?? [] });
      diagram.cancel();
    }
  });
});

describe('how close a press or a drag has to come', () => {
  interface Reach extends Case {
    readonly name: string;
    /** So many pixels away it still counts, and so many away it does not any more. */
    readonly within: number;
    readonly outside: number;
    /** Does it at so many pixels, and answers whether it counted. */
    readonly counts: (hand: Hand, pixels: number) => boolean;
  }
  /** The corner of `a` at (300, 200) pulled from a place outside it (or inside, below 0). */
  const pullCorner = (hand: Hand, pixels: number) => {
    hand.drag(hand.on(300, 200, pixels, pixels), hand.on(300, 200, pixels + 40, pixels + 40));
    return boundsOf(hand, 'a')?.width !== 300;
  };
  /** The connect handle of `r`, whose centre lies 20 pixels right of its corner and 20 above it. */
  const tapConnectHandle = (hand: Hand, pixels: number) => {
    hand.drag(hand.on(620, 40, 20 + pixels, -20));
    return hand.heard.includes('the connect handle');
  };
  const connects = (hear: (what: string) => void): Partial<DiagramOptions> => ({
    touch: {
      largeTargets: true,
      onConnectHandle: () => {
        hear('the connect handle');
      },
    },
  });
  const reaches: readonly Reach[] = [
    {
      name: 'a press that moves is a click',
      mode: 'create',
      within: 2,
      outside: 4,
      counts(hand, pixels) {
        hand.drag(hand.on(100, 400), hand.on(100, 400, pixels));
        return hand.heard.includes('a click');
      },
    },
    {
      name: 'a dragged object snaps to the edge of another',
      options: () => ({ grid: { size: 12, snap: false, visible: false, guides: true } }),
      within: 4,
      outside: 6,
      counts(hand, pixels) {
        // The left edge of `r` goes to so many pixels beside the right edge of `a`.
        hand.drag(hand.on(560, 60), hand.on(360, 250, pixels));
        return boundsOf(hand, 'r')?.x === 300;
      },
    },
    {
      name: 'a bendpoint goes when it is dragged into line',
      scene: bent,
      select: ['c'],
      within: 6,
      outside: 8,
      counts(hand, pixels) {
        hand.drag(hand.on(600, 200), hand.on(560, 200, pixels));
        return hand.diagram.scene().connections[0]?.bendpoints.length === 2;
      },
    },
    {
      name: 'a finger takes a connection',
      pointerType: 'touch',
      within: 11,
      outside: 13,
      counts(hand, pixels) {
        hand.drag(hand.on(560, 200, pixels));
        return hand.diagram.selection().ids.includes('c');
      },
    },
    {
      name: 'the mouse takes the connect handle',
      select: ['r'],
      options: connects,
      within: 10,
      outside: 12,
      counts: tapConnectHandle,
    },
    {
      name: 'a finger takes the connect handle',
      pointerType: 'touch',
      select: ['r'],
      options: connects,
      within: 21,
      outside: 23,
      counts: tapConnectHandle,
    },
    {
      name: 'the mouse takes a handle of an object',
      select: ['a'],
      within: 5,
      outside: 7,
      counts: pullCorner,
    },
    {
      name: 'a finger takes a handle of an object from outside it',
      pointerType: 'touch',
      select: ['a'],
      within: 21,
      outside: 23,
      counts: pullCorner,
    },
    {
      name: 'a finger takes a handle of an object from inside it',
      pointerType: 'touch',
      select: ['a'],
      within: 5,
      outside: 7,
      counts: (hand, pixels) => pullCorner(hand, -pixels),
    },
    {
      name: 'a finger takes the end of a connection from inside the object there',
      pointerType: 'touch',
      select: ['c'],
      options: (hear) => ({
        canReconnect: () => true,
        onReconnect: ({ end }) => {
          hear(end);
        },
      }),
      within: 5,
      outside: 7,
      counts(hand, pixels) {
        hand.drag(hand.on(560, 95, 0, -pixels), hand.on(150, 100));
        return hand.heard.includes('target');
      },
    },
  ];

  it.each(reaches)('is the same in pixels at every scale: $name', (each) => {
    const { hand, again } = mount(each);
    for (const scale of SCALES) {
      again(scale);
      const within = each.counts(hand, each.within);
      again(scale);
      const outside = each.counts(hand, each.outside);
      expect({ scale, within, outside }).toEqual({ scale, within: true, outside: false });
    }
  });
});

describe('how close a press has to come to the line of a connection', () => {
  const takes = ({ hand, again }: ReturnType<typeof mount>, scale: number, units: number) => {
    again(scale);
    hand.drag(hand.on(560 + units, 200));
    return hand.diagram.selection().ids.includes('c');
  };

  it('is 4 units of the model at every scale', () => {
    const shown = mount({});
    for (const scale of SCALES) {
      expect([scale, takes(shown, scale, 3.9), takes(shown, scale, 4.1)]).toEqual([
        scale,
        true,
        false,
      ]);
    }
  });

  it('is no less for a finger with large targets, whose 12 pixels are 1.5 units at 8 times', () => {
    const shown = mount({ pointerType: 'touch' });
    expect([takes(shown, 8, 3.9), takes(shown, 8, 4.1)]).toEqual([true, false]);
  });
});

describe('the handles of an object with large targets', () => {
  it('are eight where each side has room for two targets on the screen, else the corners', () => {
    const { diagram, again } = mount({
      select: ['r'],
      options: () => ({ touch: { largeTargets: true } }),
    });
    const handles = () => diagram.svg.querySelectorAll('[data-handle]').length;
    // 120 by 55 in the model: 240 by 110 pixels, and then 60 by 27.5; a target is 44 across.
    again(2);
    expect(handles()).toBe(8);
    again(0.5);
    expect(handles()).toBe(4);
  });
});
