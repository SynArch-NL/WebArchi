// The Outline panel, rebuilt after Archi's OverviewOutlinePage
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/OverviewOutlinePage.java),
// which shows draw2d's ScrollableThumbnail of the active view: the whole view scaled to fit, with
// the visible part as a rectangle that a press or a drag moves. No draw2d code; the thumbnail is the
// notation's drawing of the scene.

import { toModel } from '@webarchi/diagram';
import {
  drawObject,
  drawSceneConnection,
  sceneExtent,
  svgMarkup,
  type Point,
  type Scene,
} from '@webarchi/notation';
import { useMemo, useRef, useSyncExternalStore, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { useWorkbench } from '../WorkbenchContext.tsx';
import styles from './OutlinePanel.module.css';

const MARGIN = 10;

/** The drawing of a scene as SVG markup, made by the notation's own drawing functions. */
function sceneMarkup(scene: Scene): string {
  const objects = scene.objects.map(
    (object) =>
      `<g transform="translate(${String(object.bounds.x)} ${String(object.bounds.y)})">${drawObject(
        object,
      )
        .map(svgMarkup)
        .join('')}</g>`,
  );
  const connections = scene.connections.flatMap((connection) => {
    const drawing = drawSceneConnection(connection);
    return drawing === undefined ? [] : [svgMarkup(drawing)];
  });
  return [...objects, ...connections].join('');
}

export function OutlinePanel() {
  const { t } = useTranslation();
  const { diagrams } = useWorkbench();
  useSyncExternalStore(diagrams.subscribe, diagrams.version);
  const active = diagrams.active();
  const scene = active?.scene();
  const markup = useMemo(() => (scene === undefined ? '' : sceneMarkup(scene)), [scene]);
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);

  if (active === undefined || scene === undefined) {
    return <p className={styles.empty}>{t('workbench.outlineEmpty')}</p>;
  }
  const extent = sceneExtent(scene);
  const viewBox = {
    x: Math.min(0, extent.x) - MARGIN,
    y: Math.min(0, extent.y) - MARGIN,
    width: Math.max(extent.x + extent.width, 1) - Math.min(0, extent.x) + 2 * MARGIN,
    height: Math.max(extent.y + extent.height, 1) - Math.min(0, extent.y) + 2 * MARGIN,
  };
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
        <g dangerouslySetInnerHTML={{ __html: markup }} />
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
