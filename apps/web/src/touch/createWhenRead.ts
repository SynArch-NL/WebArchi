// Creating while the folders of the model are still being read (#598). A new view and a new element
// go into a top-level folder of the model, whose ID the web knows once the folders are read. The
// sheet or the picker that asks for one stays open until then, with what the user typed in it:
// - when the folders come, it creates what was asked for, once, and closes. A request meanwhile is
//   ignored: a second tap is no choice, also where the list moved under it. While its own list could not
//   be read again, nothing is created: what was asked for waits for that too (#596);
// - when they cannot be read, it says so and keeps what was typed; the next request reads them again;
// - when it closes first, or another use takes the picker over, as `⊕` does with that of `Add…`,
//   nothing is made. Nor when its screen goes: the pickers of a view (`Add…`, `⊕`) go with the view,
//   and all go with the model and the session. `New View` and `New Element` are the model's, and
//   wait on over another view.
// What waits is no edit until the folders come. So an Undo meanwhile takes back the edit before it,
// and the creation follows. The picker of `⊕` differs, with the folders read or not: its gesture has
// a place in the line of the edits from the moment it is made (`touchConnect.ts`), so the Undo waits for
// it, and takes back the new element with its relationship.

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

import { messageOf, readQuery, treeQuery } from '../api/queries.ts';

export interface CreateWhenReadInput<T> {
  readonly modelId: string;
  /**
   * Whether the folders are read, in the render whose `create` finds them, and nothing that the sheet or
   * the picker goes by waits to be read again (#596).
   */
  readonly ready: boolean;
  /** Whether the sheet or the picker is open. */
  readonly open: boolean;
  /** What a picker of several uses is open for, by identity: a request ends with its use. */
  readonly use?: unknown;
  /** Creates what was asked for, and closes; or answers why it cannot, which then shows. */
  readonly create: (what: T) => string | undefined;
  /** Says that nothing was created, as the folders could not be read. */
  readonly notRead: (message: string) => string;
}

export interface CreateWhenRead<T> {
  /** Asks for a creation, unless one waits. */
  readonly ask: (what: T) => void;
  /** What waits for the folders. */
  readonly waiting: T | undefined;
  /** Why the last request made nothing. */
  readonly refused: string | undefined;
}

/** The last request, of a use: what waits, or why it made nothing. */
type Request<T> = { readonly use: unknown } & ({ readonly what: T } | { readonly refused: string });

export function useCreateWhenRead<T>({
  modelId,
  ready,
  open,
  use,
  create,
  notRead,
}: CreateWhenReadInput<T>): CreateWhenRead<T> {
  const client = useQueryClient();
  const [last, setLast] = useState<Request<T>>();
  const request = last !== undefined && last.use === use ? last : undefined;
  const asked = request !== undefined && 'what' in request ? request : undefined;
  const make = (what: T) => {
    const refused = create(what);
    setLast(refused === undefined ? undefined : { use, refused });
  };
  const latest = useRef(make);
  latest.current = make;
  const ask = (what: T) => {
    if (asked !== undefined) {
      return;
    }
    if (ready) {
      make(what);
      return;
    }
    const asking = { use, what };
    setLast(asking);
    // Only its failure is taken here: the folders come with the render that shows them. Any answer
    // does, as the top-level folders keep their IDs.
    readQuery(client, { ...treeQuery(modelId), staleTime: 'static' }).catch((error: unknown) => {
      setLast((current) =>
        current === asking ? { use, refused: notRead(messageOf(error)) } : current,
      );
    });
  };
  useEffect(() => {
    if (!open || request !== last) {
      setLast(undefined);
    } else if (ready && asked !== undefined) {
      latest.current(asked.what);
    }
  }, [asked, ready, last, open, request]);
  return {
    ask,
    waiting: asked?.what,
    refused: request !== undefined && 'refused' in request ? request.refused : undefined,
  };
}
