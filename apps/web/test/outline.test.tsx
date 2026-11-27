// @vitest-environment happy-dom

// The Outline draws its thumbnail after the frame that shows a scene (performance plan D4, #213):
// the render that follows a new scene keeps the thumbnail before, the next frame shows the new one
// as the notation draws it, scenes shown before a frame are drawn once as the last, and a view just
// made active never shows another view's thumbnail.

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
  it('keeps the thumbnail before in the render of a new scene, and draws the new one after the frame', async () => {
    const hub = createDiagramHub();
    const scene = { current: sceneAt(20) };
    hub.setActive(diagramOf('v', scene));
    render(<Outline diagrams={hub} />);
    // The first frame draws the first scene.
    await waitFor(() => {
      expect(shownMarkup()).toContain('Customer');
    });
    const before = shownMarkup();
    expect(before).toBe(drawnMarkup(scene.current));

    scene.current = sceneAt(300);
    act(() => {
      hub.changed();
    });
    // The render that follows the change still shows the thumbnail before.
    expect(shownMarkup()).toBe(before);
    await waitFor(() => {
      expect(shownMarkup()).not.toBe(before);
    });
    expect(shownMarkup()).toBe(drawnMarkup(scene.current));
  });

  it('draws only the last of the scenes shown before a frame', async () => {
    const hub = createDiagramHub();
    const scene = { current: sceneAt(20) };
    hub.setActive(diagramOf('v', scene));
    render(<Outline diagrams={hub} />);
    await waitFor(() => {
      expect(shownMarkup()).toContain('Customer');
    });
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

  it('shows no thumbnail of another view while a view just made active is drawn', async () => {
    const hub = createDiagramHub();
    hub.setActive(diagramOf('v', { current: sceneAt(20) }));
    render(<Outline diagrams={hub} />);
    await waitFor(() => {
      expect(shownMarkup()).toContain('Customer');
    });
    act(() => {
      hub.setActive(diagramOf('w', { current: sceneAt(300) }));
    });
    expect(shownMarkup()).toBe('');
    await waitFor(() => {
      expect(shownMarkup()).toContain('Customer');
    });
  });
});
