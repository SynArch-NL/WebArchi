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

import { mountDiagram, type Diagram } from '../src/index.ts';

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
