// The editing of the open model: its command stack (`@webarchi/editing`) over the operations route,
// what the panels read again after an edit, and the messages of refused edits. Every panel edits
// through `run`, so that Undo and Redo of the workbench apply to every edit of the model, as
// Archi's one command stack per model does for its tree, properties, and views. The history lives
// while the workbench of the model is open in the browser tab.

import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { AppApiError, type Operation, type OperationResult } from '@webarchi/app-api-client';
import {
  CommandStack,
  DroppedEdit,
  HistoryStepFailed,
  OwnVersions,
  outcomeOf,
  type CommandHooks,
  type StackState,
} from '@webarchi/editing';
import type { TFunction } from 'i18next';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';

import { nextEventSequence, readAgain } from '../api/queries.ts';
import { applyOperation, OperationFailure } from './operations.ts';

/** A message about an edit that was not made. */
export interface Notice {
  readonly id: number;
  readonly text: string;
}

export interface Editing {
  readonly state: StackState;
  /**
   * Applies an edit under its label (Archi's command label) and keeps it for Undo. A refused edit
   * shows its reason as a notice and resolves to nothing.
   */
  readonly run: (
    label: string,
    operation: Operation,
    hooks?: CommandHooks<OperationResult>,
    /** Handles a refusal itself; when it answers true, no notice shows. */
    refused?: (error: unknown) => boolean,
    /** What the edit belongs to, such as the view it was made in, for `drop`. */
    group?: string,
  ) => Promise<OperationResult | undefined>;
  /**
   * How many edits of a group were dropped behind one that failed, since the last call: when an
   * edit of a group is refused, or its outcome is not known, the edits of the group that still
   * wait were made on a state that never existed, and leave the queue before the next one starts
   * (performance plan, phase B, decision 10). The owner of the group says so in one message.
   */
  readonly takeDropped: (group: string) => number;
  /**
   * When the last edit of a group was answered, in the order of events that the reads of views
   * share (`nextEventSequence`), before the reads that the answer set off began; nothing before
   * the first. A read of the group's view that began earlier is older than that edit (ADR-0008).
   */
  readonly lastAnswerAt: (group: string) => number | undefined;
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
  /**
   * Waits until the edits handed over so far are done, as a read that must see them does, such as
   * the snapshot of a copy.
   */
  readonly settled: () => Promise<void>;
  /**
   * Grows with every edit that may have changed the model, also a refused one that found it
   * changed: what holds reads of its own, such as the model tree, reads them again.
   */
  readonly revision: number;
  /** Shows a message, as a refused edit shows its reason. */
  readonly notice: (text: string) => void;
  readonly notices: readonly Notice[];
  readonly dismiss: (id: number) => void;
  /** Shows why an edit under its label could not start, as a refused edit shows it. */
  readonly report: (label: string, error: unknown) => void;
}

/** At most this many notices show at once; the oldest goes first. */
const MAX_NOTICES = 3;

/**
 * Marks every read of the model stale, and the library's list of models, so that what shows them
 * reads them again; a read under way is started again (`readAgain`). The bytes of an image never
 * change, so images stay.
 */
export function invalidateModel(client: QueryClient, modelId: string): void {
  void readAgain(client, {
    predicate: ({ queryKey }) =>
      queryKey[0] === 'models' &&
      (queryKey.length === 1 || (queryKey[1] === modelId && queryKey[2] !== 'images')),
  });
}

/** Whether a refusal says that the model is not as it was read, so that it is read again. */
function needsRereading(error: unknown): boolean {
  return error instanceof OperationFailure && (error.status === 409 || error.status === 404);
}

/**
 * Whether the outcome of an edit is not known (no answer, or an answer that may follow a stored
 * commit), so that everything is read again to show what is stored (performance plan, phase B).
 */
function outcomeUnknown(error: unknown): boolean {
  return outcomeOf(error) === 'unknown';
}

/** Why an edit was not made, in the words of the catalogue where they are known. */
function reasonOf(error: unknown, t: TFunction): string {
  if (error instanceof OperationFailure) {
    if (error.code === 'ConflictingChange') {
      return t('editing.reasons.conflict');
    }
    if (error.status === 404) {
      return t('editing.reasons.missing');
    }
  }
  return error instanceof Error ? error.message : String(error);
}

/** The notice of an edit, undo, or redo that was not made. */
export function failureText(label: string, error: unknown, t: TFunction): string {
  if (error instanceof HistoryStepFailed) {
    return t(error.step === 'undo' ? 'editing.undoFailed' : 'editing.redoFailed', {
      label: error.label,
      reason: reasonOf(error.cause, t),
    });
  }
  if (error instanceof DroppedEdit) {
    return t('editing.dropped', { label });
  }
  if (outcomeUnknown(error)) {
    return t('editing.unknown', { label, reason: reasonOf(error, t) });
  }
  return t(needsRereading(error) ? 'editing.reread' : 'editing.refused', {
    label,
    reason: reasonOf(error, t),
  });
}

const EditingContext = createContext<Editing | undefined>(undefined);

export function EditingProvider({
  modelId,
  canEdit = true,
  children,
}: {
  modelId: string;
  /** Whether the user may change the model (ADR-0016); without it, no edit is sent. */
  canEdit?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [revision, setRevision] = useState(0);
  const [notices, setNotices] = useState<readonly Notice[]>([]);
  const serial = useRef(0);
  const translate = useRef(t);
  translate.current = t;

  /** The edits dropped behind a failed one, per group, until the group's owner takes the count. */
  const dropped = useRef(new Map<string, number>());
  /** When the last edit of each group was answered, in the order of events, before the reads that followed began. */
  const answered = useRef(new Map<string, number>());
  const [stack] = useState(() => {
    const reread = () => {
      invalidateModel(client, modelId);
      setRevision((current) => current + 1);
    };
    // The versions of this client's own edits, so that an edit in a row with another one of the
    // same object, before the panel has read it again, does not meet its own change.
    const own = new OwnVersions();
    const stack = new CommandStack<Operation, OperationResult>(async (operation, step, group) => {
      const sent = step === 'run' ? own.rebase(operation) : operation;
      try {
        const result = await applyOperation(modelId, sent);
        if (group !== undefined) {
          answered.current.set(group, nextEventSequence());
        }
        if (step === 'run') {
          own.record(sent, result.versions);
        } else {
          own.forget(result.versions);
        }
        if (result.changed) {
          reread();
        }
        return result;
      } catch (error: unknown) {
        // The edits of the group that wait behind this one leave the queue now, before the next
        // one starts; the owner of the group hears how many (`takeDropped`).
        if (group !== undefined) {
          answered.current.set(group, nextEventSequence());
          const count = stack.drop(group);
          if (count > 0) {
            dropped.current.set(group, (dropped.current.get(group) ?? 0) + count);
          }
        }
        // A refused edit that says the model is not as read, or that the user may no longer
        // change it (ADR-0016), reads the model and its `access` again; so does an edit whose
        // outcome is not known, which may have been stored. A dropped edit never reached the
        // app-api.
        if (
          needsRereading(error) ||
          (error instanceof AppApiError && error.status === 403) ||
          outcomeUnknown(error)
        ) {
          reread();
        }
        throw error;
      }
    });
    return stack;
  });
  const state = useSyncExternalStore(stack.subscribe, stack.getState);

  const notify = useCallback((text: string) => {
    serial.current += 1;
    const id = serial.current;
    setNotices((current) => [...current, { id, text }].slice(-MAX_NOTICES));
  }, []);
  const dismiss = useCallback((id: number) => {
    setNotices((current) => current.filter((notice) => notice.id !== id));
  }, []);

  const run = useCallback(
    async (
      label: string,
      operation: Operation,
      hooks?: CommandHooks<OperationResult>,
      refused?: (error: unknown) => boolean,
      group?: string,
    ) => {
      if (!canEdit) {
        notify(translate.current('workbench.readOnly'));
        return undefined;
      }
      try {
        return await stack.run(label, operation, hooks, group);
      } catch (error: unknown) {
        if (refused?.(error) !== true) {
          notify(failureText(label, error, translate.current));
        }
        return undefined;
      }
    },
    [stack, notify, canEdit],
  );
  const step = useCallback(
    async (which: 'undo' | 'redo') => {
      try {
        await (which === 'undo' ? stack.undo() : stack.redo());
      } catch (error: unknown) {
        notify(failureText('', error, translate.current));
      }
    },
    [stack, notify],
  );
  const report = useCallback(
    (label: string, error: unknown) => {
      notify(failureText(label, error, translate.current));
    },
    [notify],
  );
  const settled = useCallback(() => stack.settled(), [stack]);
  const takeDropped = useCallback((group: string) => {
    const count = dropped.current.get(group) ?? 0;
    dropped.current.delete(group);
    return count;
  }, []);
  const lastAnswerAt = useCallback((group: string) => answered.current.get(group), []);
  const undo = useCallback(() => step('undo'), [step]);
  const redo = useCallback(() => step('redo'), [step]);

  const value = useMemo(
    () => ({
      state,
      run,
      takeDropped,
      lastAnswerAt,
      undo,
      redo,
      settled,
      revision,
      notice: notify,
      notices,
      dismiss,
      report,
    }),
    [
      state,
      run,
      takeDropped,
      lastAnswerAt,
      undo,
      redo,
      settled,
      revision,
      notify,
      notices,
      dismiss,
      report,
    ],
  );
  return <EditingContext.Provider value={value}>{children}</EditingContext.Provider>;
}

export function useEditing(): Editing {
  const editing = useContext(EditingContext);
  if (editing === undefined) {
    throw new Error('useEditing is used outside the editing of a model');
  }
  return editing;
}

const NOT_TEXT_INPUTS: ReadonlySet<string> = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

/** Whether keys typed into an element edit text, which has an undo of its own. */
export function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) {
    return true;
  }
  return target instanceof HTMLInputElement && !NOT_TEXT_INPUTS.has(target.type);
}

/**
 * Ctrl+Z undoes, and Ctrl+Y or Ctrl+Shift+Z redoes, the last edit of the model (Archi: the
 * platform's Undo and Redo keys). Inside a text field the keys act on the text, as Archi's
 * property sections let them (TextControlGlobalActionDisablementListener).
 */
export function useUndoKeys(editing: Pick<Editing, 'undo' | 'redo'>): void {
  const { undo, redo } = editing;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        isTextField(event.target)
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        void undo();
      } else if ((key === 'y' && !event.shiftKey) || (key === 'z' && event.shiftKey)) {
        event.preventDefault();
        void redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [undo, redo]);
}
