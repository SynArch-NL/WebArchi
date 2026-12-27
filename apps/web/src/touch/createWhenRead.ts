// Creating while the folders of the model are still being read (#598). A new view and a new element
// go into a top-level folder of the model, whose ID the web knows once the folders are read. The
// sheet or the picker that asks for one stays open until then, with what the user typed in it:
// - when the folders come, it creates what was asked for last, once, and closes;
// - when they cannot be read, it says so and keeps what was typed; the next request reads them again;
// - when it closes first, or its screen goes with the view, the model, or the session, nothing is
//   made.
// Until the folders come nothing is an edit yet: an Undo meanwhile takes the edit before it back.

import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { messageOf, readQuery, treeQuery } from '../api/queries.ts';

export interface CreateWhenReadInput<T> {
  readonly modelId: string;
  /** Whether the folders are read, in the render whose `create` finds them. */
  readonly foldersRead: boolean;
  /** Whether the sheet or the picker is open. */
  readonly open: boolean;
  /** Creates what was asked for, and closes; or answers why it cannot, which then shows. */
  readonly create: (what: T) => string | undefined;
  /** Says that nothing was created, as the folders could not be read. */
  readonly notRead: (message: string) => string;
}

export interface CreateWhenRead<T> {
  /** Asks for a creation, in place of one that still waits. */
  readonly ask: (what: T) => void;
  /** What waits for the folders. */
  readonly waiting: T | undefined;
  /** Why the last request made nothing. */
  readonly refused: string | undefined;
}

export function useCreateWhenRead<T>({
  modelId,
  foldersRead,
  open,
  create,
  notRead,
}: CreateWhenReadInput<T>): CreateWhenRead<T> {
  const client = useQueryClient();
  const [state, setState] = useState<{ readonly what: T } | { readonly refused: string }>();
  const asked = state !== undefined && 'what' in state ? state : undefined;
  const latest = useRef(create);
  latest.current = create;
  const make = useCallback((what: T) => {
    const refused = latest.current(what);
    setState(refused === undefined ? undefined : { refused });
  }, []);
  const ask = (what: T) => {
    if (foldersRead && asked === undefined) {
      make(what);
      return;
    }
    const asking = { what };
    setState(asking);
    // Only its failure is taken here: the folders come with the render that shows them. Any answer
    // does, as the top-level folders keep their IDs.
    readQuery(client, { ...treeQuery(modelId), staleTime: 'static' }).catch((error: unknown) => {
      setState((current) =>
        current === asking ? { refused: notRead(messageOf(error)) } : current,
      );
    });
  };
  useEffect(() => {
    if (!open) {
      setState(undefined);
    } else if (foldersRead && asked !== undefined) {
      make(asked.what);
    }
  }, [asked, open, foldersRead, make]);
  return {
    ask,
    waiting: foldersRead ? undefined : asked?.what,
    refused: state !== undefined && 'refused' in state ? state.refused : undefined,
  };
}
