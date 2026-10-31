// The editing of the open model: its command stack (`@webarchi/editing`) over the operations route,
// what the panels read again after an edit, and the messages of refused edits. Every panel edits
// through `run`, so that Undo and Redo of the workbench apply to every edit of the model, as
// Archi's one command stack per model does for its tree, properties, and views. The history lives
// while the workbench of the model is open in the browser tab.

import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { AppApiError, type Operation, type OperationResult } from '@webarchi/app-api-client';
import {
  CommandStack,
  HistoryStepFailed,
  OwnVersions,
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

import { readAgain } from '../api/queries.ts';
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
  ) => Promise<OperationResult | undefined>;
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

  const [stack] = useState(() => {
    const reread = () => {
      invalidateModel(client, modelId);
      setRevision((current) => current + 1);
    };
    // The versions of this client's own edits, so that an edit in a row with another one of the
    // same object, before the panel has read it again, does not meet its own change.
    const own = new OwnVersions();
    return new CommandStack<Operation, OperationResult>(async (operation, step) => {
      const sent = step === 'run' ? own.rebase(operation) : operation;
      try {
        const result = await applyOperation(modelId, sent);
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
        // A refused edit that says the model is not as read, or that the user may no longer
        // change it (ADR-0016), reads the model and its `access` again.
        if (needsRereading(error) || (error instanceof AppApiError && error.status === 403)) {
          reread();
        }
        throw error;
      }
    });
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
    ) => {
      if (!canEdit) {
        notify(translate.current('workbench.readOnly'));
        return undefined;
      }
      try {
        return await stack.run(label, operation, hooks);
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
  const undo = useCallback(() => step('undo'), [step]);
  const redo = useCallback(() => step('redo'), [step]);

  const value = useMemo(
    () => ({ state, run, undo, redo, settled, revision, notice: notify, notices, dismiss, report }),
    [state, run, undo, redo, settled, revision, notify, notices, dismiss, report],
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
