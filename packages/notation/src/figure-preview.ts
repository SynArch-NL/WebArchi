// The previews of an element's two figures, as Archi's Figure tab and figures preferences show
// them. Ported from Archi (MIT, THIRD_PARTY_NOTICES.md):
//   com.archimatetool.editor/…/ui/FigureImagePreviewFactory.java   getPreviewImage
// A figure of 120 × 55 with the element class's default name, Archi's inbuilt fill and line
// colours, the line colour not derived; figure 1 of a grouping with its text on the left, and of
// the elements whose shape is an icon with its text at the bottom.

import type { SceneConcept, ViewInput } from './scene.ts';
import { defaultFillColour, defaultLineColour } from './colours.ts';

/** The size of a preview (FIGURE_WIDTH, FIGURE_HEIGHT). */
export const FIGURE_PREVIEW_SIZE = { width: 120, height: 55 } as const;

/** The element classes whose figure 1 has its text at the bottom. */
const TEXT_AT_THE_BOTTOM: ReadonlySet<string> = new Set([
  'Assessment',
  'BusinessActor',
  'Capability',
  'CommunicationNetwork',
  'CourseOfAction',
  'DistributionNetwork',
  'Driver',
  'Equipment',
  'Facility',
  'Gap',
  'Goal',
  'Location',
  'Material',
  'Outcome',
  'Plateau',
  'Principle',
  'SystemSoftware',
  'WorkPackage',
]);

/**
 * The view of one object that shows figure `figure` (0 or 1) of an element class with its name,
 * with the concept it shows, to draw as a preview.
 */
export function figurePreviewView(
  elementClass: string,
  figure: number,
  name: string,
): { readonly view: ViewInput; readonly concepts: ReadonlyMap<string, SceneConcept> } {
  const object = {
    eClass: 'DiagramModelArchimateObject',
    id: 'preview',
    archimateElement: 'element',
    type: figure,
    bounds: { x: 0, y: 0, ...FIGURE_PREVIEW_SIZE },
    fillColor: defaultFillColour(elementClass),
    lineColor: defaultLineColour(elementClass),
    features: [{ name: 'deriveElementLineColor', value: 'false' }],
    ...(figure === 1 && elementClass === 'Grouping' ? { textAlignment: 1 } : {}),
    ...(figure === 1 && TEXT_AT_THE_BOTTOM.has(elementClass) ? { textPosition: 2 } : {}),
  };
  return {
    view: { eClass: 'ArchimateDiagramModel', id: 'figure-preview', children: [object] },
    concepts: new Map([['element', { id: 'element', type: elementClass, name }]]),
  };
}
