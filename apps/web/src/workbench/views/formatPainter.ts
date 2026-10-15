// The Format Painter's state, rebuilt after Archi's FormatPainterInfo (archi-master/
// com.archimatetool.editor/src/com/archimatetool/editor/diagram/tools/FormatPainterInfo.java): one
// for the whole page, as Archi keeps one for every editor, holding a snapshot of the component
// whose format it took, so that a later change of that component does not change what it paints.
// Its cursor is Archi's, with the white of the brush in the source's colour: the fill colour of an
// object, the line colour of a connection, each as shown. What it paints is core's
// (`paintedFormats`, ported from FormatPainterTool).

import {
  colourClassOf,
  readFormat,
  type ComponentKind,
  type PaintedComponent,
} from '@webarchi/core';
import { defaultFillColour, defaultLineColour } from '@webarchi/notation';
import { useSyncExternalStore } from 'react';

import { iconUrl } from '../../icons.tsx';

/** The component whose format the Format Painter took, in its model. */
export interface PainterSource extends PaintedComponent {
  readonly modelId: string;
  /** The colour of the cursor: the source's fill colour, or a connection's line colour. */
  readonly colour: string;
}

let source: PainterSource | undefined;
const listeners = new Set<() => void>();

/** The Format Painter's source, if it took one. */
export function painterSource(): PainterSource | undefined {
  return source;
}

/** Takes a source, or clears it (`FormatPainterInfo.reset`). */
export function setPainterSource(next: PainterSource | undefined): void {
  source = next;
  for (const listener of listeners) {
    listener();
  }
}

/** The Format Painter's source, for a component that shows it. */
export function usePainterSource(): PainterSource | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    painterSource,
    painterSource,
  );
}

/** The colour that the cursor takes from a component (FormatPainterInfo.setSourceComponent). */
export function painterColour(painted: PaintedComponent): string {
  const { component, kind } = painted;
  if (
    kind.eClass === 'DiagramModelArchimateConnection' ||
    kind.eClass === 'DiagramModelConnection'
  ) {
    return readFormat(component, kind, 'lineColor') ?? defaultLineColour(colourClassOf(kind));
  }
  return readFormat(component, kind, 'fillColor') ?? defaultFillColour(colourClassOf(kind));
}

/** A snapshot of a component to paint from. */
export function painterSourceOf(
  modelId: string,
  component: Readonly<Record<string, unknown>>,
  kind: ComponentKind,
): PainterSource {
  const snapshot = structuredClone(component);
  return {
    modelId,
    component: snapshot,
    kind,
    colour: painterColour({ component: snapshot, kind }),
  };
}

const cursors = new Map<string, Promise<string>>();

/**
 * The CSS cursor of the Format Painter: Archi's grey brush when it is empty, its brush with the
 * white pixels in `colour` when it holds a format, with the hotspot at (0, 31).
 */
export function painterCursor(colour: string | undefined): Promise<string> {
  const key = colour ?? '';
  const known = cursors.get(key);
  if (known !== undefined) {
    return known;
  }
  const file = iconUrl(colour === undefined ? 'FormatPainterEmptyCursor' : 'FormatPainterCursor');
  const made = new Promise<string>((resolve) => {
    const fallback = file === undefined ? 'crosshair' : `url(${file}) 0 31, crosshair`;
    if (file === undefined || colour === undefined) {
      resolve(fallback);
      return;
    }
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d');
      if (context === null) {
        resolve(fallback);
        return;
      }
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const [red, green, blue] = [1, 3, 5].map((start) =>
        parseInt(colour.slice(start, start + 2), 16),
      );
      for (let index = 0; index < pixels.data.length; index += 4) {
        if (
          pixels.data[index] === 255 &&
          pixels.data[index + 1] === 255 &&
          pixels.data[index + 2] === 255 &&
          pixels.data[index + 3] !== 0
        ) {
          pixels.data[index] = red ?? 255;
          pixels.data[index + 1] = green ?? 255;
          pixels.data[index + 2] = blue ?? 255;
        }
      }
      context.putImageData(pixels, 0, 0);
      resolve(`url(${canvas.toDataURL('image/png')}) 0 31, crosshair`);
    };
    image.onerror = () => {
      resolve(fallback);
    };
    image.src = file;
  });
  cursors.set(key, made);
  return made;
}
