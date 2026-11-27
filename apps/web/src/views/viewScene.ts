// The scene of a view as both shells draw it (ADR-0012, ADR-0020): the view's read model with its
// concepts, the views that it refers to, the images that it shows, the labels that the app-api
// rendered, and the model's ARM settings and colours, built by the notation's `buildScene` with
// the browser's measure of text. The scene waits for the images and the ARM settings, so that
// nothing shows for a moment that the next render takes back: a hidden connection, or a figure
// without its image. Building it is timed (`webarchi:scene`), for the measurement of opening a
// view (pnpm measure:view).

import { useQuery } from '@tanstack/react-query';
import type { ViewContent } from '@webarchi/app-api-client';
import { DEFAULT_ARM_SETTINGS } from '@webarchi/core';
import {
  buildScene,
  viewImagePaths,
  type SceneConcept,
  type SceneImage,
  type SceneView,
  type ViewInput,
} from '@webarchi/notation';
import { useMemo, useState } from 'react';

import { modelQuery, viewImagesQuery, viewQuery } from '../api/queries.ts';
import { sceneKeeper } from './keepScene.ts';
import { textMeasure } from './textMeasure.ts';

/** A concept that a view shows, as its read model gives it. */
export type ViewConcept = ViewContent['concepts'][number];

/**
 * A step of opening a view, timed in the browser's performance timeline (User Timing). Only the
 * latest timing of each step is kept, so that the timeline does not grow over a session.
 */
export function timed<T>(name: string, step: () => T): T {
  const start = performance.now();
  try {
    return step();
  } finally {
    measuredSince(name, start);
  }
}

/** Times what ran from `start` until now as `name`, keeping only the latest timing of it. */
export function measuredSince(name: string, start: number): void {
  performance.clearMeasures(name);
  performance.measure(name, { start, end: performance.now() });
}

/**
 * The timings of an edit of a view in the browser's performance timeline (performance plan D6), for
 * `pnpm measure:drag`: from its hand-over to its answer, and from its hand-over to the first read of
 * the view shown after that answer, which holds the edit. The latest of each is kept.
 */
export const EDIT_ANSWER_MEASURE = 'webarchi:edit-answer';
export const EDIT_SHOWN_MEASURE = 'webarchi:edit-shown';

const NO_IMAGES: ReadonlyMap<string, SceneImage> = new Map();

/**
 * A view of a model, read, with what its drawing needs: the read of the view and of the model,
 * its concepts and the views that it refers to by ID, and the scene, once everything it waits for
 * is there.
 */
export function useViewScene(modelId: string, viewId: string) {
  const content = useQuery(viewQuery(modelId, viewId));
  const model = useQuery(modelQuery(modelId));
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
  // The model's ARM settings decide the nested connections that the view hides; the scene waits
  // for them, so that a hidden connection does not show for a moment; without them, Archi's defaults.
  const arm = model.data?.arm ?? (model.isError ? DEFAULT_ARM_SETTINGS : undefined);
  const fillColours = model.data?.appearance.fillColours;
  // What did not change keeps its objects, so that the engine leaves their nodes alone (D1).
  const [keepScene] = useState(sceneKeeper);
  const scene = useMemo(
    () =>
      content.data === undefined || images === undefined || arm === undefined
        ? undefined
        : timed('webarchi:scene', () =>
            keepScene(
              buildScene(
                content.data.view as unknown as ViewInput,
                concepts as ReadonlyMap<string, SceneConcept>,
                textMeasure(),
                {
                  images,
                  views,
                  labels: new Map(Object.entries(content.data.labels)),
                  arm,
                  // A legend with the colour scheme User shows the model's colours.
                  ...(fillColours === undefined ? {} : { fillColours }),
                },
              ),
            ),
          ),
    [content.data, concepts, images, views, arm, fillColours, keepScene],
  );
  return { content, model, concepts, views, scene };
}

/** A view of a model as `useViewScene` reads it. */
export type ViewScene = ReturnType<typeof useViewScene>;
