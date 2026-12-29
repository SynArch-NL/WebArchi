// The reads of a view against its own edits (performance plan, phase B): the orders of section 4.3
// of the plan, and the outcomes of an edit by the app-api's answer.

import { AppApiError } from '@webarchi/app-api-client';
import { describe, expect, it } from 'vitest';

import { DroppedEdit } from '../src/command-stack.ts';
import {
  PASSING_CODES,
  PASSING_ONCE_CODES,
  REFUSAL_CODES,
  MadeOfView,
  ViewReads,
  historyKeeps,
  outcomeOf,
} from '../src/view-reads.ts';

/** A clock the test moves by hand. */
function clock() {
  let at = 1000;
  return { now: () => at, tick: (ms = 10) => (at += ms) };
}

describe('ViewReads', () => {
  it('shows the first read, whose start is not known', () => {
    const reads = new ViewReads(new MadeOfView(clock().now));
    expect(reads.readArrived(undefined)).toBe('show');
  });

  it('drops a read that arrives while an edit is under way, and shows the one after the answer', () => {
    const time = clock();
    const reads = new ViewReads(new MadeOfView(time.now));
    const read0 = time.now();
    expect(reads.readArrived(read0)).toBe('show');
    reads.editStarted(); // drag 1 ended
    time.tick();
    const read1 = time.now(); // the read after edit 1 begins
    reads.editStarted(); // drag 2 ended while edit 1 is under way
    time.tick();
    expect(reads.readArrived(read1)).toBe('drop');
    reads.editEnded('stored'); // edit 1 answered
    time.tick();
    reads.editEnded('stored'); // edit 2 answered
    time.tick();
    const read2 = time.now();
    // A read that began before the last answer is not shown; the one after it is.
    expect(reads.readArrived(read1)).toBe('drop');
    expect(reads.readArrived(read2)).toBe('show');
    expect(reads.needsRead()).toBe(false);
  });

  it('holds a read through the preparation of an edit, before it reaches the queue', () => {
    const time = clock();
    const reads = new ViewReads(new MadeOfView(time.now));
    reads.editStarted(); // the gesture ended; ARM's question is open
    time.tick();
    expect(reads.readArrived(time.now())).toBe('drop');
    expect(reads.edits()).toBe(1);
    reads.editEnded('stored');
    time.tick();
    expect(reads.readArrived(time.now())).toBe('show');
  });

  it('asks for a read again when one was dropped and the edits are done without a new one', () => {
    const time = clock();
    const reads = new ViewReads(new MadeOfView(time.now));
    reads.editStarted();
    time.tick();
    expect(reads.readArrived(time.now())).toBe('drop');
    expect(reads.needsRead()).toBe(false);
    reads.editEnded('unchanged');
    expect(reads.needsRead()).toBe(true);
    time.tick();
    expect(reads.readArrived(time.now())).toBe('show');
    expect(reads.needsRead()).toBe(false);
  });

  it('a refusal after a stored edit counts as an answer: the read before it is not shown', () => {
    const time = clock();
    const reads = new ViewReads(new MadeOfView(time.now));
    reads.editStarted(); // edit 1
    time.tick();
    const readAfterFirst = time.now();
    reads.editStarted(); // edit 2, built on edit 1
    reads.editEnded('stored'); // edit 1
    time.tick();
    reads.editEnded('refused'); // edit 2
    time.tick();
    expect(reads.readArrived(readAfterFirst)).toBe('drop');
    expect(reads.needsRead()).toBe(true);
    expect(reads.isBlocked()).toBe(false);
    expect(reads.readArrived(time.now())).toBe('show');
  });

  it('a dropped edit is no answer: a read from before the refusal stays stale, one after it shows', () => {
    const time = clock();
    const reads = new ViewReads(new MadeOfView(time.now));
    reads.editStarted(); // edit 1, refused below
    reads.editStarted(); // edit 2, waiting behind it
    time.tick();
    const beforeRefusal = time.now();
    time.tick();
    reads.editEnded('refused');
    reads.editEnded('dropped');
    time.tick();
    expect(reads.readArrived(beforeRefusal)).toBe('drop');
    expect(reads.readArrived(time.now())).toBe('show');
  });

  it('blocks the view after an outcome that is not known until a read from after it is shown', () => {
    const time = clock();
    const reads = new ViewReads(new MadeOfView(time.now));
    reads.editStarted();
    time.tick();
    const tooEarly = time.now();
    time.tick();
    reads.editEnded('unknown');
    expect(reads.isBlocked()).toBe(true);
    expect(reads.readArrived(tooEarly)).toBe('drop');
    expect(reads.isBlocked()).toBe(true);
    expect(reads.readFailed(undefined)).toBe('retry');
    expect(reads.readFailed(503)).toBe('retry');
    // The session or the access is the workbench's matter: no asking again, the view stays blocked.
    expect(reads.readFailed(403)).toBe('none');
    expect(reads.readFailed(401)).toBe('none');
    expect(reads.isBlocked()).toBe(true);
    time.tick();
    expect(reads.readArrived(time.now())).toBe('show');
    expect(reads.isBlocked()).toBe(false);
    expect(reads.readFailed(503)).toBe('none');
  });

  it('knows whether a read shows all that the edits left, for a view that opens (#587, #599)', () => {
    const time = clock();
    const reads = new ViewReads(new MadeOfView(time.now));
    const read = time.now();
    expect(reads.shows(read)).toBe(true);
    reads.editStarted();
    time.tick();
    expect(reads.shows(undefined)).toBe(false);
    reads.editEnded('stored');
    expect(reads.shows(read)).toBe(false);
    expect(reads.shows(time.now())).toBe(true);
    // Asking is no arrival: nothing was dropped that is to be read again.
    expect(reads.needsRead()).toBe(false);
  });

  it('counts what every view shares, and leaves the edits of another view out (#599)', () => {
    const time = clock();
    const every = new MadeOfView(time.now);
    const [one, other] = [
      new ViewReads(new MadeOfView(time.now, every)),
      new ViewReads(new MadeOfView(time.now, every)),
    ];
    const read = time.now();
    time.tick();
    one.editStarted();
    one.editEnded('stored');
    expect(one.shows(read)).toBe(false);
    expect(other.shows(read)).toBe(true);
    every.editStarted(); // an Undo
    expect(other.edits()).toBe(1);
    expect(other.readArrived(time.now())).toBe('drop');
    expect(other.needsRead()).toBe(false);
    time.tick();
    every.editEnded('stored');
    expect(other.needsRead()).toBe(true);
    expect(other.readArrived(read)).toBe('drop');
    expect(other.readArrived(time.now())).toBe('show');
  });

  it('is blocked by itself alone, until a read from after what every view shares (#599)', () => {
    const time = clock();
    const every = new MadeOfView(time.now);
    const [one, other] = [
      new ViewReads(new MadeOfView(time.now, every)),
      new ViewReads(new MadeOfView(time.now, every)),
    ];
    const read = time.now();
    time.tick();
    every.editStarted();
    every.editEnded('stored'); // an Undo whose outcome is not known
    one.block();
    expect(one.isBlocked()).toBe(true);
    expect(other.isBlocked()).toBe(false);
    expect(one.readArrived(read)).toBe('drop');
    expect(one.isBlocked()).toBe(true);
    time.tick();
    expect(one.readArrived(time.now())).toBe('show');
    expect(one.isBlocked()).toBe(false);
  });

  it('is not blocked by another editor of the view, whose edits it counts (#599)', () => {
    const time = clock();
    const made = new MadeOfView(time.now);
    const [closed, open] = [new ViewReads(made), new ViewReads(made)];
    const read = time.now();
    closed.editStarted();
    expect(open.edits()).toBe(1);
    time.tick();
    expect(open.readArrived(read)).toBe('drop');
    closed.editEnded('unknown');
    expect(closed.isBlocked()).toBe(true);
    expect(open.isBlocked()).toBe(false);
    // The one that is gone asks for the read that the other dropped.
    expect(closed.needsRead()).toBe(true);
    expect(open.readArrived(read)).toBe('drop');
    time.tick();
    expect(open.readArrived(time.now())).toBe('show');
    expect(closed.needsRead()).toBe(false);
  });

  it('has a view that opened again and has no read to start from ask for a failed one again (#599)', () => {
    const reads = new ViewReads(new MadeOfView(clock().now));
    expect([undefined, 503, 404, 401, 403].map((status) => reads.readFailed(status, true))).toEqual(
      ['retry', 'retry', 'none', 'none', 'none'],
    );
  });

  it('a view that the edit itself deleted ends the recovery', () => {
    const time = clock();
    const reads = new ViewReads(new MadeOfView(time.now));
    reads.editStarted();
    reads.editEnded('unknown');
    expect(reads.readFailed(404)).toBe('gone');
    expect(reads.isBlocked()).toBe(false);
  });
});

describe('outcomeOf', () => {
  it('knows a refusal by its code, whatever the status', () => {
    expect(outcomeOf(new AppApiError(409, 'changed', 'ConflictingChange'))).toBe('refused');
    expect(outcomeOf(new AppApiError(400, 'rule', 'InvalidConnection'))).toBe('refused');
    expect(outcomeOf(new AppApiError(507, 'full', 'DatasetFull'))).toBe('refused');
    expect(outcomeOf(new AppApiError(500, 'refused', 'StorageRejected'))).toBe('refused');
    expect(outcomeOf(new AppApiError(503, 'off', 'WritesDisabled'))).toBe('refused');
    expect(outcomeOf(new AppApiError(401, 'sign in', 'Unauthenticated'))).toBe('refused');
    expect(outcomeOf(new AppApiError(403, 'no', 'Forbidden'))).toBe('refused');
    expect(outcomeOf(new AppApiError(400, 'schema', 'InvalidRequest'))).toBe('refused');
    expect(outcomeOf(new AppApiError(403, 'change it', 'PasswordChangeRequired'))).toBe('refused');
    expect(outcomeOf(new AppApiError(403, 'origin', 'CrossOrigin'))).toBe('refused');
    // A route that does not exist, for every caller (#295), and one that exists without a
    // declaration: both answer before anything is carried out.
    expect(outcomeOf(new AppApiError(404, 'no route', 'NotFound'))).toBe('refused');
    expect(outcomeOf(new AppApiError(500, 'route', 'UndeclaredRoute'))).toBe('refused');
  });

  it('counts what may follow a stored commit as not known', () => {
    expect(outcomeOf(new AppApiError(503, 'lost', 'StorageUnavailable'))).toBe('unknown');
    expect(outcomeOf(new AppApiError(502, 'Bad Gateway'))).toBe('unknown');
    expect(outcomeOf(new AppApiError(500, 'new', 'SomethingNew'))).toBe('unknown');
    expect(outcomeOf(new TypeError('Failed to fetch'))).toBe('unknown');
    expect(outcomeOf('?')).toBe('unknown');
  });

  it('knows a dropped edit', () => {
    expect(outcomeOf(new DroppedEdit('Move/Resize'))).toBe('dropped');
  });

  it('keeps StorageUnavailable off the list of refusals', () => {
    expect(REFUSAL_CODES.has('StorageUnavailable')).toBe(false);
    expect(REFUSAL_CODES.has('ConflictingChange')).toBe(true);
  });

  it('keeps only a refusal with 503 that may succeed when sent again, a timeout once (#487)', () => {
    expect([...PASSING_CODES].filter((code) => !REFUSAL_CODES.has(code))).toEqual([]);
    expect([...PASSING_ONCE_CODES].filter((code) => !PASSING_CODES.has(code))).toEqual([]);
    expect(historyKeeps(new AppApiError(503, 'busy', 'FileReadBusy'))).toBe('keep');
    expect(historyKeeps(new AppApiError(503, 'busy', 'LayoutBusy'))).toBe('keep');
    expect(historyKeeps(new AppApiError(503, 'not loaded', 'MetamodelUnavailable'))).toBe('keep');
    expect(historyKeeps(new AppApiError(503, 'no changes', 'WritesDisabled'))).toBe('keep');
    expect(historyKeeps(new AppApiError(503, 'slow', 'FileReadTimeout'))).toBe('once');
    expect(historyKeeps(new AppApiError(503, 'slow', 'LayoutTimeout'))).toBe('once');
    expect(historyKeeps(new AppApiError(503, 'slow', 'ValidationTimeout'))).toBe('once');
    expect(historyKeeps(new AppApiError(503, 'lost', 'StorageUnavailable'))).toBe('drop');
    expect(historyKeeps(new AppApiError(503, 'memory', 'FileReadOutOfMemory'))).toBe('drop');
    expect(historyKeeps(new AppApiError(503, 'deep', 'LayoutTooDeep'))).toBe('drop');
    expect(historyKeeps(new AppApiError(409, 'changed', 'ConflictingChange'))).toBe('drop');
    expect(historyKeeps(new AppApiError(404, 'gone', 'ObjectNotFound'))).toBe('drop');
    expect(historyKeeps(new AppApiError(403, 'no', 'Forbidden'))).toBe('drop');
    expect(historyKeeps(new AppApiError(503, 'Service Unavailable'))).toBe('drop');
    expect(historyKeeps(new TypeError('Failed to fetch'))).toBe('drop');
  });
});
