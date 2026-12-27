// The editing of the open model: its command stack (`@webarchi/editing`) over the operations route,
// what the panels read again after an edit, and the messages of refused edits. Every panel edits
// through `run`, so that Undo and Redo of the workbench apply to every edit of the model, as
// Archi's one command stack per model does for its tree, properties, and views. The history lives
// while the workbench of the model is open in the browser tab.
//
// After an edit, only what it can have changed is read again (`readsChangedBy`), and only once the
// edits handed over are done: when the stack has nothing under way, no gesture or preparation of
// a view holds the reads (`hold`), and, for a read that only confirms what a gesture put on the
// screen, a quiet moment has passed (performance plan, phase C, decision 2). A refusal that asks
// for a re-read, and an edit whose outcome is not known, read everything at once, as before.
//
// Another tab's change comes through the model's event stream (ADR-0019) and is read the same way:
// what its operations can have changed is marked stale and read once the user's own edits and
// gestures leave the reads free, so that an edit under way keeps its place on the screen.
//
// The command stack runs the edits in the order they reach it. A gesture of a view that waits for
// the view's new objects (ADR-0014, #476), and a drop from the model tree that reads first, reach it
// later than they were asked for; so while one waits, the edits that belong to no view's group (the
// Properties, the model tree, the dialogs) take a turn behind it in the order of its view
// (`queueBehind`, #510), and the stack holds them in the order asked for, as Archi's does. The edits of
// another open view take none: they come as they reach the stack. An Undo or a Redo takes its turn
// wherever an edit still waits that it would else overtake, whichever edit that is and in whichever view
// (`askedOrder.ts`, #566): so it never undoes an older edit than the last one that is not undone yet. An
// edit that first reads the versions that it expects, such as a rename in place, counts only from then on
// (ADR-0014, #567).
//
// The open views show what an Undo or a Redo leaves at once (`historySteps.ts`, #566): what the view of
// an edit showed of it is kept with the edit (`ShownEdits`), and the versions of what the views show are
// followed, as those of an edit are, until a read shows that an object has an earlier one again
// (`versionsRead`).
//
// A panel keeps its content while a later read of it gets no answer (#596). Until that read is answered,
// the editing is not at rest: what is read is from before the edit, so a control goes on showing what was
// applied in it, and a text typed on from that says so (`builtOn`).

import {
  notifyManager,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryFilters,
} from '@tanstack/react-query';
import {
  AppApiError,
  type ModelDetails,
  type ModelList,
  type Operation,
  type OperationResult,
} from '@webarchi/app-api-client';
import {
  addsObjects,
  CommandStack,
  DroppedEdit,
  EVERYTHING_READ,
  historyKeeps,
  HistoryStepFailed,
  mayBringObjects,
  OwnVersions,
  outcomeOf,
  READ_KINDS,
  readsChangedBy,
  readsChangedByTypes,
  type CommandHooks,
  type Executor,
  type HistoryEntry,
  type ReadKind,
  type ReadsChanged,
  type StackState,
  type Step,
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

import { useAnsweredAgain } from '../api/answeredAgain.ts';
import { followModel, sameChange } from '../api/modelEvents.ts';
import { isUnanswered } from '../api/panelReads.ts';
import {
  modelQuery,
  newImageVersion,
  nextEventSequence,
  queryKeys,
  readAgain,
  readKindOf,
  readQuery,
  readsEnded,
  startAgain,
  viewOfKey,
} from '../api/queries.ts';
import { markDeleted } from '../model/lostAccess.ts';
import { sessionNow } from '../session/session.ts';
import { AddedObjects } from './addedObjects.ts';
import { AskedOrder, turnIn, type AskedEdit, type Turn, type ViewOrders } from './askedOrder.ts';
import {
  HistorySteps,
  ShownEdits,
  type HistoryStep,
  type HistoryView,
  type ShownEdit,
} from './historySteps.ts';
import { applyOperation, OperationFailure } from './operations.ts';

/** A message about an edit that was not made. */
export interface Notice {
  readonly id: number;
  readonly text: string;
}

/**
 * A question of a view that waits for the user's answer while the view is out of sight, behind another
 * tab (#573): edits may wait behind it, so the shell says so for as long as that is so.
 */
export interface UnseenQuestion {
  readonly viewId: string;
  /** The name of the view, as its tab has it. */
  readonly view: string;
}

// The editing of a model is split by how often its parts change (performance plan D3, #212), so
// that what uses a part renders only when that part changes:
// - the functions (`EditingActions`, `useEditingActions`) never change while the model is open;
// - the labels of Undo and Redo (`HistoryLabels`, `useHistoryLabels`) change with the history;
// - the revision and the stale reads (`EditingRevision`, `useEditingRevision`) change with the
//   reads after the edits;
// - how often the editing came to rest (`useEditingRest`) changes once those reads are in, and at
//   once when an edit came to nothing;
// - the stack's state, with its busy flag, the notices, and the questions out of sight
//   (`EditingStatus`, `useEditingStatus`) change with every step of every edit.
// A component takes the parts it shows, so that the busy flag renders only what shows it.

/** The stack's state, with its busy flag, and the notices: they change with every step of an edit. */
export interface EditingStatus {
  readonly state: StackState;
  readonly notices: readonly Notice[];
  /** The questions of the views that are out of sight, one for each view, in the order they came. */
  readonly questions: readonly UnseenQuestion[];
}

/** The labels of Undo and Redo, which change with the history and not with the busy flag. */
export interface HistoryLabels {
  readonly undo: string | undefined;
  readonly redo: string | undefined;
}

/** The functions of the editing, which stay the same while the model is open. */
export interface EditingActions {
  /**
   * The stack's state now, for what reads it when it is used rather than when it renders, such as a
   * menu as it opens.
   */
  readonly current: () => StackState;
  /**
   * How many edits, undos, and redos were asked for so far, those that wait for their turn behind a
   * gesture among them (`queueBehind`), whatever became of them.
   */
  readonly asked: () => number;
  /** Whether one of them is under way or waits now. */
  readonly underWay: () => boolean;
  /**
   * Whether the editing is at rest now (`useEditingRest`), so that what is read is what is stored: not
   * while a read that shows got no answer (#596).
   */
  readonly atRest: () => boolean;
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
    /**
     * What the edit belongs to, such as the view it was made in, for `drop`. An edit of a group
     * takes no turn behind a gesture that waits (`queueBehind`): its view orders its own edits.
     */
    group?: string,
    /** What the view that made the edit shows of it at once. */
    shown?: ShownEdit,
    /** The edit as its view asked for it before (`askedIn`); without it, it is asked for now. */
    asked?: AskedEdit,
  ) => Promise<OperationResult | undefined>;
  /**
   * Calls `apply`, in which a field that goes applies what it held (`model/leaving.ts`, #571). The
   * edits that it makes ask for the user's access as it is now, and show no message when the app-api
   * finds that their object is gone: the user entered nothing, and the object went by itself.
   */
  readonly leaving: (apply: () => void) => void;
  /** Whether the edit being made now is that of a field that goes (`leaving`). */
  readonly fieldGoes: () => boolean;
  /**
   * Calls `apply`, in which a control makes an edit that is built on `value`, which it showed. The edit
   * is then moved on over an own one that set that value, also when a read without an answer left it
   * unseen elsewhere (`OwnVersions.rebase`, #596).
   */
  readonly builtOn: (value: unknown, apply: () => void) => void;
  /** Calls `apply` later, for the same field and the same value as the edit being made now. */
  readonly asNow: () => (apply: () => void) => void;
  /**
   * Checks an edit with the app-api's dry run before it runs, as a question that asks first needs
   * (the views that a reconnect changes, what a delete takes along): once the edits handed over so
   * far are done, it sends the operation moved on over this client's own edits as `run` moves the
   * edit on at its turn (ADR-0014), so that the dry run meets a conflict only where the edit would
   * (#449). It changes nothing, keeps nothing for Undo, and rejects with the app-api's error;
   * refused, it reads the model again as a refused edit does, and `report` shows it with the notice
   * of a dry run, which says that nothing was done (#455).
   */
  readonly dryRun: (operation: Operation) => Promise<OperationResult>;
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
  /**
   * Undoes the edit asked for last that is not undone yet: at once when the command stack has it, and
   * in its turn behind it while it still waits in a view (`AskedOrder`). `redo` redoes the last undone
   * edit in the same way.
   */
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
  /**
   * Lets every edit without a group asked for from now on come after what waits in the view `owner`:
   * a gesture before its edit reaches the command stack (#510), or an Undo or a Redo that waits behind
   * an edit of the view (#566). Each takes a turn in the order of that view with `take`. The answer ends
   * it, once. Where an Undo or a Redo waits follows from the edits that wait (`askedIn`).
   */
  readonly queueBehind: (owner: object, take: () => Turn) => () => void;
  /**
   * Tells that an edit of the view `owner` is asked for, which waits in the order of that view until it is
   * handed over (`run`) or dropped: an Undo or a Redo that would overtake it takes a turn there with
   * `take` (`AskedOrder`).
   */
  readonly askedIn: (owner: object, take: () => Turn) => AskedEdit;
  /**
   * A turn from now behind what waits (`queueBehind`), in each of its views; nothing when nothing
   * waits. Whoever takes one ends it, whatever comes of what it was taken for.
   */
  readonly turnBehind: () => Turn | undefined;
  /**
   * Tells that the view `owner`, by the order that it gives `queueBehind`, `askedIn`, and `hold`, asks a
   * question that the user does not see (#573); the answer ends that, once. Until then its preparations
   * hold no reads, so that what the user does elsewhere shows.
   */
  readonly asksUnseen: (owner: object, question: UnseenQuestion) => () => void;
  /** The question out of sight that an Undo or a Redo waits behind now, if any (#573). */
  readonly stepWaitsForAnswer: () => UnseenQuestion | undefined;
  /**
   * Whether the children of a container may be others than those of a view as read by a read that began
   * at `began`, in the order of events that the reads of views share: since an Undo or a Redo, from when
   * it is asked for, whatever it does (#585), an edit that adds objects, from when the stack gets it, or
   * another tab's change that brings an object into a container (#506). The view itself counts the new
   * objects of its own edits from when they are asked for (#476), and shows its own nestings at once. The
   * connections of a nesting and of a drop from the model tree go by this too (#603).
   */
  readonly childrenMayDiffer: (began: number | undefined) => boolean;
  /**
   * A view is open, and follows every Undo and Redo asked for from now on, to show at once what it
   * leaves (#566); the answer ends that.
   */
  readonly followHistory: (view: HistoryView) => () => void;
  /**
   * Whether an Undo or a Redo was asked for since the editing was at rest last: what it changed may not
   * be read yet, although a view shows it (#566).
   */
  readonly stepUnread: () => boolean;
  /**
   * A view shows a read of it that began at `began`, in the order of events that the reads share, with
   * these versions by ID, the view's own among them. An own edit does not lead on any more from a
   * version that the read shows, as the object has it again since (`OwnVersions.seen`).
   */
  readonly versionsRead: (
    viewId: string,
    versions: Readonly<Record<string, string>>,
    began: number,
  ) => void;
  /**
   * Waits until the edits handed over so far are done, as a read that must see them does, such as
   * the snapshot of a copy.
   */
  readonly settled: () => Promise<void>;
  /**
   * Keeps the reads after the edits waiting while a gesture or the preparation of an edit is
   * under way in a view, so that they start when the user's hand is still (performance plan,
   * phase C); the answer releases the hold, once. That of a view `owner` holds nothing while the view
   * asks a question that the user does not see (`asksUnseen`), as the user's hand is elsewhere then.
   */
  readonly hold: (owner?: object) => () => void;
  /** Shows a message, as a refused edit shows its reason. */
  readonly notice: (text: string) => void;
  readonly dismiss: (id: number) => void;
  /**
   * Shows why an edit under its label could not start: its dry run failed (`dryRun`), or a step
   * before it, such as a read of the versions it expects. Nothing was done; a step before it that
   * found the model not as read, or the user without access, reads the model again first, as the
   * edit would (#455).
   */
  readonly report: (label: string, error: unknown) => void;
}

/** What changes with the reads after the edits. */
export interface EditingRevision {
  /**
   * Grows each time the reads after the edits are marked stale, also after a refused edit that
   * found the model changed: what resets on an edit, such as a text field, follows it.
   */
  readonly revision: number;
  /**
   * How many times each kind of read was marked stale (`readsChangedBy`): what holds reads of
   * its own, such as the model tree, reads them again when the count of a kind it shows grew
   * since it looked, whatever the renders in between.
   */
  readonly stale: Readonly<Record<ReadKind, number>>;
}

/** At most this many notices show at once; the oldest goes first. */
const MAX_NOTICES = 3;

/**
 * The quiet time after the last answer and the last gesture before a read that only confirms what
 * a gesture put on the screen starts (performance plan, phase C, decision 2): the screen shows the
 * result already, and a read begun just before the next drag would be dropped for it. Set with
 * the numbers of `pnpm measure:drag`: a write is answered about 130 ms after the release, so drags
 * up to 250 ms apart make one read, and a lone drag is settled within 0.4 s of the release, inside
 * the budget of the development agreements §9.
 */
export const CONFIRMING_READ_QUIET_MS = 200;

/**
 * The reads of the user's standing on the model (ADR-0016): the model's details with its `access`,
 * the grants, and the list of models; read again when the event stream says the grant changed, and
 * when it was refused or connected again, so that a session or a grant that ended shows.
 */
const ACCESS_READ: ReadsChanged = {
  kinds: new Set<ReadKind>(['model', 'access', 'models']),
  ownViewOnly: false,
  confirmsGesture: false,
};

/** The reads marked stale by the edits since the last flush, and what scopes them. */
interface Stale {
  readonly kinds: Set<ReadKind>;
  /** The views whose reads can have changed, when not every view's. */
  readonly views: Set<string>;
  allViews: boolean;
  /** Whether every edit since the last flush only confirms a gesture. */
  confirmsOnly: boolean;
}

/** A count of zero for every kind of read. */
const noStale = (): Record<ReadKind, number> =>
  Object.fromEntries(READ_KINDS.map((kind) => [kind, 0])) as Record<ReadKind, number>;

/** The view an edit was made in, from its group (`view:<id>`), if any. */
const viewOfGroup = (group: string | undefined): string | undefined =>
  group?.startsWith('view:') === true ? group.slice('view:'.length) : undefined;

/**
 * How reads marked stale are read again: `read`, at once by what shows them, and every read of
 * them under way, also one made outside a component as the model tree's folders, started again
 * (`readAgain`; #415: also what an answer after the provider ended asks to be read again, as a
 * workbench opened again shows it); `mark`, only marked, so that whoever shows them next reads them
 * (what an edit answered after the provider ended changed, while others may still wait), but a read
 * of them under way, which began before the edit, takes the mark away with its answer, until the
 * `read` that follows the last of those edits; or `close`, as `mark` after a read under way is
 * cancelled, as the reads of the workbench that closes are.
 */
type Invalidation = 'read' | 'mark' | 'close';

/** Marks the reads that the filters name stale, as `how` says. */
function invalidate(client: QueryClient, filters: QueryFilters, how: Invalidation): void {
  if (how === 'read') {
    void readAgain(client, filters);
    return;
  }
  if (how === 'close') {
    // A read under way began before the write. Its last observer leaves with the workbench and
    // cancels it, and TanStack Query then restores the state from before it, without the mark: so
    // it is cancelled first and marked after, and cannot answer the state before the write either.
    void client.cancelQueries(filters);
  }
  void client.invalidateQueries({ ...filters, refetchType: 'none' });
}

/**
 * Marks the reads that the edits can have changed stale, so that what shows them reads them
 * again; a read under way is started again (`readAgain`). Of the views, only those the edits were
 * made in when every edit says so.
 */
export function invalidateReads(
  client: QueryClient,
  modelId: string,
  stale: Stale,
  how: Invalidation = 'read',
): void {
  if (stale.kinds.has('images')) {
    newImageVersion(modelId);
  }
  invalidate(
    client,
    {
      predicate: ({ queryKey }) => {
        const kind = readKindOf(queryKey);
        if (kind === undefined || !stale.kinds.has(kind)) {
          return false;
        }
        if (kind === 'models') {
          return true;
        }
        if (queryKey[1] !== modelId) {
          return false;
        }
        if ((kind === 'view' || kind === 'componentLabelPreview') && !stale.allViews) {
          const viewId = viewOfKey(queryKey);
          return viewId !== undefined && stale.views.has(viewId);
        }
        return true;
      },
    },
    how,
  );
}

/**
 * Marks every read of the model stale, and the library's list of models, so that what shows them
 * reads them again; a read under way is started again (`readAgain`). The bytes of an image never
 * change, so images stay.
 */
export function invalidateModel(
  client: QueryClient,
  modelId: string,
  how: Invalidation = 'read',
): void {
  invalidate(
    client,
    {
      predicate: ({ queryKey }) =>
        queryKey[0] === 'models' &&
        (queryKey.length === 1 || (queryKey[1] === modelId && queryKey[2] !== 'images')),
    },
    how,
  );
}

/**
 * The codes with which the app-api answers 404 for a model, or an object of it, that it does not
 * have: a read of what an edit changes answers them as an operation does (#455).
 */
const MISSING_CODES: ReadonlySet<string> = new Set([
  'ModelNotFound',
  'FolderNotFound',
  'ConceptNotFound',
  'ViewNotFound',
  'ImageNotFound',
  'ObjectNotFound',
]);

/**
 * Whether a refusal says that what an edit changes no longer exists: an operation's 404, or a 404
 * of the app-api with one of its codes for a missing object, such as a read of a concept before
 * its rename (#455). A 404 without such a code, such as a route that does not exist, is not one.
 */
function isMissing(error: unknown): boolean {
  return (
    error instanceof AppApiError &&
    error.status === 404 &&
    (error instanceof OperationFailure ||
      (error.code !== undefined && MISSING_CODES.has(error.code)))
  );
}

/**
 * Whether a refusal says that the model is not as it was read, so that it is read again: a
 * conflict (409) or a missing object, whether an operation or a read before it answered it.
 */
function needsRereading(error: unknown): boolean {
  return (error instanceof AppApiError && error.status === 409) || isMissing(error);
}

/**
 * Whether the outcome of an edit is not known (no answer, or an answer that may follow a stored
 * commit), so that everything is read again to show what is stored (performance plan, phase B).
 */
function outcomeUnknown(error: unknown): boolean {
  return outcomeOf(error) === 'unknown';
}

/**
 * Whether a failed edit or dry run reads the whole model again: a refusal that says the model is
 * not as read, or that the user may no longer change it (ADR-0016), and an outcome that is not
 * known, which for an edit may have been stored. A dry run reads again as its edit would (#455),
 * so that its notice (`failureText`) says what happened. A dropped edit never reached the app-api.
 */
function rereadsAfter(error: unknown): boolean {
  return (
    needsRereading(error) ||
    (error instanceof AppApiError && error.status === 403) ||
    outcomeUnknown(error)
  );
}

/** The conflicts of edits with an own edit that is not read yet (`OwnVersions.isBehind`). */
const ownConflicts = new WeakSet<object>();

/** Why an edit was not made, in the words of the catalogue where they are known. */
function reasonOf(error: unknown, t: TFunction): string {
  if (error instanceof Error && ownConflicts.has(error)) {
    return t('editing.reasons.ownChange');
  }
  if (error instanceof AppApiError && error.code === 'ConflictingChange') {
    return t('editing.reasons.conflict');
  }
  if (isMissing(error)) {
    return t('editing.reasons.missing');
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * The notice of an undo or redo that stays in the history (#487), fitting its reason: a busy
 * process asks to try again, a timeout keeps it for one more try only, and storage that takes no
 * changes needs its administrator before a try can succeed.
 */
function keptKey(step: 'undo' | 'redo', cause: unknown) {
  if (cause instanceof AppApiError && cause.code === 'WritesDisabled') {
    return step === 'undo' ? 'editing.undoKeptDisabled' : 'editing.redoKeptDisabled';
  }
  if (historyKeeps(cause) === 'once') {
    return step === 'undo' ? 'editing.undoKeptOnce' : 'editing.redoKeptOnce';
  }
  return step === 'undo' ? 'editing.undoKept' : 'editing.redoKept';
}

/**
 * Where a failure came from, for its notice (#455): a sent edit, undo, or redo (`edit`), whose
 * outcome may not be known and which reads the model again as `rereadsAfter` says; a dry run
 * (`check`), which writes nothing, so that it was certainly not done, and which reads again as
 * its edit would; or a step before anything was sent (`before`), such as a read of the versions
 * that an edit expects or a file that cannot be an image, which `report` reads again for only
 * when the step found the model not as read or the user without access.
 */
type FailureOrigin = 'edit' | 'check' | 'before';

/** The errors of dry runs, which `report` shows with the notices of a dry run. */
const checkFailures = new WeakSet<object>();

function originOfReported(error: unknown): FailureOrigin {
  return typeof error === 'object' && error !== null && checkFailures.has(error)
    ? 'check'
    : 'before';
}

/**
 * Whether a failure before anything was sent reads the model again: when it found the model not
 * as read, or the user without access, as the edit would have; a failure that changed nothing
 * otherwise reads nothing.
 */
function rereadsBefore(error: unknown): boolean {
  return needsRereading(error) || (error instanceof AppApiError && error.status === 403);
}

/** The notice of an edit, undo, or redo that was not made, or of a dry run or step before it. */
export function failureText(
  label: string,
  error: unknown,
  t: TFunction,
  origin: FailureOrigin = 'edit',
): string {
  if (error instanceof HistoryStepFailed) {
    if (error.kept) {
      return t(keptKey(error.step, error.cause), {
        label: error.label,
        reason: reasonOf(error.cause, t),
      });
    }
    return t(error.step === 'undo' ? 'editing.undoFailed' : 'editing.redoFailed', {
      label: error.label,
      reason: reasonOf(error.cause, t),
    });
  }
  if (error instanceof DroppedEdit) {
    return t('editing.dropped', { label });
  }
  if (origin !== 'before' && outcomeUnknown(error)) {
    return t(origin === 'check' ? 'editing.checkUnknown' : 'editing.unknown', {
      label,
      reason: reasonOf(error, t),
    });
  }
  return t(needsRereading(error) ? 'editing.reread' : 'editing.refused', {
    label,
    reason: reasonOf(error, t),
  });
}

const ActionsContext = createContext<EditingActions | undefined>(undefined);
const StatusContext = createContext<EditingStatus | undefined>(undefined);
const HistoryContext = createContext<HistoryLabels | undefined>(undefined);
const RevisionContext = createContext<EditingRevision | undefined>(undefined);
const RestContext = createContext<number | undefined>(undefined);
/** The model whose editing the nearest provider holds. */
const EditingModelContext = createContext<string | undefined>(undefined);

export function EditingProvider({
  modelId,
  canEdit,
  children,
}: {
  modelId: string;
  /** Whether the user may change the model (ADR-0016); when not, no edit is sent. */
  canEdit: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [revision, setRevision] = useState(0);
  const [rested, setRested] = useState(0);
  const [staleCounts, setStaleCounts] = useState<Readonly<Record<ReadKind, number>>>(noStale);
  const [notices, setNotices] = useState<readonly Notice[]>([]);
  const serial = useRef(0);
  const translate = useRef(t);
  translate.current = t;

  /** The edits dropped behind a failed one, per group, until the group's owner takes the count. */
  const dropped = useRef(new Map<string, number>());
  /** When the last edit of each group was answered, in the order of events, before the reads that followed began. */
  const answered = useRef(new Map<string, number>());
  /** What the view of each edit shows of it at once (#448), for the Undos and Redos of it too (#566). */
  const [shownEdits] = useState(() => new ShownEdits());
  /** The value that an edit was built on, of those whose control tells it (`builtOn`). */
  const [bases] = useState(() => new WeakMap<object, { readonly value: unknown }>());
  /** What came into the containers of the open views, by whatever way, or left them (#506, #585). */
  const [objects] = useState(() => new AddedObjects());
  const [{ stack, hold, tryFlush, remote, reread, takeLastChange, life, check }] = useState(() => {
    /** The reads marked stale by the edits since the last flush. */
    let stale: Stale | undefined;
    /** The gestures and preparations that hold the reads, a preparation with its view. */
    const holds = new Set<{ readonly owner: object | undefined }>();
    /** The views whose holds count for nothing, as they ask a question out of sight (#573). */
    const letGo = new Set<object>();
    const readsHeld = () =>
      [...holds].some(({ owner }) => owner === undefined || !letGo.has(owner));
    /** When the last answer came or the last hold was released. */
    let lastEventAt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    /**
     * Whether the provider has ended (#415). What an edit, undo, or redo answered after that changed
     * is marked stale at once, for whoever shows it next, and read again once, when the edits handed
     * over are all answered (`markStale`): by what shows it then, as a workbench opened again, and by
     * a read of it under way, whose answer from before the edit would take the mark away (#582). What
     * nobody shows or reads then stays marked. No timer waits, and no state of the provider is set, a
     * notice included. A refusal or an unknown outcome answered late reads the model again at once,
     * as before the end (`reread`).
     */
    let ended = false;
    /** How many times the model is being read again after edits, which `atRest` waits for. */
    let reading = 0;
    /** Whether an edit that was made, or whose outcome is not known, may not be read yet. */
    let unread = false;
    /** How many steps wait for their turn behind a gesture, before they reach the stack (#510). */
    let queued = 0;
    /** Whether an Undo or a Redo was asked for since the last rest (`stepUnread`). */
    let stepped = false;
    const underWay = () => stack.getState().busy || queued > 0;
    const asked = () => stack.asked() + queued;
    /** Whether a read of the model that shows got no answer, so that it may be from before the edits. */
    const unanswered = () =>
      client
        .getQueryCache()
        .findAll({ queryKey: queryKeys.model(modelId), type: 'active' })
        .some(({ state }) => isUnanswered(state));
    /**
     * The editing is at rest (#305) unless an edit is under way or waits, or what the edits changed
     * is still to be read again, also because a read of it got no answer (#596).
     */
    const atRest = () => !underWay() && stale === undefined && reading === 0 && !unanswered();
    /**
     * Counts a rest, for which only an edit that may have been made waits for the reads: after a
     * refusal, what is stored is what was read before, until the reads that follow it tell more.
     */
    const rest = () => {
      unread &&= !atRest();
      stepped &&= !atRest();
      if (!ended && !underWay() && !unread) {
        setRested((current) => current + 1);
      }
    };
    /** Raises the stale counts for the reads just set off, after which the editing comes to rest. */
    const bump = (kinds: Iterable<ReadKind>) => {
      reading += 1;
      void readsEnded(client, { queryKey: queryKeys.model(modelId) }).then(() => {
        // The query client tells what shows a read of its answer in a later task, before this one.
        notifyManager.schedule(() => {
          reading -= 1;
          rest();
        });
      });
      setStaleCounts((current) => {
        const next = { ...current };
        for (const kind of kinds) {
          next[kind] += 1;
        }
        return next;
      });
      setRevision((current) => current + 1);
    };
    /**
     * Reads again what the edits changed; after the end too, but without the stale counts, which
     * nothing of the closed workbench follows. At the end itself (`close`) it only marks it stale,
     * after cancelling a read of it under way, as that read is the closing workbench's.
     */
    const flush = (how: 'read' | 'close' = 'read') => {
      const pending = stale;
      if (pending === undefined) {
        return;
      }
      stale = undefined;
      invalidateReads(client, modelId, pending, how);
      if (!ended) {
        bump(pending.kinds);
      }
    };
    /**
     * Reads again what the edits changed, once the stack is idle and nothing holds the reads; after
     * the end, at once, for which `markStale` waits until the edits handed over are answered.
     */
    const tryFlush = () => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      if (ended) {
        flush();
        return;
      }
      if (stale === undefined || readsHeld() || stack.getState().busy) {
        return;
      }
      if (stale.confirmsOnly) {
        const wait = lastEventAt + CONFIRMING_READ_QUIET_MS - Date.now();
        if (wait > 0) {
          timer = setTimeout(tryFlush, wait);
          return;
        }
      }
      flush();
    };
    /**
     * A read of a query that is under way began before the write and would answer the state
     * before it, over what the answer put in the cache: it is started again (`startAgain`, as
     * `readAgain` does for a stale read), and whoever waits for it gets the state after the write.
     * It is marked stale as it starts again (#429), so that a mark of the write's other changes,
     * which comes right after it after the end, outlasts a cancel by its last observer leaving.
     */
    const restartUnderWay = (queryKey: readonly unknown[]) => {
      for (const query of client
        .getQueryCache()
        .findAll({ queryKey, exact: true, fetchStatus: 'fetching' })) {
        startAgain(query);
      }
    };
    /**
     * The model's last change, which every operation rewrites and the validator and the list of
     * models show, comes with the answer: it goes into what is read, without a read, and a read
     * of the model or the list under way is started again, so that it cannot bring the state
     * before the write over it. So also after the end (#415): a read under way then is one of what
     * shows the model or the list now, as the library's list of models, or one made outside a
     * component, which goes on after the closed workbench's components left (`readQuery`).
     */
    const takeLastChange = (lastChange: OperationResult['lastChange']) => {
      if (lastChange === undefined) {
        return;
      }
      client.setQueryData<ModelDetails>(queryKeys.model(modelId), (current) =>
        current === undefined ? current : { ...current, lastChange },
      );
      client.setQueryData<ModelList>(queryKeys.models, (current) =>
        current === undefined
          ? current
          : {
              ...current,
              items: current.items.map((item) =>
                item.id === modelId ? { ...item, lastChange } : item,
              ),
            },
      );
      restartUnderWay(queryKeys.model(modelId));
      restartUnderWay(queryKeys.models);
    };
    /**
     * Marks what an edit changed as to be read again, which `tryFlush` does once the stack is idle.
     * After the end nothing tells it so, and what shows the reads next should not take them for
     * fresh meanwhile: they are marked at once, and read once the edits handed over are answered, so
     * that a queue of them makes one read and not one per answer (#582). Only a read under way at an
     * answer brings the state from before that edit, unmarked, until the last of them is answered.
     * The read after an undo or a redo does not wait for the quiet moment (`confirmsOnly`): it confirms
     * what the web worked out itself (#566), and shows what no view showed of the step.
     */
    const markStale = (reads: ReadsChanged, viewId: string | undefined, step: Step) => {
      unread = true;
      const current = stale ?? {
        kinds: new Set<ReadKind>(),
        views: new Set<string>(),
        allViews: false,
        confirmsOnly: true,
      };
      for (const kind of reads.kinds) {
        current.kinds.add(kind);
      }
      if (reads.kinds.has('view') || reads.kinds.has('componentLabelPreview')) {
        if (reads.ownViewOnly && viewId !== undefined) {
          current.views.add(viewId);
        } else {
          current.allViews = true;
        }
      }
      current.confirmsOnly &&= step === 'run' && reads.confirmsGesture;
      stale = current;
      lastEventAt = Date.now();
      if (ended) {
        invalidateReads(client, modelId, current, 'mark');
        void stack.settled().then(tryFlush);
      }
    };
    /**
     * Another tab's change (ADR-0019): its reads are marked stale as an edit's, for every view, and
     * read once the user's own edits and gestures leave the reads free.
     */
    const remote = (reads: ReadsChanged) => {
      const current = stale ?? {
        kinds: new Set<ReadKind>(),
        views: new Set<string>(),
        allViews: false,
        confirmsOnly: false,
      };
      for (const kind of reads.kinds) {
        current.kinds.add(kind);
      }
      if (reads.kinds.has('view') || reads.kinds.has('componentLabelPreview')) {
        current.allViews = true;
      }
      current.confirmsOnly = false;
      stale = current;
      lastEventAt = Date.now();
      tryFlush();
    };
    /**
     * Everything at once: after a refusal that found the model changed, or an outcome not known.
     * So also after the end, as before it: what shows the model now (a workbench opened again, the
     * library's list) reads it at once, and a read of it under way, also one made outside a
     * component as a folder that the model tree of a workbench opened again reads, is started
     * again (`readAgain`). What the closed workbench's components showed was cancelled as they left;
     * a folder that its model tree was reading may still be read (`readQuery`), and starts again with
     * them. What nobody shows or reads is only marked, and the stale counts of the provider that ended
     * are not raised.
     */
    const reread = () => {
      stale = undefined;
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      invalidateModel(client, modelId);
      if (!ended) {
        bump(EVERYTHING_READ.kinds);
      }
    };
    /**
     * The end of the provider, as its model's editing closes: no timer is left behind, and what
     * waits to be read again is marked stale at once, so that the model's reads, which stay in the
     * cache, are read when the model opens again; nothing new is read now, and a read of it under
     * way is cancelled, so that the mark stays. A reader outside a component, as the model tree of
     * its folders, reads once more after that cancel (`readQuery`), so such a read may go on after
     * the end; an edit answered late starts it again (`markStale`). A provider that begins again, as
     * Strict Mode remounts it, takes up what waits.
     */
    const end = () => {
      ended = true;
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      flush('close');
    };
    const begin = () => {
      ended = false;
      tryFlush();
    };
    /**
     * Hands a step over to the stack once its turn comes. Until then it is an edit under way too, so
     * that a control shows the value that waits, and not the stored one (#305).
     */
    const queue = <T,>(come: Promise<void>, start: () => Promise<T>): Promise<T> => {
      queued += 1;
      return come
        .then(() => {
          queued -= 1;
          return start();
        })
        .finally(rest);
    };
    /** Drops the edits of a group that wait in the stack, for its owner to count (`takeDropped`). */
    const dropWaiting = (group: string) => {
      const count = stack.drop(group);
      if (count > 0) {
        dropped.current.set(group, (dropped.current.get(group) ?? 0) + count);
      }
    };
    /** The Undos and Redos, as the open views follow them (#566). */
    const steps = new HistorySteps(dropWaiting);
    /** An Undo or a Redo is asked for: every open view follows it. */
    const askStep = () => {
      const asked = steps.asked();
      stepped = true;
      return asked;
    };
    // The versions of this client's own edits, so that an edit in a row with another one of the
    // same object, before the panel has read it again, does not meet its own change.
    const own = new OwnVersions(nextEventSequence);
    /** Follows the reads: one without an answer leaves the own edits unseen, and a later one ends that. */
    const followReads = () =>
      client.getQueryCache().subscribe((event) => {
        const queryKey = event.query.queryKey as readonly unknown[];
        if (event.type !== 'updated' || queryKey[0] !== 'models' || queryKey[1] !== modelId) {
          return;
        }
        if (event.action.type === 'error' && isUnanswered(event.query.state)) {
          own.unanswered();
        } else if (event.action.type === 'success' || event.action.type === 'error') {
          notifyManager.schedule(() => {
            if (unread) {
              rest();
            }
          });
        }
      });
    const versionsRead: EditingActions['versionsRead'] = (viewId, versions, began) => {
      for (const [id, version] of Object.entries(versions)) {
        own.seen({ kind: id === viewId ? 'view' : 'component', id }, version, began);
      }
    };
    /**
     * Lets the reads go that only the view `owner` holds, until the answer is called: the view itself
     * shows none of them while its edit is under way (ADR-0008), and the others show them (#573).
     */
    const letReadsGo = (owner: object) => {
      letGo.add(owner);
      tryFlush();
      return () => {
        letGo.delete(owner);
      };
    };
    const life = {
      begin,
      end,
      ended: () => ended,
      asked,
      underWay,
      atRest,
      rest,
      queue,
      askStep,
      follow: (view: HistoryView) => steps.open(view),
      stepUnread: () => stepped,
      followReads,
      versionsRead,
      letReadsGo,
    };
    const hold = (owner?: object) => {
      const held = { owner };
      holds.add(held);
      return () => {
        if (holds.delete(held)) {
          lastEventAt = Date.now();
          tryFlush();
        }
      };
    };
    // The screens of a session go with it, and this provider with them. An edit that still waits for
    // its turn, or for a read of what it needs, comes here after that.
    const session = sessionNow();
    /** Keeps that an edit was refused as it is made on what shows from before an own edit. */
    const keepConflict = (sent: Operation, error: unknown) => {
      if (error instanceof AppApiError && error.status === 409 && own.isBehind(sent)) {
        ownConflicts.add(error);
      }
    };
    const execute: Executor<Operation, OperationResult> = async (operation, step, group, edit) => {
      if (sessionNow() !== session) {
        throw new DroppedEdit(step);
      }
      const sent = step === 'run' ? own.rebase(operation, bases.get(edit)?.value) : operation;
      // The children of the containers as the views show them may be others until they are read again:
      // after an edit that adds objects, and after every Undo and Redo, whatever it did (#585).
      const others = step !== 'run' || addsObjects(sent);
      const shownStep = step === 'run' ? undefined : steps.underWay();
      try {
        const result = await applyOperation(modelId, sent);
        const answeredAt = nextEventSequence();
        if (group !== undefined) {
          answered.current.set(group, answeredAt);
        }
        if (step === 'run') {
          own.record(sent, result.versions, shownEdits.of(edit)?.connections);
        } else {
          own.followStep(sent, result.versions, shownStep?.shown());
          shownStep?.end(result.changed ? 'stored' : 'unchanged', answeredAt);
        }
        if (result.changed) {
          if (others) {
            objects.changed();
          }
          takeLastChange(result.lastChange);
          markStale(readsChangedBy(sent), viewOfGroup(group), step);
        }
        return result;
      } catch (error: unknown) {
        if (step === 'run') {
          keepConflict(sent, error);
        }
        // The edits of the group that wait behind this one leave the queue now, before the next
        // one starts; the owner of the group hears how many (`takeDropped`).
        const answeredAt = nextEventSequence();
        if (group !== undefined) {
          answered.current.set(group, answeredAt);
          dropWaiting(group);
        }
        // So do the edits made on the scene that an Undo or a Redo was shown to leave (#566).
        shownStep?.end(outcomeOf(error), answeredAt, error);
        // A refused edit that says the model is not as read, or that the user may no longer
        // change it (ADR-0016), reads the model and its `access` again; so does an edit whose
        // outcome is not known, which may have been stored (`rereadsAfter`).
        unread ||= outcomeUnknown(error);
        if (step !== 'run' && outcomeUnknown(error)) {
          own.forgetNamed(sent);
        }
        if (others && outcomeUnknown(error)) {
          objects.changed();
        }
        if (rereadsAfter(error)) {
          reread();
        }
        throw error;
      }
    };
    // An undo or redo refused for a reason that passes stays in the history (#487).
    const stack = new CommandStack(execute, historyKeeps);
    // A dry run expects what the edit will expect at its turn: the versions after the own edits
    // before it, once they are answered. Refused, it reads again what the edit would (#455), and
    // its error is marked so that `report` shows the notice of a dry run (`failureText`).
    const check = async (operation: Operation) => {
      await stack.settled();
      const sent = own.rebase(operation);
      try {
        return await applyOperation(modelId, sent, { dryRun: true });
      } catch (error: unknown) {
        keepConflict(sent, error);
        if (rereadsAfter(error)) {
          reread();
        }
        if (typeof error === 'object' && error !== null) {
          checkFailures.add(error);
        }
        throw error;
      }
    };
    return { stack, hold, tryFlush, remote, reread, takeLastChange, life, check };
  });
  const state = useSyncExternalStore(stack.subscribe, stack.getState);
  // The reads after the edits start once the stack has nothing under way; after an edit that was
  // refused, the rest of the editing waits for none.
  useEffect(
    () =>
      stack.subscribe(() => {
        if (!stack.getState().busy) {
          tryFlush();
          life.rest();
        }
      }),
    [stack, tryFlush, life],
  );
  // The provider leaves no timer behind when it unmounts, and nothing that waits to be read (#415).
  useEffect(() => {
    life.begin();
    return life.end;
  }, [life]);
  useEffect(() => life.followReads(), [life]);

  /**
   * The last change whose consequences are read or asked for: the one of the model as read, or that of
   * a `hello` that had everything read again, so that the model's answer after it does not once more.
   */
  const known = useRef<ModelDetails['lastChange'] | null>(undefined);

  // The changes that other tabs make (ADR-0019), while the model is open.
  useEffect(
    () =>
      followModel(modelId, {
        hello: (data, again) => {
          // A last change other than the one read means that changes were missed: before the
          // stream opened, or while it was away. Without a read yet, the comparison waits for the
          // first read, which may have begun before a change that the stream no longer tells.
          const compare = (read: ModelDetails) => {
            if (!sameChange(read.lastChange, data.lastChange)) {
              objects.changed(); // it is not known which changes were missed
              remote(EVERYTHING_READ);
              known.current = data.lastChange;
            } else if (again) {
              remote(ACCESS_READ);
            }
          };
          const read = client.getQueryData<ModelDetails>(queryKeys.model(modelId));
          if (read !== undefined) {
            compare(read);
            return;
          }
          // The read under way, not a second one (a restarted read is waited for again); a failed
          // read shows itself on the workbench.
          readQuery(client, { ...modelQuery(modelId), staleTime: 'static' }).then(
            compare,
            () => undefined,
          );
        },
        change: (data) => {
          if (mayBringObjects(data.operations)) {
            objects.changed();
          }
          takeLastChange(data.lastChange);
          remote(readsChangedByTypes(data.operations));
        },
        access: () => {
          remote(ACCESS_READ);
        },
        deleted: () => {
          markDeleted(modelId);
          reread();
        },
        refused: () => {
          remote(ACCESS_READ);
        },
      }),
    [modelId, client, remote, reread, takeLastChange, objects],
  );

  // When a later read of the model is answered after a failure (#580), its last change is compared
  // with the one from before, as at the stream's `hello`: the stream was often away meanwhile, and a
  // `hello` after this answer finds the last change that it brought.
  const { data: lastChange, isRefetchError } = useQuery({
    ...modelQuery(modelId),
    select: (read) => read.lastChange ?? null,
  });
  useAnsweredAgain(isRefetchError, () => {
    if (!sameChange(known.current, lastChange)) {
      objects.changed(); // it is not known which changes were missed
      remote(EVERYTHING_READ);
    }
  });
  useEffect(() => {
    known.current = lastChange;
  }, [lastChange]);

  // After the end (#415), as an edit refused late, nobody sees a notice and none is set.
  const notify = useCallback(
    (text: string) => {
      if (life.ended()) {
        return;
      }
      // It may tell of an edit that never reached the stack, as one of a reader, or one whose dry run
      // failed: the control that made it shows the stored value again (#305).
      life.rest();
      serial.current += 1;
      const id = serial.current;
      setNotices((current) => [...current, { id, text }].slice(-MAX_NOTICES));
    },
    [life],
  );
  const dismiss = useCallback((id: number) => {
    setNotices((current) => current.filter((notice) => notice.id !== id));
  }, []);

  /** The questions out of sight, by the order of their view. */
  const unseen = useRef(new Map<object, UnseenQuestion>());
  const [questions, setQuestions] = useState<readonly UnseenQuestion[]>([]);
  const asksUnseen = useCallback(
    (owner: object, question: UnseenQuestion) => {
      const holdReads = life.letReadsGo(owner);
      unseen.current.set(owner, question);
      setQuestions([...unseen.current.values()]);
      return () => {
        holdReads();
        unseen.current.delete(owner);
        setQuestions([...unseen.current.values()]);
      };
    },
    [life],
  );

  /** What waits in the views before it reaches the stack (`queueBehind`). */
  const waits = useRef(new Set<{ readonly owner: object; readonly take: () => Turn }>());
  const queueBehind = useCallback((owner: object, take: () => Turn) => {
    const wait = { owner, take };
    waits.current.add(wait);
    return () => {
      waits.current.delete(wait);
    };
  }, []);
  /**
   * The views in which something waits. One turn in each of them is enough, however much waits there: a
   * second would wait for the end of the first, which comes only after both.
   */
  const waitsNow = useCallback(
    (): ViewOrders => new Map([...waits.current].map(({ owner, take }) => [owner, take])),
    [],
  );
  const turnBehind = useCallback(() => turnIn(waitsNow()), [waitsNow]);
  /** What was asked for, for the turn of an Undo or a Redo. */
  const [askedOrder] = useState(() => new AskedOrder());
  const askedIn = useCallback(
    (owner: object, take: () => Turn) => askedOrder.edit(new Map([[owner, take]])),
    [askedOrder],
  );
  const stepWaitsForAnswer = useCallback(() => {
    const orders = askedOrder.stepsWaitIn();
    return [...unseen.current].find(([owner]) => orders.has(owner))?.[1];
  }, [askedOrder]);
  /** Hands a step over to the stack: at once, or in its turn in these orders of views. */
  const inTurn = useCallback(
    <T,>(start: () => Promise<T>, behind: ViewOrders): Promise<T> => {
      const turn = turnIn(behind);
      return turn === undefined
        ? start()
        : life.queue(turn.come, () => {
            try {
              return start();
            } finally {
              turn.end();
            }
          });
    },
    [life],
  );

  /** The access as it is now: a field that goes makes its edit by a render from before. */
  const mayEdit = useRef(canEdit);
  mayEdit.current = canEdit;
  const going = useRef(false);
  const leaving = useCallback((apply: () => void) => {
    going.current = true;
    try {
      apply();
    } finally {
      going.current = false;
    }
  }, []);
  const fieldGoes = useCallback(() => going.current, []);
  /** The value that the edits being made now are built on, if their control tells it. */
  const base = useRef<{ readonly value: unknown } | undefined>(undefined);
  const builtOn = useCallback((value: unknown, apply: () => void) => {
    const before = base.current;
    base.current = { value };
    try {
      apply();
    } finally {
      base.current = before;
    }
  }, []);
  const asNow = useCallback(() => {
    const goes = going.current;
    const on = base.current;
    return (apply: () => void) => {
      const made = () => {
        if (on === undefined) {
          apply();
        } else {
          builtOn(on.value, apply);
        }
      };
      if (goes) {
        leaving(made);
      } else {
        made();
      }
    };
  }, [leaving, builtOn]);
  const run = useCallback(
    async (
      label: string,
      operation: Operation,
      hooks?: CommandHooks<OperationResult>,
      refused?: (error: unknown) => boolean,
      group?: string,
      shown?: ShownEdit,
      asked?: AskedEdit,
    ) => {
      const goes = fieldGoes();
      if (!(goes ? mayEdit.current : canEdit)) {
        notify(translate.current('workbench.readOnly'));
        return undefined;
      }
      // It waits in every view where something waits, wherever the last edit was made: else, of two
      // formats of one object with an edit of another view between them, the older would be stored last.
      const behind: ViewOrders = group === undefined ? waitsNow() : new Map();
      const edit = asked ?? askedOrder.edit(behind);
      if (base.current !== undefined) {
        bases.set(edit, base.current);
      }
      if (shown !== undefined) {
        shownEdits.keep(edit, shown);
      }
      try {
        // The view that made it counts its new objects itself, but not once it is closed and opened
        // again (#506).
        const start = () => {
          edit.waitsNoMore();
          const made = stack.run(label, operation, hooks, group, edit);
          return addsObjects(operation) ? objects.during(made) : made;
        };
        return await inTurn(start, behind);
      } catch (error: unknown) {
        // Of several objects, the others did not get the edit either, which the message then says.
        const objectGone = goes && operation.type !== 'compound' && isMissing(error);
        if (refused?.(error) !== true && !objectGone) {
          notify(failureText(label, error, translate.current));
        }
        return undefined;
      }
    },
    [stack, notify, canEdit, fieldGoes, inTurn, waitsNow, askedOrder, objects, shownEdits, bases],
  );
  const step = useCallback(
    async (which: 'undo' | 'redo') => {
      /** The step as the views follow it, of the edit that it applies to. */
      const stepOf = ({ edit, reverse }: HistoryEntry<Operation>): HistoryStep => ({
        step: which,
        edit,
        sends: reverse,
        change: shownEdits.of(edit)?.change,
        keep: (change) => {
          shownEdits.keep(edit, { ...shownEdits.of(edit), change });
        },
      });
      // The views first: moves by the keys that they report now are an edit asked for before it.
      const onViews = life.askStep();
      const waitsIn = askedOrder.step(which, (step) => stack.next(step)?.edit);
      try {
        const start = (): Promise<OperationResult | undefined> => {
          // Asked again each time that a turn of it has come.
          const behind = waitsIn();
          if (behind.size > 0) {
            return inTurn(start, behind);
          }
          const next = stack.next(which);
          onViews.expect(next === undefined ? undefined : stepOf(next));
          const turn = (entry: HistoryEntry<Operation>) => onViews.begin(stepOf(entry));
          return which === 'undo' ? stack.undo(turn) : stack.redo(turn);
        };
        await objects.during(start());
      } catch (error: unknown) {
        notify(failureText('', error, translate.current));
      } finally {
        // Nothing was sent for it: there was nothing to undo or redo.
        onViews.end('dropped');
      }
    },
    [stack, life, notify, inTurn, askedOrder, objects, shownEdits],
  );
  const report = useCallback(
    (label: string, error: unknown) => {
      const origin = originOfReported(error);
      if (origin === 'before' && rereadsBefore(error)) {
        reread();
      }
      notify(failureText(label, error, translate.current, origin));
    },
    [notify, reread],
  );
  const childrenMayDiffer = useCallback(
    (began: number | undefined) => objects.changedSince(began),
    [objects],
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
  const current = useCallback(() => stack.getState(), [stack]);

  const actions = useMemo<EditingActions>(
    () => ({
      current,
      asked: life.asked,
      underWay: life.underWay,
      atRest: life.atRest,
      run,
      leaving,
      fieldGoes,
      builtOn,
      asNow,
      dryRun: check,
      takeDropped,
      lastAnswerAt,
      undo,
      redo,
      queueBehind,
      askedIn,
      turnBehind,
      asksUnseen,
      stepWaitsForAnswer,
      childrenMayDiffer,
      followHistory: life.follow,
      stepUnread: life.stepUnread,
      versionsRead: life.versionsRead,
      settled,
      hold,
      notice: notify,
      dismiss,
      report,
    }),
    [
      current,
      life,
      run,
      leaving,
      fieldGoes,
      builtOn,
      asNow,
      check,
      takeDropped,
      lastAnswerAt,
      undo,
      redo,
      queueBehind,
      askedIn,
      turnBehind,
      asksUnseen,
      stepWaitsForAnswer,
      childrenMayDiffer,
      settled,
      hold,
      notify,
      dismiss,
      report,
    ],
  );
  const status = useMemo<EditingStatus>(
    () => ({ state, notices, questions }),
    [state, notices, questions],
  );
  const history = useMemo<HistoryLabels>(
    () => ({ undo: state.undo, redo: state.redo }),
    [state.undo, state.redo],
  );
  const reads = useMemo<EditingRevision>(
    () => ({ revision, stale: staleCounts }),
    [revision, staleCounts],
  );
  return (
    <EditingModelContext.Provider value={modelId}>
      <ActionsContext.Provider value={actions}>
        <RevisionContext.Provider value={reads}>
          <RestContext.Provider value={rested}>
            <HistoryContext.Provider value={history}>
              <StatusContext.Provider value={status}>{children}</StatusContext.Provider>
            </HistoryContext.Provider>
          </RestContext.Provider>
        </RevisionContext.Provider>
      </ActionsContext.Provider>
    </EditingModelContext.Provider>
  );
}

/**
 * The editing of a model, unless a provider above holds the editing of that model already, as the
 * open model does for both shells, so that a switch between them keeps the command stack and the
 * event stream (ADR-0020). A test of a panel, without the open model, gets its own.
 */
export function EditingFor({
  modelId,
  canEdit,
  children,
}: {
  modelId: string;
  canEdit: boolean;
  children: ReactNode;
}) {
  const outer = useContext(EditingModelContext);
  return outer === modelId ? (
    children
  ) : (
    <EditingProvider key={modelId} modelId={modelId} canEdit={canEdit}>
      {children}
    </EditingProvider>
  );
}

/** A part of the editing of the open model, which a provider above must hold. */
function part<T>(value: T | undefined, hook: string): T {
  if (value === undefined) {
    throw new Error(`${hook} is used outside the editing of a model`);
  }
  return value;
}

/** The functions of the editing, which never render what uses them. */
export function useEditingActions(): EditingActions {
  return part(useContext(ActionsContext), 'useEditingActions');
}

/** The revision and the stale reads, which change with the reads after the edits. */
export function useEditingRevision(): EditingRevision {
  return part(useContext(RevisionContext), 'useEditingRevision');
}

/**
 * How many times the editing came to rest: nothing is under way in the command stack, and the reads
 * after the edits that were made are in; also when an edit was not made, for whatever reason, and
 * again when the reads that its refusal set off are in. A control that shows what was chosen before
 * the read that brings it follows it, and shows the stored value then (`model/appliedValue.ts`,
 * #305). It is a part of its own, since it changes after every edit: what follows the revision or
 * the stale reads does not render for it.
 */
export function useEditingRest(): number {
  return part(useContext(RestContext), 'useEditingRest');
}

/** The labels of Undo and Redo, which change with the history and not with the busy flag. */
export function useHistoryLabels(): HistoryLabels {
  return part(useContext(HistoryContext), 'useHistoryLabels');
}

/** The stack's state, with its busy flag, the notices, and the questions out of sight. */
export function useEditingStatus(): EditingStatus {
  return part(useContext(StatusContext), 'useEditingStatus');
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
export function useUndoKeys(editing: Pick<EditingActions, 'undo' | 'redo'>): void {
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
