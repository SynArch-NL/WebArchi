// The line of the command stack (issue #567, ADR-0014): every edit, undo, and redo has its place in it
// from when it is asked for, nothing overtakes, and a step is bound to the edit that was last when it was
// asked for. Archi's command stack does each command at once; here they wait, and what the line does has
// to be what a stack does that waits for nothing.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  CommandStack,
  DroppedEdit,
  HistoryStepFailed,
  type HistoryEntry,
  type Place,
} from '../src/command-stack.ts';

/** What the app-api answers to an edit, or `givenUp` for one that is never handed over. */
type Outcome = 'made' | 'unchanged' | 'refused' | 'givenUp';

/** Lets go on what waits for no answer of the executor. */
const pause = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

/**
 * A stack whose executor holds every operation until `answer`, with what was sent. An edit is its name,
 * and so is its key; `outcomes` tells what becomes of it, or of a step of it as `undo a`: it is made
 * without one.
 */
function held(outcomes: Readonly<Record<string, Outcome | 'kept'>> = {}) {
  const sent: string[] = [];
  const waiting: (() => void)[] = [];
  const keys = new Map<string, { readonly name: string }>();
  const keyOf = (name: string) => {
    const key = keys.get(name) ?? { name };
    keys.set(name, key);
    return key;
  };
  const nameOf = (entry: HistoryEntry<string> | undefined) =>
    (entry?.edit as { readonly name: string } | undefined)?.name;
  const stack = new CommandStack<string, { changed: boolean; inverse: string }>(
    async (_operation, step, _group, edit) => {
      const name = `${step === 'run' ? '' : `${step} `}${(edit as { readonly name: string }).name}`;
      sent.push(name);
      await new Promise<void>((resolve) => waiting.push(resolve));
      const outcome = outcomes[name];
      if (outcome === 'refused' || outcome === 'kept') {
        throw new Error(outcome);
      }
      return { changed: outcome !== 'unchanged', inverse: `not ${name}` };
    },
    (error) => (error instanceof Error && error.message === 'kept' ? 'keep' : 'drop'),
  );
  const answer = async () => {
    waiting.shift()?.();
    await pause();
  };
  return {
    stack,
    sent,
    keyOf,
    nameOf,
    /** Hands an edit over; its refusal is not looked at. */
    run: (name: string, group?: string) => {
      void stack.run(name, name, undefined, group, keyOf(name)).catch(() => undefined);
    },
    /** Answers what is under way. */
    answer,
    /** Answers everything that was handed over and whose turn comes. */
    answerAll: async () => {
      await pause();
      while (waiting.length > 0) {
        await answer();
      }
    },
  };
}

describe('the line of the command stack (#567)', () => {
  it('sends in the order asked for: an edit handed over waits for one asked for before it', async () => {
    const { stack, sent, keyOf, run, answerAll } = held();
    stack.ask(keyOf('drag'));
    run('format');
    void stack.undo();
    await answerAll();
    expect(sent).toEqual([]);
    run('drag');
    await answerAll();
    expect(sent).toEqual(['drag', 'format', 'undo format']);
    expect(stack.getState()).toMatchObject({ undo: 'drag', redo: 'format', busy: false });
  });

  it('lets what is after it go when an edit gives its place up, and not twice', async () => {
    const { stack, sent, keyOf, run, answerAll } = held();
    const [first, second] = [stack.ask(keyOf('a')), stack.ask(keyOf('b'))];
    run('c');
    second.end();
    await answerAll();
    expect(sent).toEqual([]);
    first.end();
    first.end();
    await answerAll();
    expect(sent).toEqual(['c']);
    // An edit that is handed over after that is asked for then.
    run('a');
    await answerAll();
    expect(sent).toEqual(['c', 'a']);
  });

  it('keeps the place of an edit that is handed over when its place is ended, as whoever took it always does', async () => {
    const { stack, sent, keyOf, nameOf, run, answerAll } = held();
    const place = stack.ask(keyOf('a'));
    run('b');
    run('a');
    place.end();
    void stack.undo();
    expect(nameOf(stack.next('undo'))).toBe('a');
    await answerAll();
    expect(sent).toEqual(['a', 'b', 'undo b']);
  });

  it('makes whoever holds a place wait for what is before it, and for nothing after it', async () => {
    const { stack, keyOf, run, answerAll } = held({ b: 'refused' });
    const came: string[] = [];
    const wait = (name: string) => {
      const place = stack.ask(keyOf(name));
      void place.before().then(() => came.push(name));
      return place;
    };
    const first = wait('a');
    run('b');
    const last = wait('c');
    await answerAll();
    expect(came).toEqual(['a']);
    first.end();
    // Refused or not, what was before the last one is answered.
    await answerAll();
    expect(came).toEqual(['a', 'c']);
    last.end();
  });

  it('settles what was handed over before an edit that is not, so that nothing waits for itself', async () => {
    const { stack, keyOf, run, answer, answerAll } = held();
    const settled = async () => {
      let done = false;
      void stack.settled().then(() => (done = true));
      await pause();
      return done;
    };
    expect(await settled()).toBe(true);
    run('a');
    const place = stack.ask(keyOf('b'));
    run('c');
    expect(await settled()).toBe(false);
    await answer();
    // `c` waits for `b`, and so may whoever holds the place of `b`.
    expect(await settled()).toBe(true);
    place.end();
    expect(await settled()).toBe(false);
    await answerAll();
    expect(await settled()).toBe(true);
  });

  it('drops the edits of a group that were handed over, behind one that is not', async () => {
    const { stack, sent, keyOf, run, answerAll } = held();
    const place = stack.ask(keyOf('a'));
    const dropped = stack.run('b', 'b', undefined, 'view').catch((error: unknown) => error);
    run('c');
    expect(stack.drop('view')).toBe(1);
    place.end();
    await answerAll();
    expect(await dropped).toBeInstanceOf(DroppedEdit);
    expect(sent).toEqual(['c']);
  });

  it('does in any order of answers what a stack does that does each at once', async () => {
    /** What was asked for: an edit, or a step with the edit that it is of by what was known then. */
    interface Asked {
      readonly does: 'run' | 'undo' | 'redo';
      readonly name: string | undefined;
      readonly outcome: Outcome;
    }
    /** What a stack does and holds that does each at once, with the edits that count as made. */
    const atOnce = (asked: readonly Asked[], made: (edit: Asked) => boolean) => {
      const history = { undo: [] as string[], redo: [] as string[] };
      const did: string[] = [];
      for (const each of asked) {
        const { does, name = '', outcome } = each;
        if (does === 'run') {
          if (outcome !== 'givenUp') {
            did.push(name);
          }
          if (made(each)) {
            history.undo.push(name);
            history.redo = [];
          }
        } else if (each.name !== undefined && history[does].at(-1) === name) {
          history[does].pop();
          history[does === 'undo' ? 'redo' : 'undo'].push(name);
          did.push(`${does} ${name}`);
        }
      }
      return { ...history, did };
    };
    const sequences = fc.array(
      fc.oneof(
        {
          weight: 5,
          arbitrary: fc.record({
            does: fc.constant('run' as const),
            outcome: fc.constantFrom<Outcome>('made', 'made', 'unchanged', 'refused', 'givenUp'),
            // Whether it reads or asks before it is handed over or given up.
            waits: fc.boolean(),
          }),
        },
        {
          weight: 4,
          arbitrary: fc.record({ does: fc.constantFrom('undo' as const, 'undo', 'redo') }),
        },
        {
          weight: 4,
          arbitrary: fc.record({ does: fc.constant('goOn' as const), which: fc.nat(5) }),
        },
        { weight: 3, arbitrary: fc.record({ does: fc.constant('answer' as const) }) },
      ),
      { maxLength: 40, size: 'max' },
    );
    /** How many steps did something or nothing, and how many edits went on before an earlier one. */
    const seen = { steps: 0, nothing: 0, handedOverLater: 0 };
    await fc.assert(
      fc.asyncProperty(sequences, async (sequence) => {
        const outcomes: Record<string, Outcome> = {};
        const { stack, sent, keyOf, nameOf, run, answer, answerAll } = held(outcomes);
        const asked: Asked[] = [];
        /** The edits of which it is known by now what became of them. */
        const known = new Set<string>();
        /** What reads or asks still, in the order asked for, and how it goes on. */
        const reading: (() => void)[] = [];
        for (const [index, step] of sequence.entries()) {
          if (step.does === 'run') {
            const name = `e${String(index)}`;
            outcomes[name] = step.outcome;
            asked.push({ does: 'run', name, outcome: step.outcome });
            const place = stack.ask(keyOf(name));
            const goOn = () => {
              if (step.outcome === 'givenUp') {
                place.end();
                known.add(name);
              } else {
                run(name);
              }
            };
            if (step.waits) {
              reading.push(goOn);
            } else {
              goOn();
            }
          } else if (step.does === 'goOn') {
            const which = step.which % Math.max(1, reading.length);
            const [goOn] = reading.splice(which, 1);
            goOn?.();
            seen.handedOverLater += which > 0 ? 1 : 0;
          } else if (step.does === 'answer') {
            await pause();
            const answered = sent.at(-1);
            await answer();
            known.add(answered ?? '');
          } else {
            const now = atOnce(
              asked,
              ({ name = '', outcome }) => outcome === 'made' || !known.has(name),
            );
            const name = now[step.does].at(-1);
            expect(nameOf(stack.next(step.does))).toBe(name);
            asked.push({ does: step.does, name, outcome: 'made' });
            void stack[step.does]();
          }
        }
        // The last one that reads goes on first.
        reading.reverse().forEach((goOn) => {
          goOn();
        });
        await answerAll();
        const all = atOnce(asked, ({ outcome }) => outcome === 'made');
        expect(sent).toEqual(all.did);
        const { undo, redo, undoDepth, redoDepth, busy } = stack.getState();
        expect([undo, undoDepth, redo, redoDepth, busy]).toEqual([
          all.undo.at(-1),
          all.undo.length,
          all.redo.at(-1),
          all.redo.length,
          false,
        ]);
        const steps = asked.filter(({ does }) => does !== 'run').length;
        const did = all.did.filter((each) => each.includes(' ')).length;
        seen.steps += did;
        seen.nothing += steps - did;
      }),
      { numRuns: 1000 },
    );
    // The sequences do hold what the line is about.
    expect(Math.min(...Object.values(seen))).toBeGreaterThan(200);
  });
});

describe('the refusal of an edit (#567)', () => {
  it('is handled while the edit has its place, so that what waits for that place alone finds it handled', async () => {
    const { stack, keyOf, run, answerAll } = held({ a: 'refused' });
    const came: string[] = [];
    const comes = (what: string) => () => {
      came.push(what);
    };
    const refused = (name: string) => (error: unknown) => {
      came.push(`${name}: ${error instanceof DroppedEdit ? 'dropped' : 'refused'}`);
      // As the owner of a group does: what is behind it was made on it.
      stack.drop('view');
    };
    const hand = (name: string) => {
      stack
        .run(name, name, undefined, 'view', keyOf(name), refused(name))
        .catch(comes(`${name} is over`));
    };
    run('first');
    hand('a');
    const between = stack.ask(keyOf('between'));
    void between.before().then(comes('between'));
    hand('b');
    void stack.undo(comes('undo'));
    void stack.settled().then(comes('settled'));
    void stack.allSettled().then(comes('all'));
    await answerAll();
    expect(came.slice(0, 1)).toEqual(['a: refused']);
    expect([...came].sort()).toEqual(['a is over', 'a: refused', 'between', 'settled']);
    between.end();
    await answerAll();
    const [dropped, ...after] = came.slice(4);
    expect(dropped).toBe('b: dropped');
    expect(after.sort()).toEqual(['all', 'b is over', 'undo']);
  });
});

describe('a group that steps aside in the line (#567)', () => {
  it('goes with the edit that asks, its later edits, and the steps of these, and nothing else waits for them', async () => {
    const { stack, sent, keyOf, nameOf, run, answerAll } = held();
    run('before', 'view');
    stack.ask(keyOf('asks'), 'view');
    run('other');
    run('later', 'view');
    void stack.undo();
    void stack.redo();
    void stack.undo();
    void stack.undo();
    const back = stack.aside('view', [keyOf('asks')]);
    await answerAll();
    expect(sent).toEqual(['before', 'other', 'undo other']);
    // What is asked for now is of what the others left.
    expect(nameOf(stack.next('undo'))).toBe('before');
    expect(nameOf(stack.next('redo'))).toBe('other');
    expect([stack.works(), stack.stepWaits(), stack.getState().busy]).toEqual([
      false,
      false,
      false,
    ]);
    run('meanwhile');
    back();
    run('asks', 'view');
    await answerAll();
    expect(sent.slice(3)).toEqual([
      'meanwhile',
      'asks',
      'later',
      'undo later',
      'redo later',
      'undo later',
    ]);
    expect(stack.getState()).toMatchObject({ undo: 'asks', redo: 'later' });
  });

  it('leaves an earlier edit of the group that still reads in its place, until that asks too (#567)', async () => {
    const { stack, sent, keyOf, run, answerAll } = held();
    const reads = stack.ask(keyOf('reads'), 'view');
    stack.ask(keyOf('asks'), 'view');
    run('later', 'view');
    const back = stack.aside('view', [keyOf('asks')]);
    run('other');
    expect(reads.aside()).toBe(false);
    // Its question waits for the one that is open, so all that comes after it goes aside.
    back();
    const again = stack.aside('view', [keyOf('asks'), keyOf('reads')]);
    expect(reads.aside()).toBe(true);
    await answerAll();
    expect(sent).toEqual(['other']);
    again();
    run('asks', 'view');
    run('reads', 'view');
    await answerAll();
    expect(sent).toEqual(['other', 'reads', 'asks', 'later']);
  });

  it('is asked for again as it comes back: what goes by the line is told of each place, and of its end', async () => {
    const { stack, keyOf, run, answerAll } = held();
    const line: string[] = [];
    const placed = (name: string) => () => {
      line.push(name);
      return () => {
        line.splice(line.indexOf(name), 1);
      };
    };
    const asks = stack.ask(keyOf('asks'), 'view', placed('asks'));
    void stack.undo(undefined, undefined, placed('undo asks'));
    stack.ask(keyOf('other'), undefined, placed('other'));
    expect(line).toEqual(['asks', 'undo asks', 'other']);
    const back = stack.aside('view', [asks.edit]);
    expect(line).toEqual(['other']);
    const later = stack.ask(keyOf('later'), 'view', placed('later'));
    later.end();
    stack.ask(keyOf('last'), 'view', placed('last'));
    expect(line).toEqual(['other']);
    back();
    expect(line).toEqual(['other', 'asks', 'undo asks', 'last']);
    ['other', 'asks', 'last'].forEach((name) => {
      run(name);
    });
    await answerAll();
    expect(line).toEqual([]);
  });

  it('keeps its order aside: what it asks for later waits for the edit that asks, and what others ask for does not', async () => {
    const { stack, sent, keyOf, run, answerAll } = held();
    const came: string[] = [];
    const wait = (name: string, group: string) => {
      const place = stack.ask(keyOf(name), group);
      void place.before().then(() => came.push(name));
      return place;
    };
    const asks = wait('asks', 'view');
    const later = wait('later', 'view');
    const other = wait('other', 'another view');
    const back = stack.aside('view', [asks.edit]);
    const after = wait('after', 'view');
    await pause();
    expect(came).toEqual(['asks', 'other']);
    expect([asks, later, other, after].map((place) => place.aside())).toEqual([
      true,
      true,
      false,
      true,
    ]);
    // Handed over, it waits for the answer still.
    run('later', 'view');
    other.end();
    asks.end();
    await answerAll();
    expect(sent).toEqual([]);
    back();
    await answerAll();
    expect(came).toEqual(['asks', 'other', 'later', 'after']);
    expect(sent).toEqual(['later']);
    after.end();
  });

  it('takes along what it asks for later, also when it had asked for nothing before', async () => {
    const { stack, sent, run, answerAll } = held();
    const back = stack.aside('view', []);
    run('a', 'view');
    run('b');
    await answerAll();
    expect(sent).toEqual(['b']);
    expect(stack.drop('view')).toBe(1);
    back();
    await answerAll();
    expect(sent).toEqual(['b']);
  });

  it('comes back behind what was asked for meanwhile, however often, and every step is of its edit', async () => {
    const groups = [undefined, 'one', 'two'] as const;
    const aViews = fc.constantFrom('one' as const, 'two');
    const sequences = fc.array(
      fc.oneof(
        {
          weight: 6,
          arbitrary: fc.record({
            does: fc.constant('run' as const),
            outcome: fc.constantFrom<Outcome>('made', 'made', 'made', 'refused', 'givenUp'),
            group: fc.constantFrom(...groups),
            waits: fc.boolean(),
          }),
        },
        {
          weight: 5,
          arbitrary: fc.record({ does: fc.constantFrom('undo' as const, 'undo', 'redo') }),
        },
        {
          weight: 3,
          arbitrary: fc.record({ does: fc.constant('goOn' as const), which: fc.nat(5) }),
        },
        { weight: 3, arbitrary: fc.record({ does: fc.constant('answer' as const) }) },
        {
          weight: 3,
          arbitrary: fc.record({
            does: fc.constant('aside' as const),
            group: aViews,
            which: fc.nat(3),
          }),
        },
      ),
      { maxLength: 40, size: 'max' },
    );
    const seen = { stepsAside: 0, overtaken: 0 };
    await fc.assert(
      fc.asyncProperty(sequences, async (sequence) => {
        const outcomes: Record<string, Outcome> = {};
        const { stack, sent, keyOf, nameOf, run, answer, answerAll } = held(outcomes);
        /** The edits in the order asked for, and each step as it is sent when its edit is made. */
        const edits: {
          readonly name: string;
          readonly group: string | undefined;
          readonly place: Place;
        }[] = [];
        const steps: { readonly sends: string; readonly of: string }[] = [];
        const reading: {
          readonly group: string | undefined;
          readonly place: Place;
          readonly goOn: () => void;
        }[] = [];
        const backs = new Map<string, () => void>();
        const ends: Promise<unknown>[] = [];
        for (const [index, step] of sequence.entries()) {
          if (step.does === 'run') {
            const [name, group] = [`e${String(index)}`, step.group];
            outcomes[name] = step.outcome;
            const place = stack.ask(keyOf(name), group);
            edits.push({ name, group, place });
            ends.push(place.before());
            const goOn = () => {
              if (step.outcome === 'givenUp') {
                place.end();
              } else {
                run(name, group);
              }
            };
            if (step.waits) {
              reading.push({ group, place, goOn });
            } else {
              goOn();
            }
          } else if (step.does === 'goOn') {
            reading.splice(step.which % Math.max(1, reading.length), 1)[0]?.goOn();
          } else if (step.does === 'answer') {
            await pause();
            await answer();
          } else if (step.does === 'aside') {
            const back = backs.get(step.group);
            if (back === undefined) {
              // Any edit of the view that still reads may be the one that asks.
              const mayAsk = reading.filter(({ group }) => group === step.group);
              const asks = mayAsk.slice(step.which % Math.max(1, mayAsk.length)).slice(0, 1);
              backs.set(
                step.group,
                stack.aside(
                  step.group,
                  asks.map(({ place }) => place.edit),
                ),
              );
            } else {
              backs.delete(step.group);
              back();
            }
          } else {
            const of = nameOf(stack.next(step.does));
            if (of !== undefined) {
              steps.push({ sends: `${step.does} ${of}`, of });
            }
            ends.push(stack[step.does]());
          }
        }
        const isMade = (name: string) => outcomes[name] === 'made';
        const isSent = (name: string) => isMade(name) || outcomes[name] === 'refused';
        // Once the others know their edits, nothing of them waits for what is aside.
        const others = reading.filter(({ place }) => !place.aside());
        others.forEach(({ goOn }) => {
          goOn();
        });
        await answerAll();
        const ofOthers = edits.filter(({ place }) => !place.aside());
        const left = ofOthers.filter(({ name }) => isSent(name) && !sent.includes(name));
        expect(left).toEqual([]);
        seen.stepsAside += steps.filter(
          ({ of, sends }) => isMade(of) && !sent.includes(sends),
        ).length;
        backs.forEach((back) => {
          back();
        });
        reading
          .filter((each) => !others.includes(each))
          .reverse()
          .forEach(({ goOn }) => {
            goOn();
          });
        await answerAll();
        // Nothing waits any more, and each step was of its edit, unless that was not made.
        await Promise.all(ends);
        expect(sent.filter((each) => each.includes(' ')).sort()).toEqual(
          steps
            .filter(({ of }) => isMade(of))
            .map(({ sends }) => sends)
            .sort(),
        );
        // The edits of one group keep their order, and so do those of none.
        for (const each of groups) {
          expect(
            sent.filter((name) => edits.some((of) => of.name === name && of.group === each)),
          ).toEqual(
            edits
              .filter(({ name, group }) => group === each && isSent(name))
              .map(({ name }) => name),
          );
        }
        const order = edits.map(({ name }) => name).filter(isSent);
        seen.overtaken += order.some((name, at) => sent.filter((one) => isSent(one))[at] !== name)
          ? 1
          : 0;
        // The history is what these leave in the order in which they were sent.
        const history = { undo: [] as string[], redo: [] as string[] };
        for (const each of sent) {
          const [does, of] = each.includes(' ') ? each.split(' ') : [undefined, each];
          if (does === 'undo' || does === 'redo') {
            expect(history[does].pop()).toBe(of);
            history[does === 'undo' ? 'redo' : 'undo'].push(of);
          } else if (isMade(each)) {
            history.undo.push(each);
            history.redo = [];
          }
        }
        expect(stack.getState()).toEqual({
          undo: history.undo.at(-1),
          redo: history.redo.at(-1),
          undoDepth: history.undo.length,
          redoDepth: history.redo.length,
          busy: false,
        });
      }),
      { numRuns: 1000 },
    );
    expect(Math.min(...Object.values(seen))).toBeGreaterThan(20);
  });
});

describe('what a step is told once all before it is handed over (#566, #567)', () => {
  it('is its edit, at once when nothing else waits, with what it sends when that is known', async () => {
    const { stack, run, answerAll } = held();
    const due: (HistoryEntry<string> | undefined)[] = [];
    const tell = (entry: HistoryEntry<string> | undefined) => {
      due.push(entry);
    };
    run('a');
    await answerAll();
    void stack.undo(undefined, tell);
    expect(due.map((entry) => entry?.reverse)).toEqual(['not a']);
    // The answer to it is not there yet, so what a redo sends is not known.
    void stack.redo(undefined, tell);
    expect(due).toHaveLength(2);
    expect(due[1]).toEqual({ edit: due[0]?.edit });
    void stack.redo(undefined, tell);
    expect(due[2]).toBeUndefined();
    await answerAll();
  });

  it('comes in the call that hands the last one over, or in which that gives its place up or steps aside', async () => {
    const { stack, keyOf, nameOf, run, answerAll } = held();
    const due: string[] = [];
    const undo = () =>
      stack.undo(undefined, (entry) => {
        due.push(nameOf(entry) ?? 'nothing');
      });
    const [first, second] = [stack.ask(keyOf('a')), stack.ask(keyOf('b'), 'view')];
    run('c');
    void undo();
    void undo();
    expect([stack.stepWaits(), due]).toEqual([true, []]);
    first.end();
    expect(due).toEqual([]);
    // The second undo is of the edit that steps aside, and goes along with it.
    const back = stack.aside('view', [second.edit]);
    expect([stack.stepWaits(), due]).toEqual([false, ['c']]);
    back();
    expect([stack.stepWaits(), due]).toEqual([true, ['c']]);
    second.end();
    expect([stack.stepWaits(), due]).toEqual([false, ['c', 'nothing']]);
    await answerAll();
  });
});

describe('the edit that an undo or redo is bound to (#567)', () => {
  /** What a step is told in its turn: the name of its edit, or `nothing`. */
  const telling = (nameOf: (entry: HistoryEntry<string> | undefined) => string | undefined) => {
    const told: string[] = [];
    return {
      told,
      turn: (entry: HistoryEntry<string> | undefined) => {
        told.push(nameOf(entry) ?? 'nothing');
      },
    };
  };

  it.each<readonly [string, Outcome | 'dropped']>([
    ['is refused', 'refused'],
    ['changes nothing', 'unchanged'],
    ['is dropped', 'dropped'],
    ['gives its place up', 'givenUp'],
  ])(
    'is the last one asked for: when that %s, the step does nothing, nor does a redo of it, and the next undo is of the one before',
    async (_how, outcome) => {
      const { stack, sent, keyOf, nameOf, run, answerAll } = held(
        outcome === 'dropped' ? {} : { b: outcome },
      );
      const { told, turn } = telling(nameOf);
      run('a');
      await answerAll();
      const place = stack.ask(keyOf('b'), 'view');
      const nothing = [stack.undo(turn), stack.redo(turn), stack.undo(turn)];
      const before = stack.undo(turn);
      if (outcome === 'givenUp') {
        place.end();
      } else {
        run('b');
        if (outcome === 'dropped') {
          stack.drop('view');
        }
      }
      await answerAll();
      expect(await Promise.all(nothing)).toEqual([undefined, undefined, undefined]);
      expect(await before).toMatchObject({ changed: true });
      expect(told).toEqual(['nothing', 'nothing', 'nothing', 'a']);
      expect(sent.filter((each) => each.includes(' '))).toEqual(['undo a']);
    },
  );

  it('is none for a redo behind a new edit, also when that comes to nothing', async () => {
    const { stack, sent, run, answerAll } = held({ b: 'unchanged' });
    run('a');
    void stack.undo();
    await answerAll();
    run('b');
    const redone = stack.redo();
    await answerAll();
    expect(await redone).toBeUndefined();
    expect(sent).toEqual(['a', 'undo a', 'b']);
    // What there was to redo is there still.
    expect(stack.getState().redo).toBe('a');
  });

  it('stays the older one when the undo before it is refused and kept (#487), so that it does nothing', async () => {
    const outcomes: Record<string, 'kept'> = { 'undo b': 'kept' };
    const { stack, sent, nameOf, run, answerAll } = held(outcomes);
    const { told, turn } = telling(nameOf);
    run('a');
    run('b');
    await answerAll();
    const refused = stack.undo(turn).catch((error: unknown) => error);
    const [undone, redone] = [stack.undo(turn), stack.redo(turn)];
    await answerAll();
    expect(await refused).toBeInstanceOf(HistoryStepFailed);
    expect(await undone).toBeUndefined();
    expect(await redone).toBeUndefined();
    expect(told).toEqual(['b', 'nothing', 'nothing']);
    expect(sent).toEqual(['a', 'b', 'undo b']);
    expect(stack.getState()).toMatchObject({ undo: 'b', undoDepth: 2, redoDepth: 0 });
    delete outcomes['undo b'];
    void stack.undo();
    void stack.undo();
    await answerAll();
    expect(sent.slice(3)).toEqual(['undo b', 'undo a']);
  });

  it.each([
    ['undo', 'redo', 'b', { undo: 'a', redo: 'c' }],
    ['redo', 'undo', 'c', { undo: 'b', redo: 'd' }],
  ] as const)(
    'is that of the %s right before the %s: when that is refused and leaves the history, neither does anything',
    async (first, second, edit, left) => {
      const { stack, sent, nameOf, run, answerAll } = held({ [`${first} ${edit}`]: 'refused' });
      const { told, turn } = telling(nameOf);
      for (const name of ['a', 'b', 'c', 'd']) {
        run(name);
      }
      void stack.undo();
      void stack.undo();
      await answerAll();
      const refused = stack[first](turn).catch((error: unknown) => error);
      const nothing = stack[second](turn);
      await answerAll();
      expect(await refused).toBeInstanceOf(HistoryStepFailed);
      expect(await nothing).toBeUndefined();
      expect(told).toEqual([edit, 'nothing']);
      expect(sent.slice(6)).toEqual([`${first} ${edit}`]);
      // The next step of either kind is of what was there before.
      expect(stack.getState()).toMatchObject(left);
    },
  );

  it('is told before what comes after the step goes on, also when there is nothing to do', async () => {
    const { stack, sent, nameOf, run, answer } = held({ a: 'refused' });
    const { told, turn } = telling(nameOf);
    run('a');
    void stack.undo((entry) => {
      expect(sent).toEqual(['a']);
      turn(entry);
    });
    run('b');
    await pause();
    await answer();
    expect(told).toEqual(['nothing']);
    expect(sent).toEqual(['a', 'b']);
    await answer();
  });
});
