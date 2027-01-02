// @vitest-environment happy-dom

// At most one gesture exists, an end without a result leaves nothing of it, and the pointer moves
// that wait for their frame come first (issue #317): the rules that hold for every gesture and
// every way into the engine, each checked for all of them from one table. What a single gesture
// does has its tests in dom.test.ts, touch.test.ts, and frames.test.ts.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  APPROXIMATE_MEASURE,
  buildScene,
  moveObject,
  type Scene,
  type SceneConcept,
  type ViewNode,
} from '@webarchi/notation';

import {
  connectHandlePosition,
  DOUBLE_TAP_MS,
  LONG_PRESS_MS,
  mountDiagram,
  MOVES_MEASURE,
  toScreen,
  type Diagram,
  type DiagramMode,
  type DiagramOptions,
  type TouchOptions,
} from '../src/index.ts';

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

const CONCEPTS: ReadonlyMap<string, SceneConcept> = new Map([
  ['actor', { type: 'BusinessActor', name: 'Customer' }],
  ['role', { type: 'BusinessRole', name: 'Insurant' }],
  ['service', { type: 'BusinessService', name: 'Claims' }],
  ['serves', { type: 'ServingRelationship', name: '' }],
]);

const element = (
  id: string,
  archimateElement: string,
  bounds: ReturnType<typeof at>,
  extra: Partial<ViewNode> = {},
): ViewNode => ({ eClass: 'DiagramModelArchimateObject', id, archimateElement, bounds, ...extra });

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
const [source, target] = scene.connections[0]?.points ?? [];
if (source === undefined || target === undefined) {
  throw new Error('c has no route');
}

interface Point {
  readonly x: number;
  readonly y: number;
}
const point = (x: number, y: number): Point => ({ x, y });
const middle = point((source.x + target.x) / 2, (source.y + target.y) / 2);
const connectHandle = connectHandlePosition(scene, 's', 1) ?? point(0, 0);

let mounted: Diagram | undefined;
/** The frames asked for and not run yet, for the tests that hold them. */
let frames: FrameRequestCallback[] | undefined;
beforeEach(() => {
  frames = undefined;
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    if (frames === undefined) {
      // A frame comes at once, so that every pointer move is handled as it is sent.
      run(performance.now());
      return 0;
    }
    return frames.push(run);
  });
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
});
afterEach(() => {
  mounted?.destroy();
  mounted = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Kind = 'touch' | 'pen' | 'mouse';

/** A diagram that counts what it reports. */
function mount(options: Partial<DiagramOptions> = {}, touch: TouchOptions = {}) {
  const host = document.createElement('div');
  Object.defineProperty(host, 'clientWidth', { value: 800 });
  Object.defineProperty(host, 'clientHeight', { value: 600 });
  document.body.append(host);
  const counts = {
    changes: 0,
    creations: 0,
    connected: 0,
    reconnected: 0,
    handles: 0,
    selections: 0,
    selects: 0,
    views: 0,
    taps: 0,
    longPresses: 0,
  };
  const underWay: boolean[] = [];
  const changes: { readonly scene: Scene; readonly before: Scene }[] = [];
  const diagram = mountDiagram(host, scene, {
    connectRules: { canStart: (id) => id === 's', canConnect: (_source, id) => id === 'r' },
    canReconnect: () => true,
    onReconnect: () => (counts.reconnected += 1),
    onConnect: () => (counts.connected += 1),
    onChange: (changed, before) => {
      counts.changes += 1;
      changes.push({ scene: changed, before });
    },
    onCreate: () => (counts.creations += 1),
    onSelectionChange: () => (counts.selections += 1),
    onViewport: () => (counts.views += 1),
    onGesture: (begun) => underWay.push(begun),
    grid: { size: 12, snap: false, visible: false, guides: true },
    touch: {
      onConnectHandle: () => (counts.handles += 1),
      onDoubleTap: () => (counts.taps += 1),
      onLongPress: () => (counts.longPresses += 1),
      ...touch,
    },
    ...options,
  });
  mounted = diagram;
  /** The pointers whose capture the diagram asked for: their moves and release come to it. */
  const captured: number[] = [];
  diagram.svg.setPointerCapture = (id) => {
    captured.push(id);
  };
  const send = (
    type: string,
    to: Point,
    {
      kind = 'mouse',
      id = 1,
      ctrlKey = false,
      button = 0,
    }: { kind?: Kind; id?: number; ctrlKey?: boolean; button?: number } = {},
  ) =>
    diagram.svg.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: id,
        pointerType: kind,
        button,
        clientX: to.x,
        clientY: to.y,
        ctrlKey,
      }),
    );
  const feedback = diagram.svg.firstElementChild?.children[2];
  return { diagram, host, counts, changes, underWay, captured, feedback, send };
}
type Mounted = ReturnType<typeof mount>;
type Counts = Mounted['counts'];
type Send = Mounted['send'];

interface GestureCase {
  readonly name: string;
  readonly kind: Kind;
  readonly mode?: DiagramMode;
  readonly touch?: TouchOptions;
  readonly options?: (counts: () => Counts) => Partial<DiagramOptions>;
  /** What is selected before the press. */
  readonly select?: readonly string[];
  /** The press, with what else begins the gesture, and a move that shows it. */
  readonly begin: (send: Send) => void;
  /** Its moves and its release after that, which would give its result. */
  readonly end: (send: Send) => void;
  /** What the pointer still does after an end without a result; `end` without it. */
  readonly rest?: (send: Send) => void;
  /** What the release reports, and nothing else. */
  readonly result: Partial<Counts>;
  /** The scene is another one while the gesture lasts. */
  readonly changesScene?: true;
  /** The view follows the pointer, so that the count of views is not of the release. */
  readonly movesView?: true;
  /** The cursor that a cancel leaves; none without it. */
  readonly cursor?: string;
  /** Its press leaves the pointer to the browser: a release outside the diagram never comes. */
  readonly noCapture?: true;
  /** The selection after the release, when that is not the one before the press. */
  readonly selected?: readonly string[];
}

/** A gesture of one pointer: its press, a move, and the point of its release. */
const from = (kind: Kind, press: Point, move: Point, release: Point) => ({
  kind,
  begin: (send: Send) => {
    send('pointerdown', press, { kind });
    send('pointermove', move, { kind });
  },
  end: (send: Send) => {
    send('pointermove', release, { kind });
    send('pointerup', release, { kind });
  },
});

// Two are selected where a press could select one of them alone, so that a gesture that also began
// a click, a drag, or a marquee shows in the selection.
const GESTURES: readonly GestureCase[] = [
  {
    name: 'a drag of the selection, with a guide and a drop target',
    // The role into the actor, its centre near the actor's, at x = 150.
    ...from('mouse', point(560, 60), point(152, 60), point(240, 120)),
    select: ['r', 's'],
    result: { changes: 1 },
    changesScene: true,
  },
  {
    name: 'a resize',
    ...from('mouse', point(620, 95), point(660, 125), point(670, 130)),
    select: ['s', 'r'],
    result: { changes: 1 },
    changesScene: true,
  },
  {
    name: 'a bendpoint',
    ...from('mouse', middle, point(middle.x + 80, middle.y), point(middle.x + 90, middle.y)),
    select: ['r', 'c'],
    result: { changes: 1 },
    changesScene: true,
  },
  {
    name: "a move of a connection's end",
    ...from('mouse', target, point(400, 150), point(200, 150)),
    select: ['s', 'c'],
    result: { reconnected: 1 },
  },
  {
    name: 'a marquee',
    ...from('mouse', point(700, 500), point(480, 280), point(480, 20)),
    result: { selections: 1 },
    selected: ['r', 's'],
  },
  {
    name: 'a creation',
    ...from('mouse', point(700, 400), point(760, 450), point(780, 480)),
    mode: 'create',
    select: ['r', 's'],
    result: { creations: 1 },
    cursor: 'crosshair',
  },
  {
    name: 'a connection drawn by a drag',
    ...from('mouse', point(560, 320), point(560, 200), point(560, 60)),
    mode: 'connect',
    select: ['r', 's'],
    result: { connected: 1 },
  },
  {
    name: 'a connection between its two clicks',
    kind: 'mouse',
    mode: 'connect',
    select: ['r', 's'],
    begin: (send) => {
      send('pointerdown', point(560, 320));
      send('pointerup', point(560, 320));
      send('pointermove', point(560, 200));
    },
    end: (send) => {
      send('pointerdown', point(560, 60));
      send('pointerup', point(560, 60));
    },
    rest: (send) => {
      send('pointermove', point(560, 60));
    },
    result: { connected: 1 },
  },
  {
    name: 'a drag from the connect handle',
    // Over the role, where the rules allow it: the cursor says so.
    ...from('mouse', connectHandle, point(560, 60), point(565, 62)),
    select: ['s'],
    result: { handles: 1 },
  },
  {
    name: "a finger's move of the view",
    ...from('touch', point(700, 500), point(650, 470), point(600, 440)),
    touch: { panOnDrag: true },
    select: ['r', 's'],
    result: {},
    movesView: true,
  },
  {
    // Its press alone captures a pen; a finger is captured before its press begins anything.
    name: "a pen's move of the view",
    ...from('pen', point(700, 500), point(650, 470), point(600, 440)),
    touch: { panOnDrag: true },
    select: ['r', 's'],
    result: {},
    movesView: true,
  },
  {
    name: 'a pinch',
    kind: 'touch',
    touch: { pinch: true },
    select: ['r', 's'],
    begin: (send) => {
      send('pointerdown', point(700, 500), { kind: 'touch', id: 1 });
      send('pointerdown', point(800, 500), { kind: 'touch', id: 2 });
      send('pointermove', point(850, 500), { kind: 'touch', id: 2 });
    },
    end: (send) => {
      send('pointermove', point(900, 500), { kind: 'touch', id: 2 });
      send('pointermove', point(650, 500), { kind: 'touch', id: 1 });
      send('pointerup', point(650, 500), { kind: 'touch', id: 1 });
      send('pointerup', point(900, 500), { kind: 'touch', id: 2 });
    },
    result: {},
    movesView: true,
  },
  {
    name: 'a click on a selected object',
    ...from('mouse', point(510, 90), point(510, 90), point(510, 90)),
    select: ['s', 'r'],
    // A press on an object begins a drag, which captures its pointer; without a move it is a click.
    result: { selections: 1 },
    selected: ['r'],
  },
  {
    name: 'a click on a selected connection',
    // Off its middle and its ends, where its handles are.
    ...from('mouse', point(560, 240), point(560, 240), point(560, 240)),
    select: ['r', 'c'],
    result: { selections: 1 },
    selected: ['c'],
    noCapture: true,
  },
  {
    name: "a viewer's click on the background",
    ...from('mouse', point(700, 500), point(701, 500), point(701, 501)),
    options: (counts) => ({ readOnly: true, onSelect: () => (counts().selects += 1) }),
    select: ['r', 's'],
    result: { selects: 1 },
    noCapture: true,
  },
];

const NOTHING: Counts = {
  changes: 0,
  creations: 0,
  connected: 0,
  reconnected: 0,
  handles: 0,
  selections: 0,
  selects: 0,
  views: 0,
  taps: 0,
  longPresses: 0,
};

/** A diagram with the gesture under way, and its counts set back to nothing. */
function under(gesture: GestureCase): Mounted {
  const holder: { counts: Counts } = { counts: { ...NOTHING } };
  const mountedCase = mount(gesture.options?.(() => holder.counts) ?? {}, gesture.touch);
  holder.counts = mountedCase.counts;
  const { diagram, counts, send } = mountedCase;
  if (gesture.mode !== undefined) {
    diagram.setMode(gesture.mode);
  }
  diagram.select(gesture.select ?? []);
  gesture.begin(send);
  Object.assign(counts, NOTHING);
  return mountedCase;
}

describe('a press begins one gesture (#317)', () => {
  it.each(GESTURES)('reports only the result of $name', (gesture) => {
    const { diagram, counts, underWay, captured, feedback, send } = under(gesture);
    expect(diagram.scene() !== scene).toBe(gesture.changesScene === true);
    // The pointer is the diagram's wherever it goes; a click leaves it to the browser.
    expect(captured.length > 0).toBe(gesture.noCapture !== true);
    gesture.end(send);
    const { views, ...reported } = counts;
    expect({ ...reported, views: 0 }).toEqual({ ...NOTHING, ...gesture.result });
    expect(views > 0).toBe(gesture.movesView === true);
    expect([...diagram.selection().ids].sort()).toEqual(
      [...(gesture.selected ?? gesture.select ?? [])].sort(),
    );
    expect(feedback?.children).toHaveLength(0);
    expect(diagram.svg.style.cursor).toBe(gesture.cursor ?? '');
    // What began is over, and each gesture that changes the scene began and ended once.
    expect(underWay).toEqual(underWay.length === 0 ? [] : [true, false]);
  });

  it('shows the cursor of the handle under it while a click has not ended', () => {
    const { diagram, send } = mount();
    diagram.select(['r', 'c']);
    send('pointerdown', point(560, 240));
    send('pointermove', point(620, 95));
    expect(diagram.svg.style.cursor).toBe('nwse-resize');
  });

  // The release of a click may come over another panel, which the diagram never hears.
  it.each([
    { by: 'the middle button', how: { button: 1 } },
    { by: 'the right button', how: { button: 2 } },
    { by: 'the space bar held', how: {}, space: true },
  ])('forgets a click without its release at the next press, with $by', ({ how, space }) => {
    const { diagram, host, counts, send } = mount();
    diagram.select(['r', 'c']);
    send('pointerdown', point(560, 240));
    if (space === true) {
      host.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    }
    send('pointerdown', point(100, 400), how);
    send('pointerup', point(140, 420), how);
    expect(diagram.selection().ids).toEqual(['r', 'c']);
    expect(counts.selections).toBe(0);
  });

  it("forgets a viewer's press on the background without its release in the same way", () => {
    let selects = 0;
    const { send } = mount({ readOnly: true, onSelect: () => (selects += 1) });
    send('pointerdown', point(700, 500));
    send('pointerdown', point(701, 500), { button: 2 });
    send('pointerup', point(701, 500), { button: 2 });
    expect(selects).toBe(0);
  });

  it('selects nothing more when a finger moves the view of a frozen diagram', () => {
    const { diagram, counts, send } = mount({}, { panOnDrag: true });
    diagram.setFrozen(true);
    diagram.select(['s']);
    send('pointerdown', point(560, 60), { kind: 'touch' });
    // Not yet: the press may be one that moves the view.
    expect(diagram.selection().ids).toEqual(['s']);
    send('pointermove', point(600, 60), { kind: 'touch' });
    send('pointerup', point(600, 60), { kind: 'touch' });
    expect(diagram.selection().ids).toEqual(['s']);
    expect(counts.selections).toBe(0);
  });
});

/** Each way that ends a gesture without its result, and whether it sets the cursor of the mode. */
const ENDS: readonly {
  readonly way: string;
  readonly end: (mountedCase: Mounted, gesture: GestureCase) => void;
  readonly setsCursor?: true;
}[] = [
  {
    way: 'cancel()',
    end: ({ diagram }) => {
      diagram.cancel();
    },
  },
  {
    way: 'setFrozen(true)',
    end: ({ diagram }) => {
      diagram.setFrozen(true);
    },
  },
  {
    way: 'setMode()',
    end: ({ diagram }) => {
      diagram.setMode('select');
    },
    setsCursor: true,
  },
  {
    way: 'setReadOnly()',
    end: ({ diagram }, gesture) => {
      diagram.setReadOnly(gesture.options === undefined);
    },
    setsCursor: true,
  },
  {
    way: "the pointer's cancel",
    end: ({ send }, gesture) => {
      send('pointercancel', point(0, 0), { kind: gesture.kind });
    },
  },
];

describe.each(ENDS)('$way leaves nothing of a gesture (#317)', ({ end, setsCursor }) => {
  it.each(GESTURES)('$name', (gesture) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const mountedCase = under(gesture);
    const { diagram, counts, underWay, feedback, send } = mountedCase;
    const view = diagram.viewport();
    end(mountedCase, gesture);
    const ended = () => ({
      scene: diagram.scene() === scene,
      feedback: feedback?.children.length,
      underWay: underWay.at(-1) ?? false,
    });
    expect(ended()).toEqual({ scene: true, feedback: 0, underWay: false });
    expect(diagram.svg.style.cursor).toBe(setsCursor === true ? '' : (gesture.cursor ?? ''));
    // The view stays where the gesture took it.
    expect(diagram.viewport()).toEqual(view);
    // The pointer is still down: its moves, its release, and the time it is held do nothing.
    Object.assign(counts, NOTHING);
    (gesture.rest ?? gesture.end)(send);
    vi.advanceTimersByTime(LONG_PRESS_MS * 2);
    diagram.flush();
    expect(counts).toEqual(NOTHING);
    expect(diagram.viewport()).toEqual(view);
    expect(ended()).toEqual({ scene: true, feedback: 0, underWay: false });
  });

  it("a finger's press, which is no tap and no long press any more", () => {
    vi.useFakeTimers();
    const mountedCase = mount({}, { panOnDrag: true });
    const { counts, send } = mountedCase;
    const press = () => send('pointerdown', point(700, 500), { kind: 'touch' });
    const lift = () => send('pointerup', point(700, 500), { kind: 'touch' });
    press();
    end(mountedCase, { name: '', kind: 'touch', begin: press, end: lift, result: {} });
    vi.advanceTimersByTime(LONG_PRESS_MS + 1);
    lift();
    mountedCase.diagram.setFrozen(false);
    mountedCase.diagram.setReadOnly(false);
    // A tap right after it is the first of a double tap, not the second.
    vi.advanceTimersByTime(DOUBLE_TAP_MS / 2);
    press();
    lift();
    expect(counts.longPresses).toBe(0);
    expect(counts.taps).toBe(0);
    press();
    lift();
    expect(counts.taps).toBe(1);
  });
});

describe('a long press leaves nothing of a gesture (#317)', () => {
  it.each([
    { name: 'a drag of a selected object', select: ['s'], at: point(510, 310) },
    { name: 'a marquee', select: [], at: point(700, 500) },
  ])('$name', ({ select, at: press }) => {
    vi.useFakeTimers();
    const { diagram, counts, underWay, feedback, send } = mount();
    diagram.select(select);
    send('pointerdown', press, { kind: 'touch' });
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(counts.longPresses).toBe(1);
    expect(underWay.at(-1) ?? false).toBe(false);
    expect(feedback?.children).toHaveLength(0);
    // No gesture holds a scene from the host any more, and the finger, still down, does nothing.
    const next = moveObject(scene, 'a', 0, 60);
    diagram.update(next);
    expect(diagram.scene()).toBe(next);
    Object.assign(counts, NOTHING);
    send('pointermove', point(480, 20), { kind: 'touch' });
    send('pointerup', point(480, 20), { kind: 'touch' });
    expect(counts).toEqual(NOTHING);
    expect(diagram.scene()).toBe(next);
    expect(diagram.selection().ids).toEqual(select);
  });
});

describe('a gesture and a scene from outside (#317)', () => {
  const lines = GESTURES.filter(
    ({ result }) => result.connected ?? result.reconnected ?? result.handles,
  );
  it.each(lines)('draws the line of $name from where its start lies then', (gesture) => {
    const { diagram, feedback } = under(gesture);
    const start = () => {
      const line = feedback?.querySelector('[data-connect-line]');
      if (!line) {
        throw new Error('no line is drawn');
      }
      return point(Number(line.getAttribute('x1')), Number(line.getAttribute('y1')));
    };
    const before = start();
    // The service, where each of the lines starts, 60 lower.
    diagram.update(moveObject(scene, 's', 0, 60));
    expect(start()).toEqual(point(before.x, before.y + 60));
  });
});

describe('a gesture and another pointer (#317)', () => {
  /** A pointer of its own beside the one or two of the gestures above. */
  const OTHER = { kind: 'pen', id: 7 } as const;
  // Drawing a connection takes the other pointer's press as its second click: its own test below.
  const alone = GESTURES.filter(({ mode }) => mode !== 'connect');

  it.each(alone)('ends $name without its result when another pointer presses', (gesture) => {
    const { diagram, counts, underWay, feedback, send } = under(gesture);
    const view = diagram.viewport();
    // On the actor, where nothing is selected: with Ctrl it only joins the selection.
    send('pointerdown', toScreen(view, point(250, 180)), { ...OTHER, ctrlKey: true });
    expect(diagram.scene()).toBe(scene);
    expect(underWay.at(-1) ?? false).toBe(false);
    expect(feedback?.children).toHaveLength(0);
    // The first pointer is still down: it does nothing any more.
    Object.assign(counts, NOTHING);
    gesture.end(send);
    expect(counts).toEqual(NOTHING);
    expect(diagram.viewport()).toEqual(view);
    expect(diagram.scene()).toBe(scene);
  });

  it.each(alone)('leaves $name to its own pointer, whatever another one does', (gesture) => {
    const { diagram, counts, feedback, send } = under(gesture);
    const during = { scene: diagram.scene(), view: diagram.viewport() };
    const shown = feedback?.innerHTML;
    // A mouse that moves over the diagram meanwhile, and what the browser reports of a pointer
    // whose press began nothing; a pinch ends with the loss of any pointer.
    const lost = gesture.name === 'a pinch' ? [] : ['lostpointercapture', 'pointercancel'];
    for (const type of ['pointermove', 'pointerup', ...lost]) {
      send(type, point(20, 180), OTHER);
    }
    expect(diagram.scene()).toBe(during.scene);
    expect(diagram.viewport()).toEqual(during.view);
    expect(feedback?.innerHTML).toBe(shown);
    gesture.end(send);
    const { views, ...reported } = counts;
    expect({ ...reported, views: 0 }).toEqual({ ...NOTHING, ...gesture.result });
    expect(views > 0).toBe(gesture.movesView === true);
  });

  it('starts a drag from the scene without what the drag of another pointer showed', () => {
    const { diagram, changes, underWay, send } = mount();
    send('pointerdown', point(560, 60));
    send('pointermove', point(600, 60));
    send('pointerdown', point(560, 320), OTHER);
    send('pointermove', point(600, 330), OTHER);
    send('pointerup', point(600, 330), OTHER);
    send('pointerup', point(600, 60));
    // One change, from the scene that the host knows: before, it began from the first drag's scene,
    // whose move the host never heard of.
    expect(changes).toHaveLength(1);
    expect(changes[0]?.before).toBe(scene);
    const boundsOf = (id: string) =>
      diagram.scene().objects.find((object) => object.id === id)?.bounds;
    expect(boundsOf('r')).toEqual(at(500, 40, 120, 55));
    expect(boundsOf('s')).toEqual(at(540, 310, 120, 55));
    expect(underWay).toEqual([true, false, true, false]);
  });

  it("does not start a finger's drag by the way that another pointer went", () => {
    frames = [];
    const { counts, send } = mount({}, { largeTargets: true });
    // Within a tap's tolerance the finger drags nothing, though the mouse goes far.
    send('pointerdown', point(560, 60), { kind: 'touch', id: 1 });
    send('pointermove', point(20, 180), { kind: 'mouse', id: 7 });
    send('pointermove', point(565, 60), { kind: 'touch', id: 1 });
    send('pointerup', point(565, 60), { kind: 'touch', id: 1 });
    expect(counts.changes).toBe(0);
  });

  it("goes on with a pen's drag and a pen's click while the middle button moves the view", () => {
    const { diagram, counts, changes, send } = mount();
    const middleButton = () => {
      send('pointerdown', point(100, 500), { button: 1 });
      send('pointerup', point(160, 520), { button: 1 });
    };
    send('pointerdown', point(560, 60), OTHER);
    send('pointermove', point(600, 60), OTHER);
    middleButton();
    send('pointerup', point(600, 60), OTHER);
    expect(changes).toHaveLength(1);
    diagram.select(['s', 'c']);
    counts.selections = 0;
    // Off the middle and the ends of the moved line from the service to the role.
    const [start, end] = diagram.scene().connections[0]?.points ?? [];
    if (start === undefined || end === undefined) {
      throw new Error('c has no route');
    }
    const quarter = point((3 * start.x + end.x) / 4, (3 * start.y + end.y) / 4);
    send('pointerdown', quarter, OTHER);
    middleButton();
    expect(diagram.selection().ids).toEqual(['s', 'c']);
    send('pointerup', quarter, OTHER);
    expect(diagram.selection().ids).toEqual(['c']);
    expect(counts.selections).toBe(1);
  });

  it('keeps the long press of a pen whose press ends the gesture of a mouse', () => {
    vi.useFakeTimers();
    const { counts, send } = mount();
    send('pointerdown', point(700, 500));
    send('pointermove', point(650, 450));
    send('pointerdown', point(560, 60), OTHER);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(counts.longPresses).toBe(1);
  });

  it('keeps the long press of a finger while a mouse moves, or the browser takes a pen away', () => {
    vi.useFakeTimers();
    const { counts, send } = mount();
    // On the connection, which it selects: a press that begins no gesture.
    send('pointerdown', point(560, 240), { kind: 'touch' });
    send('pointermove', point(20, 180), { kind: 'mouse', id: 8 });
    send('pointercancel', point(20, 180), OTHER);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(counts.longPresses).toBe(1);
  });

  it('forgets the long press and the tap of a pen that is gone beside the gesture of a mouse', () => {
    vi.useFakeTimers();
    const { counts, feedback, send } = mount();
    // With Ctrl the press only selects, and begins no gesture that would end with the pen.
    send('pointerdown', point(560, 240), { ...OTHER, ctrlKey: true });
    send('pointerdown', point(700, 500));
    send('pointermove', point(650, 450));
    send('pointercancel', point(560, 240), OTHER);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(counts.longPresses).toBe(0);
    // The marquee of the mouse goes on.
    expect(feedback?.children).toHaveLength(1);
    // Nor is the press a tap any more: the next one is the first of a double tap, not the second.
    send('pointerup', point(560, 240), OTHER);
    send('pointerdown', point(560, 240), OTHER);
    send('pointerup', point(560, 240), OTHER);
    expect(counts.taps).toBe(0);
  });

  it('keeps a connection between its two clicks while the middle button moves the view', () => {
    const { diagram, counts, feedback, send } = mount();
    diagram.setMode('connect');
    send('pointerdown', point(560, 320));
    send('pointerup', point(560, 320));
    send('pointerdown', point(700, 500), { button: 1 });
    send('pointerup', point(600, 400), { button: 1 });
    expect(counts.connected).toBe(0);
    expect(feedback?.querySelector('[data-connect-line]')).not.toBeNull();
    send('pointerdown', point(560, 60));
    expect(counts.connected).toBe(1);
  });

  it("takes another pointer's press as the second click of a connection", () => {
    const { diagram, counts, send } = mount();
    diagram.setMode('connect');
    send('pointerdown', point(560, 320), { kind: 'touch', id: 1 });
    send('pointerup', point(560, 320), { kind: 'touch', id: 1 });
    // The browser reports the capture as lost after each release: that ends nothing.
    send('lostpointercapture', point(560, 320), { kind: 'touch', id: 1 });
    expect(counts.connected).toBe(0);
    send('pointerdown', point(560, 60), { kind: 'touch', id: 2 });
    send('pointerup', point(560, 60), { kind: 'touch', id: 2 });
    expect(counts.connected).toBe(1);
  });
});

describe('the pointer moves that wait for their frame come first (#317)', () => {
  /**
   * A drag of the role with a move that waits for its frame, what `enter` does then, and whether
   * the move was handled by the time that it returned.
   */
  const handledBy = (enter: (mountedCase: Mounted) => unknown): boolean => {
    frames = [];
    const mountedCase = mount();
    mountedCase.diagram.select(['r']);
    mountedCase.send('pointerdown', point(560, 60));
    mountedCase.send('pointermove', point(600, 90));
    performance.clearMeasures(MOVES_MEASURE);
    enter(mountedCase);
    const handled = performance.getEntriesByName(MOVES_MEASURE).length > 0;
    mountedCase.diagram.destroy();
    mounted = undefined;
    return handled;
  };

  /** Every call of the host that changes the diagram, for which the moves come first. */
  const changes: Readonly<Partial<Record<keyof Diagram, (diagram: Diagram) => void>>> = {
    update: (diagram) => {
      diagram.update(scene);
    },
    setMode: (diagram) => {
      diagram.setMode('marquee');
    },
    select: (diagram) => {
      diagram.select(['s']);
    },
    selectAll: (diagram) => {
      diagram.selectAll();
    },
    cancel: (diagram) => {
      diagram.cancel();
    },
    setFrozen: (diagram) => {
      diagram.setFrozen(true);
    },
    setReadOnly: (diagram) => {
      diagram.setReadOnly(true);
    },
    setGrid: (diagram) => {
      diagram.setGrid(diagram.grid());
    },
    nudge: (diagram) => {
      diagram.nudge(1, 0);
    },
    flush: (diagram) => {
      diagram.flush();
    },
    reveal: (diagram) => {
      diagram.reveal('a');
    },
    fit: (diagram) => {
      diagram.fit();
    },
    zoomTo: (diagram) => {
      diagram.zoomTo(1);
    },
    panTo: (diagram) => {
      diagram.panTo(point(0, 0));
    },
    setTouch: (diagram) => {
      diagram.setTouch({});
    },
    rulesChanged: (diagram) => {
      diagram.rulesChanged();
    },
  };
  it.each(Object.entries(changes))('before %s()', (_name, call) => {
    expect(
      handledBy(({ diagram }) => {
        call(diagram);
      }),
    ).toBe(true);
  });

  it('but not before a read, and for no call that this test does not name', () => {
    /** The calls that take the diagram as the last frame left it. */
    const reads: Readonly<Partial<Record<keyof Diagram, (diagram: Diagram) => unknown>>> = {
      scene: (diagram) => diagram.scene(),
      viewport: (diagram) => diagram.viewport(),
      size: (diagram) => diagram.size(),
      selection: (diagram) => diagram.selection(),
      targetAt: (diagram) => diagram.targetAt(point(0, 0)),
      pointAt: (diagram) => diagram.pointAt(point(0, 0)),
      spaceHeld: (diagram) => diagram.spaceHeld(),
      containerAt: (diagram) => diagram.containerAt(point(0, 0)),
      grid: (diagram) => diagram.grid(),
    };
    for (const [name, read] of Object.entries(reads)) {
      expect(
        handledBy(({ diagram }) => read(diagram)),
        name,
      ).toBe(false);
    }
    // `destroy` drops the moves: its test is in frames.test.ts.
    expect(Object.keys(mount().diagram).sort()).toEqual(
      ['svg', 'destroy', ...Object.keys(reads), ...Object.keys(changes)].sort(),
    );
  });

  const events: readonly (readonly [string, (mountedCase: Mounted) => void])[] = [
    ...['pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture'].map(
      (type) =>
        [type, ({ send }: Mounted) => send(type, point(700, 500), { ctrlKey: true })] as const,
    ),
    [
      'dblclick',
      ({ diagram }) =>
        diagram.svg.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 })),
    ],
    ...['keydown', 'keyup'].map(
      (type) =>
        [
          type,
          ({ host }: Mounted) =>
            host.dispatchEvent(new KeyboardEvent(type, { bubbles: true, key: 'x' })),
        ] as const,
    ),
    [
      'wheel',
      ({ diagram }) => diagram.svg.dispatchEvent(new WheelEvent('wheel', { bubbles: true })),
    ],
    ...['gesturestart', 'gesturechange'].map(
      (type) =>
        [
          type,
          ({ diagram }: Mounted) =>
            diagram.svg.dispatchEvent(Object.assign(new Event(type), { scale: 1 })),
        ] as const,
    ),
  ];
  it.each(events)('before a %s event', (_type, enter) => {
    expect(handledBy(enter)).toBe(true);
  });

  it.each([
    ['focusout', ({ host }: Mounted) => host.dispatchEvent(new FocusEvent('focusout'))],
    ['blur', () => window.dispatchEvent(new FocusEvent('blur'))],
    ['visibilitychange', () => document.dispatchEvent(new Event('visibilitychange'))],
  ] as const)('but not before a %s event, which only lets go of the space bar', (_type, enter) => {
    expect(handledBy(enter)).toBe(false);
  });

  it('at the view they were made in, before a call of the host changes it', () => {
    const { diagram, send } = mount({}, { panOnDrag: true });
    frames = [];
    send('pointerdown', point(700, 500), { kind: 'touch' });
    send('pointermove', point(640, 470), { kind: 'touch' });
    // The finger moved the view by (-60, -30), which the zoom about the centre (400, 300) of the
    // area starts from: the point of the model there is (460, 330).
    diagram.zoomTo(2);
    expect(diagram.viewport()).toEqual({ x: 400 - 460 * 2, y: 300 - 330 * 2, k: 2 });
  });
});
