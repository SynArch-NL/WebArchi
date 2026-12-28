// A model whose shell sent the user back to the library because the access to it was lost
// (ADR-0016): a grant taken away, a level lowered, or the model deleted. The library says so once,
// and says that the model was deleted when its event stream told so (ADR-0019). It also tells of what was
// being typed there and is dropped (#571).

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { forgetAtSessionEnd } from '../browserStorage.ts';
import { droppedNotice, lastDropped } from '../editing/droppedTyping.ts';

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
  readonly name: string;
  /** Whether the model was deleted, rather than the access to it taken away. */
  readonly deleted: boolean;
  /** The notice of what was being typed there, for the library. */
  readonly dropped?: string;
}

/** Notes that the event stream of a model said it was deleted. */
export function markDeleted(modelId: string): void {
  deleted.add(modelId);
}

/** Marks the model, by its name, whose access was lost; `modelId` tells whether it was deleted. */
export function markLostAccess(name: string, modelId?: string): void {
  lost = { name, deleted: modelId !== undefined && deleted.delete(modelId) };
}

/** The model whose access was lost, once; nothing afterwards. */
export function takeLostAccess(): LostModel | undefined {
  const model = lost;
  lost = undefined;
  return model;
}

/** The model whose access was lost, once, for the library of either shell. */
export function useLostAccess(): LostModel | undefined {
  const { t } = useTranslation();
  const [model, setModel] = useState<LostModel>();
  // An effect, as the screens of the model that go only then drop what was being typed there.
  useEffect(() => {
    const taken = takeLostAccess();
    const typing = lastDropped();
    if (taken !== undefined) {
      setModel(typing === undefined ? taken : { ...taken, dropped: droppedNotice(typing, t) });
    }
  }, [t]);
  return model;
}
