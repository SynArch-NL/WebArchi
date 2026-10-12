// A view in a tab of the editor area, read-only, drawn by the own engine of ADR-0012
// (`@webarchi/diagram` on the scene of `@webarchi/notation`). Rebuilt after Archi's diagram editor
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/):
// - it opens at 100%, and zooms in steps, to 100%, or to fit;
// - a press selects an object or connection; the properties show its concept with the figure's
//   own appearance, label, figure, and image, the component itself when it has no concept, or the
//   view for the background;
// - with "Link to Editor" on (TreeSelectionSynchroniser, off by default as `LINK_VIEW`), the
//   selection shows in the model tree, a selection in the tree selects the concept's figures here,
//   and activating the view selects it in the tree;
// - the active view is the workbench's, for the viewpoint filter of the tree and the outline,
//   until another view becomes active or this one is out of sight;
// - opened from "Used in Views", also when it is open already, it selects the concept
//   (EditorManager.openDiagramEditor and `selectObjects` of UsedInViewsSection);
// - the toolbar exports the view as an image (`ExportMenu`);
// - the images that the view shows load before it is drawn, and a view reference shows the name
//   of its view;
// - a component with a label expression shows the text that the app-api rendered for it;
// - building the scene and drawing it are timed in the browser's performance timeline
//   (`webarchi:scene`, `webarchi:draw`), for the measurement of opening a view (pnpm measure:view).

import { useQuery } from '@tanstack/react-query';
import { defaultName } from '@webarchi/core';
import type { ViewContent } from '@webarchi/app-api-client';
import { mountDiagram, type Diagram, type DiagramTarget } from '@webarchi/diagram';
import {
  APPROXIMATE_MEASURE,
  buildScene,
  canvasMeasure,
  viewImagePaths,
  type Scene,
  type SceneConcept,
  type SceneImage,
  type SceneView,
  type TextMeasure,
  type ViewInput,
} from '@webarchi/notation';
import type { DockviewPanelApi, IDockviewPanelProps } from 'dockview-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { viewImagesQuery, viewQuery } from '../../api/queries.ts';
import { useRevealInTree } from '../properties/sections.tsx';
import { useWorkbench, type Selected } from '../WorkbenchContext.tsx';
import type { ActiveDiagram } from '../diagrams.ts';
import { ExportMenu } from './ExportMenu.tsx';
import styles from './ViewEditor.module.css';

/** The zoom levels of the editor's steps. */
const ZOOM_LEVELS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];

let measure: TextMeasure | undefined;
/** Text is measured on a canvas, as Archi measures it with SWT; without one, approximately. */
function textMeasure(): TextMeasure {
  if (measure === undefined) {
    const context = document.createElement('canvas').getContext('2d');
    measure = context === null ? APPROXIMATE_MEASURE : canvasMeasure(context);
  }
  return measure;
}

type ViewConcept = ViewContent['concepts'][number];

/**
 * A step of opening a view, timed in the browser's performance timeline (User Timing). Only the
 * latest timing of each step is kept, so that the timeline does not grow over a session.
 */
function timed<T>(name: string, step: () => T): T {
  const start = performance.now();
  try {
    return step();
  } finally {
    performance.clearMeasures(name);
    performance.measure(name, { start, end: performance.now() });
  }
}

const NO_IMAGES: ReadonlyMap<string, SceneImage> = new Map();

const textOf = (object: Record<string, unknown>, key: string): string => {
  const value = object[key];
  return typeof value === 'string' ? value : '';
};

/** The figures of a concept in the scene: the objects of an element, the connections of a relationship. */
function figuresOf(scene: Scene, conceptId: string): string[] {
  return [
    ...scene.objects.filter((object) => object.elementId === conceptId).map((object) => object.id),
    ...scene.connections
      .filter((connection) => connection.relationshipId === conceptId && !connection.hidden)
      .map((connection) => connection.id),
  ];
}

/**
 * The dockview panel of a view: its parameters say which view, and what to select in it for the
 * request that opened it.
 */
export function ViewPanel({ params, api }: IDockviewPanelProps) {
  const values = params as Record<string, unknown>;
  const viewId = typeof values.viewId === 'string' ? values.viewId : '';
  const select = typeof values.select === 'string' ? values.select : undefined;
  const request = typeof values.request === 'number' ? values.request : 0;
  return <ViewEditor key={viewId} viewId={viewId} select={select} request={request} panel={api} />;
}

function ViewEditor({
  viewId,
  select,
  request,
  panel,
}: {
  viewId: string;
  /** The concept to select, for the request that opened the view. */
  select: string | undefined;
  request: number;
  panel: DockviewPanelApi;
}) {
  const { t } = useTranslation();
  const workbench = useWorkbench();
  const { modelId, selected, selection, linked } = workbench;
  const content = useQuery(viewQuery(modelId, viewId));
  const revealInTree = useRevealInTree();
  const host = useRef<HTMLDivElement>(null);
  const diagram = useRef<Diagram | undefined>(undefined);
  /** The concept selected in this view, so that its own selection does not come back to it. */
  const selectedHere = useRef<string | undefined>(undefined);
  const [scale, setScale] = useState(1);
  const [exportFailure, setExportFailure] = useState<string | undefined>(undefined);
  // The callbacks of the engine see the latest workbench through this.
  const latest = useRef({ workbench, revealInTree });
  latest.current = { workbench, revealInTree };

  const view = content.data?.view;
  const concepts = useMemo(
    () => new Map<string, ViewConcept>(content.data?.concepts.map((each) => [each.id, each])),
    [content.data],
  );
  const views = useMemo(
    () =>
      new Map<string, SceneView>(
        content.data?.views.map((each) => [each.id, { type: each.type, name: each.name }]),
      ),
    [content.data],
  );
  const imagePaths = useMemo(
    () =>
      content.data === undefined
        ? []
        : viewImagePaths(
            content.data.view as unknown as ViewInput,
            concepts as ReadonlyMap<string, SceneConcept>,
          ),
    [content.data, concepts],
  );
  const loadedImages = useQuery({
    ...viewImagesQuery(modelId, imagePaths),
    enabled: imagePaths.length > 0,
  });
  const images = imagePaths.length === 0 ? NO_IMAGES : loadedImages.data;
  const scene = useMemo(
    () =>
      content.data === undefined || images === undefined
        ? undefined
        : timed('webarchi:scene', () =>
            buildScene(
              content.data.view as unknown as ViewInput,
              concepts as ReadonlyMap<string, SceneConcept>,
              textMeasure(),
              { images, views, labels: new Map(Object.entries(content.data.labels)) },
            ),
          ),
    [content.data, concepts, images, views],
  );
  const viewSelection = useMemo<Selected | undefined>(
    () =>
      view === undefined
        ? undefined
        : {
            id: viewId,
            kind: 'view',
            type: textOf(view, 'eClass'),
            label: textOf(view, 'name') || t('properties.view'),
            ...(textOf(view, 'eClass') === 'ArchimateDiagramModel'
              ? { viewpoint: textOf(view, 'viewpoint') }
              : {}),
          },
    [view, viewId, t],
  );

  // The tab's title is the view's name.
  useEffect(() => {
    if (viewSelection !== undefined) {
      panel.setTitle(viewSelection.label);
    }
  }, [panel, viewSelection]);

  // The engine, while the scene is there.
  useEffect(() => {
    const element = host.current;
    if (scene === undefined || element === null) {
      return;
    }
    const onSelect = (target: DiagramTarget | undefined) => {
      const current = diagram.current;
      if (current === undefined) {
        return;
      }
      const { workbench: now, revealInTree: showInTree } = latest.current;
      const figure = current.scene();
      const object =
        target?.kind === 'object'
          ? figure.objects.find((each) => each.id === target.id)
          : undefined;
      const connection =
        target?.kind === 'connection'
          ? figure.connections.find((each) => each.id === target.id)
          : undefined;
      const pressed = object ?? connection;
      const conceptId = object?.elementId ?? connection?.relationshipId;
      const concept = conceptId === undefined ? undefined : concepts.get(conceptId);
      current.select(target === undefined ? [] : [target.id]);
      const component = pressed === undefined ? undefined : { viewId, id: pressed.id };
      const chosen: Selected | undefined =
        concept !== undefined
          ? {
              id: concept.id,
              kind: concept.kind,
              type: concept.type,
              label: concept.label,
              ...(component === undefined ? {} : { component }),
            }
          : pressed !== undefined && component !== undefined
            ? {
                id: pressed.id,
                kind: 'component',
                type: pressed.eClass,
                label: pressed.text.trim() === '' ? defaultName(pressed.eClass) : pressed.text,
                component,
              }
            : viewSelection;
      if (chosen === undefined) {
        return;
      }
      selectedHere.current = chosen.id;
      now.select(chosen);
      if (now.linked && chosen.kind !== 'component') {
        void showInTree(chosen.id).catch(() => undefined);
      }
    };
    const mounted = timed('webarchi:draw', () =>
      mountDiagram(element, scene, {
        readOnly: true,
        onSelect,
        onViewport: (viewport) => {
          setScale(viewport.k);
          if (latest.current.workbench.diagrams.active()?.viewId === viewId) {
            latest.current.workbench.diagrams.changed();
          }
        },
      }),
    );
    diagram.current = mounted;
    return () => {
      mounted.destroy();
      diagram.current = undefined;
    };
    // The scene decides; the rest is read through `latest`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene]);

  // The concept that the view was opened for: each request selects and shows it.
  useEffect(() => {
    const current = diagram.current;
    if (current === undefined || select === undefined) {
      return;
    }
    const figures = figuresOf(current.scene(), select);
    current.select(figures);
    if (figures[0] !== undefined) {
      current.reveal(figures[0]);
    }
  }, [scene, select, request]);

  // The active view: when this tab becomes active, the workbench follows it.
  useEffect(() => {
    if (view === undefined || scene === undefined) {
      return;
    }
    const controller: ActiveDiagram = {
      viewId,
      scene: () => diagram.current?.scene() ?? scene,
      viewport: () => diagram.current?.viewport() ?? { x: 0, y: 0, k: 1 },
      size: () => diagram.current?.size() ?? { width: 0, height: 0 },
      panTo: (centre) => {
        diagram.current?.panTo(centre);
      },
    };
    const activate = () => {
      const { workbench: now, revealInTree: showInTree } = latest.current;
      now.setActiveView({
        id: viewId,
        viewpoint:
          textOf(view, 'eClass') === 'ArchimateDiagramModel'
            ? textOf(view, 'viewpoint')
            : undefined,
      });
      now.diagrams.setActive(controller);
      if (now.linked) {
        void showInTree(viewId).catch(() => undefined);
      }
    };
    /** This view is no longer the active one, when it was. */
    const deactivate = () => {
      const { workbench: now } = latest.current;
      if (now.diagrams.active()?.viewId === viewId) {
        now.diagrams.setActive(undefined);
      }
      now.setActiveView((active) => (active?.id === viewId ? undefined : active));
    };
    if (panel.isActive) {
      activate();
    }
    const listeners = [
      panel.onDidActiveChange((event) => {
        if (event.isActive) {
          activate();
        }
      }),
      // Another tab in front of it, such as the welcome tab, takes it out of sight.
      panel.onDidVisibilityChange((event) => {
        if (!event.isVisible) {
          deactivate();
        }
      }),
    ];
    return () => {
      for (const listener of listeners) {
        listener.dispose();
      }
      deactivate();
    };
    // The view decides; the rest is read through `latest`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, scene, panel]);

  // A selection elsewhere selects the figures of its concepts here, when the tree is linked
  // (TreeSelectionSynchroniser selects the figures of every selected concept).
  useEffect(() => {
    const current = diagram.current;
    if (current === undefined || !linked || selected === undefined) {
      return;
    }
    if (selection.length === 1 && selectedHere.current === selected.id) {
      return;
    }
    selectedHere.current = undefined;
    const concepts = selection.filter(
      (each) => each.kind === 'element' || each.kind === 'relationship',
    );
    if (concepts.length > 0) {
      const figures = concepts.flatMap((each) => figuresOf(current.scene(), each.id));
      current.select(figures);
      if (figures[0] !== undefined) {
        current.reveal(figures[0]);
      }
    }
  }, [selection, selected, linked]);

  const zoomStep = (direction: 1 | -1) => {
    const current = diagram.current;
    if (current === undefined) {
      return;
    }
    const k = current.viewport().k;
    const next =
      direction > 0
        ? ZOOM_LEVELS.find((level) => level > k + 1e-6)
        : [...ZOOM_LEVELS].reverse().find((level) => level < k - 1e-6);
    if (next !== undefined) {
      current.zoomTo(next);
    }
  };

  return (
    <div className={styles.editor}>
      <div className={styles.toolbar} role="toolbar" aria-label={t('views.toolbar')}>
        <button
          type="button"
          className={styles.tool}
          title={t('views.zoomOut')}
          aria-label={t('views.zoomOut')}
          onClick={() => {
            zoomStep(-1);
          }}
        >
          −
        </button>
        <button
          type="button"
          className={styles.zoom}
          title={t('views.actualSize')}
          aria-label={t('views.actualSize')}
          onClick={() => {
            diagram.current?.zoomTo(1);
          }}
        >
          {`${String(Math.round(scale * 100))}%`}
        </button>
        <button
          type="button"
          className={styles.tool}
          title={t('views.zoomIn')}
          aria-label={t('views.zoomIn')}
          onClick={() => {
            zoomStep(1);
          }}
        >
          +
        </button>
        <button
          type="button"
          className={styles.fit}
          onClick={() => {
            diagram.current?.fit();
          }}
        >
          {t('views.fit')}
        </button>
        <ExportMenu
          scene={() => diagram.current?.scene()}
          viewName={viewSelection?.label ?? viewId}
          onFailure={setExportFailure}
        />
      </div>
      {exportFailure === undefined ? null : (
        <p role="alert" className={styles.message}>
          {t('views.exportFailed', { message: exportFailure })}
        </p>
      )}
      {content.isError ? (
        <p role="alert" className={styles.message}>
          {t('views.failed', { message: content.error.message })}
        </p>
      ) : content.isPending ? (
        <p role="status" className={styles.message}>
          {t('views.loading')}
        </p>
      ) : null}
      <div
        ref={host}
        className={styles.canvas}
        role="img"
        aria-label={viewSelection?.label ?? t('views.loading')}
        data-view={viewId}
      />
    </div>
  );
}
