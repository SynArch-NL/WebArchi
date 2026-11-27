// The Outline panel, rebuilt after Archi's OverviewOutlinePage
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/OverviewOutlinePage.java),
// which shows draw2d's ScrollableThumbnail of the active view: the whole view scaled to fit, with
// the visible part as a rectangle that a press or a drag moves. No draw2d code; the thumbnail is the
// notation's drawing of the scene.
//
// A new scene of the active view is drawn after the frame that shows it (performance plan D4, #213):
// drawn in the render, the 500 objects of a large view took about 30 ms of the task that showed the
// view's answer. Until then the outline keeps the thumbnail before. A view just made active, or shown
// for the first time, is drawn in the render, as the view itself is: an empty outline for a frame
// would flicker at every switch of views. The rectangle of the visible part follows the viewport.

import { toModel } from '@webarchi/diagram';
import { drawScene, sceneExtent, svgMarkup, type Point, type Scene } from '@webarchi/notation';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent,
} from 'react';
import { useTranslation } from 'react-i18next';

import { afterFrame } from '../../afterFrame.ts';
import type { DiagramHub } from '../diagrams.ts';
import { useWorkbench } from '../WorkbenchContext.tsx';
import styles from './OutlinePanel.module.css';

const MARGIN = 10;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A view's thumbnail: the drawing of one of its scenes, and the part of the model it covers. */
interface Thumbnail {
  readonly viewId: string;
  readonly scene: Scene;
  readonly markup: string;
  readonly viewBox: Box;
}

/** The part of the model that a scene's thumbnail shows: the origin and the whole scene. */
function viewBoxOf(scene: Scene): Box {
  const extent = sceneExtent(scene);
  return {
    x: Math.min(0, extent.x) - MARGIN,
    y: Math.min(0, extent.y) - MARGIN,
    width: Math.max(extent.x + extent.width, 1) - Math.min(0, extent.x) + 2 * MARGIN,
    height: Math.max(extent.y + extent.height, 1) - Math.min(0, extent.y) + 2 * MARGIN,
  };
}

function thumbnailOf(viewId: string, scene: Scene, idPrefix: string): Thumbnail {
  return {
    viewId,
    scene,
    markup: drawScene(scene, idPrefix).map(svgMarkup).join(''),
    viewBox: viewBoxOf(scene),
  };
}

export function OutlinePanel() {
  const { diagrams } = useWorkbench();
  return <Outline diagrams={diagrams} />;
}

/** The outline of the hub's active diagram. */
export function Outline({ diagrams }: { readonly diagrams: DiagramHub }) {
  const { t } = useTranslation();
  useSyncExternalStore(diagrams.subscribe, diagrams.version);
  const active = diagrams.active();
  const viewId = active?.viewId;
  const scene = active?.scene();
  // The thumbnail draws the same scene as the view, in the same document: its clip paths need IDs
  // of their own, or the view's lines would be clipped by the thumbnail's older routes.
  const idPrefix = `webarchi-outline-${useId().replace(/[^A-Za-z0-9-]/gu, '')}-`;
  // The thumbnail of the active view as drawn last; one view's at a time.
  const [thumbnail, setThumbnail] = useState<Thumbnail>();
  const ofThisView = thumbnail?.viewId === viewId ? thumbnail : undefined;
  // A view without a thumbnail yet is drawn in the render.
  const immediate = useMemo(
    () =>
      viewId === undefined || scene === undefined || ofThisView !== undefined
        ? undefined
        : thumbnailOf(viewId, scene, idPrefix),
    [viewId, scene, idPrefix, ofThisView],
  );
  useEffect(() => {
    if (viewId === undefined || scene === undefined) {
      // Without an active view the thumbnail goes, so that a view made active again is drawn as it
      // is then, also when nothing was active in between.
      setThumbnail(undefined);
      return undefined;
    }
    if (ofThisView?.scene === scene) {
      return undefined;
    }
    if (immediate !== undefined) {
      setThumbnail(immediate);
      return undefined;
    }
    // A scene shown before this one was drawn replaces it: only the last is drawn.
    return afterFrame(() => {
      setThumbnail(thumbnailOf(viewId, scene, idPrefix));
    });
  }, [viewId, scene, idPrefix, ofThisView, immediate]);
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);

  if (active === undefined || scene === undefined) {
    return <p className={styles.empty}>{t('workbench.outlineEmpty')}</p>;
  }
  const shown = ofThisView ?? immediate;
  const viewBox = shown?.viewBox ?? viewBoxOf(scene);
  const viewport = active.viewport();
  const size = active.size();
  const topLeft = toModel(viewport, { x: 0, y: 0 });
  const bottomRight = toModel(viewport, { x: size.width, y: size.height });

  /** The point of the model under the pointer in the thumbnail. */
  const modelPoint = (event: PointerEvent<SVGSVGElement>): Point | undefined => {
    const element = svg.current;
    const matrix = element?.getScreenCTM();
    if (element === null || matrix == null) {
      return undefined;
    }
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: point.x, y: point.y };
  };
  const panTo = (event: PointerEvent<SVGSVGElement>) => {
    const point = modelPoint(event);
    if (point !== undefined) {
      active.panTo(point);
    }
  };

  return (
    <div className={styles.outline}>
      <svg
        ref={svg}
        className={styles.thumbnail}
        viewBox={`${String(viewBox.x)} ${String(viewBox.y)} ${String(viewBox.width)} ${String(viewBox.height)}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={t('views.outline')}
        onPointerDown={(event) => {
          dragging.current = true;
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            // The pointer is no longer active; the drag still follows it over the outline.
          }
          panTo(event);
        }}
        onPointerMove={(event) => {
          if (dragging.current) {
            panTo(event);
          }
        }}
        onPointerUp={() => {
          dragging.current = false;
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
      >
        <g dangerouslySetInnerHTML={{ __html: shown?.markup ?? '' }} />
        <rect
          className={styles.visible}
          x={topLeft.x}
          y={topLeft.y}
          width={Math.max(0, bottomRight.x - topLeft.x)}
          height={Math.max(0, bottomRight.y - topLeft.y)}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}
