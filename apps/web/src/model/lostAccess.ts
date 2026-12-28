// A model whose shell sent the user back to the library because the access to it was lost
// (ADR-0016): a grant taken away, a level lowered, or the model deleted. The library says so once,
// and says that the model was deleted when its event stream told so (ADR-0019). It also tells of what
// was typed in the model that the user comes from, lost or not, and dropped as that closed (#571).

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { forgetAtSessionEnd } from '../browserStorage.ts';
import { droppedNotice, takeDropped } from '../editing/droppedTyping.ts';

let lost: LostModel | undefined;
/** The models that their event stream said were deleted, by ID, until the workbench leaves them. */
const deleted = new Set<string>();

// The name of a model is the user's who lost it: the library of the next user does not tell it
// (#301).
forgetAtSessionEnd(() => {
  lost = undefined;
  deleted.clear();
});

export interface LostModel {
  readonly id: string | undefined;
  readonly name: string;
  /** Whether the model was deleted, rather than the access to it taken away. */
  readonly deleted: boolean;
}

/** Notes that the event stream of a model said it was deleted. */
export function markDeleted(modelId: string): void {
  deleted.add(modelId);
}

/** Marks the model, by its name, whose access was lost; `modelId` tells whether it was deleted. */
export function markLostAccess(name: string, modelId?: string): void {
  lost = { id: modelId, name, deleted: modelId !== undefined && deleted.delete(modelId) };
}

/** The model whose access was lost, once; nothing afterwards. */
export function takeLostAccess(): LostModel | undefined {
  const model = lost;
  lost = undefined;
  return model;
}

/**
 * What the library of either shell says of the model that the user comes from, once: that the access
 * to it was lost, and what was typed there and dropped without the user having been told.
 */
export function useLeftModel(): string | undefined {
  const { t } = useTranslation();
  const [message, setMessage] = useState<string>();
  // An effect, as the editing of that model ends in the effects of the same change of the screen.
  useEffect(() => {
    const model = takeLostAccess();
    const typing = takeDropped(model?.id);
    const says = [
      ...(model === undefined
        ? []
        : [
            t(model.deleted ? 'library.deletedElsewhere' : 'library.lostAccess', {
              name: model.name,
            }),
          ]),
      ...(typing.length === 0 ? [] : [droppedNotice(typing, t)]),
    ];
    if (says.length > 0) {
      setMessage(says.join(' '));
    }
  }, [t]);
  return message;
}
