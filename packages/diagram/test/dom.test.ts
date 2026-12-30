// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  APPROXIMATE_MEASURE,
  addConnection,
  buildScene,
  moveObject,
  type Scene,
  type SceneConcept,
  type ViewNode,
  type ViewInput,
} from '@webarchi/notation';

import {
  connectHandlePosition,
  containerAt,
  DEFAULT_GRID,
  labelBox,
  MAX_SCALE,
  NUDGE_REST_MS,
  mountDiagram,
  reparentObjects,
  type ConnectHandleGesture,
  type ConnectionDrawn,
  type Creation,
  type Diagram,
  type DiagramTarget,
  type GridSettings,
  type Selection,
  type Viewport,
} from '../src/index.ts';
import { createSvgElement } from '../src/dom.ts';
import { patchSvgElement } from '../src/svgPatch.ts';

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

const CONCEPTS: ReadonlyMap<string, SceneConcept> = new Map([
  ['actor', { type: 'BusinessActor', name: 'Customer' }],
  ['role', { type: 'BusinessRole', name: 'Insurant' }],
  ['service', { type: 'BusinessService', name: 'Claims' }],
  ['assigned', { type: 'AssignmentRelationship', name: '' }],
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
const VIEW: ViewInput = {
  id: 'v',
  children: [
    element('a', 'actor', at(0, 0, 300, 200), {
      children: [element('r', 'role', at(20, 40, 120, 55))],
      sourceConnections: [
        {
          eClass: 'DiagramModelArchimateConnection',
          id: 'c1',
          source: 'a',
          target: 'r2',
          archimateRelationship: 'assigned',
        },
      ],
    }),
    element('r2', 'role', at(500, 40, 120, 55)),
    element('s', 'service', at(500, 300, 120, 55), {
      sourceConnections: [
        {
          eClass: 'DiagramModelArchimateConnection',
          id: 'c2',
          source: 's',
          target: 'r2',
          archimateRelationship: 'serves',
        },
      ],
    }),
  ],
};
const scene = buildScene(VIEW, CONCEPTS, APPROXIMATE_MEASURE);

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
});

function mount(
  initial: Scene,
  changes: Scene[] = [],
  connected: (ConnectionDrawn | undefined)[] = [],
) {
  const host = document.createElement('div');
  document.body.append(host);
  mounted = mountDiagram(host, initial, {
    // Connections start at the service and end at the first connection or the second role.
    connectRules: {
      canStart: (id) => id === 's',
      canConnect: (_source, target) => target === 'c1' || target === 'r2',
    },
    onConnect: (connection) => connected.push(connection),
    onChange: (changed) => changes.push(changed),
    grid: { size: 12, snap: false, visible: false, guides: false },
  });
  const [objects, connections, feedback] = [...(mounted.svg.firstElementChild?.children ?? [])];
  const ids = (layer: Element | undefined) =>
    [...(layer?.children ?? [])].map((node) => node.getAttribute('data-id'));
  return { diagram: mounted, objects, connections, feedback, ids };
}

/** The ends of a drawn connection, without where it ended. */
const endsOf = (drawn: ConnectionDrawn | undefined) =>
  drawn === undefined ? undefined : { sourceId: drawn.sourceId, targetId: drawn.targetId };

function fire(target: Element, type: string, x: number, y: number) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      button: 0,
      clientX: x,
      clientY: y,
    }),
  );
}

describe('the DOM of the own engine', () => {
  it('draws each object and visible connection once, in paint order', () => {
    const { objects, connections, ids } = mount(scene);
    expect(ids(objects)).toEqual(['a', 'r', 'r2', 's']);
    expect(ids(connections)).toEqual(['c1', 'c2']);
    expect(objects?.children[1]?.getAttribute('transform')).toBe('translate(20 40)');
  });

  it('moves the nodes of moved objects, and redraws only the connections that changed', () => {
    const { diagram, objects, connections, ids } = mount(scene);
    const before = [...(objects?.children ?? [])];
    const untouched = connections?.children[1];
    diagram.update(moveObject(scene, 'a', 0, 100));
    // The same nodes, not equal ones.
    expect([...(objects?.children ?? [])].every((node, index) => node === before[index])).toBe(
      true,
    );
    expect(objects?.children[1]?.getAttribute('transform')).toBe('translate(20 140)');
    expect(ids(connections)).toEqual(['c1', 'c2']);
    expect(connections?.children[1]).toBe(untouched);
  });

  it('draws an object again when only its style changed, and keeps the node of an equal one', () => {
    const { diagram, objects } = mount(scene);
    const before = [...(objects?.children ?? [])];
    // The same figure and label, as a read that keeps them gives them (performance plan, D1), with
    // another font colour, which the label is drawn with.
    diagram.update({
      ...scene,
      objects: scene.objects.map((object) =>
        object.id === 'r'
          ? { ...object, style: { ...object.style, fontColour: '#ff0000' } }
          : object,
      ),
    });
    const after = [...(objects?.children ?? [])];
    expect(after[1]).not.toBe(before[1]);
    expect(after[1]?.innerHTML).toContain('#ff0000');
    expect(after[0]).toBe(before[0]);
    expect(after[2]).toBe(before[2]);
  });

  it('updates a connection whose route changed in its own node (performance plan, D2)', () => {
    const { diagram, connections } = mount(scene);
    const [first, second] = [...(connections?.children ?? [])];
    const routes = [first, second].map((node) =>
      node?.querySelector('polyline')?.getAttribute('points'),
    );
    // Both connections end at r2, so both routes change.
    diagram.update(moveObject(scene, 'r2', 0, 60));
    const [firstAfter, secondAfter] = [...(connections?.children ?? [])];
    // The same nodes, with the new routes.
    expect(firstAfter).toBe(first);
    expect(secondAfter).toBe(second);
    expect(firstAfter?.getAttribute('data-id')).toBe('c1');
    expect(firstAfter?.querySelector('polyline')?.getAttribute('points')).not.toBe(routes[0]);
    expect(secondAfter?.querySelector('polyline')?.getAttribute('points')).not.toBe(routes[1]);
  });

  it('patches a node of the same shape, keeps its own attributes, and leaves another shape alone', () => {
    const node = createSvgElement(document, {
      tag: 'g',
      attributes: { stroke: '#000000', 'stroke-width': 1 },
      children: [
        { tag: 'polyline', attributes: { points: '0,0 10,10', 'stroke-dasharray': '4 2' } },
        { tag: 'text', attributes: { x: 1 }, text: 'old' },
      ],
    });
    node.setAttribute('data-id', 'c');
    const [line, text] = [...node.children];
    expect(
      patchSvgElement(
        node,
        {
          tag: 'g',
          attributes: { stroke: '#ff0000', 'stroke-width': 1 },
          children: [
            { tag: 'polyline', attributes: { points: '0,0 20,20' } },
            { tag: 'text', attributes: { x: 2 }, text: 'new' },
          ],
        },
        new Set(['data-id']),
      ),
    ).toBe(true);
    expect([...node.children]).toEqual([line, text]);
    expect(node.getAttribute('stroke')).toBe('#ff0000');
    expect(node.getAttribute('data-id')).toBe('c');
    expect(line?.getAttribute('points')).toBe('0,0 20,20');
    expect(line?.hasAttribute('stroke-dasharray')).toBe(false);
    expect(text?.textContent).toBe('new');
    // A text that the drawing no longer has is another shape, as are other children.
    if (text === undefined) throw new Error('The drawing has no text.');
    expect(patchSvgElement(text, { tag: 'text', attributes: { x: 2 } })).toBe(false);
    expect(text.textContent).toBe('new');
    // Another shape: nothing changes.
    expect(
      patchSvgElement(node, { tag: 'g', attributes: { stroke: '#00ff00' }, children: [] }),
    ).toBe(false);
    expect(node.getAttribute('stroke')).toBe('#ff0000');
    expect(node.children).toHaveLength(2);
  });

  it('moves a labelled connection in its own node, with the hole of its label and its text', () => {
    const named = new Map([
      ...CONCEPTS,
      ['assigned', { type: 'AssignmentRelationship', name: 'assigned' }],
    ]);
    const labelled = buildScene(VIEW, named, APPROXIMATE_MEASURE);
    const { diagram, connections } = mount(labelled);
    const node = connections?.children[0];
    const hole = node?.querySelector('clipPath path')?.getAttribute('d');
    const clip = node?.querySelector('clipPath')?.getAttribute('id');
    expect(node?.querySelector('text')?.textContent).toContain('assigned');
    diagram.update(moveObject(labelled, 'r2', 0, 60));
    expect(connections?.children[0]).toBe(node);
    // The hole moved with the label, under the same clip path.
    expect(node?.querySelector('clipPath path')?.getAttribute('d')).not.toBe(hole);
    expect(node?.querySelector('clipPath')?.getAttribute('id')).toBe(clip);
    // Another name of the relationship, as long, is written into the same text.
    diagram.update(
      buildScene(
        VIEW,
        new Map([...named, ['assigned', { type: 'AssignmentRelationship', name: 'assignee' }]]),
        APPROXIMATE_MEASURE,
      ),
    );
    expect(connections?.children[0]).toBe(node);
    expect(node?.querySelector('text')?.textContent).toContain('assignee');
  });

  it('draws a connection anew when its drawing changes shape, and drops a hidden one', () => {
    const { diagram, connections, ids } = mount(scene);
    const before = connections?.children[0];
    // A label adds parts to the drawing: a new node.
    diagram.update(
      buildScene(
        VIEW,
        new Map([...CONCEPTS, ['assigned', { type: 'AssignmentRelationship', name: 'assigned' }]]),
        APPROXIMATE_MEASURE,
      ),
    );
    expect(connections?.children[0]).not.toBe(before);
    expect(ids(connections)).toEqual(['c1', 'c2']);
    diagram.update({
      ...scene,
      connections: scene.connections.map((connection) =>
        connection.id === 'c1' ? { ...connection, hidden: true } : connection,
      ),
    });
    expect(ids(connections)).toEqual(['c2']);
  });

  it('keeps every node when connections are redrawn and one is added', () => {
    // A regression: a redrawn node took the place of the node the update pointed at, so the
    // next insertion failed and nodes went missing.
    const { diagram, connections, ids } = mount(scene);
    const moved = moveObject(scene, 'r2', 10, 0);
    diagram.update(moved);
    diagram.update(
      addConnection(moved, {
        id: 'new',
        eClass: 'DiagramModelArchimateConnection',
        sourceId: 's',
        targetId: 'c1',
        relationshipId: 'new',
        relationshipClass: 'AssociationRelationship',
        bendpoints: [],
        style: {},
        lineColour: '#000000',
        lineWidth: 1,
        text: '',
      }),
    );
    expect(ids(connections)).toEqual(['c1', 'c2', 'new']);
  });

  it('drags an object with the pointer, in whole pixels', () => {
    const changes: Scene[] = [];
    const { diagram, objects } = mount(scene, changes);
    fire(diagram.svg, 'pointerdown', 200, 150);
    fire(diagram.svg, 'pointermove', 220.4, 160.6);
    fire(diagram.svg, 'pointerup', 220.4, 160.6);
    expect(objects?.children[0]?.getAttribute('transform')).toBe('translate(20 11)');
    expect(objects?.children[1]?.getAttribute('transform')).toBe('translate(40 51)');
    expect(changes).toHaveLength(1);
    expect(changes[0]?.objects[0]?.bounds).toEqual(at(20, 11, 300, 200));
  });

  it('frozen, it takes no drag and no move by the keys, and a press still selects', () => {
    const changes: Scene[] = [];
    const { diagram, objects } = mount(scene, changes);
    const before = objects?.children[0]?.getAttribute('transform');
    diagram.setFrozen(true);
    fire(diagram.svg, 'pointerdown', 200, 150);
    fire(diagram.svg, 'pointermove', 260, 190);
    fire(diagram.svg, 'pointerup', 260, 190);
    expect(objects?.children[0]?.getAttribute('transform')).toBe(before);
    expect(changes).toHaveLength(0);
    expect(diagram.selection().ids).toEqual(['a']);
    diagram.nudge(10, 0);
    diagram.flush();
    expect(objects?.children[0]?.getAttribute('transform')).toBe(before);
    expect(changes).toHaveLength(0);
    // Thawed, a drag changes the scene again.
    diagram.setFrozen(false);
    fire(diagram.svg, 'pointerdown', 200, 150);
    fire(diagram.svg, 'pointermove', 260, 190);
    fire(diagram.svg, 'pointerup', 260, 190);
    expect(changes).toHaveLength(1);
  });

  it('reports when a gesture that can change the scene begins and ends', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const gestures: boolean[] = [];
    mounted = mountDiagram(host, scene, {
      onChange: () => undefined,
      onGesture: (underWay) => gestures.push(underWay),
      grid: { size: 12, snap: false, visible: false, guides: false },
    });
    const diagram = mounted;
    // A drag: from the press to the release.
    fire(diagram.svg, 'pointerdown', 200, 150);
    expect(gestures).toEqual([true]);
    fire(diagram.svg, 'pointermove', 260, 190);
    fire(diagram.svg, 'pointerup', 260, 190);
    expect(gestures).toEqual([true, false]);
    // A press without a move ends the same way.
    fire(diagram.svg, 'pointerdown', 260, 190);
    fire(diagram.svg, 'pointerup', 260, 190);
    expect(gestures).toEqual([true, false, true, false]);
    // Moves by the keys, until they rest.
    diagram.nudge(10, 0);
    expect(gestures).toEqual([true, false, true, false, true]);
    diagram.nudge(10, 0);
    diagram.flush();
    expect(gestures).toEqual([true, false, true, false, true, false]);
    // Freezing ends a drag under way.
    fire(diagram.svg, 'pointerdown', 280, 190);
    fire(diagram.svg, 'pointermove', 300, 200);
    diagram.setFrozen(true);
    expect(gestures.at(-1)).toBe(false);
    fire(diagram.svg, 'pointerup', 300, 200);
    expect(gestures).toHaveLength(8);
    // So does destroying the engine.
    diagram.setFrozen(false);
    fire(diagram.svg, 'pointerdown', 280, 190);
    expect(gestures).toHaveLength(9);
    diagram.destroy();
    mounted = undefined;
    expect(gestures).toEqual([true, false, true, false, true, false, true, false, true, false]);
  });

  it('freezing ends a drag under way without its result', () => {
    const changes: Scene[] = [];
    const { diagram, objects } = mount(scene, changes);
    const before = objects?.children[0]?.getAttribute('transform');
    fire(diagram.svg, 'pointerdown', 200, 150);
    fire(diagram.svg, 'pointermove', 260, 190);
    expect(objects?.children[0]?.getAttribute('transform')).not.toBe(before);
    diagram.setFrozen(true);
    expect(objects?.children[0]?.getAttribute('transform')).toBe(before);
    fire(diagram.svg, 'pointerup', 260, 190);
    expect(changes).toHaveLength(0);
  });

  it('draws a connection to a connection by a drag, with feedback on the way', () => {
    const changes: Scene[] = [];
    const connected: (ConnectionDrawn | undefined)[] = [];
    const { diagram, connections, feedback, ids } = mount(scene, changes, connected);
    diagram.setMode('connect');
    // From the service to the middle of c1, which runs at y 67 from x 300 to 500.
    fire(diagram.svg, 'pointerdown', 560, 320);
    fire(diagram.svg, 'pointermove', 400, 67);
    expect(feedback?.querySelector('[data-connect-line]')).not.toBeNull();
    expect(
      feedback?.querySelector('[data-connect-target]')?.getAttribute('data-connect-target'),
    ).toBe('c1');
    expect(diagram.svg.style.cursor).toBe('crosshair');
    fire(diagram.svg, 'pointerup', 400, 67);
    expect(feedback?.children).toHaveLength(0);
    expect(connected).toEqual([
      {
        sourceId: 's',
        targetId: 'c1',
        at: { x: 400, y: 67 },
        client: { x: 400, y: 67 },
        toggle: false,
      },
    ]);
    // The owner adds the connection; the scene stays as it was.
    expect(ids(connections)).toEqual(['c1', 'c2']);
    expect(changes).toHaveLength(0);
  });

  it('draws a connection by a click and a click, and ends without one elsewhere', () => {
    const connected: (ConnectionDrawn | undefined)[] = [];
    const { diagram, feedback } = mount(scene, [], connected);
    diagram.setMode('connect');
    fire(diagram.svg, 'pointerdown', 560, 320);
    fire(diagram.svg, 'pointerup', 560, 320);
    // The capture that the browser reports as lost after the release ends nothing (#328).
    diagram.svg.dispatchEvent(
      new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 1 }),
    );
    fire(diagram.svg, 'pointermove', 560, 60);
    expect(
      feedback?.querySelector('[data-connect-target]')?.getAttribute('data-connect-target'),
    ).toBe('r2');
    fire(diagram.svg, 'pointerdown', 560, 60);
    fire(diagram.svg, 'pointerup', 560, 60);
    expect(connected.map(endsOf)).toEqual([{ sourceId: 's', targetId: 'r2' }]);
    // Where it may not end: no highlight, the pointer "not allowed", and no connection.
    fire(diagram.svg, 'pointerdown', 560, 320);
    fire(diagram.svg, 'pointerup', 560, 320);
    fire(diagram.svg, 'pointermove', 200, 150);
    expect(feedback?.querySelector('[data-connect-target]')).toBeNull();
    expect(diagram.svg.style.cursor).toBe('not-allowed');
    fire(diagram.svg, 'pointerdown', 200, 150);
    expect(connected.map(endsOf)).toEqual([{ sourceId: 's', targetId: 'r2' }, undefined]);
    expect(feedback?.children).toHaveLength(0);
  });

  it('goes on drawing over a scene from outside, and ends without a connection once its source is gone', () => {
    const connected: (ConnectionDrawn | undefined)[] = [];
    const { diagram } = mount(scene, [], connected);
    diagram.setMode('connect');
    fire(diagram.svg, 'pointerdown', 560, 320);
    fire(diagram.svg, 'pointerup', 560, 320);
    // A read of the view lands between the two clicks.
    diagram.update(moveObject(scene, 'a', 0, 10));
    expect(connected).toEqual([]);
    fire(diagram.svg, 'pointerdown', 560, 60);
    fire(diagram.svg, 'pointerup', 560, 60);
    expect(connected.map(endsOf)).toEqual([{ sourceId: 's', targetId: 'r2' }]);
    // A read without the source ends the drawing.
    fire(diagram.svg, 'pointerdown', 560, 320);
    fire(diagram.svg, 'pointerup', 560, 320);
    diagram.update({ ...scene, objects: scene.objects.filter((each) => each.id !== 's') });
    expect(connected.map(endsOf)).toEqual([{ sourceId: 's', targetId: 'r2' }, undefined]);
  });

  it('ends anywhere for a tool that may, as the Magic Connector does, with Ctrl reported', () => {
    const connected: (ConnectionDrawn | undefined)[] = [];
    const host = document.createElement('div');
    document.body.append(host);
    mounted = mountDiagram(host, scene, {
      connectRules: {
        canStart: (id) => id === 's',
        canConnect: (_source, target) => target === 'r2',
        endsAnywhere: true,
      },
      onConnect: (connection) => connected.push(connection),
      onChange: () => undefined,
    });
    mounted.setMode('connect');
    fire(mounted.svg, 'pointerdown', 560, 320);
    fire(mounted.svg, 'pointerup', 560, 320);
    // On the background: no target, but a connection that ends there, without a highlight.
    fire(mounted.svg, 'pointermove', 450, 500);
    expect(mounted.svg.style.cursor).toBe('crosshair');
    mounted.svg.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        button: 0,
        clientX: 450,
        clientY: 500,
        ctrlKey: true,
      }),
    );
    expect(connected).toEqual([
      { sourceId: 's', at: { x: 450, y: 500 }, client: { x: 450, y: 500 }, toggle: true },
    ]);
    // On the actor, which the rules do not take: as on empty space.
    fire(mounted.svg, 'pointerdown', 560, 320);
    fire(mounted.svg, 'pointerup', 560, 320);
    fire(mounted.svg, 'pointerdown', 200, 150);
    expect(connected.at(-1)).toEqual({
      sourceId: 's',
      at: { x: 200, y: 150 },
      client: { x: 200, y: 150 },
      toggle: false,
    });
  });

  it('starts no connection where the rules do not let it', () => {
    const connected: (ConnectionDrawn | undefined)[] = [];
    const { diagram, feedback } = mount(scene, [], connected);
    diagram.setMode('connect');
    fire(diagram.svg, 'pointermove', 200, 150);
    expect(diagram.svg.style.cursor).toBe('not-allowed');
    fire(diagram.svg, 'pointerdown', 200, 150);
    fire(diagram.svg, 'pointermove', 560, 60);
    fire(diagram.svg, 'pointerup', 560, 60);
    expect(feedback?.children).toHaveLength(0);
    expect(connected).toEqual([]);
  });

  it('puts a dragged object back when the browser cancels the pointer', () => {
    const changes: Scene[] = [];
    const { diagram, objects } = mount(scene, changes);
    fire(diagram.svg, 'pointerdown', 200, 150);
    fire(diagram.svg, 'pointermove', 260, 190);
    expect(objects?.children[0]?.getAttribute('transform')).toBe('translate(60 40)');
    fire(diagram.svg, 'pointercancel', 260, 190);
    expect(objects?.children[0]?.getAttribute('transform')).toBe('translate(0 0)');
    expect(diagram.scene()).toBe(scene);
    expect(changes).toHaveLength(0);
  });

  it('adds no connection when the browser cancels the pointer', () => {
    const changes: Scene[] = [];
    const { diagram, connections, feedback, ids } = mount(scene, changes);
    diagram.setMode('connect');
    fire(diagram.svg, 'pointerdown', 560, 320);
    fire(diagram.svg, 'pointermove', 400, 67);
    fire(diagram.svg, 'pointercancel', 400, 67);
    expect(feedback?.children).toHaveLength(0);
    expect(ids(connections)).toEqual(['c1', 'c2']);
    expect(changes).toHaveLength(0);
  });

  it('cancels a drag when the mode changes', () => {
    const changes: Scene[] = [];
    const { diagram, objects } = mount(scene, changes);
    fire(diagram.svg, 'pointerdown', 200, 150);
    fire(diagram.svg, 'pointermove', 260, 190);
    diagram.setMode('connect');
    expect(objects?.children[0]?.getAttribute('transform')).toBe('translate(0 0)');
    expect(changes).toHaveLength(0);
  });

  it('removes its elements when destroyed', () => {
    const { diagram } = mount(scene);
    // The host holds the diagram's own element, which holds the SVG element (#267).
    const host = diagram.svg.parentElement?.parentElement;
    expect(host?.children).toHaveLength(1);
    diagram.destroy();
    mounted = undefined;
    expect(host?.children).toHaveLength(0);
  });
});

describe('the own engine, read-only', () => {
  function mountReadOnly(
    selections: (DiagramTarget | undefined)[] = [],
    viewports: Viewport[] = [],
    size = { width: 800, height: 600 },
  ) {
    const host = document.createElement('div');
    Object.defineProperty(host, 'clientWidth', { value: size.width });
    Object.defineProperty(host, 'clientHeight', { value: size.height });
    document.body.append(host);
    const changes: Scene[] = [];
    mounted = mountDiagram(host, scene, {
      readOnly: true,
      onChange: (changed) => changes.push(changed),
      onSelect: (target) => selections.push(target),
      onViewport: (viewport) => viewports.push(viewport),
    });
    const layers = [...(mounted.svg.firstElementChild?.children ?? [])];
    return { diagram: mounted, objects: layers[0], selection: layers[3], changes };
  }

  it('selects on a press the topmost object or a connection, and nothing on a background click', () => {
    const selections: (DiagramTarget | undefined)[] = [];
    const { diagram } = mountReadOnly(selections);
    fire(diagram.svg, 'pointerdown', 60, 60);
    fire(diagram.svg, 'pointerdown', 200, 150);
    fire(diagram.svg, 'pointerdown', 560, 200);
    fire(diagram.svg, 'pointerdown', 700, 500);
    fire(diagram.svg, 'pointerup', 701, 501);
    expect(selections).toEqual([
      { id: 'r', kind: 'object' },
      { id: 'a', kind: 'object' },
      { id: 'c2', kind: 'connection' },
      undefined,
    ]);
  });

  it('keeps the selection while a drag on the background pans', () => {
    const selections: (DiagramTarget | undefined)[] = [];
    const { diagram } = mountReadOnly(selections);
    fire(diagram.svg, 'pointerdown', 200, 150);
    fire(diagram.svg, 'pointerdown', 700, 500);
    fire(diagram.svg, 'pointermove', 650, 450);
    fire(diagram.svg, 'pointerup', 650, 450);
    expect(selections).toEqual([{ id: 'a', kind: 'object' }]);
  });

  it('moves nothing and adds nothing', () => {
    const { diagram, objects, changes } = mountReadOnly();
    fire(diagram.svg, 'pointerdown', 200, 150);
    fire(diagram.svg, 'pointermove', 260, 190);
    fire(diagram.svg, 'pointerup', 260, 190);
    diagram.setMode('connect');
    fire(diagram.svg, 'pointerdown', 200, 150);
    fire(diagram.svg, 'pointermove', 560, 60);
    fire(diagram.svg, 'pointerup', 560, 60);
    expect(objects?.children[0]?.getAttribute('transform')).toBe('translate(0 0)');
    expect(diagram.scene()).toBe(scene);
    expect(changes).toHaveLength(0);
  });

  it('shows a selection: a border and eight handles per object, a handle per connection point', () => {
    const { diagram, selection } = mountReadOnly();
    diagram.select(['r2', 'c2']);
    const c2 = scene.connections.find((connection) => connection.id === 'c2');
    expect(selection?.children).toHaveLength(1 + 8 + (c2?.points.length ?? 0));
    expect(selection?.children[0]?.getAttribute('x')).toBe('500');
    diagram.select([]);
    expect(selection?.children).toHaveLength(0);
  });

  it('zooms within its limits, pans to a point, and reports the viewport', () => {
    const viewports: Viewport[] = [];
    const { diagram } = mountReadOnly([], viewports);
    diagram.zoomTo(2);
    expect(diagram.viewport().k).toBe(2);
    diagram.zoomTo(100);
    expect(diagram.viewport().k).toBe(MAX_SCALE);
    diagram.zoomTo(1);
    diagram.panTo({ x: 560, y: 327 });
    expect(diagram.viewport()).toEqual({ x: 400 - 560, y: 300 - 327, k: 1 });
    expect(viewports.at(-1)).toEqual(diagram.viewport());
    expect(viewports.length).toBeGreaterThanOrEqual(4);
  });

  it('reveals an object out of view, and leaves the view alone when it is in view', () => {
    const { diagram } = mountReadOnly([], [], { width: 400, height: 300 });
    diagram.reveal('r');
    expect(diagram.viewport()).toEqual({ x: 0, y: 0, k: 1 });
    diagram.reveal('s');
    expect(diagram.viewport()).toEqual({ x: 200 - 560, y: 150 - 327.5, k: 1 });
  });
});

describe('the own engine, read-only with the selection tool (#300)', () => {
  interface Reader {
    readonly diagram: Diagram;
    readonly host: HTMLElement;
    readonly changes: Scene[];
    readonly selections: Selection[];
    /** What a viewer's presses reported. */
    readonly shown: (DiagramTarget | undefined)[];
    readonly creations: Creation[];
    readonly connected: (ConnectionDrawn | undefined)[];
    readonly reconnected: string[];
    readonly edits: DiagramTarget[];
    readonly opens: DiagramTarget[];
    readonly backgrounds: (DiagramTarget | undefined)[];
    readonly gestures: boolean[];
  }
  /**
   * A diagram with every callback of an editor's, read-only or not to begin with; `viewer` adds
   * `onSelect`, which makes a read-only diagram a viewer.
   */
  function mountWith(readOnly: boolean, viewer = false): Reader {
    const host = document.createElement('div');
    Object.defineProperty(host, 'clientWidth', { value: 800 });
    Object.defineProperty(host, 'clientHeight', { value: 600 });
    document.body.append(host);
    const reader: Omit<Reader, 'diagram' | 'host'> = {
      changes: [],
      selections: [],
      shown: [],
      creations: [],
      connected: [],
      reconnected: [],
      edits: [],
      opens: [],
      backgrounds: [],
      gestures: [],
    };
    mounted = mountDiagram(host, scene, {
      readOnly,
      ...(viewer ? { onSelect: (target) => reader.shown.push(target) } : {}),
      connectRules: { canStart: () => true, canConnect: () => true },
      canReconnect: () => true,
      onReconnect: (moved) => reader.reconnected.push(moved.componentId),
      onConnect: (connection) => reader.connected.push(connection),
      onChange: (changed) => reader.changes.push(changed),
      onGesture: (underWay) => reader.gestures.push(underWay),
      onSelectionChange: (selection) => reader.selections.push(selection),
      onCreate: (creation) => reader.creations.push(creation),
      onEdit: (target) => reader.edits.push(target),
      onOpen: (target) => reader.opens.push(target),
      onOpenBackground: (press) => reader.backgrounds.push(press.target),
      grid: { size: 12, snap: false, visible: false, guides: false },
    });
    return { diagram: mounted, host, ...reader };
  }
  const press = (svg: Element, x: number, y: number, init: PointerEventInit = {}) => {
    for (const type of ['pointerdown', 'pointerup']) {
      svg.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          button: 0,
          clientX: x,
          clientY: y,
          ...init,
        }),
      );
    }
  };
  const dragFrom = (svg: Element, from: [number, number], to: [number, number]) => {
    fire(svg, 'pointerdown', from[0], from[1]);
    fire(svg, 'pointermove', to[0], to[1]);
    fire(svg, 'pointerup', to[0], to[1]);
  };
  const dblclick = (svg: Element, x: number, y: number) =>
    svg.dispatchEvent(
      new MouseEvent('dblclick', {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: x,
        clientY: y,
      }),
    );
  const c2 = scene.connections.find((each) => each.id === 'c2');
  const [start, end] = c2?.points ?? [];
  if (start === undefined || end === undefined) {
    throw new Error('c2 has no route');
  }
  const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const actor = scene.objects.find((object) => object.id === 'a');
  if (actor === undefined) {
    throw new Error('No actor');
  }
  const label = labelBox(scene, actor);
  const onLabel = { x: label.x + label.width / 2, y: label.y + label.height / 2 };

  it('changes nothing by a drag, a handle, a bendpoint, an end of a connection, or the keys', () => {
    const { diagram, changes, reconnected, gestures } = mountWith(true);
    const objects = diagram.svg.firstElementChild?.children[0];
    // A drag of an object: the press selects it, and it stays.
    dragFrom(diagram.svg, [200, 150], [260, 190]);
    expect(diagram.selection().ids).toEqual(['a']);
    expect(objects?.children[0]?.getAttribute('transform')).toBe('translate(0 0)');
    // Its south-east handle, at (300, 200).
    dragFrom(diagram.svg, [300, 200], [340, 230]);
    // The middle of a selected connection, where an editor adds a bendpoint, and its end.
    diagram.select(['c2']);
    expect(diagram.svg.querySelectorAll('[data-bendpoint]')).toHaveLength(0);
    dragFrom(diagram.svg, [middle.x, middle.y], [middle.x + 80, middle.y]);
    diagram.select(['c2']);
    dragFrom(diagram.svg, [end.x, end.y], [80, 67]);
    expect(reconnected).toEqual([]);
    // The arrow keys.
    diagram.select(['a']);
    diagram.nudge(10, 0);
    diagram.flush();
    expect(diagram.scene()).toBe(scene);
    expect(changes).toEqual([]);
    // No gesture that can change the scene began.
    expect(gestures).toEqual([]);
    expect(diagram.svg.style.cursor).toBe('');
  });

  it('creates and connects nothing with such a tool in hand, which selects instead', () => {
    const { diagram, creations, connected, changes } = mountWith(true);
    diagram.setMode('create');
    expect(diagram.svg.style.cursor).toBe('');
    dragFrom(diagram.svg, [605, 403], [740, 470]);
    press(diagram.svg, 250, 150);
    expect(creations).toEqual([]);
    expect(diagram.selection().ids).toEqual(['a']);
    diagram.setMode('connect');
    expect(diagram.svg.style.cursor).toBe('');
    // From the service to the second role, by a drag and by a click and a click.
    dragFrom(diagram.svg, [560, 320], [560, 60]);
    press(diagram.svg, 560, 320);
    press(diagram.svg, 560, 60);
    expect(connected).toEqual([]);
    expect(diagram.svg.firstElementChild?.children[2]?.children).toHaveLength(0);
    expect(diagram.selection().ids).toEqual(['r2']);
    expect(changes).toEqual([]);
  });

  it('keeps the selection tool: a press, Ctrl, the marquee, and a click on the background', () => {
    const { diagram, selections } = mountWith(true);
    press(diagram.svg, 200, 150);
    press(diagram.svg, 560, 60, { ctrlKey: true });
    expect(diagram.selection()).toEqual({ ids: ['a', 'r2'], primary: 'r2' });
    // A drag on the background draws a marquee, as for an editor. That it does not move the view
    // is the test's below, "moves its view by the middle button and with the space bar held, not by
    // a plain drag", with the mouse events that the view's moving listens to.
    fire(diagram.svg, 'pointerdown', 480, 280);
    fire(diagram.svg, 'pointermove', 650, 400);
    const feedback = diagram.svg.firstElementChild?.children[2];
    expect(feedback?.querySelector('[data-marquee]')?.getAttribute('width')).toBe('170');
    fire(diagram.svg, 'pointerup', 650, 400);
    expect(diagram.selection()).toEqual({ ids: ['s'], primary: 's' });
    expect(diagram.viewport()).toEqual({ x: 0, y: 0, k: 1 });
    // The marquee tool takes the connections within it too.
    diagram.setMode('marquee');
    dragFrom(diagram.svg, [480, 20], [650, 400]);
    expect(diagram.selection().ids).toEqual(['r2', 's', 'c2']);
    diagram.setMode('select');
    press(diagram.svg, 700, 500);
    expect(diagram.selection().ids).toEqual([]);
    expect(selections.map((each) => each.ids)).toEqual([
      ['a'],
      ['a', 'r2'],
      ['s'],
      ['r2', 's', 'c2'],
      [],
    ]);
  });

  it('opens on a double click, also on a label, and asks for no edit of a label', () => {
    const { diagram, edits, opens } = mountWith(true);
    // The second click on the label of a selected object asks an editor to edit it.
    press(diagram.svg, onLabel.x, onLabel.y);
    press(diagram.svg, onLabel.x, onLabel.y);
    dblclick(diagram.svg, onLabel.x, onLabel.y);
    dblclick(diagram.svg, 250, 180);
    dblclick(diagram.svg, middle.x, middle.y);
    expect(edits).toEqual([]);
    expect(opens).toEqual([
      { id: 'a', kind: 'object' },
      { id: 'a', kind: 'object' },
      { id: 'c2', kind: 'connection' },
    ]);
  });

  it("opens on a viewer's double click as well", () => {
    const { diagram, edits, opens } = mountWith(true, true);
    dblclick(diagram.svg, onLabel.x, onLabel.y);
    expect(edits).toEqual([]);
    expect(opens).toEqual([{ id: 'a', kind: 'object' }]);
  });

  /**
   * The test DOM has no `createSVGPoint` that d3 can use; without it d3 takes the place of a
   * pointer from the element's rectangle, as it does in a browser without SVG points.
   */
  const withoutSvgPoints = (diagram: Diagram) => {
    Object.defineProperty(diagram.svg, 'createSVGPoint', { value: undefined });
  };
  /** Longer than d3's zoom takes to go to the view of a double click (250 ms). */
  const afterZoom = () => new Promise((resolve) => setTimeout(resolve, 400));

  it('reports a double click on the background to the host, and never zooms on it', async () => {
    // With the selection tool, and as a viewer, whose drag on the background moves the view.
    for (const viewer of [false, true]) {
      const { diagram, backgrounds, opens, changes } = mountWith(true, viewer);
      withoutSvgPoints(diagram);
      dblclick(diagram.svg, 700, 500);
      await afterZoom();
      expect(diagram.viewport()).toEqual({ x: 0, y: 0, k: 1 });
      expect(backgrounds).toEqual([undefined]);
      expect(opens).toEqual([]);
      expect(changes).toEqual([]);
      expect(diagram.selection().ids).toEqual([]);
      // With a tool that creates in hand, which a read-only diagram does not follow, all the same.
      diagram.setMode('create');
      dblclick(diagram.svg, 700, 500);
      expect(backgrounds).toHaveLength(2);
      diagram.destroy();
      mounted = undefined;
    }
  });

  /** An editor's diagram, a reader's with the selection tool, and a viewer's. */
  const EVERYONE = [
    [false, false],
    [true, false],
    [true, true],
  ] as const;

  it('never zooms on a double click with the space bar held either, and opens nothing', async () => {
    for (const [readOnly, viewer] of EVERYONE) {
      const { diagram, host, backgrounds, opens, edits } = mountWith(readOnly, viewer);
      withoutSvgPoints(diagram);
      host.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      dblclick(diagram.svg, 700, 500);
      dblclick(diagram.svg, 200, 150);
      dblclick(diagram.svg, onLabel.x, onLabel.y);
      await afterZoom();
      expect(diagram.viewport()).toEqual({ x: 0, y: 0, k: 1 });
      expect([backgrounds, opens, edits]).toEqual([[], [], []]);
      diagram.destroy();
      mounted = undefined;
    }
  });

  /**
   * A drag with a button of the mouse, as the library that moves the view hears it: mouse events,
   * the press on the diagram and the rest on the window. The pointer events of the same drag go
   * first, as in a browser, so that the engine's own gestures see it too.
   */
  const mouseDrag = (
    svg: Element,
    button: number,
    from: [number, number],
    to: [number, number],
  ) => {
    const init = (x: number, y: number) => ({
      bubbles: true,
      cancelable: true,
      view: window,
      button,
      clientX: x,
      clientY: y,
    });
    const feedback = svg.firstElementChild?.children[2];
    svg.dispatchEvent(new PointerEvent('pointerdown', { ...init(...from), pointerId: 1 }));
    svg.dispatchEvent(new MouseEvent('mousedown', init(...from)));
    svg.dispatchEvent(new PointerEvent('pointermove', { ...init(...to), pointerId: 1 }));
    window.dispatchEvent(new MouseEvent('mousemove', init(...to)));
    const marquee = feedback?.querySelector('[data-marquee]') !== null;
    svg.dispatchEvent(new PointerEvent('pointerup', { ...init(...to), pointerId: 1 }));
    window.dispatchEvent(new MouseEvent('mouseup', init(...to)));
    return { marquee };
  };

  it('moves its view by the middle button and with the space bar held, not by a plain drag', () => {
    const { diagram, host, changes } = mountWith(true);
    withoutSvgPoints(diagram);
    Object.defineProperty(diagram.svg, 'clientLeft', { value: 0 });
    Object.defineProperty(diagram.svg, 'clientTop', { value: 0 });
    // The middle button moves the view by the drag, and draws no marquee.
    expect(mouseDrag(diagram.svg, 1, [700, 500], [650, 460])).toEqual({ marquee: false });
    expect(diagram.viewport()).toEqual({ x: -50, y: -40, k: 1 });
    // A plain drag on the background is the marquee's, as for an editor: the view stays.
    expect(mouseDrag(diagram.svg, 0, [700, 500], [650, 460])).toEqual({ marquee: true });
    expect(diagram.viewport()).toEqual({ x: -50, y: -40, k: 1 });
    // With the space bar held the same drag moves the view, and draws no marquee.
    host.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(mouseDrag(diagram.svg, 0, [700, 500], [650, 460])).toEqual({ marquee: false });
    expect(diagram.viewport()).toEqual({ x: -100, y: -80, k: 1 });
    host.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }));
    expect(diagram.selection().ids).toEqual([]);
    expect(changes).toEqual([]);
  });

  it('moves its view with the space bar held from an object, its handle, and a connection (#686)', () => {
    for (const [readOnly, viewer] of EVERYONE) {
      const { diagram, host, changes, selections, shown, gestures } = mountWith(readOnly, viewer);
      withoutSvgPoints(diagram);
      Object.defineProperty(diagram.svg, 'clientLeft', { value: 0 });
      Object.defineProperty(diagram.svg, 'clientTop', { value: 0 });
      diagram.select(['a']);
      host.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      // The object that is selected, its south-east handle, another object, and a connection: each
      // drag moves the view by (-10, 0), and with it where the next one begins.
      const from: readonly [number, number][] = [
        [200, 150],
        [300, 200],
        [560, 320],
        [middle.x, middle.y],
      ];
      for (const [index, [x, y]] of from.entries()) {
        const moved = -10 * index;
        mouseDrag(diagram.svg, 0, [x + moved, y], [x + moved - 10, y]);
        expect(diagram.viewport()).toEqual({ x: moved - 10, y: 0, k: 1 });
      }
      expect(diagram.selection().ids).toEqual(['a']);
      expect([changes, selections, shown, gestures]).toEqual([[], [], [], []]);
      diagram.destroy();
      mounted = undefined;
    }
  });

  it("leaves a finger's drag of a viewer as it is with the space bar held", () => {
    const { diagram, host, shown } = mountWith(true, true);
    diagram.setTouch({ panOnDrag: true });
    host.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    const finger = (type: string, clientX: number) =>
      diagram.svg.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId: 7,
          pointerType: 'touch',
          button: 0,
          clientX,
          clientY: 150,
        }),
      );
    finger('pointerdown', 200);
    finger('pointermove', 160);
    finger('pointerup', 160);
    expect(diagram.viewport()).toEqual({ x: -40, y: 0, k: 1 });
    expect(shown).toEqual([]);
  });

  it('tells the host page whether the space bar is held (#686)', () => {
    const { diagram, host } = mountWith(false);
    const space = (type: 'keydown' | 'keyup') =>
      host.dispatchEvent(new KeyboardEvent(type, { key: ' ', bubbles: true }));
    expect(diagram.spaceHeld()).toBe(false);
    space('keydown');
    expect(diagram.spaceHeld()).toBe(true);
    space('keyup');
    expect(diagram.spaceHeld()).toBe(false);
    // The focus goes elsewhere, where the release of the key goes too.
    space('keydown');
    host.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(diagram.spaceHeld()).toBe(false);
  });

  it('shows the hand over everything with the space bar held, then the cursor of what is there', () => {
    const { diagram, host } = mountWith(false);
    const space = (type: 'keydown' | 'keyup') =>
      host.dispatchEvent(new KeyboardEvent(type, { key: ' ', bubbles: true }));
    diagram.select(['a']);
    space('keydown');
    // Its south-east handle, and beside every object.
    fire(diagram.svg, 'pointermove', 300, 200);
    expect(diagram.svg.style.cursor).toBe('grab');
    space('keyup');
    expect(diagram.svg.style.cursor).toBe('nwse-resize');
    fire(diagram.svg, 'pointermove', 700, 500);
    expect(diagram.svg.style.cursor).toBe('');
    // With a tool in hand: one that creates shows its cursor again, and so does one that connects.
    for (const [tool, shown] of [
      ['create', 'crosshair'],
      ['connect', 'not-allowed'],
    ] as const) {
      diagram.setMode(tool);
      space('keydown');
      fire(diagram.svg, 'pointermove', 700, 500);
      expect(diagram.svg.style.cursor).toBe('grab');
      space('keyup');
      expect(diagram.svg.style.cursor).toBe(shown);
    }
  });

  it('scrolls no page by the space bar, and leaves the one of a control in the host to it', () => {
    const { diagram, host } = mountWith(false);
    const inside = document.createElement('textarea');
    host.append(inside);
    const space = (on: Element, key = ' ') => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      on.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(space(inside)).toBe(false);
    expect(diagram.svg.style.cursor).toBe('');
    // At its first press, and while it repeats.
    expect([space(host), space(host)]).toEqual([true, true]);
    expect(diagram.svg.style.cursor).toBe('grab');
    expect(space(host, 'x')).toBe(false);
  });

  it('takes the space bar as released once the focus leaves the diagram (#328)', () => {
    // Each way the release of the key can go elsewhere: the focus moves out of the diagram, the
    // window loses it, or the tab is hidden.
    const leaves: ((host: HTMLElement) => void)[] = [
      (host) => host.dispatchEvent(new FocusEvent('focusout', { bubbles: true })),
      () => window.dispatchEvent(new Event('blur')),
      () => {
        const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        document.dispatchEvent(new Event('visibilitychange'));
        state.mockRestore();
      },
    ];
    for (const leave of leaves) {
      const { diagram, host } = mountWith(false);
      withoutSvgPoints(diagram);
      Object.defineProperty(diagram.svg, 'clientLeft', { value: 0 });
      Object.defineProperty(diagram.svg, 'clientTop', { value: 0 });
      host.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      expect(diagram.svg.style.cursor).toBe('grab');
      leave(host);
      expect(diagram.svg.style.cursor).toBe('');
      // The drag on the background is the marquee's again, and the view stays.
      expect(mouseDrag(diagram.svg, 0, [700, 500], [650, 460])).toEqual({ marquee: true });
      expect(diagram.viewport()).toEqual({ x: 0, y: 0, k: 1 });
      // A press selects again.
      press(diagram.svg, 200, 150);
      expect(diagram.selection().ids).toEqual(['a']);
      diagram.destroy();
      mounted = undefined;
    }
  });

  it('keeps the space bar held while the focus moves within the diagram', () => {
    const { diagram, host } = mountWith(false);
    const inside = document.createElement('textarea');
    host.append(inside);
    host.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    host.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: inside }));
    expect(diagram.svg.style.cursor).toBe('grab');
    // A tab that shows again is no release either.
    document.dispatchEvent(new Event('visibilitychange'));
    expect(diagram.svg.style.cursor).toBe('grab');
  });

  it('listens to the window, the document, and its host no longer once it is destroyed', () => {
    const { diagram, host } = mountWith(false);
    host.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    diagram.destroy();
    mounted = undefined;
    // The cursor shows what a listener that was left would do: take the space bar as released.
    window.dispatchEvent(new Event('blur'));
    expect(diagram.svg.style.cursor).toBe('grab');
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    state.mockRestore();
    expect(diagram.svg.style.cursor).toBe('grab');
    host.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(diagram.svg.style.cursor).toBe('grab');
    // The one of the keys goes through `listen`, as those of the pointer and the wheel do.
    host.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }));
    expect(diagram.svg.style.cursor).toBe('grab');
  });

  it("ends a mouse's drag without its result when its capture is lost (#328)", () => {
    const { diagram, changes, gestures } = mountWith(false);
    const objects = diagram.svg.firstElementChild?.children[0];
    const lose = () =>
      diagram.svg.dispatchEvent(
        new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 1 }),
      );
    fire(diagram.svg, 'pointerdown', 200, 150);
    fire(diagram.svg, 'pointermove', 260, 190);
    expect(objects?.children[0]?.getAttribute('transform')).toBe('translate(60 40)');
    lose();
    expect(objects?.children[0]?.getAttribute('transform')).toBe('translate(0 0)');
    expect(gestures).toEqual([true, false]);
    // The pointer moves on without a button: nothing follows it.
    fire(diagram.svg, 'pointermove', 320, 230);
    diagram.flush();
    expect(diagram.scene()).toBe(scene);
    expect(changes).toEqual([]);
    // After a release the browser reports the capture as lost too: the drag keeps its result.
    fire(diagram.svg, 'pointerdown', 200, 150);
    fire(diagram.svg, 'pointermove', 260, 190);
    fire(diagram.svg, 'pointerup', 260, 190);
    lose();
    expect(changes).toHaveLength(1);
    expect(changes[0]?.objects[0]?.bounds).toEqual(at(60, 40, 300, 200));
  });

  interface Point {
    readonly x: number;
    readonly y: number;
  }
  const at2 = (x: number, y: number): Point => ({ x, y });
  // Every gesture that a held button of a mouse or pen carries, each with the release that would
  // give its result: lost capture ends it, and the moves and the release after it do nothing.
  const lostGestures: {
    readonly name: string;
    readonly pointerType: 'mouse' | 'pen';
    /** Prepares the diagram and answers the press, the move, and where the release would be. */
    readonly begin: (diagram: Diagram) => readonly [Point, Point, Point];
  }[] = [
    {
      name: 'a move of an object',
      pointerType: 'mouse',
      begin: () => [at2(200, 150), at2(260, 190), at2(280, 200)],
    },
    {
      name: 'a resize by a handle',
      pointerType: 'mouse',
      begin: (diagram) => {
        diagram.select(['a']);
        return [at2(300, 200), at2(340, 230), at2(350, 240)];
      },
    },
    {
      name: 'a bendpoint',
      pointerType: 'mouse',
      begin: (diagram) => {
        diagram.select(['c2']);
        return [middle, at2(middle.x + 80, middle.y), at2(middle.x + 90, middle.y)];
      },
    },
    {
      name: 'a move of an end of a connection',
      pointerType: 'mouse',
      begin: (diagram) => {
        diagram.select(['c2']);
        // To the actor's role (20 + 60, 40 + 27).
        return [end, at2(80, 60), at2(80, 67)];
      },
    },
    {
      name: 'a marquee',
      pointerType: 'mouse',
      begin: () => [at2(700, 500), at2(480, 280), at2(480, 20)],
    },
    {
      name: 'a creation by a drag',
      pointerType: 'mouse',
      begin: (diagram) => {
        diagram.setMode('create');
        return [at2(700, 400), at2(760, 450), at2(780, 480)];
      },
    },
    {
      name: 'a connection drawn by a drag',
      pointerType: 'mouse',
      begin: (diagram) => {
        diagram.setMode('connect');
        return [at2(560, 320), at2(560, 200), at2(560, 60)];
      },
    },
    {
      name: "a pen's move of the view",
      pointerType: 'pen',
      begin: () => [at2(700, 500), at2(650, 470), at2(600, 440)],
    },
    ...(['mouse', 'pen'] as const).map((pointerType) => ({
      name: `a drag from the connect handle by a ${pointerType}`,
      pointerType,
      begin: (diagram: Diagram) => {
        diagram.select(['s']);
        const plus = connectHandlePosition(scene, 's', 1);
        if (plus === undefined) {
          throw new Error('No connect handle');
        }
        return [plus, at2(560, 200), at2(560, 60)] as const;
      },
    })),
  ];
  it.each(lostGestures)(
    'ends $name without its result when the capture is lost (#328)',
    ({ pointerType, begin }) => {
      const send = (diagram: Diagram, type: string, point: Point) =>
        diagram.svg.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerId: 1,
            pointerType,
            button: 0,
            clientX: point.x,
            clientY: point.y,
          }),
        );
      /** What the gesture gives: with `lost`, the capture goes after the first move. */
      const outcome = (lost: boolean) => {
        const reader = mountWith(false);
        const { diagram } = reader;
        const handles: ConnectHandleGesture[] = [];
        diagram.setTouch({ panOnDrag: true, onConnectHandle: (gesture) => handles.push(gesture) });
        const [press, move, release] = begin(diagram);
        send(diagram, 'pointerdown', press);
        // A press selects what it is on; what counts is the selection after it.
        const selected = diagram.selection().ids;
        send(diagram, 'pointermove', move);
        let view = diagram.viewport();
        if (lost) {
          diagram.svg.dispatchEvent(
            new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 1, pointerType }),
          );
          view = diagram.viewport();
        }
        send(diagram, 'pointermove', release);
        send(diagram, 'pointerup', release);
        diagram.flush();
        const feedback = diagram.svg.firstElementChild?.children[2];
        const result = {
          changes: reader.changes.length,
          creations: reader.creations.length,
          connected: reader.connected.filter((each) => each !== undefined).length,
          reconnected: reader.reconnected.length,
          handles: handles.length,
          selected: diagram.selection().ids.join() !== selected.join(),
          moved: JSON.stringify(diagram.viewport()) !== JSON.stringify(view),
        };
        const rest = {
          sceneKept: diagram.scene() === scene,
          feedback: feedback?.children.length,
          underWay: reader.gestures.at(-1) ?? false,
        };
        diagram.destroy();
        mounted = undefined;
        return { result, rest };
      };
      const nothing = {
        changes: 0,
        creations: 0,
        connected: 0,
        reconnected: 0,
        handles: 0,
        selected: false,
        moved: false,
      };
      // The gesture has a result when it is released, so the case below proves something.
      expect(outcome(false).result).not.toEqual(nothing);
      expect(outcome(true)).toEqual({
        result: nothing,
        rest: { sceneKept: true, feedback: 0, underWay: false },
      });
    },
  );

  it('turns read-only while a drag is under way, which ends without its result', () => {
    const { diagram, changes, gestures } = mountWith(false);
    const objects = diagram.svg.firstElementChild?.children[0];
    fire(diagram.svg, 'pointerdown', 200, 150);
    fire(diagram.svg, 'pointermove', 260, 190);
    expect(objects?.children[0]?.getAttribute('transform')).toBe('translate(60 40)');
    diagram.setReadOnly(true);
    expect(objects?.children[0]?.getAttribute('transform')).toBe('translate(0 0)');
    expect(gestures).toEqual([true, false]);
    fire(diagram.svg, 'pointerup', 260, 190);
    dragFrom(diagram.svg, [200, 150], [260, 190]);
    expect(diagram.scene()).toBe(scene);
    expect(changes).toEqual([]);
  });

  it('turns read-only with moves by the keys not reported yet, which go back', () => {
    vi.useFakeTimers();
    try {
      const { diagram, changes, gestures } = mountWith(false);
      diagram.select(['a']);
      diagram.nudge(10, 0);
      expect(diagram.scene()).not.toBe(scene);
      // A scene from outside meanwhile is held until the keys rest.
      const read = moveObject(scene, 's', 0, 12);
      diagram.update(read);
      diagram.setReadOnly(true);
      // The moves are gone, and the held scene is the one shown.
      expect(diagram.scene()).toBe(read);
      expect(gestures).toEqual([true, false]);
      vi.advanceTimersByTime(NUDGE_REST_MS * 2);
      diagram.flush();
      expect(changes).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('turns editable again: a drag moves, and the tool in hand creates', () => {
    const { diagram, changes, creations } = mountWith(true);
    diagram.setMode('create');
    press(diagram.svg, 700, 500);
    expect(creations).toEqual([]);
    diagram.setReadOnly(false);
    expect(diagram.svg.style.cursor).toBe('crosshair');
    press(diagram.svg, 700, 500);
    expect(creations).toEqual([{ containerId: undefined, bounds: at(700, 500, 0, 0) }]);
    diagram.setMode('select');
    dragFrom(diagram.svg, [200, 150], [260, 190]);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.objects[0]?.bounds).toEqual(at(60, 40, 300, 200));
    // A handle of the selection resizes again, and a selected connection shows its bendpoints.
    diagram.select(['c2']);
    expect(diagram.svg.querySelectorAll('[data-bendpoint="create"]')).toHaveLength(1);
    diagram.setReadOnly(true);
    expect(diagram.svg.querySelectorAll('[data-bendpoint]')).toHaveLength(0);
  });
});

describe('the own engine, editing: the selection', () => {
  function fireWith(
    target: Element,
    type: string,
    x: number,
    y: number,
    init: { ctrlKey?: boolean; shiftKey?: boolean; button?: number } = {},
  ) {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        button: 0,
        clientX: x,
        clientY: y,
        ...init,
      }),
    );
  }
  function mountEditing(options: { onChange?: (scene: Scene) => void } = {}) {
    const host = document.createElement('div');
    Object.defineProperty(host, 'clientWidth', { value: 800 });
    Object.defineProperty(host, 'clientHeight', { value: 600 });
    document.body.append(host);
    const selections: Selection[] = [];
    /** Of each, whether it is what is left of the selection before. */
    const kept: boolean[] = [];
    /** What was chosen again while it was selected already. */
    const again: Selection[] = [];
    mounted = mountDiagram(host, scene, {
      ...options,
      onChosenAgain: (selection) => {
        again.push(selection);
      },
      onSelectionChange: (selection, left) => {
        selections.push(selection);
        kept.push(left);
      },
      grid: { size: 12, snap: false, visible: false, guides: false },
    });
    const layers = [...(mounted.svg.firstElementChild?.children ?? [])];
    return {
      diagram: mounted,
      objects: layers[0],
      feedback: layers[2],
      selection: layers[3],
      selections,
      kept,
      again,
      host,
    };
  }
  const click = (svg: Element, x: number, y: number, init = {}) => {
    fireWith(svg, 'pointerdown', x, y, init);
    fireWith(svg, 'pointerup', x, y, init);
  };

  it('selects with a press, adds with Ctrl, makes primary with Shift, and clears on a background click', () => {
    const { diagram, selection, selections } = mountEditing();
    click(diagram.svg, 560, 60);
    click(diagram.svg, 560, 320, { ctrlKey: true });
    expect(diagram.selection()).toEqual({ ids: ['r2', 's'], primary: 's' });
    expect(selection?.querySelectorAll('[data-handle="primary"]')).toHaveLength(8);
    expect(selection?.querySelectorAll('[data-handle="secondary"]')).toHaveLength(8);
    click(diagram.svg, 560, 60, { shiftKey: true });
    expect(diagram.selection()).toEqual({ ids: ['r2', 's'], primary: 'r2' });
    click(diagram.svg, 560, 320, { ctrlKey: true });
    expect(diagram.selection()).toEqual({ ids: ['r2'], primary: 'r2' });
    // A plain press on a selected object keeps the selection until the release selects it alone.
    click(diagram.svg, 560, 320, { ctrlKey: true });
    fireWith(diagram.svg, 'pointerdown', 560, 60);
    expect(diagram.selection().ids).toEqual(['r2', 's']);
    fireWith(diagram.svg, 'pointerup', 560, 60);
    expect(diagram.selection()).toEqual({ ids: ['r2'], primary: 'r2' });
    click(diagram.svg, 700, 500);
    expect(diagram.selection()).toEqual({ ids: [], primary: undefined });
    expect(selections.at(-1)).toEqual({ ids: [], primary: undefined });
    expect(selection?.children).toHaveLength(0);
  });

  it('tells of a press on what is selected already, and on the background when nothing is (#623)', () => {
    const { diagram, selections, again } = mountEditing();
    diagram.select(['r2']);
    click(diagram.svg, 560, 60);
    expect(selections).toEqual([]);
    expect(again).toEqual([{ ids: ['r2'], primary: 'r2' }]);
    diagram.select([]);
    click(diagram.svg, 700, 500);
    expect(again.slice(1)).toEqual([{ ids: [], primary: undefined }]);
    // Another choice is no choice again, and neither is a scene that lacks nothing of the selection.
    click(diagram.svg, 560, 60);
    diagram.update(scene);
    expect(selections).toEqual([{ ids: ['r2'], primary: 'r2' }]);
    expect(again).toHaveLength(2);
  });

  it('tells so too of a marquee, of a press while it is frozen, and of a press on a handle (#623)', () => {
    const { diagram, selections, again } = mountEditing({ onChange: () => undefined });
    const r2 = { ids: ['r2'], primary: 'r2' };
    diagram.select(['r2']);
    fireWith(diagram.svg, 'pointerdown', 480, 20);
    fireWith(diagram.svg, 'pointermove', 650, 120);
    fireWith(diagram.svg, 'pointerup', 650, 120);
    expect(again).toEqual([r2]);
    diagram.setFrozen(true);
    click(diagram.svg, 560, 60);
    expect(again).toEqual([r2, r2]);
    diagram.setFrozen(false);
    const { x, y } = scene.objects.find(({ id }) => id === 'r2')?.bounds ?? { x: 0, y: 0 };
    click(diagram.svg, x, y);
    expect(again).toEqual([r2, r2, r2]);
    expect(selections).toEqual([]);
  });

  it('draws a marquee on the background that selects the objects within it, with the tool the connections too', () => {
    const { diagram, feedback } = mountEditing();
    fireWith(diagram.svg, 'pointerdown', 480, 20);
    fireWith(diagram.svg, 'pointermove', 650, 120);
    expect(feedback?.querySelector('[data-marquee]')?.getAttribute('width')).toBe('170');
    fireWith(diagram.svg, 'pointerup', 650, 120);
    expect(feedback?.children).toHaveLength(0);
    expect(diagram.selection()).toEqual({ ids: ['r2'], primary: 'r2' });
    // The viewport did not pan: a plain drag on the background is a marquee, not a pan.
    expect(diagram.viewport()).toEqual({ x: 0, y: 0, k: 1 });
    diagram.setMode('marquee');
    fireWith(diagram.svg, 'pointerdown', 480, 20);
    fireWith(diagram.svg, 'pointermove', 650, 400);
    fireWith(diagram.svg, 'pointerup', 650, 400);
    expect(diagram.selection()).toEqual({ ids: ['r2', 's', 'c2'], primary: 'c2' });
    // Shift adds to the selection, Ctrl toggles.
    fireWith(diagram.svg, 'pointerdown', -10, -10, { shiftKey: true });
    fireWith(diagram.svg, 'pointermove', 350, 250, { shiftKey: true });
    fireWith(diagram.svg, 'pointerup', 350, 250, { shiftKey: true });
    expect(diagram.selection().ids).toEqual(['r2', 's', 'c2', 'a', 'r']);
    fireWith(diagram.svg, 'pointerdown', 480, 20, { ctrlKey: true });
    fireWith(diagram.svg, 'pointermove', 650, 120, { ctrlKey: true });
    fireWith(diagram.svg, 'pointerup', 650, 120, { ctrlKey: true });
    expect(diagram.selection().ids).toEqual(['s', 'c2', 'a', 'r']);
  });

  it('moves nothing without onChange, and reports a changed scene with it', () => {
    const { diagram, objects } = mountEditing();
    fireWith(diagram.svg, 'pointerdown', 200, 150);
    fireWith(diagram.svg, 'pointermove', 260, 190);
    fireWith(diagram.svg, 'pointerup', 260, 190);
    expect(objects?.children[0]?.getAttribute('transform')).toBe('translate(0 0)');
    expect(diagram.selection()).toEqual({ ids: ['a'], primary: 'a' });
    diagram.destroy();
    const changes: Scene[] = [];
    const editable = mountEditing({ onChange: (changed) => changes.push(changed) });
    fireWith(editable.diagram.svg, 'pointerdown', 200, 150);
    fireWith(editable.diagram.svg, 'pointermove', 260, 190);
    fireWith(editable.diagram.svg, 'pointerup', 260, 190);
    expect(changes).toHaveLength(1);
    expect(editable.diagram.selection()).toEqual({ ids: ['a'], primary: 'a' });
  });

  it('keeps the selection and the viewport when a scene comes from outside, without what is gone', () => {
    const { diagram, selections, kept } = mountEditing();
    diagram.select(['r2', 's'], 'r2');
    diagram.zoomTo(2);
    diagram.update(moveObject(scene, 's', 0, 10));
    expect(diagram.selection()).toEqual({ ids: ['r2', 's'], primary: 'r2' });
    expect(diagram.viewport().k).toBe(2);
    const without = buildScene(
      { id: 'v', children: [element('r2', 'role', at(500, 40, 120, 55))] },
      CONCEPTS,
      APPROXIMATE_MEASURE,
    );
    diagram.update(without);
    expect(diagram.selection()).toEqual({ ids: ['r2'], primary: 'r2' });
    // It tells what is left as the selection that is kept, and a press as another one (#571).
    fire(diagram.svg, 'pointerdown', 700, 500);
    fire(diagram.svg, 'pointerup', 700, 500);
    expect(selections.map(({ ids }) => ids)).toEqual([['r2'], []]);
    expect(kept).toEqual([true, false]);
  });

  it('selects everything, and names what lies at a point of the window', () => {
    const { diagram, selections } = mountEditing();
    expect(diagram.selectAll()).toEqual({
      ids: ['a', 'r', 'r2', 's', 'c1', 'c2'],
      primary: 'c2',
    });
    // Select All comes from outside: it is not reported as the user's change.
    expect(selections).toHaveLength(0);
    expect(diagram.targetAt({ x: 560, y: 200 })).toEqual({ id: 'c2', kind: 'connection' });
    expect(diagram.targetAt({ x: 60, y: 60 })).toEqual({ id: 'r', kind: 'object' });
    expect(diagram.targetAt({ x: 700, y: 500 })).toBeUndefined();
  });

  it('cancels a marquee from outside', () => {
    const { diagram, feedback } = mountEditing();
    fireWith(diagram.svg, 'pointerdown', 480, 20);
    fireWith(diagram.svg, 'pointermove', 650, 120);
    diagram.cancel();
    expect(feedback?.children).toHaveLength(0);
    fireWith(diagram.svg, 'pointerup', 650, 120);
    expect(diagram.selection()).toEqual({ ids: [], primary: undefined });
  });
});

describe('the own engine, editing: moving and resizing', () => {
  function fireWith(
    target: Element,
    type: string,
    x: number,
    y: number,
    init: { ctrlKey?: boolean; shiftKey?: boolean } = {},
  ) {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        button: 0,
        clientX: x,
        clientY: y,
        ...init,
      }),
    );
  }
  function mountEditable(grid: Partial<GridSettings> = {}) {
    const host = document.createElement('div');
    Object.defineProperty(host, 'clientWidth', { value: 800 });
    Object.defineProperty(host, 'clientHeight', { value: 600 });
    document.body.append(host);
    const changes: Scene[] = [];
    mounted = mountDiagram(host, scene, {
      onChange: (changed) => changes.push(changed),
      grid: { ...DEFAULT_GRID, snap: false, visible: false, guides: false, ...grid },
    });
    const layers = [...(mounted.svg.firstElementChild?.children ?? [])];
    return { diagram: mounted, objects: layers[0], feedback: layers[2], changes, host };
  }
  const boundsOf = (diagram: Diagram, id: string) =>
    diagram.scene().objects.find((object) => object.id === id)?.bounds;
  const drag = (svg: Element, from: [number, number], to: [number, number], init = {}) => {
    fireWith(svg, 'pointerdown', from[0], from[1], init);
    fireWith(svg, 'pointermove', to[0], to[1], init);
    fireWith(svg, 'pointerup', to[0], to[1], init);
  };

  it('drags the whole selection with what is nested in it, and reports the scene once', () => {
    const { diagram, changes } = mountEditable();
    diagram.select(['r2', 's', 'a']);
    drag(diagram.svg, [560, 60], [600, 90]);
    expect(boundsOf(diagram, 'r2')).toEqual(at(540, 70, 120, 55));
    expect(boundsOf(diagram, 's')).toEqual(at(540, 330, 120, 55));
    expect(boundsOf(diagram, 'a')).toEqual(at(40, 30, 300, 200));
    // The object nested in a moved one moves along, and is not moved twice when selected too.
    expect(boundsOf(diagram, 'r')).toEqual(at(60, 70, 120, 55));
    expect(changes).toHaveLength(1);
    expect(diagram.selection().ids).toEqual(['r2', 's', 'a']);
    // A press on a selected object without a drag selects it alone afterwards.
    fireWith(diagram.svg, 'pointerdown', 600, 90);
    fireWith(diagram.svg, 'pointerup', 600, 90);
    expect(diagram.selection()).toEqual({ ids: ['r2'], primary: 'r2' });
    expect(changes).toHaveLength(1);
  });

  it('keeps a nested object within its container when dragged', () => {
    const { diagram, changes } = mountEditable();
    diagram.select(['r']);
    drag(diagram.svg, [60, 60], [10, 20]);
    expect(boundsOf(diagram, 'r')).toEqual(at(0, 0, 120, 55));
    expect(changes).toHaveLength(1);
  });

  it('resizes an object by its handles, no smaller than the minimum, and shifts what is nested', () => {
    const { diagram, objects, changes } = mountEditable();
    diagram.select(['a']);
    const drawn = objects?.children[0];
    // The south-east handle of a (0, 0, 300, 200) at (300, 200).
    drag(diagram.svg, [300, 200], [340, 230]);
    expect(boundsOf(diagram, 'a')).toEqual(at(0, 0, 340, 230));
    // The figure is drawn again for its new size.
    expect(objects?.children[0]).not.toBe(drawn);
    expect(objects?.children[0]?.querySelector('rect')?.getAttribute('width')).toBe('339');
    expect(boundsOf(diagram, 'r')).toEqual(at(20, 40, 120, 55));
    // The north-west handle moved past the nested object: it shifts to the edge.
    drag(diagram.svg, [0, 0], [50, 60]);
    expect(boundsOf(diagram, 'a')).toEqual(at(50, 60, 290, 170));
    expect(boundsOf(diagram, 'r')).toEqual(at(50, 60, 120, 55));
    // No smaller than the minimum.
    drag(diagram.svg, [340, 230], [10, 10]);
    expect(boundsOf(diagram, 'a')?.width).toBe(10);
    expect(boundsOf(diagram, 'a')?.height).toBe(10);
    expect(changes).toHaveLength(3);
  });

  it('shows no handles on a junction, and resizes nothing read-only or without onChange', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const junction = buildScene(
      {
        id: 'v',
        children: [
          {
            eClass: 'DiagramModelArchimateObject',
            id: 'j',
            archimateElement: 'and',
            bounds: at(100, 100, 15, 15),
          },
        ],
      },
      new Map([['and', { type: 'Junction', name: '' }]]),
      APPROXIMATE_MEASURE,
    );
    mounted = mountDiagram(host, junction, { onChange: () => undefined });
    mounted.select(['j']);
    const selection = mounted.svg.firstElementChild?.children[3];
    expect(selection?.querySelectorAll('[data-handle]')).toHaveLength(0);
    mounted.destroy();
    const { diagram, changes } = (() => {
      const other = document.createElement('div');
      document.body.append(other);
      const changed: Scene[] = [];
      mounted = mountDiagram(other, scene, {});
      return { diagram: mounted, changes: changed };
    })();
    diagram.select(['a']);
    drag(diagram.svg, [300, 200], [340, 230]);
    expect(boundsOf(diagram, 'a')).toEqual(at(0, 0, 300, 200));
    expect(changes).toHaveLength(0);
  });

  it('snaps a move and a resize to the grid, and shows the grid when it is visible', () => {
    const { diagram } = mountEditable({ snap: true, size: 12 });
    diagram.select(['r2']);
    drag(diagram.svg, [560, 60], [575, 70]);
    expect(boundsOf(diagram, 'r2')).toEqual(at(516, 48, 120, 55));
    drag(diagram.svg, [636, 103], [650, 120]);
    expect(boundsOf(diagram, 'r2')).toEqual(at(516, 48, 132, 72));
    expect(diagram.svg.style.backgroundImage).toBe('');
    diagram.setGrid({ ...diagram.grid(), visible: true });
    expect(diagram.svg.style.backgroundImage).toContain('linear-gradient');
    expect(diagram.svg.getAttribute('data-grid')).toBe('12');
    diagram.zoomTo(2);
    expect(diagram.svg.style.backgroundSize).toBe('24px 24px');
  });

  it('snaps a move to the alignment guides of the other objects, with a guide line while dragging', () => {
    const { diagram, feedback } = mountEditable({ guides: true });
    diagram.select(['s']);
    // s (500, 300) dragged towards x 503: its left edge snaps to the left edge of r2 at 500.
    fireWith(diagram.svg, 'pointerdown', 560, 320);
    fireWith(diagram.svg, 'pointermove', 563, 420);
    expect(boundsOf(diagram, 's')?.x).toBe(500);
    expect(feedback?.querySelector('[data-guide="x"]')?.getAttribute('x1')).toBe('500');
    fireWith(diagram.svg, 'pointerup', 563, 420);
    expect(feedback?.children).toHaveLength(0);
    expect(boundsOf(diagram, 's')).toEqual(at(500, 400, 120, 55));
  });

  it('moves the selection with nudges, reported as one change once they rest', () => {
    vi.useFakeTimers();
    try {
      const { diagram, changes } = mountEditable();
      diagram.select(['r2']);
      diagram.nudge(1, 0);
      diagram.nudge(0, 12);
      expect(boundsOf(diagram, 'r2')).toEqual(at(501, 52, 120, 55));
      expect(changes).toHaveLength(0);
      vi.advanceTimersByTime(NUDGE_REST_MS + 1);
      expect(changes).toHaveLength(1);
      expect(changes[0]?.objects.find((object) => object.id === 'r2')?.bounds).toEqual(
        at(501, 52, 120, 55),
      );
      diagram.nudge(-1, 0);
      diagram.flush();
      expect(changes).toHaveLength(2);
      // A scene from outside waits for moves by the keys that are not reported yet: they are
      // reported once they rest, and the scene is dropped, since a newer one follows the edit.
      diagram.nudge(5, 5);
      const outside = moveObject(scene, 's', 0, 10);
      diagram.update(outside);
      expect(boundsOf(diagram, 'r2')).toEqual(at(505, 57, 120, 55));
      vi.advanceTimersByTime(NUDGE_REST_MS + 1);
      expect(changes).toHaveLength(3);
      expect(diagram.scene()).not.toBe(outside);
      expect(boundsOf(diagram, 'r2')).toEqual(at(505, 57, 120, 55));
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports the moves by the keys when it is destroyed, and nothing after that', () => {
    vi.useFakeTimers();
    try {
      const { diagram, changes } = mountEditable();
      diagram.select(['r2']);
      diagram.nudge(5, 0);
      diagram.destroy();
      mounted = undefined;
      expect(changes).toHaveLength(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds the scene and the gesture through a cancel, a freeze, or a change of mode while moves by the keys wait to rest', () => {
    vi.useFakeTimers();
    try {
      const host = document.createElement('div');
      Object.defineProperty(host, 'clientWidth', { value: 800 });
      Object.defineProperty(host, 'clientHeight', { value: 600 });
      document.body.append(host);
      const changes: { scene: Scene; before: Scene }[] = [];
      const gestures: boolean[] = [];
      mounted = mountDiagram(host, scene, {
        onChange: (changed, before) => changes.push({ scene: changed, before }),
        onGesture: (underWay) => gestures.push(underWay),
        grid: { ...DEFAULT_GRID, snap: false, visible: false, guides: false },
      });
      const diagram = mounted;
      diagram.select(['r2']);
      const ends: [string, () => void][] = [
        [
          'cancel',
          () => {
            diagram.cancel();
          },
        ],
        [
          'freeze',
          () => {
            diagram.setFrozen(true);
          },
        ],
        [
          'mode',
          () => {
            diagram.setMode('connect');
          },
        ],
      ];
      for (const [name, end] of ends) {
        const base = diagram.scene();
        diagram.nudge(0, 12);
        const moved = diagram.scene();
        const outside = moveObject(base, 's', 0, 10);
        diagram.update(outside);
        end();
        // The scene from outside stays held, the moves stay shown, and the gesture goes on.
        expect(gestures.at(-1), name).toBe(true);
        expect(diagram.scene(), name).toBe(moved);
        vi.advanceTimersByTime(NUDGE_REST_MS + 1);
        // Once the keys rest, the moves are reported against where they began, and only then
        // does the gesture end; the held scene is dropped, since a newer one follows the edit.
        expect(changes.at(-1)?.before, name).toBe(base);
        expect(changes.at(-1)?.scene, name).toBe(moved);
        expect(gestures.slice(-2), name).toEqual([true, false]);
        expect(diagram.scene(), name).toBe(moved);
        diagram.setFrozen(false);
        diagram.setMode('select');
      }
      expect(changes).toHaveLength(3);
      expect(gestures).toEqual([true, false, true, false, true, false]);
    } finally {
      vi.useRealTimers();
    }
  });

  /** An engine that records every change with the scene it started on, and the gestures. */
  function mountRecording() {
    const host = document.createElement('div');
    Object.defineProperty(host, 'clientWidth', { value: 800 });
    Object.defineProperty(host, 'clientHeight', { value: 600 });
    document.body.append(host);
    const changes: { scene: Scene; before: Scene }[] = [];
    const gestures: boolean[] = [];
    mounted = mountDiagram(host, scene, {
      onChange: (changed, before) => changes.push({ scene: changed, before }),
      onGesture: (underWay) => gestures.push(underWay),
      grid: { ...DEFAULT_GRID, snap: false, visible: false, guides: false },
    });
    return { diagram: mounted, changes, gestures };
  }

  // The middle of c2, from s up to r2, where a selected c2 shows a handle that adds a bendpoint.
  const [c2Start, c2End] = scene.connections.find((each) => each.id === 'c2')?.points ?? [];
  const c2Middle = [
    ((c2Start?.x ?? 0) + (c2End?.x ?? 0)) / 2,
    ((c2Start?.y ?? 0) + (c2End?.y ?? 0)) / 2,
  ] as const;
  it.each([
    // r2 (500, 40, 120, 55) is dragged from its middle, or resized by its south-east handle;
    // with c2 selected beside it, a bendpoint is added to c2, and the keys would move r2.
    ['a drag', ['r2'], [560, 60], [600, 90]],
    ['a resize', ['r2'], [620, 95], [660, 125]],
    ['a bendpoint drag', ['r2', 'c2'], c2Middle, [c2Middle[0] + 80, c2Middle[1]]],
  ] as const)(
    'takes no move by the keys during %s, so a cancel reports no change (#477)',
    (_name, ids, from, to) => {
      // Only the keys' rest is faked: a frame still comes at once (beforeEach).
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        const { diagram, changes, gestures } = mountRecording();
        diagram.select(ids);
        fireWith(diagram.svg, 'pointerdown', from[0], from[1]);
        fireWith(diagram.svg, 'pointermove', to[0], to[1]);
        const dragged = diagram.scene();
        diagram.nudge(0, 12);
        expect(diagram.scene()).toBe(dragged);
        // Escape, within the keys' rest.
        diagram.cancel();
        expect(diagram.scene()).toBe(scene);
        expect(gestures).toEqual([true, false]);
        fireWith(diagram.svg, 'pointerup', to[0], to[1]);
        vi.advanceTimersByTime(NUDGE_REST_MS * 2);
        expect(changes).toEqual([]);
        expect(diagram.scene()).toBe(scene);
        expect(gestures).toEqual([true, false]);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('reports a drag with a key pressed during it as one change, without the key (#477)', () => {
    // Only the keys' rest is faked: a frame still comes at once (beforeEach).
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { diagram, changes, gestures } = mountRecording();
      diagram.select(['r2']);
      fireWith(diagram.svg, 'pointerdown', 560, 60);
      fireWith(diagram.svg, 'pointermove', 600, 90);
      diagram.nudge(0, 12);
      fireWith(diagram.svg, 'pointerup', 600, 90);
      vi.advanceTimersByTime(NUDGE_REST_MS * 2);
      expect(changes).toHaveLength(1);
      expect(changes[0]?.before).toBe(scene);
      expect(boundsOf(diagram, 'r2')).toEqual(at(540, 70, 120, 55));
      expect(gestures).toEqual([true, false]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports moves by the keys before a drag that begins while they wait to rest (#477)', () => {
    // Only the keys' rest is faked: a frame still comes at once (beforeEach).
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { diagram, changes, gestures } = mountRecording();
      diagram.select(['r2']);
      diagram.nudge(0, 12);
      const nudged = diagram.scene();
      // r2 is now at (500, 52); the press reports the keys' moves before the drag begins.
      fireWith(diagram.svg, 'pointerdown', 560, 72);
      expect(changes).toEqual([{ scene: nudged, before: scene }]);
      expect(gestures).toEqual([true, false, true]);
      fireWith(diagram.svg, 'pointermove', 600, 102);
      fireWith(diagram.svg, 'pointerup', 600, 102);
      vi.advanceTimersByTime(NUDGE_REST_MS * 2);
      // Two changes, each from where the one before ended: none reports a move twice.
      expect(changes).toHaveLength(2);
      expect(changes[1]?.before).toBe(nudged);
      expect(boundsOf(diagram, 'r2')).toEqual(at(540, 82, 120, 55));
      expect(gestures).toEqual([true, false, true, false]);
      // A drag cancelled after such moves keeps them: they were reported before it began.
      diagram.nudge(0, 12);
      const kept = diagram.scene();
      fireWith(diagram.svg, 'pointerdown', 580, 104);
      fireWith(diagram.svg, 'pointermove', 620, 134);
      diagram.cancel();
      fireWith(diagram.svg, 'pointerup', 620, 134);
      vi.advanceTimersByTime(NUDGE_REST_MS * 2);
      expect(changes).toHaveLength(3);
      expect(changes[2]).toEqual({ scene: kept, before: changes[1]?.scene });
      expect(diagram.scene()).toBe(kept);
      expect(gestures).toEqual([true, false, true, false, true, false, true, false]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the own engine, editing: nesting', () => {
  function fireWith(target: Element, type: string, x: number, y: number) {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        button: 0,
        clientX: x,
        clientY: y,
      }),
    );
  }
  function mountEditable() {
    const host = document.createElement('div');
    Object.defineProperty(host, 'clientWidth', { value: 800 });
    Object.defineProperty(host, 'clientHeight', { value: 600 });
    document.body.append(host);
    const changes: Scene[] = [];
    mounted = mountDiagram(host, scene, {
      onChange: (changed) => changes.push(changed),
      grid: { size: 12, snap: false, visible: false, guides: false },
    });
    const layers = [...(mounted.svg.firstElementChild?.children ?? [])];
    return { diagram: mounted, objects: layers[0], feedback: layers[2], changes };
  }
  const objectOf = (diagram: Diagram, id: string) =>
    diagram.scene().objects.find((object) => object.id === id);

  it('drags an object into another, shown as the drop target, and out again to the view', () => {
    const { diagram, objects, feedback, changes } = mountEditable();
    // r2 (500, 40) dragged into a (0, 0, 300, 200): the pointer over a shows it as the target.
    diagram.select(['r2']);
    fireWith(diagram.svg, 'pointerdown', 560, 60);
    fireWith(diagram.svg, 'pointermove', 250, 120);
    expect(feedback?.querySelector('[data-drop-target]')?.getAttribute('data-drop-target')).toBe(
      'a',
    );
    fireWith(diagram.svg, 'pointerup', 250, 120);
    expect(feedback?.children).toHaveLength(0);
    const nested = objectOf(diagram, 'r2');
    expect(nested?.parentId).toBe('a');
    expect(nested?.bounds).toEqual(at(190, 100, 120, 55));
    // In the paint order after a and what it held; the connections of r2 are routed again.
    expect([...(objects?.children ?? [])].map((node) => node.getAttribute('data-id'))).toEqual([
      'a',
      'r',
      'r2',
      's',
    ]);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.objects.find((object) => object.id === 'r2')?.parentId).toBe('a');
    // The connection from a to r2 is now nested: Archi hides it.
    expect(diagram.scene().connections.find((connection) => connection.id === 'c1')?.hidden).toBe(
      true,
    );

    // Out again: r (nested in a) dragged onto the background, past the edge of a.
    diagram.select(['r']);
    fireWith(diagram.svg, 'pointerdown', 60, 60);
    fireWith(diagram.svg, 'pointermove', 460, 460);
    expect(feedback?.querySelector('[data-drop-target]')).toBeNull();
    fireWith(diagram.svg, 'pointerup', 460, 460);
    const out = objectOf(diagram, 'r');
    expect(out?.parentId).toBeUndefined();
    expect(out?.bounds).toEqual(at(420, 440, 120, 55));
    expect([...(objects?.children ?? [])].map((node) => node.getAttribute('data-id'))).toEqual([
      'a',
      'r2',
      's',
      'r',
    ]);
    expect(changes).toHaveLength(2);
  });

  it('keeps an object within its container while it is dragged inside it, and clamps a drop at the edge', () => {
    const { diagram, feedback } = mountEditable();
    diagram.select(['r']);
    // Towards the top-left corner of a, still over a: the object stops at the corner.
    fireWith(diagram.svg, 'pointerdown', 60, 60);
    fireWith(diagram.svg, 'pointermove', 30, 30);
    expect(feedback?.querySelector('[data-drop-target]')?.getAttribute('data-drop-target')).toBe(
      'a',
    );
    fireWith(diagram.svg, 'pointerup', 30, 30);
    // Left: stopped at the edge; up: still 10 within it.
    expect(objectOf(diagram, 'r')?.bounds).toEqual(at(0, 10, 120, 55));
    expect(objectOf(diagram, 'r')?.parentId).toBe('a');
    // s dropped on a, past its left edge, lands within a (createAddCommand puts it at 0).
    diagram.select(['s']);
    fireWith(diagram.svg, 'pointerdown', 560, 320);
    fireWith(diagram.svg, 'pointermove', 5, 190);
    fireWith(diagram.svg, 'pointerup', 5, 190);
    expect(objectOf(diagram, 's')?.parentId).toBe('a');
    expect(objectOf(diagram, 's')?.bounds).toEqual(at(0, 170, 120, 55));
  });

  it('drops into no object that cannot hold one, and never into a dragged object', () => {
    const note = buildScene(
      {
        id: 'v',
        children: [
          element('a', 'actor', at(0, 0, 300, 200), {
            children: [element('r', 'role', at(20, 40, 120, 55))],
          }),
          { eClass: 'DiagramModelNote', id: 'n', content: 'A note', bounds: at(500, 300, 185, 80) },
        ],
      },
      CONCEPTS,
      APPROXIMATE_MEASURE,
    );
    expect(containerAt(note, { x: 550, y: 320 }, new Set())).toBeUndefined();
    expect(containerAt(note, { x: 60, y: 60 }, new Set())).toBe('r');
    expect(containerAt(note, { x: 60, y: 60 }, new Set(['r']))).toBe('a');
    expect(containerAt(note, { x: 60, y: 60 }, new Set(['a', 'r']))).toBeUndefined();
    // Reparenting into itself or what it holds changes nothing.
    expect(reparentObjects(note, ['a'], 'r')).toBe(note);
  });
});

describe('the own engine, editing: creating', () => {
  function fireWith(target: Element, type: string, x: number, y: number) {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        button: 0,
        clientX: x,
        clientY: y,
      }),
    );
  }
  function mountCreating(grid: Partial<GridSettings> = {}) {
    const host = document.createElement('div');
    Object.defineProperty(host, 'clientWidth', { value: 800 });
    Object.defineProperty(host, 'clientHeight', { value: 600 });
    document.body.append(host);
    const creations: Creation[] = [];
    const changes: Scene[] = [];
    mounted = mountDiagram(host, scene, {
      onChange: (changed) => changes.push(changed),
      onCreate: (creation) => creations.push(creation),
      grid: { size: 12, snap: false, visible: false, guides: false, ...grid },
    });
    mounted.setMode('create');
    const layers = [...(mounted.svg.firstElementChild?.children ?? [])];
    return { diagram: mounted, feedback: layers[2], creations, changes };
  }

  it('creates at a click with the default size, in the container under the press', () => {
    const { diagram, creations, changes } = mountCreating();
    expect(diagram.svg.style.cursor).toBe('crosshair');
    fireWith(diagram.svg, 'pointerdown', 700, 500);
    fireWith(diagram.svg, 'pointerup', 701, 501);
    fireWith(diagram.svg, 'pointerdown', 250, 150);
    fireWith(diagram.svg, 'pointerup', 250, 150);
    expect(creations).toEqual([
      { containerId: undefined, bounds: at(700, 500, 0, 0) },
      { containerId: 'a', bounds: at(250, 150, 0, 0) },
    ]);
    // A press on an object selects nothing and moves nothing in the create mode.
    expect(diagram.selection()).toEqual({ ids: [], primary: undefined });
    expect(changes).toHaveLength(0);
  });

  it('creates at a drawn size, with feedback on the way, snapped to the grid when on', () => {
    const { diagram, feedback, creations } = mountCreating({ snap: true });
    fireWith(diagram.svg, 'pointerdown', 605, 403);
    fireWith(diagram.svg, 'pointermove', 740, 470);
    expect(feedback?.querySelector('[data-creation]')?.getAttribute('width')).toBe('144');
    fireWith(diagram.svg, 'pointerup', 740, 470);
    expect(feedback?.children).toHaveLength(0);
    // (605, 403) and (740, 470) on the grid of 12: (600, 408) to (744, 468).
    expect(creations).toEqual([{ containerId: undefined, bounds: at(600, 408, 144, 60) }]);
    // Leaving the create mode ends a gesture under way without a creation.
    fireWith(diagram.svg, 'pointerdown', 605, 403);
    fireWith(diagram.svg, 'pointermove', 740, 470);
    diagram.setMode('select');
    expect(feedback?.children).toHaveLength(0);
    expect(diagram.svg.style.cursor).toBe('');
    fireWith(diagram.svg, 'pointerup', 740, 470);
    expect(creations).toHaveLength(1);
  });
});

describe('direct editing and opening from the engine', () => {
  const edits: DiagramTarget[] = [];
  const opens: DiagramTarget[] = [];
  function mountWithCallbacks() {
    const host = document.createElement('div');
    document.body.append(host);
    edits.length = 0;
    opens.length = 0;
    mounted = mountDiagram(host, scene, {
      onEdit: (target) => edits.push(target),
      onOpen: (target) => opens.push(target),
      grid: { size: 12, snap: false, visible: false, guides: false },
    });
    return mounted;
  }
  const actor = scene.objects.find((object) => object.id === 'a');
  if (actor === undefined) {
    throw new Error('No actor');
  }
  const label = labelBox(scene, actor);
  const onLabel = { x: label.x + label.width / 2, y: label.y + label.height / 2 };

  it('asks to edit the label of an object that was selected already, not at the first click', () => {
    const diagram = mountWithCallbacks();
    // The first click selects the actor; the label box lies within it.
    fire(diagram.svg, 'pointerdown', onLabel.x, onLabel.y);
    fire(diagram.svg, 'pointerup', onLabel.x, onLabel.y);
    expect(diagram.selection().ids).toEqual(['a']);
    expect(edits).toEqual([]);
    // The second click, on the label, asks to edit it.
    fire(diagram.svg, 'pointerdown', onLabel.x, onLabel.y);
    fire(diagram.svg, 'pointerup', onLabel.x, onLabel.y);
    expect(edits).toEqual([{ id: 'a', kind: 'object' }]);
    // A click elsewhere on the selected object asks nothing.
    fire(diagram.svg, 'pointerdown', 250, 180);
    fire(diagram.svg, 'pointerup', 250, 180);
    expect(edits).toHaveLength(1);
  });

  it('opens an object on a double click beside its label, and edits it on one on the label', () => {
    const diagram = mountWithCallbacks();
    const dblclick = (x: number, y: number) =>
      diagram.svg.dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true, button: 0, clientX: x, clientY: y }),
      );
    dblclick(250, 180);
    expect(opens).toEqual([{ id: 'a', kind: 'object' }]);
    expect(edits).toEqual([]);
    dblclick(onLabel.x, onLabel.y);
    expect(edits).toEqual([{ id: 'a', kind: 'object' }]);
    expect(opens).toHaveLength(1);
    // On the background, nothing.
    dblclick(900, 900);
    expect(opens).toHaveLength(1);
    expect(edits).toHaveLength(1);
  });
});

describe('the SVG IDs of a diagram', () => {
  it('draws the clip paths of labels with IDs of its own, apart from another drawing of the scene', () => {
    const labelled = buildScene(
      {
        id: 'v',
        children: [
          element('a', 'a', at(0, 0, 120, 55), {
            sourceConnections: [
              {
                eClass: 'DiagramModelArchimateConnection',
                id: 'c1',
                source: 'a',
                target: 's',
                archimateRelationship: 'named',
              },
            ],
          }),
          element('s', 's', at(300, 0, 120, 55)),
        ],
      },
      new Map([
        ['actor', { type: 'BusinessActor', name: 'Customer' }],
        ['a', { type: 'BusinessActor', name: 'A' }],
        ['s', { type: 'BusinessService', name: 'S' }],
        ['named', { type: 'ServingRelationship', name: 'serves' }],
      ]),
      APPROXIMATE_MEASURE,
    );
    const hosts = [document.createElement('div'), document.createElement('div')];
    const diagrams = hosts.map((host) => {
      document.body.append(host);
      return mountDiagram(host, labelled, { onChange: () => undefined });
    });
    try {
      const ids = diagrams.map((diagram) =>
        [...diagram.svg.querySelectorAll('clipPath')].map((clip) => clip.id),
      );
      expect(ids[0]).toHaveLength(1);
      expect(ids[1]).toHaveLength(1);
      expect(ids[0]?.[0]).not.toBe(ids[1]?.[0]);
      // Every reference of a diagram resolves to its own clip path, whatever the document holds.
      for (const diagram of diagrams) {
        for (const user of diagram.svg.querySelectorAll('[clip-path]')) {
          const id = /url\(#(.+)\)/.exec(user.getAttribute('clip-path') ?? '')?.[1] ?? '';
          expect(diagram.svg.contains(document.getElementById(id))).toBe(true);
        }
      }
    } finally {
      for (const diagram of diagrams) {
        diagram.destroy();
      }
      for (const host of hosts) {
        host.remove();
      }
    }
  });
});

describe('a scene from outside during a gesture', () => {
  function mountWatched(initial: Scene = scene) {
    const host = document.createElement('div');
    document.body.append(host);
    const changes: { scene: Scene; before: Scene }[] = [];
    const shown: Scene[] = [];
    mounted = mountDiagram(host, initial, {
      onChange: (changed, before) => changes.push({ scene: changed, before }),
      onSceneShown: (taken) => shown.push(taken),
      grid: { size: 12, snap: false, visible: false, guides: false },
    });
    return { diagram: mounted, changes, shown };
  }
  const outside = moveObject(scene, 's', 0, 10);

  it('lets a drag go on with the scene it started on, and drops the scene when the drag changed it', () => {
    const { diagram, changes, shown } = mountWatched();
    fire(diagram.svg, 'pointerdown', 200, 150);
    fire(diagram.svg, 'pointermove', 260, 190);
    diagram.update(outside);
    // The drag is not broken off: it goes on moving the actor.
    fire(diagram.svg, 'pointermove', 300, 200);
    fire(diagram.svg, 'pointerup', 300, 200);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.before).toBe(scene);
    expect(changes[0]?.scene.objects.find((object) => object.id === 'a')?.bounds).toEqual(
      at(100, 50, 300, 200),
    );
    // The scene from outside predates the drag's edit: a newer one follows, so it is not shown.
    expect(shown).toEqual([]);
    expect(diagram.scene()).toBe(changes[0]?.scene);
  });

  it('shows the scene from outside once a press ends without a move', () => {
    const { diagram, changes, shown } = mountWatched();
    fire(diagram.svg, 'pointerdown', 200, 150);
    diagram.update(outside);
    expect(diagram.scene()).toBe(scene);
    fire(diagram.svg, 'pointerup', 200, 150);
    expect(changes).toEqual([]);
    expect(shown).toEqual([outside]);
    expect(diagram.scene()).toBe(outside);
    // The press selected the actor, which the scene from outside still has.
    expect(diagram.selection().ids).toEqual(['a']);
  });

  it('shows the last of the scenes that came during one press', () => {
    const { diagram, shown } = mountWatched();
    const last = moveObject(scene, 's', 0, 20);
    fire(diagram.svg, 'pointerdown', 200, 150);
    diagram.update(outside);
    diagram.update(last);
    fire(diagram.svg, 'pointerup', 200, 150);
    expect(shown).toEqual([last]);
    expect(diagram.scene()).toBe(last);
  });

  it('lets a resize go on, and shows the scene from outside when the resize is cancelled', () => {
    const { diagram, changes, shown } = mountWatched();
    diagram.select(['s']);
    const service = scene.objects.find((object) => object.id === 's');
    if (service === undefined) {
      throw new Error('No service');
    }
    const corner = {
      x: service.bounds.x + service.bounds.width,
      y: service.bounds.y + service.bounds.height,
    };
    fire(diagram.svg, 'pointerdown', corner.x, corner.y);
    fire(diagram.svg, 'pointermove', corner.x + 20, corner.y + 10);
    diagram.update(outside);
    fire(diagram.svg, 'pointermove', corner.x + 40, corner.y + 20);
    expect(diagram.scene().objects.find((object) => object.id === 's')?.bounds).toEqual(
      at(service.bounds.x, service.bounds.y, service.bounds.width + 40, service.bounds.height + 20),
    );
    // Escape: the resize ends without a change, and the scene from outside is taken.
    diagram.cancel();
    expect(changes).toEqual([]);
    expect(shown).toEqual([outside]);
    expect(diagram.scene()).toBe(outside);
  });

  it('reports nothing for a click on a resize handle, and shows the scene from outside then', () => {
    const { diagram, changes, shown } = mountWatched();
    diagram.select(['s']);
    // The bottom right corner of the service.
    fire(diagram.svg, 'pointerdown', 620, 355);
    diagram.update(outside);
    expect(diagram.scene()).toBe(scene);
    fire(diagram.svg, 'pointerup', 620, 355);
    expect(changes).toEqual([]);
    expect(shown).toEqual([outside]);
  });

  it('keeps the newest scene when one comes while a click is reported', () => {
    const newest = moveObject(scene, 's', 0, 20);
    const host = document.createElement('div');
    document.body.append(host);
    const shown: Scene[] = [];
    const diagram = mountDiagram(host, scene, {
      onChange: () => undefined,
      onSceneShown: (taken) => shown.push(taken),
      onSelectionChange: () => {
        diagram.update(newest);
      },
    });
    mounted = diagram;
    diagram.select(['r2', 'a']);
    // A click on the actor selects it alone. The first scene waits for its end, and the second one
    // comes from the callback of its release.
    fire(diagram.svg, 'pointerdown', 200, 150);
    diagram.update(outside);
    expect(shown).toEqual([]);
    fire(diagram.svg, 'pointerup', 200, 150);
    expect(shown).toEqual([newest]);
    expect(diagram.scene()).toBe(newest);
  });

  it('takes a scene from outside at once during a marquee, which goes on', () => {
    const { diagram, shown } = mountWatched();
    fire(diagram.svg, 'pointerdown', 900, 900);
    fire(diagram.svg, 'pointermove', 850, 850);
    diagram.update(outside);
    expect(shown).toEqual([outside]);
    expect(diagram.scene()).toBe(outside);
    // The marquee from the background still selects what it ends around.
    fire(diagram.svg, 'pointermove', 400, 100);
    fire(diagram.svg, 'pointerup', 400, 100);
    expect(diagram.selection().ids).toContain('s');
  });

  it('takes a scene from outside at once when no gesture is under way, and keeps what it can of the selection', () => {
    const { diagram, shown } = mountWatched();
    diagram.select(['s', 'r2']);
    const without = buildScene(
      { id: 'v', children: [element('s', 'service', at(500, 300, 120, 55))] },
      CONCEPTS,
      APPROXIMATE_MEASURE,
    );
    diagram.update(without);
    expect(shown).toEqual([without]);
    expect(diagram.selection().ids).toEqual(['s']);
  });
});

describe('moving an end of a selected connection, in the DOM', () => {
  interface Reconnected {
    connectionId: string;
    end: 'source' | 'target';
    componentId: string;
  }

  /** The diagram with reconnects allowed to the actor's role only. */
  function mountReconnect(reconnected: Reconnected[], changes: Scene[] = []) {
    const host = document.createElement('div');
    document.body.append(host);
    mounted = mountDiagram(host, scene, {
      canReconnect: (_connection, _end, componentId) => componentId === 'r',
      onReconnect: (moved) => reconnected.push({ ...moved }),
      onChange: (changed) => changes.push(changed),
      grid: { size: 12, snap: false, visible: false, guides: false },
    });
    return mounted;
  }

  const targetOf = (id: string) => {
    const point = scene.connections.find((each) => each.id === id)?.points.at(-1);
    if (point === undefined) {
      throw new Error(`${id} has no route`);
    }
    return point;
  };

  it('moves the target of a connection to a component the rules allow, with feedback on the way', () => {
    const reconnected: Reconnected[] = [];
    const changes: Scene[] = [];
    const diagram = mountReconnect(reconnected, changes);
    diagram.select(['c2']);
    const end = targetOf('c2');
    fire(diagram.svg, 'pointerdown', end.x, end.y);
    // Over the actor's role (20 + 60, 40 + 27).
    fire(diagram.svg, 'pointermove', 80, 67);
    const feedback = diagram.svg.firstElementChild?.children[2];
    expect(feedback?.querySelector('[data-connect-line]')).not.toBeNull();
    expect(
      feedback?.querySelector('[data-connect-target]')?.getAttribute('data-connect-target'),
    ).toBe('r');
    expect(diagram.svg.style.cursor).toBe('crosshair');
    fire(diagram.svg, 'pointerup', 80, 67);
    expect(reconnected).toEqual([{ connectionId: 'c2', end: 'target', componentId: 'r' }]);
    // The scene itself waits for the edit.
    expect(changes).toHaveLength(0);
    expect(feedback?.querySelector('[data-connect-line]')).toBeNull();
    expect(diagram.svg.style.cursor).toBe('');
  });

  it('draws the line of a moved source from the target, which stays', () => {
    const diagram = mountReconnect([]);
    diagram.select(['c2']);
    const start = scene.connections.find((each) => each.id === 'c2')?.points[0];
    const end = targetOf('c2');
    fire(diagram.svg, 'pointerdown', start?.x ?? 0, start?.y ?? 0);
    fire(diagram.svg, 'pointermove', 400, 150);
    const line = diagram.svg.querySelector('[data-connect-line]');
    expect(line?.getAttribute('x1')).toBe(String(end.x));
    expect(line?.getAttribute('y1')).toBe(String(end.y));
  });

  it('moves nothing where the rules forbid it, for a click, or for a connection not selected', () => {
    const reconnected: Reconnected[] = [];
    const diagram = mountReconnect(reconnected);
    diagram.select(['c2']);
    const end = targetOf('c2');
    // Over the actor, which the rules forbid.
    fire(diagram.svg, 'pointerdown', end.x, end.y);
    fire(diagram.svg, 'pointermove', 250, 150);
    expect(diagram.svg.style.cursor).toBe('not-allowed');
    fire(diagram.svg, 'pointerup', 250, 150);
    // A click on the handle.
    fire(diagram.svg, 'pointerdown', end.x, end.y);
    fire(diagram.svg, 'pointerup', end.x, end.y);
    // The end of a connection that is not selected.
    diagram.select(['c1']);
    fire(diagram.svg, 'pointerdown', end.x, end.y);
    fire(diagram.svg, 'pointermove', 80, 67);
    fire(diagram.svg, 'pointerup', 80, 67);
    expect(reconnected).toEqual([]);
  });

  it('goes on over a scene from outside, and ends without a change once its connection is gone', () => {
    const reconnected: Reconnected[] = [];
    const diagram = mountReconnect(reconnected);
    diagram.select(['c2']);
    const end = targetOf('c2');
    fire(diagram.svg, 'pointerdown', end.x, end.y);
    fire(diagram.svg, 'pointermove', 80, 67);
    // A read of the view, with the service moved, lands during the drag.
    diagram.update(moveObject(scene, 's', 0, 10));
    fire(diagram.svg, 'pointermove', 82, 67);
    fire(diagram.svg, 'pointerup', 82, 67);
    expect(reconnected).toEqual([{ connectionId: 'c2', end: 'target', componentId: 'r' }]);
    // Once its connection is gone, the drag ends without a change.
    diagram.select(['c1']);
    const other = scene.connections.find((each) => each.id === 'c1')?.points.at(-1);
    if (other === undefined) {
      throw new Error('c1 has no route');
    }
    fire(diagram.svg, 'pointerdown', other.x, other.y);
    fire(diagram.svg, 'pointermove', 80, 67);
    diagram.update({ ...scene, connections: scene.connections.filter((each) => each.id !== 'c1') });
    fire(diagram.svg, 'pointerup', 80, 67);
    expect(reconnected).toHaveLength(1);
    expect(diagram.svg.style.cursor).toBe('');
  });
});

describe('the bendpoints of a selected connection, in the DOM', () => {
  it('adds a bendpoint by dragging the middle of a segment, and lets it go in line again', () => {
    const changes: Scene[] = [];
    const { diagram } = mount(scene, changes);
    diagram.select(['c2']);
    const c2 = scene.connections.find((each) => each.id === 'c2');
    const [start, end] = c2?.points ?? [];
    if (start === undefined || end === undefined) {
      throw new Error('c2 has no route');
    }
    const handles = diagram.svg.querySelectorAll('[data-bendpoint="create"]');
    expect(handles).toHaveLength(1);
    // Its middle, dragged 80 to the right.
    const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    fire(diagram.svg, 'pointerdown', middle.x, middle.y);
    fire(diagram.svg, 'pointermove', middle.x + 80, middle.y);
    fire(diagram.svg, 'pointerup', middle.x + 80, middle.y);
    const added = changes.at(-1)?.connections.find((each) => each.id === 'c2');
    expect(added?.bendpoints).toHaveLength(1);
    expect(added?.points).toHaveLength(3);
    expect(added?.points[1]).toEqual({ x: Math.round(middle.x + 80), y: Math.round(middle.y) });
    // The new bendpoint has a move handle; dragged back into line, it goes.
    expect(diagram.svg.querySelectorAll('[data-bendpoint="move"]')).toHaveLength(1);
    // Its neighbours are the ends of the bent route.
    const [before, bendpoint, after] = added?.points ?? [];
    if (before === undefined || bendpoint === undefined || after === undefined) {
      throw new Error('c2 has no bent route');
    }
    const inLine = { x: (before.x + after.x) / 2 + 2, y: (before.y + after.y) / 2 + 1 };
    fire(diagram.svg, 'pointerdown', bendpoint.x, bendpoint.y);
    fire(diagram.svg, 'pointermove', inLine.x, inLine.y);
    fire(diagram.svg, 'pointerup', inLine.x, inLine.y);
    expect(changes.at(-1)?.connections.find((each) => each.id === 'c2')?.bendpoints).toEqual([]);
  });

  it('adds nothing for a click on a handle, and draws ends only for a connection of a read-only view', () => {
    const changes: Scene[] = [];
    const { diagram } = mount(scene, changes);
    diagram.select(['c2']);
    const middle = diagram.svg.querySelector('[data-bendpoint="create"]');
    const x = Number(middle?.getAttribute('cx'));
    const y = Number(middle?.getAttribute('cy'));
    fire(diagram.svg, 'pointerdown', x, y);
    fire(diagram.svg, 'pointerup', x, y);
    expect(changes).toHaveLength(0);
    // A click may move by 3 pixels.
    fire(diagram.svg, 'pointerdown', x, y);
    fire(diagram.svg, 'pointermove', x + 2, y);
    fire(diagram.svg, 'pointerup', x + 2, y);
    expect(changes).toHaveLength(0);
    // Two ends with square handles.
    expect(diagram.svg.querySelectorAll('[data-handle]')).toHaveLength(2);
  });

  it('puts a bendpoint on the grid when it snaps', () => {
    const changes: Scene[] = [];
    const { diagram } = mount(scene, changes);
    diagram.setGrid({ size: 12, snap: true, visible: false, guides: false });
    diagram.select(['c2']);
    const middle = diagram.svg.querySelector('[data-bendpoint="create"]');
    const x = Number(middle?.getAttribute('cx'));
    const y = Number(middle?.getAttribute('cy'));
    fire(diagram.svg, 'pointerdown', x, y);
    fire(diagram.svg, 'pointermove', 650, 200);
    fire(diagram.svg, 'pointerup', 650, 200);
    // The multiples of 12 nearest to (650, 200).
    expect(changes.at(-1)?.connections.find((each) => each.id === 'c2')?.points[1]).toEqual({
      x: 648,
      y: 204,
    });
  });
});
