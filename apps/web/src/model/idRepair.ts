// The repair of a stored ID in the Validator of both shells (issue #459): the validation of a model
// names the objects whose ID no new object may have (`invalidIds`; ADR-0007, "Which IDs an object
// may have"), and the operation `changeId` gives one of them a new ID in place, undoable as every
// edit (ADR-0007, "The repair of such an ID"; ADR-0014, "A new ID for a stored object"). Archi has
// no such repair: an ID is any text to Archi.
//
// The object is named by its stored ID and the version that the validation gives, never read by
// its address: an object with an ID of more than 200 characters has no address that a route takes.

import { useQueryClient } from '@tanstack/react-query';
import { createArchiId } from '@webarchi/core';
import { useState } from 'react';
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
    try {
      await editing.run(t('editing.labels.changeId'), {
        type: 'changeId',
        target:
          entry.kind === 'profile'
            ? { kind: 'profile', id: entry.id }
            : { kind: entry.kind, id: entry.id },
        id: createArchiId(),
        expected: entry.version,
      });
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
