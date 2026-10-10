// Prototype A of the spike of iteration 6 in a pane of the spike page: the own SVG engine of
// `@webarchi/diagram`.

import { mountDiagram, type Diagram, type RelationshipRules } from '@webarchi/diagram';
import type { Scene } from '@webarchi/notation';

import { numbersOf, timeStep, type DrawnGeometry, type EnginePane } from './panes.ts';

export function ownPane(
  host: HTMLElement,
  status: HTMLElement,
  rules: RelationshipRules,
  onChange: (scene: Scene) => void,
  fitOnShow = true,
): EnginePane {
  let diagram: Diagram | undefined;
  const layer = (index: number) => [
    ...(diagram?.svg.firstElementChild?.children[index]?.children ?? []),
  ];
  return {
    title: 'A: own SVG engine',
    show(scene) {
      if (diagram === undefined) {
        const started = performance.now();
        diagram = mountDiagram(host, scene, { rules, onChange });
        if (fitOnShow) {
          diagram.fit();
        }
        status.textContent = `First render ${(performance.now() - started).toFixed(1)} ms`;
      } else if (diagram.scene() !== scene) {
        diagram.update(scene);
      }
    },
    // The engine draws synchronously.
    ready: () => Promise.resolve(),
    setMode(mode) {
      diagram?.setMode(mode);
    },
    fit() {
      diagram?.fit();
    },
    geometry(): DrawnGeometry {
      const objects = new Map(
        layer(0).map((node) => {
          const [x = Number.NaN, y = Number.NaN] = numbersOf(node.getAttribute('transform'));
          return [node.getAttribute('data-id') ?? '', { x, y }];
        }),
      );
      const routes = new Map(
        layer(1).map((node) => [
          node.getAttribute('data-id') ?? '',
          numbersOf(node.querySelector('polyline')?.getAttribute('points') ?? null),
        ]),
      );
      return { objects, routes };
    },
    async drag(id, dx, dy, steps) {
      const svg = diagram?.svg;
      const node = layer(0).find((candidate) => candidate.getAttribute('data-id') === id);
      if (svg === undefined || node === undefined) {
        return [];
      }
      // Inside the object, at its top left, clear of what is nested in it.
      const rect = node.getBoundingClientRect();
      const start = { x: rect.left + 4, y: rect.top + 4 };
      const fire = (type: string, x: number, y: number) =>
        svg.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerId: 11,
            button: 0,
            clientX: x,
            clientY: y,
          }),
        );
      fire('pointerdown', start.x, start.y);
      const times = [];
      for (let step = 1; step <= steps; step++) {
        times.push(
          await timeStep(() => {
            fire('pointermove', start.x + (dx * step) / steps, start.y + (dy * step) / steps);
          }),
        );
      }
      fire('pointerup', start.x + dx, start.y + dy);
      return times;
    },
    destroy() {
      diagram?.destroy();
    },
  };
}
