// The editing of the open model: its command stack (`@webarchi/editing`) over the operations route,
// what the panels read again after an edit, and the messages of refused edits. Every panel edits
// through `run`, so that Undo and Redo of the workbench apply to every edit of the model, as
// Archi's one command stack per model does for its tree, properties, and views. The history lives
// while the workbench of the model is open in the browser tab.
//
// After an edit, only what it can have changed is read again (`readsChangedBy`), and only once the
// edits handed over are done: when the stack has nothing under way, no gesture or preparation of
// a view holds the reads (`hold`), and, for a read that only confirms what a gesture put on the
// screen, a quiet moment has passed (performance plan, phase C, decision 2). A gesture reads what it
// goes by itself, in its turn (`relationshipsStored`). A refusal that asks for a re-read, and an edit
// whose outcome is not known, read everything at once, as before.
//
// Another tab's change comes through the model's event stream (ADR-0019) and is read the same way:
// what its operations can have changed is marked stale and read once the user's own edits and
// gestures leave the reads free, so that an edit under way keeps its place on the screen. What the stream
// missed is found by the last change that is known (`knownChange.ts`), and has everything read again.
//
// So is an edit that is answered once its workbench is closed: when the model is open again by then, the
// editing that has it open now reads what the edit changed (`openEditing.ts`, #423).
//
// Every edit, Undo, and Redo has its place in the one line of the command stack from when the user asks for
// it (#567, ADR-0014), as in Archi's, and what comes after it waits: one that is known at once is handed
// over then (`run`), and a gesture that reads or asks first takes its place with `ask`. Only a view that asks
// a question out of sight steps aside, with its edits from that one on (`asksUnseen`). One that reads the
// versions that it expects, such as a replace, is handed over at once too, and reads in its turn.
//
// The open views show what an Undo or a Redo leaves at once (`historySteps.ts`, #566): what the view of
// an edit showed of it is kept with the edit (`ShownEdits`), and the versions of what the views show are
// followed, as those of an edit are, until a read shows that an object has an earlier one again
// (`versionsRead`).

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
  changesOneOf,
  CommandStack,
  connectionsChangedBy,
  DroppedEdit,
  EVERYTHING_READ,
  historyKeeps,
  HistoryStepFailed,
  EditsMade,
  expectations,
  mayBringObjects,
  OwnVersions,
  outcomeOf,
  READ_KINDS,
  readsChangedBy,
  readsChangedByTypes,
  relationshipsChangedBy,
  ViewReads,
  type AskedFor,
  type ChangedRelationships,
  type EditInTurn,
  type EditKey,
  type Executor,
  type Expectation,
  type HistoryEntry,
  type Place,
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

import { followModel, streamOf } from '../api/modelEvents.ts';
import {
  inTime,
  modelQuery,
  newImageVersion,
  nextEventSequence,
  queryKeys,
  readAgain,
  readKindOf,
  readsEnded,
  startAgain,
  viewOfKey,
} from '../api/queries.ts';
import { markDeleted } from '../model/lostAccess.ts';
import { sinceNow, type WentOn } from '../model/wentOn.ts';
import { editAskedIn, editMayBeLost, sessionNow } from '../session/session.ts';
import { AddedObjects } from './addedObjects.ts';
import { useDroppedTyping, type Typing } from './droppedTyping.ts';
import {
  HistorySteps,
  ShownEdits,
  type HistoryStep,
  type HistoryView,
  type ShownEdit,
  type StepOnView,
} from './historySteps.ts';
import { knownChangeOf } from './knownChange.ts';
import { ModelEdits } from './modelEdits.ts';
import { lastEditsOf, opensModel, openEditing } from './openEditing.ts';
import { applyOperation, OperationFailure } from './operations.ts';
import { OwnTexts } from './ownTexts.ts';
import { staleTogether, staleViews, type Stale } from './staleReads.ts';

/** A message about an edit that was not made. */
export interface Notice {
  readonly id: number;
  readonly text: string;
  /** What it tells as dropped from the open model (`editing/droppedTyping.ts`). */
  readonly dropped: readonly Typing[];
}

/**
 * A question of a view that waits for the user's answer while the view is out of sight, behind another
 * tab (#573): the later edits of the view wait for it, so the shell says so for as long as that is so.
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

/** The concepts whose relationships a gesture goes by, as `changesOneOf` takes them (#609). */
export type GoesBy = readonly [conceptIds: readonly string[], others?: readonly string[]];

/** What is known of an edit when it is asked for. */
export interface AskedAs {
  readonly operation?: Operation | undefined;
  /** The relationships that it can change, while its operation is not known: any without this (#609). */
  readonly changed?: ChangedRelationships | undefined;
  /** It adds objects. */
  readonly adds?: boolean;
  /**
   * A view that opens waits for it once it is handed over, and not before: so for one that adds objects
   * (#587), and for an image, whose upload may take long and which no gesture in a view is built on (#567).
   */
  readonly opensBefore?: boolean;
}

/** An edit in its place in the line, until it is handed over (`run`) or gives that up (`end`). */
export interface AskedEdit extends Place {
  /** `run` tells it so as the edit is handed over, as this operation if it is known, and once it is over. */
  readonly handedOver: (operation: Operation | undefined) => void;
  readonly answered: () => void;
}

/**
 * What the screen does after an edit is undone, or made again by a Redo: `wentOn` tells whether the user
 * went on since they asked for that Redo (`model/wentOn.ts`).
 */
export interface EditHooks {
  readonly undone?: () => void;
  readonly redone?: (wentOn: WentOn) => void;
}

/** The functions of the editing, which stay the same while the model is open. */
export interface EditingActions {
  /**
   * The stack's state now, for what reads it when it is used rather than when it renders, such as a
   * menu as it opens.
   */
  readonly current: () => StackState;
  /** How many edits, undos, and redos were asked for so far, whatever became of them. */
  readonly asked: () => number;
  /** Whether one of them is under way now, or was handed over and waits. */
  readonly underWay: () => boolean;
  /** Whether the editing is at rest now (`useEditingRest`), so that what is read is what is stored. */
  readonly atRest: () => boolean;
  /**
   * Applies an edit under its label (Archi's command label) and keeps it for Undo. A refused edit
   * shows its reason as a notice and resolves to nothing. An edit of a part of a value that is stored as
   * a whole, or one that reads first, is made when its turn comes (`EditInTurn`, #570, #567), within the
   * time limit of a read (`inTime`); one that is not made shows as `report` shows it.
   */
  readonly run: (
    label: string,
    operation: Operation | EditInTurn,
    hooks?: EditHooks,
    /** Handles a refusal, or the failure of one that is not made; when it answers true, no notice shows. */
    refused?: (error: unknown, sent: boolean) => boolean,
    /** What the edit belongs to, such as the view it was made in, for `drop` and `asksUnseen`. */
    group?: string,
    /** What the view that made the edit shows of it at once. */
    shown?: ShownEdit,
    /** Its place, when it was asked for before (`ask`); without it, it is asked for now. */
    asked?: AskedEdit,
  ) => Promise<OperationResult | undefined>;
  /**
   * Calls `apply`, in which a field that goes, or that was left while its panel could not be read
   * again, applies what it held, `typing` (`model/leaving.ts`, #571, #596). When the user may only
   * read by now, or the app-api finds that the object is gone, the notice is that of a text that is
   * dropped, and not of a refused edit: the user entered nothing.
   */
  readonly leaving: (apply: () => void, typing: Typing) => void;
  /** What the field held that goes, when the edit being made now is that of one (`leaving`). */
  readonly fieldGoes: () => Typing | undefined;
  /** Tells of what was typed in a field that went without an edit (`editing/droppedTyping.ts`). */
  readonly dropTyping: (typing: Typing) => void;
  /**
   * Tells that what the user asked for or entered here is not stored, or may not be, when no screen of the
   * model can: the sign-in screen says so once the user signs out or the session ended (`editMayBeLost`).
   */
  readonly mayBeLost: () => void;
  /** Whether the user may edit the model now, and not only as the last render found. */
  readonly mayEdit: () => boolean;
  /** The texts that the own edits give and that what is read may not show yet. */
  readonly ownTexts: Pick<OwnTexts, 'of' | 'stored' | 'mayHaveGiven'>;
  /**
   * Checks an edit with the app-api's dry run before it runs, as a question that asks first needs
   * (the views that a reconnect changes, what a delete takes along): once the edits before it are
   * done (`settled`), it sends the operation moved on over this client's own edits as `run` moves the
   * edit on at its turn (ADR-0014), so that the dry run meets a conflict only where the edit would
   * (#449). It changes nothing, keeps nothing for Undo, and rejects with the app-api's error;
   * refused, it reads the model again as a refused edit does, and `report` shows it with the notice
   * of a dry run, which says that nothing was done (#455). That of an edit that has its place already
   * (`asked`) waits for what is before that, and has a time limit once it is sent, as other edits wait
   * behind it (#574): that of a read, or `limitMs`.
   */
  readonly dryRun: (
    operation: Operation,
    asked?: Place,
    limitMs?: number,
  ) => Promise<OperationResult>;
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
  /** The reads of a view that opens, against its own edits and every Undo and Redo of the model (ADR-0008). */
  readonly viewReads: () => ViewReads;
  /** The edits of the model that a view that opens waits for, wherever they are made (#587, #599). */
  readonly modelEdits: ModelEdits;
  /**
   * Undoes the edit asked for last that is not undone yet, once what was asked for before it is done. It is
   * bound to that edit from now on: it does nothing when that is not made after all, changes nothing, or
   * loses its answer (#567). `redo` redoes the last undone edit in the same way.
   */
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
  /**
   * An edit of `group` is asked for that reads or asks before it is known: it has its place among all that is
   * asked for from now on. Whoever takes a place ends it, whatever comes of the edit.
   */
  readonly ask: (group: string | undefined, as?: AskedAs) => AskedEdit;
  /** Whether an Undo or a Redo waits until the edits before it are handed over (`CommandStack.stepWaits`). */
  readonly stepWaits: () => boolean;
  /**
   * Tells that edits of the view of `group` (`asks`) ask a question that the user does not see (#573); the
   * answer ends that, once. Until then the first of them and the later edits of the view step aside
   * (`CommandStack.aside`), so that nothing else waits for them, and the view's preparations hold no reads,
   * so that what the user does elsewhere shows.
   */
  readonly asksUnseen: (
    group: string,
    question: UnseenQuestion,
    asks: readonly EditKey[],
  ) => () => void;
  /**
   * Whether the children of a container may be others than those of a view as read by a read that began
   * at `began`, in the order of events that the reads of views share: since an Undo or a Redo, from when
   * it is asked for, whatever it does (#585), an edit that adds objects, or another tab's change that
   * brings an object into a container (#506). An edit that adds objects and that still reads counts too:
   * a view that is opened again does not show what was pasted in it before (#567). For an edit that has its
   * place (`asked`), only what is before that counts, and what stepped aside counts for nobody. The view
   * itself counts the new objects of its own edits from when they are asked for (#476), and shows its own
   * nestings at once. The connections of a nesting and of a drop from the model tree go by this too (#603).
   */
  readonly childrenMayDiffer: (began: number | undefined, asked?: Place) => boolean;
  /**
   * Waits for the edits before that of a gesture that can change a relationship that it goes by (#609), or
   * without its place for those that `settled` waits for, and for no Undo or Redo, as what that
   * changes is known only in its turn (`afterSteps` of `views/viewEdits.ts`). It answers whether an edit
   * changed one that is not read again yet: the reads after the edits may be held, and a gesture that cannot
   * wait for those reads what it goes by anew itself.
   */
  readonly relationshipsStored: (asked: Place | undefined, ...by: GoesBy) => Promise<boolean>;
  /**
   * A view is open, and follows every Undo and Redo asked for from now on, to show at once what it
   * leaves (#566), and those that have not ended; the answer ends that.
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
   * Waits until the edits handed over so far are done, for what has no place: those before the first one that
   * is not, and none of those that wait behind that one (`CommandStack.settled`). One that reads in its turn
   * (`EditInTurn`) is handed over.
   */
  readonly settled: () => Promise<void>;
  /** Waits until all that was asked for so far is done, as the snapshot of a copy does. */
  readonly allSettled: () => Promise<void>;
  /**
   * Keeps the reads after the edits waiting while a gesture or the preparation of an edit is
   * under way in a view, so that they start when the user's hand is still (performance plan,
   * phase C); the answer releases the hold, once. That of the view of `group` holds nothing while the view
   * asks a question that the user does not see (`asksUnseen`), as the user's hand is elsewhere then.
   */
  readonly hold: (group?: string) => () => void;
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

/** The types of an operation's parts, as a model's event stream names them. */
const partTypes = (operation: Operation): readonly string[] =>
  operation.type === 'compound' ? operation.operations.map(({ type }) => type) : [operation.type];

/** A count of zero for every kind of read. */
const noStale = (): Record<ReadKind, number> =>
  Object.fromEntries(READ_KINDS.map((kind) => [kind, 0])) as Record<ReadKind, number>;

/**
 * A group for the edits made in a view from when it opens until it closes. One that is opened again has
 * another, so that a refusal of an edit from before drops none that was made in it (#599).
 */
export const viewGroup = (viewId: string): string =>
  `view:${viewId}#${String(nextEventSequence())}`;

/** The view an edit was made in, from its group (`viewGroup`), if any. */
const viewOfGroup = (group: string | undefined): string | undefined =>
  group?.startsWith('view:') === true
    ? group.slice('view:'.length).replace(/#\d+$/, '')
    : undefined;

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
export function isMissing(error: unknown): boolean {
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
 * The versions that a refused operation expected of objects that no longer have them: those of the
 * objects that the answer names, or all of them when it names none. Another refusal is about no version,
 * also a 409 such as `ObjectExists`.
 */
function conflictsOf(error: unknown, sent: Operation): readonly Omit<Expectation, 'type'>[] {
  if (!(error instanceof OperationFailure) || error.code !== 'ConflictingChange') {
    return [];
  }
  return error.conflicts.length > 0 ? error.conflicts : expectations(sent);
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

/** Why an edit was not made, in the words of the catalogue where they are known. */
function reasonOf(error: unknown, t: TFunction): string {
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

/** What an edit that comes to nothing in its turn answers, which the history does not keep. */
const NOTHING_DONE: OperationResult = {
  changed: false,
  dryRun: false,
  inverse: { type: 'compound', operations: [] },
  valid: true,
  versions: [],
  violations: [],
};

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
  /** What came into the containers of the open views, by whatever way, or left them (#506, #585). */
  const [objects] = useState(() => new AddedObjects(lastEditsOf(client, modelId)));
  /** The last change of which everything is read, or asked for (#586). */
  const [known] = useState(() => knownChangeOf(client, modelId));
  /**
   * The session of the user whose editing this is. The screens of a session go with it, and this provider with
   * them; an edit that still waits for its turn, or for a read of what it needs, goes on after that.
   */
  const [session] = useState(sessionNow);
  const [{ stack, hold, tryFlush, remote, reread, takeLastChange, life, check }] = useState(() => {
    /** The reads marked stale by the edits since the last flush. */
    let stale: Stale | undefined;
    /** The gestures and preparations that hold the reads, a preparation with its view. */
    const holds = new Set<{ readonly group: string | undefined }>();
    /** The groups of the views whose holds count for nothing, as they ask a question out of sight (#573). */
    const letGo = new Set<string | undefined>();
    const readsHeld = () => [...holds].some(({ group }) => !letGo.has(group));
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
     * as before the end (`reread`). When another provider has the model open by then, it does these
     * reads in place of this one, so that what holds reads of its own there hears of them (`atHand`, #423).
     */
    let ended = false;
    /** Ends that this one has the model open, for another one that ended (`openEditing.ts`). */
    let closes: (() => void) | undefined;
    /** How many times the model is being read again after edits, which `atRest` waits for. */
    let reading = 0;
    /** Whether an edit that was made, or whose outcome is not known, may not be read yet. */
    let unread = false;
    /** Whether an Undo or a Redo was asked for since the last rest (`stepUnread`). */
    let stepped = false;
    /** The texts that the own edits, the Undos, and the Redos give, and what was answered of them. */
    const ownTexts = new OwnTexts(modelId);
    /**
     * The editing is at rest (#305) unless an edit is under way or waits, or what the edits changed
     * is still to be read again.
     */
    const atRest = () => !stack.works() && stale === undefined && reading === 0;
    /**
     * Counts a rest, for which only an edit that may have been made waits for the reads: after a
     * refusal, what is stored is what was read before, until the reads that follow it tell more.
     */
    const rest = () => {
      unread &&= !atRest();
      stepped &&= !atRest();
      if (atRest()) {
        ownTexts.forget();
      }
      if (!ended && !stack.works() && !unread) {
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
    /** Once this one has ended, the editing that has the model open now, if any does (#423). */
    const atHand = () => (ended ? openEditing(client, modelId) : undefined);
    /**
     * Reads again what the edits changed; after the end too, but without the stale counts, which
     * nothing of the closed workbench follows: those of the provider that has the model open now rise,
     * if any does (`atHand`). At the end itself (`close`) it only marks it stale, after cancelling a
     * read of it under way, as that read is the closing workbench's.
     */
    const flush = (how: 'read' | 'close' = 'read') => {
      const pending = stale;
      if (pending === undefined) {
        return;
      }
      stale = undefined;
      const open = how === 'read' ? atHand() : undefined;
      if (open !== undefined) {
        open.changed(pending);
        return;
      }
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
     * Changes what was read of a query, if anything was, and starts a read of it under way again. One
     * whose later read failed stays failed, with its error, which `setQueryData` would take away: this is
     * no answer to that read (#596). But it tells that the app-api answers again, so the read is made
     * again at once (#607).
     */
    const putIn = <T,>(queryKey: readonly unknown[], change: (current: T) => T) => {
      const query = client.getQueryCache().find<T>({ queryKey });
      if (query?.state.data === undefined || query.state.error === null) {
        client.setQueryData<T>(queryKey, (current) =>
          current === undefined ? current : change(current),
        );
        restartUnderWay(queryKey);
      } else {
        query.setState({ data: change(query.state.data) });
        void readAgain(client, { queryKey, exact: true });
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
      putIn<ModelDetails>(queryKeys.model(modelId), (model) => ({ ...model, lastChange }));
      putIn<ModelList>(queryKeys.models, (models) => ({
        ...models,
        items: models.items.map((item) => (item.id === modelId ? { ...item, lastChange } : item)),
      }));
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
    const markStale = (sent: Operation, viewId: string | undefined, step: Step) => {
      const reads = readsChangedBy(sent);
      unread = true;
      stale = staleTogether(stale, {
        kinds: reads.kinds,
        ...staleViews(reads, viewId),
        confirmsOnly: step === 'run' && reads.confirmsGesture,
        relationships: relationshipsChangedBy(sent).length > 0,
      });
      lastEventAt = Date.now();
      if (ended) {
        invalidateReads(client, modelId, stale, 'mark');
        void stack.settled().then(tryFlush);
      }
    };
    /**
     * A change that is no edit of this provider: its reads are marked stale as an edit's, and read once the
     * user's own edits and gestures leave the reads free, without a quiet moment.
     */
    const elsewhere = (changed: Omit<Stale, 'confirmsOnly'>) => {
      stale = staleTogether(stale, { ...changed, confirmsOnly: false });
      lastEventAt = Date.now();
      tryFlush();
    };
    /** Another tab's change (ADR-0019), which may have been made in any view. */
    const remote = (reads: ReadsChanged) => {
      elsewhere({ kinds: reads.kinds, ...staleViews(reads) });
    };
    /**
     * Everything at once: after a refusal that found the model changed, or an outcome not known.
     * So also after the end, as before it: what shows the model now (a workbench opened again, the
     * library's list) reads it at once, and a read of it under way, also one made outside a
     * component as a folder that the model tree of a workbench opened again reads, is started
     * again (`readAgain`). What the closed workbench's components showed was cancelled as they left;
     * a folder that its model tree was reading may still be read (`readQuery`), and starts again with
     * them. What nobody shows or reads is only marked, and the stale counts of the provider that ended
     * are not raised, but those of the one that has the model open now (`atHand`).
     */
    const reread = () => {
      stale = undefined;
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      const open = atHand();
      if (open !== undefined) {
        open.reread();
        return;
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
      closes?.();
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      flush('close');
    };
    const begin = () => {
      ended = false;
      closes = opensModel(client, modelId, { changed: elsewhere, reread });
      tryFlush();
    };
    /** Drops the edits of a group that wait in the stack, for its owner to count (`takeDropped`). */
    const dropWaiting = (group: string) => {
      const count = stack.drop(group);
      if (count > 0) {
        dropped.current.set(group, (dropped.current.get(group) ?? 0) + count);
      }
    };
    /** The Undos and Redos handed over, for the reads of every open view. */
    const stepsMade = new EditsMade(nextEventSequence);
    const viewReads = () => new ViewReads(nextEventSequence, stepsMade);
    const modelEdits = new ModelEdits(() => editAskedIn(session), lastEditsOf(client, modelId));
    /** The Undos and Redos, as the open views follow them (#566). */
    const steps = new HistorySteps(dropWaiting, stepsMade);
    /** An Undo or a Redo of what `entry` tells has its place in the line, until the answer is called. */
    const stepPlaced = (step: StepOnView, entry: HistoryEntry<Operation> | undefined) => {
      stepped = true;
      if (entry !== undefined) {
        ownTexts.placed(step, entry.reverse, entry.edit);
      }
      objects.placed(step, true);
      return () => {
        objects.left(step);
        ownTexts.notMade(step);
      };
    };
    // The versions of this client's own edits, so that an edit in a row with another one of the
    // same object, before the panel has read it again, does not meet its own change.
    const own = new OwnVersions(nextEventSequence);
    const versionsRead: EditingActions['versionsRead'] = (viewId, versions, began) => {
      for (const [id, version] of Object.entries(versions)) {
        own.seen({ kind: id === viewId ? 'view' : 'component', id }, version, began);
      }
    };
    /** The relationships that each edit can change (#609). */
    const changes = new WeakMap<EditKey, ChangedRelationships>();
    const relationshipsStored = async (asked: Place | undefined, ...by: GoesBy) => {
      const changing = ({ step, edit }: AskedFor) =>
        step === 'run' && changesOneOf((edit && changes.get(edit)) ?? 'any', ...by);
      await (asked === undefined ? stack.settled(changing) : asked.before(changing));
      return stale?.relationships === true;
    };
    /**
     * Lets what waits go on without a view, until the answer is called: the edits of the others (#567), the
     * views that open, and the reads that only the view holds. The view itself shows none of these while its
     * edit is under way (ADR-0008), and the others show them (#573).
     */
    const letGoOf = (group: string, asks: readonly EditKey[]) => {
      letGo.add(group);
      const back = stack.aside(group, asks);
      tryFlush();
      modelEdits.look();
      rest();
      return () => {
        letGo.delete(group);
        back();
      };
    };
    const life = {
      begin,
      end,
      ended: () => ended,
      atRest,
      rest,
      askStep: () => steps.asked(),
      stepPlaced,
      ownTexts,
      viewReads,
      modelEdits,
      follow: (view: HistoryView) => steps.open(view),
      stepUnread: () => stepped,
      versionsRead,
      letGoOf,
      changes,
      relationshipsStored,
    };
    const hold = (group?: string) => {
      const held = { group };
      holds.add(held);
      return () => {
        if (holds.delete(held)) {
          lastEventAt = Date.now();
          tryFlush();
        }
      };
    };
    /**
     * Whether the children of the containers as the views show them may be others until they are read again:
     * after an edit that adds objects, and after every Undo and Redo, whatever it did (#585). After the end
     * they show nothing of the edit at once, so it counts as another tab's does (`mayBringObjects`), and so
     * do the connections that it moved (#423).
     */
    const changesChildren = (sent: Operation, step: Step) =>
      step !== 'run' ||
      (ended
        ? mayBringObjects(partTypes(sent)) || connectionsChangedBy(sent).length > 0
        : addsObjects(sent));
    const execute: Executor<Operation, OperationResult, Operation | EditInTurn> = async (
      operation,
      step,
      group,
      edit,
    ) => {
      if (sessionNow() !== session) {
        throw new DroppedEdit(step);
      }
      const sent =
        typeof operation === 'function'
          ? await operation(own.left, (each) => own.rebase(each))
          : step === 'run'
            ? own.rebase(operation)
            : operation;
      if (sent === undefined) {
        return NOTHING_DONE;
      }
      // The session may have ended while it read.
      if (sessionNow() !== session) {
        throw new DroppedEdit(step);
      }
      const shownStep = step === 'run' ? undefined : steps.underWay();
      /** What gives the texts of the operation: a step gives others than its edit did. */
      const gives = shownStep ?? edit;
      ownTexts.sent(gives, sent);
      /** The stream that the request names. */
      const stream = streamOf(modelId);
      try {
        const result = await applyOperation(modelId, sent);
        const answeredAt = nextEventSequence();
        modelEdits.answered(answeredAt);
        ownTexts.made(gives, answeredAt);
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
          if (changesChildren(sent, step)) {
            objects.changed();
          }
          takeLastChange(result.lastChange);
          known.own(result.lastChange, stream);
          markStale(sent, viewOfGroup(group), step);
        }
        return result;
      } catch (error: unknown) {
        // The edits of the group that wait behind this one leave the queue now, before the next
        // one starts; the owner of the group hears how many (`takeDropped`).
        const answeredAt = nextEventSequence();
        modelEdits.answered(answeredAt);
        // One whose outcome is not known may have been stored, as the reads take it (`HistorySteps`).
        if (outcomeUnknown(error)) {
          ownTexts.lost(answeredAt);
          if (step !== 'run') {
            ownTexts.made(gives, answeredAt);
          }
        }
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
        own.forget(
          step !== 'run' && outcomeUnknown(error) ? expectations(sent) : conflictsOf(error, sent),
        );
        if (outcomeUnknown(error) && changesChildren(sent, step)) {
          objects.changed();
        }
        if (rereadsAfter(error)) {
          reread();
        }
        throw error;
      }
    };
    // An undo or redo refused for a reason that passes stays in the history (#487).
    const stack = new CommandStack<Operation, OperationResult, Operation | EditInTurn>(
      execute,
      historyKeeps,
    );
    // A dry run expects what the edit will expect at its turn: the versions after the own edits
    // before it, once they are answered. Refused, it reads again what the edit would (#455), and
    // its error is marked so that `report` shows the notice of a dry run (`failureText`).
    const check: EditingActions['dryRun'] = async (operation, asked, limitMs) => {
      await (asked?.before() ?? stack.settled());
      if (sessionNow() !== session) {
        throw new DroppedEdit('');
      }
      const sent = own.rebase(operation);
      try {
        return asked === undefined
          ? await applyOperation(modelId, sent, { dryRun: true })
          : await inTime(
              (signal) => applyOperation(modelId, sent, { dryRun: true, signal }),
              limitMs,
            );
      } catch (error: unknown) {
        own.forget(conflictsOf(error, sent));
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

  /** Someone else's changes may have been missed, and it is not known which. */
  const readMissed = useCallback(() => {
    objects.changed();
    remote(EVERYTHING_READ);
  }, [objects, remote]);

  // The changes that other tabs make (ADR-0019), while the model is open.
  useEffect(
    () =>
      followModel(modelId, {
        // Another last change than the one known: changes were missed as the stream was away or not open yet.
        hello: ({ lastChange }, again) => {
          if (known.opened(lastChange)) {
            readMissed();
          } else if (again) {
            remote(ACCESS_READ);
          }
        },
        change: (data) => {
          if (mayBringObjects(data.operations)) {
            objects.changed();
          }
          takeLastChange(data.lastChange);
          known.told(data.lastChange);
          remote(readsChangedByTypes(data.operations));
        },
        access: () => {
          known.accessTold();
          remote(ACCESS_READ);
        },
        deleted: () => {
          markDeleted(modelId);
          reread();
        },
        refused: () => {
          remote(ACCESS_READ);
        },
        // The first reads of a model that opens did not all hold the same change.
        read: (last, began) => {
          if (known.read(last, began)) {
            readMissed();
          }
        },
      }),
    [modelId, known, readMissed, remote, reread, takeLastChange, objects],
  );

  // The first answer about the model is compared as the `hello` is, which may come before it, and so is
  // the first after a read of it that failed: the stream is often away then too, for longer (#580). Any
  // other answer says nothing of what else changed, which the next `hello` finds. An own edit that puts its
  // last change beside the failure is no answer (#596).
  const {
    data: lastChange,
    isRefetchError,
    errorUpdateCount: failedReads,
  } = useQuery({
    ...modelQuery(modelId),
    select: (read) => read.lastChange ?? null,
  });
  /** How many reads of the model had failed before the answer compared last. */
  const compared = useRef<number>(undefined);
  useEffect(() => {
    if (!isRefetchError && lastChange !== undefined && compared.current !== failedReads) {
      compared.current = failedReads;
      if (known.answered(lastChange, failedReads)) {
        readMissed();
      }
    }
  }, [lastChange, isRefetchError, failedReads, known, readMissed]);

  /** The notices as they are now, also before they are drawn (`droppedTyping.ts`). */
  const showing = useRef<readonly Notice[]>([]);
  const show = useCallback((next: readonly Notice[]) => {
    showing.current = next;
    setNotices(next);
  }, []);
  // After the end (#415), as an edit refused late, nobody sees a notice and none is set.
  const notify = useCallback(
    (text: string, dropped: readonly Typing[] = []) => {
      if (life.ended()) {
        return;
      }
      // It may tell of an edit that never reached the stack, as one of a reader, or one whose dry run
      // failed: the control that made it shows the stored value again (#305).
      life.rest();
      serial.current += 1;
      const id = serial.current;
      show([...showing.current, { id, text, dropped }].slice(-MAX_NOTICES));
    },
    [life, show],
  );
  const dismiss = useCallback(
    (id: number) => {
      show(showing.current.filter((notice) => notice.id !== id));
    },
    [show],
  );
  const shownDropped = useCallback(() => showing.current.flatMap(({ dropped }) => dropped), []);
  const dropTyping = useDroppedTyping(modelId, notify, shownDropped);

  /** The questions out of sight, by the group of their view. */
  const unseen = useRef(new Map<string, UnseenQuestion>());
  const [questions, setQuestions] = useState<readonly UnseenQuestion[]>([]);
  const asksUnseen = useCallback(
    (group: string, question: UnseenQuestion, asks: readonly EditKey[]) => {
      const back = life.letGoOf(group, asks);
      unseen.current.set(group, question);
      setQuestions([...unseen.current.values()]);
      return () => {
        back();
        unseen.current.delete(group);
        setQuestions([...unseen.current.values()]);
      };
    },
    [life],
  );

  const mayBeLost = useCallback(() => {
    editMayBeLost(client, session);
  }, [client, session]);

  const ask = useCallback(
    (
      group?: string,
      { operation, changed = 'any', adds = false, opensBefore = adds }: AskedAs = {},
    ): AskedEdit => {
      const edit: EditKey = {};
      life.changes.set(edit, operation === undefined ? changed : relationshipsChangedBy(operation));
      let addsNow = adds;
      const place = stack.ask(edit, group, () => {
        life.ownTexts.placed(edit, operation);
        objects.placed(edit, addsNow);
        return () => {
          objects.left(edit);
          life.ownTexts.notMade(edit);
        };
      });
      let isHandedOver = false;
      const answered = life.modelEdits.began(
        () => !place.aside() && (isHandedOver || !opensBefore),
      );
      return {
        ...place,
        handedOver: (made) => {
          isHandedOver = true;
          if (made !== undefined) {
            life.changes.set(edit, relationshipsChangedBy(made));
            // Such as an import (#506), and a view's own for a drop after it, which connects to them (#603).
            addsNow = addsObjects(made);
            if (!place.aside()) {
              objects.placed(edit, addsNow);
            }
          }
        },
        answered,
        end: () => {
          if (!isHandedOver) {
            place.end();
            answered();
            mayBeLost();
          }
        },
      };
    },
    [stack, life, objects, mayBeLost],
  );

  /** The access as it is now: a field that goes makes its edit by a render from before. */
  const mayEdit = useRef(canEdit);
  mayEdit.current = canEdit;
  const going = useRef<Typing | undefined>(undefined);
  const leaving = useCallback((apply: () => void, typing: Typing) => {
    going.current = typing;
    try {
      apply();
    } finally {
      going.current = undefined;
    }
  }, []);
  const fieldGoes = useCallback(() => going.current, []);
  const mayEditNow = useCallback(() => mayEdit.current, []);
  /** Whether the user went on since they asked for the Undo or the Redo whose turn it is. */
  const wentOnSinceStep = useRef<WentOn>(() => false);
  const run = useCallback(
    async (
      label: string,
      operation: Operation | EditInTurn,
      hooks?: EditHooks,
      refused?: (error: unknown, sent: boolean) => boolean,
      group?: string,
      shown?: ShownEdit,
      asked?: AskedEdit,
    ) => {
      const goes = fieldGoes();
      if (goes !== undefined && !mayEdit.current) {
        asked?.end();
        dropTyping(goes);
        return undefined;
      }
      if (goes === undefined && !canEdit) {
        asked?.end();
        notify(translate.current('workbench.readOnly'));
        return undefined;
      }
      /** The operation, once it is made: none made in its turn adds objects or relationships. */
      let made = typeof operation === 'function' ? undefined : operation;
      const place = asked ?? ask(group, made === undefined ? { changed: [] } : { operation: made });
      const { edit } = place;
      place.handedOver(made);
      if (shown !== undefined) {
        shownEdits.keep(edit, shown);
      }
      /** Whether who asked for it handled its refusal, which it does in the turn of the edit. */
      const refusal = { handled: false };
      try {
        const inItsTurn: Operation | EditInTurn =
          typeof operation === 'function'
            ? async (...turn) => (made = await inTime(async () => operation(...turn)))
            : operation;
        return await stack.run(
          label,
          inItsTurn,
          { ...hooks, redone: () => hooks?.redone?.(wentOnSinceStep.current) },
          group,
          edit,
          (error) => {
            refusal.handled = refused?.(error, made !== undefined) === true;
          },
        );
      } catch (error: unknown) {
        mayBeLost();
        const origin = made === undefined ? originOfReported(error) : 'edit';
        if (origin === 'before' && rereadsBefore(error)) {
          reread();
        }
        if (refusal.handled) {
          return undefined;
        }
        // Of several objects, the others did not get the edit either, which the message then says.
        if (goes !== undefined && made?.type !== 'compound' && isMissing(error)) {
          dropTyping(goes);
        } else {
          notify(failureText(label, error, translate.current, origin));
        }
        return undefined;
      } finally {
        place.answered();
      }
    },
    [stack, ask, mayBeLost, reread, notify, dropTyping, canEdit, fieldGoes, shownEdits],
  );
  const step = useCallback(
    async (which: 'undo' | 'redo') => {
      /** The step as the views follow it, of the edit that it applies to. */
      const stepOf = ({ edit, reverse }: HistoryEntry<Operation>): HistoryStep => ({
        step: which,
        sends: reverse,
        change: shownEdits.of(edit)?.change,
        keep: (change) => {
          shownEdits.keep(edit, { ...shownEdits.of(edit), change });
        },
      });
      const wentOn = sinceNow();
      // The views first: moves by the keys that they report now are an edit asked for before it.
      const onViews = life.askStep();
      /** Whether all before it is handed over: until then no view that opens waits for it. */
      let isDue = false;
      const over = life.modelEdits.began(() => isDue);
      const applies = stack.next(which);
      try {
        const due = (entry: HistoryEntry<Operation> | undefined) => {
          isDue = true;
          onViews.expect(entry === undefined ? undefined : stepOf(entry));
        };
        const turn = (entry: HistoryEntry<Operation> | undefined) => {
          wentOnSinceStep.current = wentOn;
          onViews.begin(entry === undefined ? undefined : stepOf(entry));
        };
        await stack[which](turn, due, () => life.stepPlaced(onViews, applies));
      } catch (error: unknown) {
        mayBeLost();
        notify(failureText('', error, translate.current));
      } finally {
        // Nothing was sent for it: there was nothing to undo or redo.
        onViews.end('dropped');
        over();
      }
    },
    [stack, mayBeLost, life, notify, shownEdits],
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
    (began: number | undefined, asked?: Place) => objects.changedSince(began, asked?.edit),
    [objects],
  );
  const settled = useCallback(() => stack.settled(), [stack]);
  const allSettled = useCallback(() => stack.allSettled(), [stack]);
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
      asked: stack.asked,
      underWay: stack.works,
      atRest: life.atRest,
      run,
      leaving,
      fieldGoes,
      dropTyping,
      mayBeLost,
      mayEdit: mayEditNow,
      ownTexts: life.ownTexts,
      dryRun: check,
      takeDropped,
      lastAnswerAt,
      viewReads: life.viewReads,
      modelEdits: life.modelEdits,
      undo,
      redo,
      ask,
      stepWaits: stack.stepWaits,
      asksUnseen,
      childrenMayDiffer,
      relationshipsStored: life.relationshipsStored,
      followHistory: life.follow,
      stepUnread: life.stepUnread,
      versionsRead: life.versionsRead,
      settled,
      allSettled,
      hold,
      notice: notify,
      dismiss,
      report,
    }),
    [
      stack,
      current,
      life,
      run,
      leaving,
      fieldGoes,
      dropTyping,
      mayBeLost,
      mayEditNow,
      check,
      takeDropped,
      lastAnswerAt,
      undo,
      redo,
      ask,
      asksUnseen,
      childrenMayDiffer,
      settled,
      allSettled,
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
