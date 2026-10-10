// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';

import {
  APPROXIMATE_MEASURE,
  addConnection,
  buildScene,
  moveObject,
  type Scene,
  type SceneConcept,
  type ViewNode,
} from '@webarchi/notation';

import {
  MAX_SCALE,
  mountDiagram,
  type Diagram,
  type DiagramTarget,
  type Viewport,
} from '../src/index.ts';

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
const scene = buildScene(
  {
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
  },
  CONCEPTS,
  APPROXIMATE_MEASURE,
);

let mounted: Diagram | undefined;
afterEach(() => {
  mounted?.destroy();
  mounted = undefined;
});

function mount(initial: Scene, changes: Scene[] = []) {
  const host = document.createElement('div');
  document.body.append(host);
  mounted = mountDiagram(host, initial, {
    rules: () => ['AssociationRelationship'],
    onChange: (changed) => changes.push(changed),
  });
  const [objects, connections, feedback] = [...(mounted.svg.firstElementChild?.children ?? [])];
  const ids = (layer: Element | undefined) =>
    [...(layer?.children ?? [])].map((node) => node.getAttribute('data-id'));
  return { diagram: mounted, objects, connections, feedback, ids };
}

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
    expect([...(objects?.children ?? [])]).toEqual(before);
    expect(objects?.children[1]?.getAttribute('transform')).toBe('translate(20 140)');
    expect(ids(connections)).toEqual(['c1', 'c2']);
    expect(connections?.children[1]).toBe(untouched);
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

  it('draws a relationship to a relationship, with feedback on the way', () => {
    const changes: Scene[] = [];
    const { diagram, connections, feedback, ids } = mount(scene, changes);
    diagram.setMode('connect');
    // From the service to the middle of c1, which runs at y 67 from x 300 to 500.
    fire(diagram.svg, 'pointerdown', 560, 320);
    fire(diagram.svg, 'pointermove', 400, 67);
    expect(feedback?.textContent).toBe('AssociationRelationship');
    fire(diagram.svg, 'pointerup', 400, 67);
    expect(feedback?.children).toHaveLength(0);
    expect(ids(connections)).toEqual(['c1', 'c2', 'new-1']);
    expect(changes.at(-1)?.connections.at(-1)).toMatchObject({
      sourceId: 's',
      targetId: 'c1',
      relationshipClass: 'AssociationRelationship',
    });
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

  it('adds no relationship when the browser cancels the pointer', () => {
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

  it('cancels a drag when the mode changes or a scene comes from outside', () => {
    const changes: Scene[] = [];
    const { diagram, objects } = mount(scene, changes);
    fire(diagram.svg, 'pointerdown', 200, 150);
    fire(diagram.svg, 'pointermove', 260, 190);
    diagram.setMode('connect');
    expect(objects?.children[0]?.getAttribute('transform')).toBe('translate(0 0)');
    diagram.setMode('select');
    fire(diagram.svg, 'pointerdown', 200, 150);
    fire(diagram.svg, 'pointermove', 260, 190);
    const outside = moveObject(scene, 's', 0, 10);
    diagram.update(outside);
    fire(diagram.svg, 'pointermove', 300, 200);
    fire(diagram.svg, 'pointerup', 300, 200);
    expect(diagram.scene()).toBe(outside);
    expect(changes).toHaveLength(0);
  });

  it('removes its SVG element when destroyed', () => {
    const { diagram } = mount(scene);
    const host = diagram.svg.parentElement;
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
