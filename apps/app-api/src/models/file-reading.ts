/**
 * The reading of an uploaded file in a process of its own (issue #358), as the layout of Generate
 * View has one (issue #294, `work-process.ts`): the imports of a model, of a template, and into a
 * model read their file there (`uploads.ts`, `file-reading-worker.ts`), one file at a time, within
 * a budget of time and of memory. On the thread of the requests the reading held every request and
 * event stream for as long as it took: 19 s for 32 MiB of XML at the nesting limit, from an
 * archive of 32 kB. The upload travels to the process and the model back, by the engine's
 * structured clone; what the import does with the model afterwards, its mapping to triples and its
 * storing, stays on the thread of the requests (ADR-0010 has what that costs).
 */

import type { ChildProcess } from 'node:child_process';

import { createWorkProcess, type WorkLimits } from '../work-process.ts';
import {
  UploadRefusal,
  type ImportFormat,
  type ImportIssue,
  type ModelUpload,
  type UploadOptions,
  type SourceUpload,
  type TemplateUpload,
  type UploadRefusalCode,
} from './uploads.ts';

/**
 * The time that the reading of one file may take, from the moment the reading process begins it,
 * under the default capacity budget ({@link READ_LIMITS_TRIPLES}); under a larger budget it grows
 * with it (`readingLimitsOf`). A model that a dataset can hold within the default budget is read
 * in well under a second, and the generated large model, three times the budget, in 0.7 s; the
 * costliest files within the limits on a file and on its nesting take far longer (ADR-0010 has the
 * measurements). A reading beyond the budget is stopped and refused (`FileReadTimeout`).
 */
export const READ_BUDGET_MS = 5_000;

/**
 * The time that a reading may wait for its turn, from the moment it is asked for until the reading
 * process begins it: the readings before it, and the start of a process. Twice the budget, so that
 * a reading behind one that runs out its budget is still made; it grows with the budget. A reading
 * that waits longer is refused as busy (`FileReadBusy`): it never ran, so its file is not what
 * refused it.
 */
export const READ_WAIT_MS = 10_000;

/**
 * The memory that one reading may take, in MiB: the limit on the heap of the reading process
 * (`--max-old-space-size`), up to a capacity budget of {@link READ_MEMORY_TRIPLES}, and beyond it
 * growing with the budget. Every file that is read within the budget of time is read within it
 * (ADR-0010). A reading beyond the limit ends its process and is refused (`FileReadOutOfMemory`).
 */
export const READ_MEMORY_MB = 1_024;

/**
 * The time that a reading process may take to start, until it says that it has loaded its readers.
 * As long as the budget, so that a reading whose process fails to start once is still made within
 * its wait, by the process that replaces it.
 */
export const READ_START_MS = 5_000;

/**
 * The capacity budget of a model (`WEBARCHI_DATASET_TRIPLE_BUDGET`) for which the budget of time
 * and the wait above are measured: its default. A larger budget lets a dataset hold larger models,
 * which take longer to read and to count, so under it they grow in proportion (`readingLimitsOf`).
 */
export const READ_LIMITS_TRIPLES = 200_000;

/**
 * The capacity budget up to which {@link READ_MEMORY_MB} reads every model within it: an exchange
 * file of 2.1 million triples was read within it, and an `.archimate` file of 9.6 million (ADR-0010).
 * Under a larger budget the memory grows in proportion.
 */
export const READ_MEMORY_TRIPLES = 2_000_000;

/** The limits of one reading; those of its capacity budget unless a test sets others. */
export type ReadingLimits = WorkLimits;

/** What a reading is given: the file and what is read of it. */
export type ReadTask =
  | {
      readonly kind: 'model';
      readonly bytes: Uint8Array;
      readonly options: UploadOptions & { readonly format?: ImportFormat };
    }
  | { readonly kind: 'template'; readonly bytes: Uint8Array; readonly options: UploadOptions }
  | { readonly kind: 'source'; readonly bytes: Uint8Array; readonly options: UploadOptions };

/** The reading process's answer to a file (file-reading-worker.ts). */
export type ReadAnswer =
  | { readonly value: ModelUpload | TemplateUpload | SourceUpload }
  | {
      readonly refusal: {
        readonly code: UploadRefusalCode;
        readonly message: string;
        readonly issues: readonly ImportIssue[];
        readonly model?: string;
      };
    }
  | { readonly error: string };

const seconds = (ms: number) => String(ms / 1000);

const readings = createWorkProcess<ReadTask, ReadAnswer, unknown>({
  name: 'reading',
  module: new URL('./file-reading-worker.ts', import.meta.url),
  // The upload, the images, and the model travel as they are: byte arrays and maps.
  serialization: 'advanced',
  outcome: (answer) => {
    if ('value' in answer) {
      return { value: answer.value };
    }
    if ('refusal' in answer) {
      const { code, message, issues, model } = answer.refusal;
      return { error: new UploadRefusal(code, message, issues, model) };
    }
    return { error: new Error(answer.error) };
  },
  timeout: (limits) =>
    new UploadRefusal(
      'FileReadTimeout',
      `The file was not read within ${seconds(limits.budgetMs)} s, the time that the reading of ` +
        'an uploaded file may take',
    ),
  outOfMemory: (limits) =>
    new UploadRefusal(
      'FileReadOutOfMemory',
      `The reading of the file took more than ${String(limits.memoryMb)} MiB, the memory that ` +
        'the reading of an uploaded file may take',
    ),
  busy: (limits) =>
    new UploadRefusal(
      'FileReadBusy',
      `The file was not read: it waited ${seconds(limits.waitMs)} s behind the reading of other ` +
        'files. Send it again',
    ),
});

/** The reading process of this moment, if there is one: for a test. */
export function readingProcess(): ChildProcess | undefined {
  return readings.process();
}

/**
 * The capacity budget of a model that the reading checks, from the budget of the store that the
 * import writes to; none when the store has none.
 */
export function capacityOf(store: {
  readonly tripleBudget?: number;
}): Pick<UploadOptions, 'tripleBudget'> {
  return store.tripleBudget === undefined ? {} : { tripleBudget: store.tripleBudget };
}

/**
 * The limits of a reading under a capacity budget (issue #358): the constants above up to the
 * budgets for which they are measured, and beyond them in proportion to the capacity budget, 5 s
 * of time and 10 s of wait per 200,000 triples and 1,024 MiB per two million. The start of a
 * process does not depend on it.
 */
export function readingLimitsOf(tripleBudget: number | undefined): ReadingLimits {
  const budget = tripleBudget ?? 0;
  const time = Math.max(1, budget / READ_LIMITS_TRIPLES);
  return {
    budgetMs: Math.ceil(READ_BUDGET_MS * time),
    waitMs: Math.ceil(READ_WAIT_MS * time),
    memoryMb: Math.ceil(READ_MEMORY_MB * Math.max(1, budget / READ_MEMORY_TRIPLES)),
    startMs: READ_START_MS,
  };
}

/** The limits of a reading: those of its capacity budget, unless a test sets others. */
function limitsOf(options: UploadOptions, limits: Partial<ReadingLimits>): ReadingLimits {
  const budgeted = readingLimitsOf(options.tripleBudget);
  return {
    budgetMs: limits.budgetMs ?? budgeted.budgetMs,
    waitMs: limits.waitMs ?? budgeted.waitMs,
    memoryMb: limits.memoryMb ?? budgeted.memoryMb,
    startMs: limits.startMs ?? budgeted.startMs,
  };
}

/**
 * The model of a file for a new model (`readModelUpload` of `uploads.ts`), read in the reading
 * process. Throws {@link UploadRefusal}.
 */
export async function readModelFile(
  bytes: Uint8Array,
  options: UploadOptions & { readonly format?: ImportFormat },
  limits: Partial<ReadingLimits> = {},
): Promise<ModelUpload> {
  return (await readings.run(
    { kind: 'model', bytes, options },
    limitsOf(options, limits),
  )) as ModelUpload;
}

/**
 * The template of a file for a new template (`readTemplateUpload`), read in the reading process.
 * Throws {@link UploadRefusal}.
 */
export async function readTemplateFile(
  bytes: Uint8Array,
  options: UploadOptions,
  limits: Partial<ReadingLimits> = {},
): Promise<TemplateUpload> {
  return (await readings.run(
    { kind: 'template', bytes, options },
    limitsOf(options, limits),
  )) as TemplateUpload;
}

/**
 * The model of a file to import into a model (`readSourceUpload`), read in the reading process.
 * Throws {@link UploadRefusal}.
 */
export async function readSourceFile(
  bytes: Uint8Array,
  options: UploadOptions,
  limits: Partial<ReadingLimits> = {},
): Promise<SourceUpload> {
  return (await readings.run(
    { kind: 'source', bytes, options },
    limitsOf(options, limits),
  )) as SourceUpload;
}
