// The spike page of iteration 6 (decision C): the diagram engines side by side on the same scene.
// It reads a view through the app-api, builds the scene of the notation, and lets each engine
// draw and edit it. Every change stays in this page: a local copy of the view, shared by the
// engines, that is never stored.
//
// With `?measure=1` the page measures both engines by itself (workset 8 of iteration 6) and
// writes the results as JSON into `#measurements`, for `tests/integration/measure-engines.mjs`.

import './spike.css';

import { createRelationshipGraph, getValidRelationships, type ConceptRef } from '@webarchi/core';
import type { DiagramMode, RelationshipRules } from '@webarchi/diagram';
import {
  buildScene,
  canvasMeasure,
  type Scene,
  type SceneConcept,
  type TextMeasure,
  type ViewInput,
} from '@webarchi/notation';

import { ownPane } from './own.ts';
import { fidelity, nextFrame, summary, type EnginePane, type StepTime } from './panes.ts';
import { syntheticView } from './synthetic.ts';

// Prototype B in a chunk of its own, so that the size of each engine shows in the build.
const jointjs = import('./jointjs.ts');

/** The three views of the spike in Archisurance. */
const SPIKE_VIEWS: readonly (readonly [string, string])[] = [
  ['4056', 'Layered View'],
  ['3722', 'Business Function View'],
  ['4165', 'Actor Cooperation View'],
];

interface ModelSummary {
  readonly id: string;
  readonly name: string;
}

interface ViewContent {
  readonly view: ViewInput;
  readonly concepts: readonly (SceneConcept & { readonly id: string })[];
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path, { headers: { accept: 'application/json' } });
  if (!response.ok) {
    throw new Error(`${path}: ${String(response.status)} ${response.statusText}`);
  }
  return (await response.json()) as T;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  properties: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children);
  return node;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The relationship rules of the core. The graph is empty: the view read model gives the concepts
 * of the view without their relationships, so the junction rules see no relationships yet.
 */
const rules: RelationshipRules = (source: ConceptRef, target: ConceptRef) =>
  getValidRelationships(createRelationshipGraph([]), source, target);

function start(root: HTMLElement, measuring: boolean): void {
  const context = document.createElement('canvas').getContext('2d');
  if (context === null) {
    root.textContent = 'This browser cannot measure text on a canvas.';
    return;
  }
  const measure: TextMeasure = canvasMeasure(context);

  const modelSelect = element('select', { ariaLabel: 'Model' });
  const viewSelect = element('select', { ariaLabel: 'View' });
  const selectButton = element('button', { type: 'button', textContent: 'Select and move' });
  const connectButton = element('button', { type: 'button', textContent: 'Draw relationship' });
  const fitButton = element('button', { type: 'button', textContent: 'Fit' });
  const compareButton = element('button', { type: 'button', textContent: 'Compare' });
  const note = element('div', { className: 'spike__note' });
  const panes = element('div', { className: 'spike__panes' });
  root.append(
    element(
      'div',
      { className: 'spike' },
      element(
        'div',
        { className: 'spike__bar' },
        element('h1', {}, 'Diagram engine spike'),
        modelSelect,
        viewSelect,
        selectButton,
        connectButton,
        fitButton,
        compareButton,
      ),
      note,
      panes,
    ),
  );

  let scene: Scene | undefined;
  let mode: DiagramMode = 'select';
  const engines: EnginePane[] = [];
  const share = (changed: Scene) => {
    scene = changed;
    for (const engine of engines) {
      engine.show(changed);
    }
    note.textContent = `${String(changed.objects.length)} objects, ${String(changed.connections.length)} connections; changes stay on this page.`;
  };

  /** Fresh engines in fresh panes, so that every first render is measured alike. */
  const replacePanes = async () => {
    const { jointPane } = await jointjs;
    for (const engine of engines.splice(0)) {
      engine.destroy();
    }
    panes.replaceChildren();
    const factories = [
      (host: HTMLElement, status: HTMLElement) => ownPane(host, status, rules, share, !measuring),
      (host: HTMLElement, status: HTMLElement) => jointPane(host, status, rules, share, !measuring),
    ];
    for (const create of factories) {
      const canvas = element('div', { className: 'spike__canvas' });
      const status = element('div', { className: 'spike__status' });
      const heading = element('h2');
      panes.append(element('section', { className: 'spike__pane' }, heading, canvas, status));
      const engine = create(canvas, status);
      heading.textContent = engine.title;
      engines.push(engine);
    }
    setMode(mode);
  };

  const setMode = (next: DiagramMode) => {
    mode = next;
    selectButton.ariaPressed = String(mode === 'select');
    connectButton.ariaPressed = String(mode === 'connect');
    for (const engine of engines) {
      engine.setMode(mode);
    }
  };
  selectButton.addEventListener('click', () => {
    setMode('select');
  });
  connectButton.addEventListener('click', () => {
    setMode('connect');
  });
  fitButton.addEventListener('click', () => {
    for (const engine of engines) {
      engine.fit();
    }
  });
  // The drawn geometry of each engine against the scene, after the engines finished drawing.
  compareButton.addEventListener('click', () => {
    void (async () => {
      if (scene === undefined) {
        return;
      }
      await Promise.all(engines.map((engine) => engine.ready()));
      await nextFrame();
      const current = scene;
      note.textContent = engines
        .map((engine) => {
          const result = fidelity(current, engine.geometry());
          return `${engine.title}: ${String(result.objects)} objects and ${String(result.routes)} routes, largest deviation ${String(result.maxDeviation)} px, ${String(result.missing.length)} missing`;
        })
        .join('; ');
    })();
  });
  setMode('select');

  /**
   * Shows a scene in fresh engines; per engine the time until its DOM is complete: at once for an
   * engine that draws synchronously, on the first animation frame for JointJS. The browser paints
   * both at the end of that frame.
   */
  const showScene = async (next: Scene) => {
    await replacePanes();
    const times: number[] = [];
    for (const engine of engines) {
      const started = performance.now();
      engine.show(next);
      await engine.ready();
      times.push(performance.now() - started);
      await nextFrame();
    }
    scene = next;
    return times;
  };

  const readView = async (modelId: string, viewId: string) => {
    const started = performance.now();
    const content = await getJson<ViewContent>(
      `/api/models/${encodeURIComponent(modelId)}/views/${encodeURIComponent(viewId)}`,
    );
    const read = performance.now();
    const concepts = new Map(content.concepts.map((concept) => [concept.id, concept]));
    const built = buildScene(content.view, concepts, measure);
    return { scene: built, readMs: read - started, sceneMs: performance.now() - read };
  };

  // Views are shown one after the other, and a choice that a later one overtook is skipped, so
  // that a slow read cannot replace a view chosen after it.
  let latest = 0;
  let queue: Promise<void> = Promise.resolve();
  const showView = () => {
    const request = ++latest;
    queue = queue.then(async () => {
      const modelId = modelSelect.value;
      const viewId = viewSelect.value;
      if (request !== latest || modelId === '' || viewId === '') {
        return;
      }
      note.textContent = 'Reading the view…';
      try {
        const { scene: built, readMs, sceneMs } = await readView(modelId, viewId);
        if (request !== latest) {
          return;
        }
        await showScene(built);
        share(built);
        note.textContent += ` Read ${readMs.toFixed(0)} ms, scene ${sceneMs.toFixed(1)} ms${built.placeholders > 0 ? `, ${String(built.placeholders)} placeholders` : ''}.`;
      } catch (error) {
        note.textContent = `The view could not be read: ${message(error)}`;
      }
    });
    return queue;
  };

  /** The measurements of workset 8: the three views, then the synthetic view of 500 objects. */
  const runMeasurements = async (modelId: string) => {
    const output = element('pre', { id: 'measurements' });
    root.append(output);
    const round = (value: number) => Math.round(value * 10) / 10;
    const titles = () => engines.map((engine) => engine.title);
    const views = [];
    for (const [viewId, name] of SPIKE_VIEWS) {
      const { scene: built, readMs, sceneMs } = await readView(modelId, viewId);
      const renders = await showScene(built);
      views.push({
        viewId,
        name,
        objects: built.objects.length,
        connections: built.connections.length,
        placeholders: built.placeholders,
        readMs: round(readMs),
        sceneMs: round(sceneMs),
        engines: engines.map((engine, index) => ({
          engine: titles()[index],
          firstRenderMs: round(renders[index] ?? 0),
          fidelity: fidelity(built, engine.geometry()),
        })),
      });
    }
    const synthetic = syntheticView();
    const sceneStarted = performance.now();
    const built = buildScene(synthetic.view, synthetic.concepts, measure);
    const sceneMs = performance.now() - sceneStarted;
    const renders = await showScene(built);
    const engineResults = [];
    for (const [index, engine] of engines.entries()) {
      // Each engine drags on its own scene: the other engines follow, as on the page, but the
      // dragging engine is the one measured.
      const steps = (times: readonly StepTime[]) => ({
        frame: summary(times.map((time) => time.frame)),
        work: summary(times.map((time) => time.work)),
      });
      // Each drag must have moved its object by the distance dragged (at 100%, screen pixels are
      // model pixels); otherwise the times measured an engine that did nothing.
      const dragged = async (id: string, dx: number, dy: number) => {
        const before = scene?.objects.find((object) => object.id === id)?.bounds;
        const times = steps(await engine.drag(id, dx, dy, 60));
        const after = scene?.objects.find((object) => object.id === id)?.bounds;
        const moved =
          before === undefined || after === undefined
            ? undefined
            : { dx: after.x - before.x, dy: after.y - before.y };
        return { ...times, moved, ok: moved?.dx === dx && moved.dy === dy };
      };
      const group = await dragged(synthetic.dragGroup, 120, 80);
      const nested = await dragged(synthetic.dragElement, 60, 40);
      await Promise.all(engines.map((other) => other.ready()));
      await nextFrame();
      engineResults.push({
        engine: titles()[index],
        firstRenderMs: round(renders[index] ?? 0),
        dragGroup: group,
        dragNestedElement: nested,
        fidelityAfterDrags: scene === undefined ? undefined : fidelity(scene, engine.geometry()),
      });
    }
    output.textContent = JSON.stringify(
      {
        userAgent: navigator.userAgent,
        devicePixelRatio: window.devicePixelRatio,
        views,
        synthetic: {
          objects: built.objects.length,
          connections: built.connections.length,
          sceneMs: round(sceneMs),
          engines: engineResults,
        },
      },
      null,
      2,
    );
    output.dataset.done = 'true';
  };

  modelSelect.addEventListener('change', () => void showView());
  viewSelect.addEventListener('change', () => void showView());

  void (async () => {
    try {
      const { items } = await getJson<{ items: readonly ModelSummary[] }>('/api/models');
      if (items.length === 0) {
        note.textContent =
          'No models are stored. Import Archisurance, or install the demo profile, to see the spike.';
        return;
      }
      modelSelect.replaceChildren(
        ...items.map((model) => element('option', { value: model.id, textContent: model.name })),
      );
      modelSelect.value =
        items.find((model) => model.name === 'Archisurance')?.id ?? items[0]?.id ?? '';
      viewSelect.replaceChildren(
        ...SPIKE_VIEWS.map(([id, name]) => element('option', { value: id, textContent: name })),
      );
      if (measuring) {
        await runMeasurements(modelSelect.value);
      } else {
        await showView();
      }
    } catch (error) {
      note.textContent = `The models could not be read: ${message(error)}`;
      const output = document.getElementById('measurements');
      if (output !== null) {
        output.textContent = JSON.stringify({ error: message(error) });
        output.dataset.done = 'true';
      }
    }
  })();
}

const root = document.getElementById('spike');
if (root !== null) {
  start(root, new URLSearchParams(location.search).get('measure') === '1');
}
