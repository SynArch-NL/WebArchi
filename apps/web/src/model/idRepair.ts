// The repair of a stored ID in the Validator of both shells (issue #459): the validation of a model
// names the objects whose ID no new object may have (`invalidIds`; ADR-0007, "Which IDs an object
// may have"), and the operation `changeId` gives one of them a new ID in place, undoable as every
// edit (ADR-0007, "The repair of such an ID"; ADR-0014, "A new ID for a stored object"). Archi has
// no such repair: an ID is any text to Archi.
//
// The object is named by its stored ID and the version that the validation gives, never read by
// its address: an object with an ID of more than 200 characters has no address that a route takes.

import { useQueryClient } from '@tanstack/react-query';
import { archiIdProblem, createArchiId } from '@webarchi/core';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useModel } from '../api/queries.ts';
import { useEditingActions } from '../editing/EditingContext.tsx';
import { canEditWith } from './access.ts';
import { requestValidation, type InvalidIdObject } from './validation.ts';

/** The characters of an ID that the Validator shows before it shortens it. */
export const SHOWN_ID_LENGTH = 60;

/** The texts of an object with an ID that no new object may have. */
export interface InvalidIdTexts {
  /** The object as the list names it: its name, or its ID when it has none. */
  readonly label: string;
  /** Its ID, shortened when it is long, with the count of its characters. */
  readonly id: string;
  /** Why no new object may have the ID. */
  readonly problem: string;
}

export function useInvalidIdTexts(): (entry: InvalidIdObject) => InvalidIdTexts {
  const { t } = useTranslation();
  return (entry) => {
    // Counted in code points, as the rule counts them, and never cut inside a character.
    const characters = Array.from(entry.id);
    const id =
      characters.length > SHOWN_ID_LENGTH
        ? t('validator.invalidIds.shortened', {
            start: characters.slice(0, SHOWN_ID_LENGTH).join(''),
            count: characters.length,
          })
        : t('validator.invalidIds.id', { id: entry.id });
    return {
      label: entry.name === '' ? id : entry.name,
      id,
      problem: t(`validator.invalidIds.problems.${entry.problem}`),
    };
  };
}

/**
 * A stored ID that this client changed, by a repair or by its Undo or Redo: the shells follow it
 * where they hold the ID, such as an open view (issue #459). A change by another client is not
 * told: the live updates carry no content (ADR-0019).
 */
export interface IdChange {
  readonly modelId: string;
  readonly kind: InvalidIdObject['kind'];
  readonly from: string;
  readonly to: string;
}

/** What follows the changes of IDs: the shell that shows the model. */
const idChangeListeners = new Set<(change: IdChange) => void>();

/** The IDs that this client changed away from and has not given back, by model. */
const changedAway = new Map<string, Set<string>>();

/**
 * Whether this client changed the ID of an object away from this one, and did not give it back:
 * a read of it that finds nothing does not mean that the object left the model, as the shell
 * follows it to its new ID.
 */
export function isChangedAway(modelId: string, id: string): boolean {
  return changedAway.get(modelId)?.has(id) === true;
}

function announce(change: IdChange): void {
  const ids = changedAway.get(change.modelId) ?? new Set<string>();
  ids.add(change.from);
  ids.delete(change.to);
  changedAway.set(change.modelId, ids);
  for (const listener of [...idChangeListeners]) {
    listener(change);
  }
}

/**
 * Follows the IDs of a model that this client changes. The listener is the shell's, not the
 * Validator's, as an Undo or Redo of a repair comes also after the Validator closed, or after a
 * switch to the other shell, which keeps the command stack (ADR-0020).
 */
export function useIdChanges(modelId: string, listener: (change: IdChange) => void): void {
  const latest = useRef(listener);
  useEffect(() => {
    latest.current = listener;
  });
  useEffect(() => {
    const each = (change: IdChange) => {
      if (change.modelId === modelId) {
        latest.current(change);
      }
    };
    idChangeListeners.add(each);
    return () => {
      idChangeListeners.delete(each);
    };
  }, [modelId]);
}

/**
 * Whether an address can name the object with the ID, so that a view with it can be opened: an ID
 * with white space can; one with half a character, `.` or `..`, or more than 200 characters cannot
 * (`archiIdProblem`, asked of the ID with its white space as another character of one code unit,
 * so that the other problems are found behind it).
 */
export function addressable(id: string): boolean {
  return archiIdProblem(id.replace(/\s/gu, '-')) === undefined;
}

export interface IdRepair {
  /** Whether the user may give an object a new ID: an editor or an owner. */
  readonly canRepair: boolean;
  /** Whether a repair is under way, until the validation after it is read. */
  readonly busy: boolean;
  /**
   * Gives the object a new ID that Archi would make (`UUIDFactory.createID`), then validates
   * again, also when the operation is refused, so that the list shows what is left with the
   * versions of now; Undo gives the old ID back.
   */
  readonly repair: (entry: InvalidIdObject) => Promise<void>;
}

export function useIdRepair(modelId: string): IdRepair {
  const { t } = useTranslation();
  const client = useQueryClient();
  const editing = useEditingActions();
  const model = useModel(modelId);
  const [busy, setBusy] = useState(false);
  const repair = async (entry: InvalidIdObject) => {
    setBusy(true);
    const id = createArchiId();
    // The shell follows the new ID, and the old one again after an Undo (issue #459).
    const changed = (from: string, to: string) => {
      announce({ modelId, kind: entry.kind, from, to });
    };
    try {
      const made = await editing.run(
        t('editing.labels.changeId'),
        {
          type: 'changeId',
          target:
            entry.kind === 'profile'
              ? { kind: 'profile', id: entry.id }
              : { kind: entry.kind, id: entry.id },
          id,
          expected: entry.version,
        },
        {
          undone: () => {
            changed(id, entry.id);
          },
          redone: () => {
            changed(entry.id, id);
          },
        },
      );
      if (made !== undefined) {
        changed(entry.id, id);
      }
      // Also after a refusal, such as a change by someone else since the validation: the list then
      // holds the object's version of now, or no longer holds it, so that a retry is not refused
      // again with the old version.
      await requestValidation(client, modelId);
    } finally {
      setBusy(false);
    }
  };
  return { canRepair: canEditWith(model.data?.access), busy, repair };
}
