// The editing that has a model open now, for an answer that reaches one that has ended (#423). The user
// closes a model while an edit, an Undo, or a Redo is under way or waits, and opens it again. Its workbench
// then has an editing of its own, with its own history and its own stale counts, which did not ask for that
// edit. The closed one still hears the answer, and marks what it changed in the query cache. But what holds
// reads of its own, as the model tree does, and what goes by when the objects of a view changed, hear of a
// change only from the editing that they stand in. So the closed one hands it over, and the open one takes
// it as it takes another tab's change (ADR-0019): it reads once the user's hand is free, tells of nothing,
// and keeps nothing for Undo.
//
// The app-api cannot tell it either. An edit that waited until the model was open again goes out with the
// stream that the tab has of the model by then, which is not told of the tab's own edits.

import type { QueryClient } from '@tanstack/react-query';

import type { Stale } from './staleReads.ts';

/** What the editing that has a model open now hears from one that has ended. */
export interface OpenEditing {
  /** An edit was answered that may have brought objects into the containers of a view. */
  readonly objectsChanged: () => void;
  /** All that was handed over there is answered: this is to be read again. */
  readonly changed: (stale: Stale) => void;
  /** An edit was refused as the model is not as it was read, or its outcome is not known: all is read again. */
  readonly reread: () => void;
}

/** By the client that holds what was read, and the model's ID. */
const open = new WeakMap<QueryClient, Map<string, OpenEditing>>();

/** The editing that has the model open now, if any has. */
export const openEditing = (client: QueryClient, modelId: string): OpenEditing | undefined =>
  open.get(client)?.get(modelId);

/** An editing has the model open from now on, until the answer is called. */
export function opensModel(client: QueryClient, modelId: string, editing: OpenEditing): () => void {
  const models = open.get(client) ?? new Map<string, OpenEditing>();
  open.set(client, models);
  models.set(modelId, editing);
  return () => {
    // Another one may have it open by now.
    if (models.get(modelId) === editing) {
      models.delete(modelId);
    }
  };
}
