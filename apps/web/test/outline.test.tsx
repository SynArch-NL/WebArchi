// @vitest-environment happy-dom

// The Outline draws a new scene of the active view after the frame that shows it (performance plan
// D4, #213): the render that follows a new scene keeps the thumbnail before, the next frame shows
// the new one as the notation draws it, and scenes shown before a frame are drawn once, as the last.
// A view shown for the first time or made active is drawn in the render, as it is now.

import { IDENTITY, type Viewport } from '@webarchi/diagram';
import {
  APPROXIMATE_MEASURE,
  buildScene,
  drawScene,
  svgMarkup,
  type Scene,
  type SceneConcept,
  type ViewInput,
} from '@webarchi/notation';
import type * as Notation from '@webarchi/notation';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { startI18n } from '../src/i18n/index.ts';
import { createDiagramHub, type ActiveDiagram } from '../src/workbench/diagrams.ts';
import { Outline } from '../src/workbench/views/OutlinePanel.tsx';

// The notation's drawing, counted: the outline draws a scene only once it is its turn.
const drawn = vi.hoisted(() => ({ count: 0 }));
vi.mock('@webarchi/notation', async (original) => {
  const actual = await original<typeof Notation>();
  return {
    ...actual,
    drawScene: (...args: Parameters<typeof actual.drawScene>) => {
      drawn.count += 1;
      return actual.drawScene(...args);
    },
  };
});

startI18n();
afterEach(() => {
  cleanup();
});

const CONCEPTS: ReadonlyMap<string, SceneConcept> = new Map([
  ['actor', { type: 'BusinessActor', name: 'Customer' }],
]);

/** A view with one actor at `x`. */
function sceneAt(x: number): Scene {
  const view: ViewInput = {
    eClass: 'ArchimateDiagramModel',
    id: 'v',
    name: 'View',
    children: [
      {
        eClass: 'DiagramModelArchimateObject',
        id: 'a',
        archimateElement: 'actor',
        bounds: { x, y: 20, width: 120, height: 55 },
      },
    ],
  } as ViewInput;
  return buildScene(view, CONCEPTS, APPROXIMATE_MEASURE);
}

function diagramOf(viewId: string, scene: { current: Scene }): ActiveDiagram {
  const viewport: Viewport = IDENTITY;
  return {
    viewId,
    scene: () => scene.current,
    viewport: () => viewport,
    size: () => ({ width: 400, height: 300 }),
    panTo: () => undefined,
  };
}

/** The markup of the thumbnail as shown: the group under the outline's image. */
function shownMarkup(): string {
  const group = screen.getByRole('img', { name: 'Outline of the active view' }).querySelector('g');
  expect(group).not.toBeNull();
  return group?.innerHTML ?? '';
}

/**
 * The markup the notation draws for a scene, with the outline's own prefix of IDs, as the document
 * holds it once set: tags closed as the browser writes them.
 */
function drawnMarkup(scene: Scene): string {
  const prefix = /id="(webarchi-outline-[^"]*?-)/u.exec(shownMarkup())?.[1] ?? '';
  const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  group.innerHTML = drawScene(scene, prefix).map(svgMarkup).join('');
  return group.innerHTML;
}

describe('the outline (performance plan D4)', () => {
  it('draws a view shown for the first time in the render, and a new scene of it after the frame', () => {
    const hub = createDiagramHub();
    const scene = { current: sceneAt(20) };
    hub.setActive(diagramOf('v', scene));
    render(<Outline diagrams={hub} />);
    const first = shownMarkup();
    expect(first).toBe(drawnMarkup(scene.current));

    scene.current = sceneAt(300);
    act(() => {
      hub.changed();
    });
    // The render that follows the change still shows the thumbnail before.
    expect(shownMarkup()).toBe(first);
    return waitFor(() => {
      expect(shownMarkup()).toBe(drawnMarkup(scene.current));
    });
  });

  it('draws only the last of the scenes shown before a frame', async () => {
    const hub = createDiagramHub();
    const scene = { current: sceneAt(20) };
    hub.setActive(diagramOf('v', scene));
    render(<Outline diagrams={hub} />);
    const before = shownMarkup();
    const drawnBefore = drawn.count;
    for (const x of [100, 200, 300]) {
      scene.current = sceneAt(x);
      act(() => {
        hub.changed();
      });
    }
    await waitFor(() => {
      expect(shownMarkup()).not.toBe(before);
    });
    expect(drawn.count - drawnBefore).toBe(1);
    expect(shownMarkup()).toBe(drawnMarkup(scene.current));
  });

  it('draws a view made active in the render, with its scene of now when it is made active again', () => {
    const hub = createDiagramHub();
    const v = { current: sceneAt(20) };
    const w = { current: sceneAt(300) };
    hub.setActive(diagramOf('v', v));
    render(<Outline diagrams={hub} />);
    expect(shownMarkup()).toBe(drawnMarkup(v.current));
    act(() => {
      hub.setActive(diagramOf('w', w));
    });
    expect(shownMarkup()).toBe(drawnMarkup(w.current));
    // The view changes while another is active, and shows as it is now when it is active again.
    v.current = sceneAt(150);
    act(() => {
      hub.setActive(diagramOf('v', v));
    });
    expect(shownMarkup()).toBe(drawnMarkup(v.current));
  });

  it('draws a view made active again after none was active, with its scene of now', () => {
    const hub = createDiagramHub();
    const v = { current: sceneAt(20) };
    hub.setActive(diagramOf('v', v));
    render(<Outline diagrams={hub} />);
    expect(shownMarkup()).toBe(drawnMarkup(v.current));
    // Hidden behind a tab that is no view, the view changes, and shows as it is now again.
    act(() => {
      hub.setActive(undefined);
    });
    v.current = sceneAt(150);
    act(() => {
      hub.setActive(diagramOf('v', v));
    });
    expect(shownMarkup()).toBe(drawnMarkup(v.current));
  });
});
