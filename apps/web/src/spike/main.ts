// The spike page of iteration 6 (decision C): the diagram engines side by side on the same scene.
// It reads a view through the app-api, builds the scene of the notation, and lets each engine
// draw and edit it. Every change stays in this page: a local copy of the view, shared by the
// engines, that is never stored.

import './spike.css';

import { createRelationshipGraph, getValidRelationships, type ConceptRef } from '@webarchi/core';
import {
  mountDiagram,
  type Diagram,
  type DiagramMode,
  type RelationshipRules,
} from '@webarchi/diagram';
import {
  buildScene,
  canvasMeasure,
  type Scene,
  type SceneConcept,
  type TextMeasure,
  type ViewInput,
} from '@webarchi/notation';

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

/** An engine in a pane of the page. */
interface EnginePane {
  readonly title: string;
  show(scene: Scene): void;
  setMode(mode: DiagramMode): void;
  fit(): void;
  destroy(): void;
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

/**
 * The relationship rules of the core. The graph is empty: the view read model gives the concepts
 * of the view without their relationships, so the junction rules see no relationships yet.
 */
const rules: RelationshipRules = (source: ConceptRef, target: ConceptRef) =>
  getValidRelationships(createRelationshipGraph([]), source, target);

/** Prototype A: the own SVG engine of `@webarchi/diagram`. */
function ownEnginePane(
  host: HTMLElement,
  status: HTMLElement,
  onChange: (scene: Scene) => void,
): EnginePane {
  let diagram: Diagram | undefined;
  return {
    title: 'A: own SVG engine',
    show(scene) {
      if (diagram === undefined) {
        const started = performance.now();
        diagram = mountDiagram(host, scene, { rules, onChange });
        diagram.fit();
        status.textContent = `First render ${(performance.now() - started).toFixed(1)} ms`;
      } else if (diagram.scene() !== scene) {
        diagram.update(scene);
      }
    },
    setMode(mode) {
      diagram?.setMode(mode);
    },
    fit() {
      diagram?.fit();
    },
    destroy() {
      diagram?.destroy();
    },
  };
}

function start(root: HTMLElement): void {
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
      ),
      note,
      panes,
    ),
  );

  let mode: DiagramMode = 'select';
  const engines: EnginePane[] = [];
  const share = (changed: Scene) => {
    for (const engine of engines) {
      engine.show(changed);
    }
    note.textContent = `${String(changed.objects.length)} objects, ${String(changed.connections.length)} connections; changes stay on this page.`;
  };

  const addPane = (create: (host: HTMLElement, status: HTMLElement) => EnginePane) => {
    const canvas = element('div', { className: 'spike__canvas' });
    const status = element('div', { className: 'spike__status' });
    const heading = element('h2');
    panes.append(element('section', { className: 'spike__pane' }, heading, canvas, status));
    const engine = create(canvas, status);
    heading.textContent = engine.title;
    engines.push(engine);
  };
  const addPanes = async () => {
    const { jointPane } = await jointjs;
    addPane((host, status) => ownEnginePane(host, status, share));
    addPane((host, status) => jointPane(host, status, rules, share));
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
  setMode('select');

  const showView = async () => {
    const modelId = modelSelect.value;
    const viewId = viewSelect.value;
    if (modelId === '' || viewId === '') {
      return;
    }
    note.textContent = 'Reading the view…';
    try {
      const started = performance.now();
      const content = await getJson<ViewContent>(
        `/api/models/${encodeURIComponent(modelId)}/views/${encodeURIComponent(viewId)}`,
      );
      const read = performance.now();
      const concepts = new Map(content.concepts.map((concept) => [concept.id, concept]));
      const built = buildScene(content.view, concepts, measure);
      const sceneMs = performance.now() - read;
      // Each view gets fresh engines, so that every first render is measured alike.
      for (const engine of engines.splice(0)) {
        engine.destroy();
      }
      panes.replaceChildren();
      await addPanes();
      setMode(mode);
      share(built);
      note.textContent += ` Read ${(read - started).toFixed(0)} ms, scene ${sceneMs.toFixed(1)} ms${built.placeholders > 0 ? `, ${String(built.placeholders)} placeholders` : ''}.`;
    } catch (error) {
      note.textContent = `The view could not be read: ${error instanceof Error ? error.message : String(error)}`;
    }
  };

  const fillViews = () => {
    viewSelect.replaceChildren(
      ...SPIKE_VIEWS.map(([id, name]) => element('option', { value: id, textContent: name })),
    );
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
      fillViews();
      await showView();
    } catch (error) {
      note.textContent = `The models could not be read: ${error instanceof Error ? error.message : String(error)}`;
    }
  })();
}

const root = document.getElementById('spike');
if (root !== null) {
  start(root);
}
