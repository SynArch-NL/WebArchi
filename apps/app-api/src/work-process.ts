// A process of its own for work that blocks its thread for as long as it takes: the layout of
// Generate View (issue #294, models/layout.ts) and the reading of an uploaded file (issue #358,
// models/file-reading.ts). On the thread of the requests such work stopped every request and
// event stream; in a process of its own it can be stopped, and its memory has a limit. A thread
// of the app-api's process that runs out of a limit of its own can end the whole process with it
// (measured, ADR-0014), a process of its own only itself.
//
// The process is started at its first job, so that a start of the app-api does not wait for it,
// and kept for the next. One job runs at a time, so that the jobs take one processor at most; the
// others wait their turn, in the order they were asked for. The job whose turn it is begins once
// the process says that it is ready, and its budget counts from there: neither the wait nor the
// start of a process takes from it. A process that is stopped, with the job that ran out its
// budget or its memory, or that its answer says not to give another job, is replaced at once, so
// that the next job finds one that is starting or ready. A process that does not say that it is
// ready within the bound on its start is stopped too, and replaced when a job waits for it.
//
// There is no share per caller: a caller who keeps asking for jobs that run out their budget
// delays everyone else's by those jobs, and beyond the wait they are refused as busy. A kind of
// work may bound the jobs that wait (`queue`), beyond which a job is refused at once.

import { fork, type ChildProcess, type Serializable } from 'node:child_process';
import type { Socket } from 'node:net';
import { fileURLToPath } from 'node:url';

/** The limits of one job. */
export interface WorkLimits {
  /** The time of the job, from the moment the process begins it. */
  readonly budgetMs: number;
  /** The time that a job may wait for its turn, from the moment it is asked for until it begins. */
  readonly waitMs: number;
  /** The heap of the process, in MiB (`--max-old-space-size`). */
  readonly memoryMb: number;
  /** The time that a process may take to start, until it says that it is ready. */
  readonly startMs: number;
}

/** What a process is started with: the limit on its heap, and the bound on its start. */
type ProcessLimits = Pick<WorkLimits, 'memoryMb' | 'startMs'>;

/** What an answer of the process means for its job. */
export type WorkOutcome<Value> =
  | { readonly value: Value }
  /**
   * A failure of the job; with `replace`, the process is not given another job, since the work
   * was stopped wherever it was.
   */
  | { readonly error: Error; readonly replace?: boolean };

export interface WorkProcessOptions<Answer, Value> {
  /** What the process does, for the message of its unexpected end: `layout`, `reading`. */
  readonly name: string;
  /**
   * The module that the process runs. It says `{ ready: true }` once it takes jobs, and then
   * answers every job it is given with one message, which `outcome` reads.
   */
  readonly module: URL;
  /**
   * How the messages travel: as JSON, Node's default, or by the structured clone of the engine
   * (`advanced`), which keeps byte arrays and maps.
   */
  readonly serialization: 'json' | 'advanced';
  readonly outcome: (answer: Answer) => WorkOutcome<Value>;
  /** The refusal of a job that did not finish within its budget; its process is stopped. */
  readonly timeout: (limits: WorkLimits) => Error;
  /** The refusal of a job that took more memory than the process may; the process ended. */
  readonly outOfMemory: (limits: WorkLimits) => Error;
  /** The refusal of a job that was not begun within its wait. */
  readonly busy: (limits: WorkLimits) => Error;
  /**
   * The most jobs that may wait for their turn beside the one that has it, and the refusal of a
   * job asked for beyond them, at once. Without it, as many jobs wait as are asked for, each until
   * its wait ends.
   */
  readonly queue?: { readonly length: number; readonly full: (length: number) => Error };
}

export interface WorkProcess<Job extends Serializable, Value> {
  /** Does a job in the process, in its turn and within the limits. */
  run(job: Job, limits: WorkLimits): Promise<Value>;
  /**
   * The process of this moment, if there is one: for a test, which looks at the end of a process
   * that was stopped, or stops one from outside.
   */
  process(): ChildProcess | undefined;
}

interface Turn<Job, Value> {
  readonly job: Job;
  readonly limits: WorkLimits;
  readonly resolve: (value: Value) => void;
  readonly reject: (error: Error) => void;
  /** First the wait for the job to begin, then its budget. */
  timer?: NodeJS.Timeout;
}

/** A process counts for whether this process may end only while it has a job to do. */
function hold(held: ChildProcess, on: boolean): void {
  // The pipe of its error output is a socket, which the type of a child process does not say.
  const errors = held.stderr as Socket | null;
  if (on) {
    held.ref();
    held.channel?.ref();
    errors?.ref();
  } else {
    held.unref();
    held.channel?.unref();
    errors?.unref();
  }
}

/**
 * Whether a process ended for its memory: the engine says so when it aborts at the limit of its
 * heap ("JavaScript heap out of memory"), and a system that is out of memory kills (SIGKILL,
 * which is not this module's own: a process that it stops is no longer the current one).
 */
const endedForMemory = (signal: NodeJS.Signals | null, errors: string) =>
  signal === 'SIGKILL' || /out of memory/i.test(errors);

/** What the process says once it takes jobs. */
interface Ready {
  readonly ready: true;
}

const isReady = (answer: object): answer is Ready => 'ready' in answer;

/** The process of a kind of work, and the jobs that wait for it. */
class Runner<Job extends Serializable, Answer extends object, Value> {
  readonly #options: WorkProcessOptions<Answer, Value>;
  #worker: ChildProcess | undefined;
  /** The memory limit that the process was started with. */
  #workerMemoryMb = 0;
  /** Whether the process has said that it is ready and takes a job. */
  #ready = false;
  /** The job whose turn it is, and whether the process has begun it. */
  #turn: Turn<Job, Value> | undefined;
  #begun = false;
  readonly #waiting: Turn<Job, Value>[] = [];
  /** Whether the process is stopped when this one ends, which is arranged once. */
  #stoppedAtExit = false;

  constructor(options: WorkProcessOptions<Answer, Value>) {
    this.#options = options;
  }

  get process(): ChildProcess | undefined {
    return this.#worker;
  }

  /** The process, which says when it is ready and answers each job. */
  #start(limits: ProcessLimits): ChildProcess {
    const { memoryMb } = limits;
    // The memory limit is the only option of the engine that it is started with: the flags of this
    // process are not passed on. Its NODE_OPTIONS are, as the environment is, and a flag wins from
    // the same option there: the stacks give the heap of this process there (#319). What the process
    // writes as errors is kept, its end only: the engine's report of a heap that is full, which is no
    // error of the app-api, or the reason of another failure.
    const started = fork(fileURLToPath(this.#options.module), [], {
      execArgv: [`--max-old-space-size=${String(memoryMb)}`],
      stdio: ['ignore', 'inherit', 'pipe', 'ipc'],
      serialization: this.#options.serialization,
    });
    let errors = '';
    started.stderr?.setEncoding('utf8').on('data', (text: string) => {
      errors = (errors + text).slice(-4000);
    });
    this.#ready = false;
    this.#workerMemoryMb = memoryMb;
    hold(started, false);
    // The bound on its start. Nothing else ends a process that hangs before it is ready: the
    // wait of a job refuses that job, and the budget begins only once the process is ready.
    const starting = setTimeout(() => {
      if (this.#worker !== started || this.#ready) {
        return;
      }
      this.#worker = undefined;
      started.kill('SIGKILL');
      if (this.#turn !== undefined) {
        // For the job whose turn it is, which goes on waiting; without one, the next job starts
        // a process, so that processes that do not start are not started in a circle.
        this.#worker = this.#start(limits);
        hold(this.#worker, true);
      }
    }, limits.startMs);
    // The bound alone does not keep this process from ending.
    starting.unref();
    if (!this.#stoppedAtExit) {
      this.#stoppedAtExit = true;
      // A job that runs when this process ends would run on to its end otherwise.
      process.on('exit', () => {
        this.#worker?.kill('SIGKILL');
      });
    }
    started.on('message', (answer: Ready | Answer) => {
      if (this.#worker !== started) {
        return;
      }
      if (isReady(answer)) {
        clearTimeout(starting);
        this.#ready = true;
        this.#begin();
      } else if (this.#begun) {
        this.#answered(answer, limits);
      }
    });
    started.on('error', (error) => {
      clearTimeout(starting);
      this.#ended(started, limits, error, false);
    });
    // Its end, once its error output is read to the end.
    started.on('close', (code, signal) => {
      clearTimeout(starting);
      const outOfMemory = endedForMemory(signal, errors);
      if (!outOfMemory && errors !== '' && this.#worker === started) {
        process.stderr.write(errors);
      }
      this.#ended(
        started,
        limits,
        new Error(
          `The ${this.#options.name} process stopped (${signal ?? `exit code ${String(code)}`})`,
        ),
        outOfMemory,
      );
    });
    return started;
  }

  /** The answer of the process to the job that it was given. */
  #answered(answer: Answer, limits: ProcessLimits): void {
    const outcome = this.#options.outcome(answer);
    if ('error' in outcome && outcome.replace === true) {
      this.#replace(limits);
    }
    this.#finish((done) => {
      if ('value' in outcome) {
        done.resolve(outcome.value);
      } else {
        done.reject(outcome.error);
      }
    });
  }

  /** The end of a process: the job that it had fails, by its memory or otherwise. */
  #ended(ended: ChildProcess, limits: ProcessLimits, error: Error, outOfMemory: boolean): void {
    if (this.#worker !== ended) {
      return;
    }
    this.#worker = undefined;
    this.#ready = false;
    // Only a job that ran can have taken the memory.
    const tookMemory = outOfMemory && this.#begun;
    if (tookMemory) {
      // The next job finds a new process starting. A process that fails otherwise is started
      // again by the next job only, not in a circle.
      this.#worker = this.#start(limits);
    }
    this.#finish((failed) => {
      failed.reject(tookMemory ? this.#options.outOfMemory(failed.limits) : error);
    });
  }

  /** Stops the process and starts another, which the next job finds starting or ready. */
  #replace(limits: ProcessLimits): void {
    const stopped = this.#worker;
    this.#worker = this.#start(limits);
    stopped?.kill('SIGKILL');
  }

  /** Gives the turn to the job that waited longest, if no job has it. */
  #next(): void {
    if (this.#turn !== undefined) {
      return;
    }
    this.#turn = this.#waiting.shift();
    if (this.#turn === undefined) {
      if (this.#worker !== undefined) {
        hold(this.#worker, false);
      }
      return;
    }
    if (this.#worker !== undefined && this.#workerMemoryMb !== this.#turn.limits.memoryMb) {
      // Another limit than the process has, which only a test asks for: a process of its own.
      const other = this.#worker;
      this.#worker = undefined;
      other.kill('SIGKILL');
    }
    this.#worker ??= this.#start(this.#turn.limits);
    hold(this.#worker, true);
    this.#begin();
  }

  /** Begins the job whose turn it is, once the process is ready: its budget counts from here. */
  #begin(): void {
    const current = this.#turn;
    if (current === undefined || this.#begun || !this.#ready || this.#worker === undefined) {
      return;
    }
    this.#begun = true;
    clearTimeout(current.timer);
    current.timer = setTimeout(() => {
      // A running job cannot be interrupted: its process is stopped, and a new one started.
      this.#replace(current.limits);
      this.#finish((late) => {
        late.reject(this.#options.timeout(late.limits));
      });
    }, current.limits.budgetMs);
    this.#worker.send(current.job);
  }

  /** Ends the job whose turn it is, and gives the turn to the next one. */
  #finish(settle: (ended: Turn<Job, Value>) => void): void {
    const ended = this.#turn;
    this.#turn = undefined;
    this.#begun = false;
    if (ended !== undefined) {
      clearTimeout(ended.timer);
      settle(ended);
    }
    this.#next();
  }

  /** Does a job in the process, in its turn and within the limits. */
  run(job: Job, limits: WorkLimits): Promise<Value> {
    const queue = this.#options.queue;
    if (queue !== undefined && this.#waiting.length >= queue.length) {
      return Promise.reject(queue.full(queue.length));
    }
    return new Promise<Value>((resolve, reject) => {
      const queued: Turn<Job, Value> = { job, limits, resolve, reject };
      queued.timer = setTimeout(() => {
        // Not begun in time: it waits behind other jobs, or has the turn while the process
        // still starts. Once begun, this timer is the budget's.
        const index = this.#waiting.indexOf(queued);
        if (index >= 0) {
          this.#waiting.splice(index, 1);
          reject(this.#options.busy(limits));
        } else if (this.#turn === queued) {
          this.#finish((late) => {
            late.reject(this.#options.busy(late.limits));
          });
        }
      }, limits.waitMs);
      this.#waiting.push(queued);
      this.#next();
    });
  }
}

/** The process of a kind of work, and the jobs that wait for it. */
export function createWorkProcess<Job extends Serializable, Answer extends object, Value>(
  options: WorkProcessOptions<Answer, Value>,
): WorkProcess<Job, Value> {
  const runner = new Runner<Job, Answer, Value>(options);
  return {
    run: (job, limits) => runner.run(job, limits),
    process: () => runner.process,
  };
}
