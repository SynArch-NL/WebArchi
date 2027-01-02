// The editing that has a model open now, for an answer that reaches one that has ended (#423). The user
// closes a model while an edit, an Undo, or a Redo is under way or waits, and opens it again. Its workbench
// then has an editing of its own, with its own history and its own stale counts, which did not ask for that
// edit. The closed one still hears the answer, and marks what it changed in the query cache. But what holds
// reads of its own, as the model tree does, hears of a change only from the editing that it stands in. So
// the closed one hands it over after its last answer, and the open one takes it as it takes another tab's
// change (ADR-0019): it reads once the user's hand is free, tells of nothing, and keeps nothing for Undo.
//
// When the model was edited last is no editing's own, so it is kept per model (`LastEdits`): a view that
// opens, and a gesture that counts the objects that came, go by it from each answer on, before those reads
// and also when the model was closed after the answer and before anything read it.
//
// The app-api cannot tell it either. An edit that waited until the model was open again goes out with the
// stream that the tab has of the model by then, which is not told of the tab's own edits.

import type { QueryClient } from '@tanstack/react-query';

import type { Stale } from './staleReads.ts';

/** What the editing that has a model open now hears from one that has ended. */
export interface OpenEditing {
  /** All that was handed over there is answered: this is to be read again. */
  readonly changed: (stale: Stale) => void;
  /** An edit was refused as the model is not as it was read, or its outcome is not known: all is read again. */
  readonly reread: () => void;
}

/** When the edits of a model changed it last, whichever editing made them, in the order of events. */
export interface LastEdits {
  /** When an edit, an Undo, or a Redo was answered last (`ModelEdits`). */
  answeredAt: number;
  /** When the children of a container changed last, or may have (`AddedObjects`). */
  childrenAt: number;
}

/** As of a model that nobody edited. */
export const noEdits = (): LastEdits => ({
  answeredAt: Number.NEGATIVE_INFINITY,
  childrenAt: Number.NEGATIVE_INFINITY,
});

/** What the editings of a model share, one after the other. */
interface Shared {
  readonly lastEdits: LastEdits;
  open?: OpenEditing | undefined;
}

/** By the client that holds what was read, and the model's ID. */
const shared = new WeakMap<QueryClient, Map<string, Shared>>();

const sharedOf = (client: QueryClient, modelId: string): Shared => {
  const models = shared.get(client) ?? new Map<string, Shared>();
  shared.set(client, models);
  const model = models.get(modelId) ?? { lastEdits: noEdits() };
  models.set(modelId, model);
  return model;
};

/** When the model was edited last, for the editing that has it open and for those that have ended. */
export const lastEditsOf = (client: QueryClient, modelId: string): LastEdits =>
  sharedOf(client, modelId).lastEdits;

/** The editing that has the model open now, if any has. */
export const openEditing = (client: QueryClient, modelId: string): OpenEditing | undefined =>
  sharedOf(client, modelId).open;

/** An editing has the model open from now on, until the answer is called. */
export function opensModel(client: QueryClient, modelId: string, editing: OpenEditing): () => void {
  const model = sharedOf(client, modelId);
  model.open = editing;
  return () => {
    // Another one may have it open by now.
    if (model.open === editing) {
      model.open = undefined;
    }
  };
}
