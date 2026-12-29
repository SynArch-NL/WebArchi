// The scene of a view as both shells draw it (ADR-0012, ADR-0020): the view's read model with its
// concepts, the views that it refers to, the images that it shows, the labels that the app-api
// rendered, and the model's ARM settings and colours, built as every drawing of the web is
// (`drawnScene`). The scene waits for the images and the ARM settings, so that
// nothing shows for a moment that the next render takes back: a hidden connection, or a figure
// without its image. For the same reason the scene of a view that opens waits for what the edits
// of the model before it left (`useStarted`). Building it is timed (`webarchi:scene`), for the measurement of
// opening a view (pnpm measure:view).

import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { ViewContent } from '@webarchi/app-api-client';
import { DEFAULT_ARM_SETTINGS, type ArmSettings } from '@webarchi/core';
import {
  viewImagePaths,
  type ModelReadModel,
  type Scene,
  type SceneConcept,
  type SceneImage,
  type SceneView,
  type ViewInput,
} from '@webarchi/notation';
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
import { drawnScene } from './drawnScene.ts';
import { sceneKeeper } from './keepScene.ts';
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
/** The appearance of a model that could not be read: Archi's colours. */
const NO_APPEARANCE: ModelReadModel['appearance'] = {};

/** The concepts that a view shows, by ID. */
const conceptsOf = (content: ViewContent | undefined) =>
  new Map<string, ViewConcept>(content?.concepts.map((each) => [each.id, each]));

/** The views that a view refers to, by ID. */
const viewsOf = (content: ViewContent | undefined) =>
  new Map<string, SceneView>(
    content?.views.map((each) => [each.id, { type: each.type, name: each.name }]),
  );

/**
 * The scene of a view as read, for an edit that is made on what the model stores and not on what the
 * screen shows (#510): the objects in their containers and their order, at their places. It is not
 * for drawing: its images are not loaded. It hides the nested connections that the model's ARM settings
 * hide (`arm`), Archi's defaults without them.
 */
export const storedScene = (content: ViewContent, arm?: ArmSettings): Scene =>
  drawnScene(
    content,
    arm === undefined ? undefined : { arm, appearance: NO_APPEARANCE },
    NO_IMAGES,
  );

/**
 * Whether a view that opens has a read to start from (ADR-0014, #587, #599): one that shows all that the
 * edits of the model left, wherever they were made (`ModelEdits`). Until then the view is still loading:
 * nothing is made on a scene that an edit has left behind, and none of these edits has to be known to it.
 * Once it shows, `useViewEdits` weighs each read against the edits of the view; `startLater` tells that it
 * does not show after all, as an edit was made before it was drawn.
 */
function useStarted(modelId: string, viewId: string, content: UseQueryResult<ViewContent>) {
  const queries = useQueryClient();
  const { modelEdits } = useEditingActions();
  const [started, setStarted] = useState(false);
  const { data, dataUpdatedAt } = content;
  const began = viewReadStartOf(modelId, viewId, dataUpdatedAt);
  // As it renders, so that a view that shows its last read does so without saying first that it is read.
  if (!started && data !== undefined && modelEdits.shownBy(began)) {
    setStarted(true);
  }
  useEffect(() => {
    if (started || data === undefined) {
      return undefined;
    }
    const look = () => {
      if (modelEdits.shownBy(began)) {
        setStarted(true);
      } else if (modelEdits.atRest()) {
        // A read under way that will do is not started again.
        const underWay = viewReadUnderWay(queries, modelId, viewId);
        if (underWay === undefined || !modelEdits.shownBy(underWay)) {
          void readAgain(queries, { queryKey: queryKeys.view(modelId, viewId) });
        }
      }
    };
    look();
    return modelEdits.follow(look);
  }, [started, data, began, modelEdits, queries, modelId, viewId]);
  const startLater = useCallback(() => {
    setStarted(false);
  }, []);
  return { started, startLater };
}

/**
 * A view of a model, read, with what its drawing needs: the read of the view and of the model,
 * its concepts and the views that it refers to by ID, whether it has a read to start from (`started`,
 * `startLater`), and the scene, once everything it waits for is there.
 */
export function useViewScene(modelId: string, viewId: string) {
  const content = useQuery(viewQuery(modelId, viewId));
  const { started, startLater } = useStarted(modelId, viewId, content);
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
  // A legend with the colour scheme User shows the model's colours.
  const appearance = model.data?.appearance ?? NO_APPEARANCE;
  // What did not change keeps its objects, so that the engine leaves their nodes alone (D1).
  const [keepScene] = useState(sceneKeeper);
  const scene = useMemo(
    () =>
      content.data === undefined || images === undefined || arm === undefined || !started
        ? undefined
        : timed('webarchi:scene', () =>
            keepScene(drawnScene(content.data, { arm, appearance }, images, concepts)),
          ),
    [content.data, concepts, images, arm, appearance, started, keepScene],
  );
  return { content, started, startLater, model, concepts, views, scene };
}

/** A view of a model as `useViewScene` reads it. */
export type ViewScene = ReturnType<typeof useViewScene>;
