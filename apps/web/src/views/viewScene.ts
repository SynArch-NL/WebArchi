// The scene of a view as both shells draw it (ADR-0012, ADR-0020): the view's read model with its
// concepts, the views that it refers to, the images that it shows, the labels that the app-api
// rendered, and the model's ARM settings and colours, built by the notation's `buildScene` with
// the browser's measure of text. The scene waits for the images and the ARM settings, so that
// nothing shows for a moment that the next render takes back: a hidden connection, or a figure
// without its image. For the same reason the scene of a view that opens waits for what the edits
// before it left (`useStarted`). Building it is timed (`webarchi:scene`), for the measurement of
// opening a view (pnpm measure:view).

import {
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import type { ViewContent } from '@webarchi/app-api-client';
import { DEFAULT_ARM_SETTINGS, type ArmSettings } from '@webarchi/core';
import {
  buildScene,
  viewImagePaths,
  type Scene,
  type SceneConcept,
  type SceneImage,
  type SceneResources,
  type SceneView,
  type ViewInput,
} from '@webarchi/notation';
import { ViewReads } from '@webarchi/editing';
import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  modelQuery,
  queryKeys,
  readAgain,
  viewImagesQuery,
  viewQuery,
  viewReadStartOf,
  viewReadUnderWay,
} from '../api/queries.ts';
import { useEditingActions } from '../editing/EditingContext.tsx';
import { sceneKeeper } from './keepScene.ts';
import { textMeasure } from './textMeasure.ts';
import { measuredSince } from './timeline.ts';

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

const NO_IMAGES: ReadonlyMap<string, SceneImage> = new Map();

/** The concepts that a view shows, by ID. */
const conceptsOf = (content: ViewContent | undefined) =>
  new Map<string, ViewConcept>(content?.concepts.map((each) => [each.id, each]));

/** The views that a view refers to, by ID. */
const viewsOf = (content: ViewContent | undefined) =>
  new Map<string, SceneView>(
    content?.views.map((each) => [each.id, { type: each.type, name: each.name }]),
  );

/** The scene of a view as read. */
const sceneWith = (
  content: ViewContent,
  concepts: ReadonlyMap<string, ViewConcept>,
  resources: Omit<SceneResources, 'labels'>,
): Scene =>
  buildScene(content.view, concepts, textMeasure(), {
    ...resources,
    labels: new Map(Object.entries(content.labels)),
  });

/**
 * The scene of a view as read, for an edit that is made on what the model stores and not on what the
 * screen shows (#510): the objects in their containers and their order, at their places. It is not
 * for drawing: its images are not loaded. It hides the nested connections that the model's ARM settings
 * hide (`arm`), Archi's defaults without them.
 */
export const storedScene = (content: ViewContent, arm?: ArmSettings): Scene =>
  sceneWith(content, conceptsOf(content), {
    images: NO_IMAGES,
    views: viewsOf(content),
    ...(arm === undefined ? {} : { arm }),
  });

/**
 * Reads a view again when a read of it was dropped for what was under way, and none follows by itself:
 * a read under way that shows all that the edits left does, and is not started again.
 */
export function readIfMissed(
  client: QueryClient,
  modelId: string,
  viewId: string,
  reads: ViewReads,
): void {
  const began = viewReadUnderWay(client, modelId, viewId);
  if (reads.needsRead() && (began === undefined || !reads.shows(began))) {
    void readAgain(client, { queryKey: queryKeys.view(modelId, viewId) });
  }
}

/**
 * Whether a view that opens has a read to start from (ADR-0014, #587, #599): one that shows all that the
 * edits of the view and the Undos and Redos left, whoever made them before the view opened (`MadeOfView`).
 * Until then the view is still loading: nothing is made on a scene that an edit has left behind, and none
 * of these edits has to be known to it. Once it shows, `useViewEdits` weighs each read; `startLater` tells
 * that it does not show after all, as an edit from before it opened was handed over meanwhile.
 */
function useStarted(
  modelId: string,
  viewId: string,
  content: UseQueryResult<ViewContent>,
  reads: ViewReads,
) {
  const queries = useQueryClient();
  const [started, setStarted] = useState(false);
  const { data, dataUpdatedAt } = content;
  const began = viewReadStartOf(modelId, viewId, dataUpdatedAt);
  // As it renders, so that a view that shows its last read does so without saying first that it is read.
  if (!started && data !== undefined && reads.shows(began)) {
    setStarted(true);
  }
  useEffect(() => {
    if (started || data === undefined) {
      return;
    }
    if (reads.readArrived(began) === 'show') {
      setStarted(true);
    } else {
      readIfMissed(queries, modelId, viewId, reads);
    }
  }, [started, data, began, reads, queries, modelId, viewId]);
  const startLater = useCallback(() => {
    setStarted(false);
  }, []);
  return { started, startLater };
}

/**
 * A view of a model, read, with what its drawing needs: the read of the view and of the model,
 * its concepts and the views that it refers to by ID, its reads against its edits (`reads`), whether it
 * has a read to start from (`started`, `startLater`), and the scene, once everything it waits for is there.
 */
export function useViewScene(modelId: string, viewId: string) {
  const content = useQuery(viewQuery(modelId, viewId));
  const { madeOfView } = useEditingActions();
  const [reads] = useState(() => new ViewReads(madeOfView(viewId)));
  const { started, startLater } = useStarted(modelId, viewId, content, reads);
  const model = useQuery(modelQuery(modelId));
  const concepts = useMemo(() => conceptsOf(content.data), [content.data]);
  const views = useMemo(() => viewsOf(content.data), [content.data]);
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
      content.data === undefined || images === undefined || arm === undefined || !started
        ? undefined
        : timed('webarchi:scene', () =>
            keepScene(
              sceneWith(content.data, concepts, {
                images,
                views,
                arm,
                // A legend with the colour scheme User shows the model's colours.
                ...(fillColours === undefined ? {} : { fillColours }),
              }),
            ),
          ),
    [content.data, concepts, images, views, arm, fillColours, started, keepScene],
  );
  return { content, reads, started, startLater, model, concepts, views, scene };
}

/** A view of a model as `useViewScene` reads it. */
export type ViewScene = ReturnType<typeof useViewScene>;
