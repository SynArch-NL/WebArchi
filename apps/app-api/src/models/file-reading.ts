/**
 * The reading of an uploaded file in a process of its own (issue #358), as the layout of Generate
 * View has one (issue #294, `work-process.ts`): the imports of a model, of a template, and into a
 * model read their file there (`uploads.ts`, `file-reading-worker.ts`), and the CSV import into a
 * model applies its texts there (issue #446), one at a time, within a budget of time and of
 * memory. On the thread of the requests the reading held every request and event stream for as
 * long as it took: 19 s for 32 MiB of XML at the nesting limit, from an archive of 32 kB. The
 * upload travels to the process and the model back, by the engine's structured clone; what the
 * import does with the model afterwards, its mapping to triples and its storing, stays on the
 * thread of the requests (ADR-0010 has what that costs).
 */

import type { ChildProcess } from 'node:child_process';

import type { ArchimateModel } from '@webarchi/core';
import type { CsvFiles } from '@webarchi/exchange';

import { createWorkProcess, type WorkLimits } from '../work-process.ts';
import {
  UploadRefusal,
  type CsvRules,
  type CsvSource,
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
 * with it, up to {@link READ_MAX_BUDGET_MS} (`readingLimitsOf`). A model that a dataset can hold
 * within the default budget is read in well under a second, and the generated large model, three
 * times the budget, in 0.7 s; the costliest files within the limits on a file and on its nesting
 * take far longer (ADR-0010 has the measurements). A reading beyond the budget is stopped and
 * refused (`FileReadTimeout`).
 */
export const READ_BUDGET_MS = 5_000;

/**
 * The time that a reading may wait for its turn, from the moment it is asked for until the reading
 * process begins it: the readings before it, and the start of a process. Twice the budget, so that
 * a reading behind one that runs out its budget is still made; it grows with the budget, up to
 * {@link READ_MAX_WAIT_MS}. A reading that waits longer is refused as busy (`FileReadBusy`): it
 * never ran, so its file is not what refused it.
 */
export const READ_WAIT_MS = 10_000;

/**
 * The memory that one reading may take, in MiB: the limit on the heap of the reading process
 * (`--max-old-space-size`), up to a capacity budget of {@link READ_MEMORY_TRIPLES}, and beyond it
 * growing with the budget, up to {@link READ_MAX_MEMORY_MB}. Every file that is read within the
 * budget of time is read within it (ADR-0010). A reading beyond the limit ends its process and is
 * refused (`FileReadOutOfMemory`).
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

/**
 * The most time that a reading may take under any capacity budget: three times the budget of time
 * under the default one, which it reaches at a budget of 600,000 triples. With the most that it
 * may wait ({@link READ_MAX_WAIT_MS}), a reading takes at most 45 s of a request, so that the
 * write of the model, whose own timeout is 120 s (`HEALTHYDATA_WRITE_TIMEOUT_MS`), still ends
 * within the 180 s that the web's proxy gives a request (`apps/web/nginx.conf`); the proxy would
 * answer `504` beyond them while the app-api went on with the import. A model that the store takes
 * within its write's timeout is read well within it: a model of 197,051 triples took 47 s to
 * import (ADR-0010), and model files of up to 9.6 million triples were read in under 15 s.
 */
export const READ_MAX_BUDGET_MS = 15_000;

/** The most time that a reading may wait under any capacity budget: twice the most of its time. */
export const READ_MAX_WAIT_MS = 30_000;

/**
 * The most memory that a reading may take under any capacity budget, in MiB, which it reaches at
 * a budget of four million triples: an exchange file of 4.2 million triples was read within it,
 * which takes longer than {@link READ_MAX_BUDGET_MS}, and a model file of 9.6 million within half
 * of it (ADR-0010).
 */
export const READ_MAX_MEMORY_MB = 2_048;

/**
 * The most readings that may wait for their turn beside the one that runs; a reading asked for
 * beyond them is refused at once as busy (`FileReadBusy`). Each holds its upload while it waits,
 * of up to the limit on a file (`WEBARCHI_IMPORT_MAX_BYTES`, 32 MiB by default): an import of a
 * model or a template the file, so eight hold at most 256 MiB, and an import into a model three
 * copies of it, the body of the request, the operation's base64 text of it (four thirds of the
 * file, on the heap), and the bytes decoded from that, some 107 MiB for a file of 32 MiB, so
 * eight such imports hold some 850 MiB (ADR-0010). A CSV import into a model (issue #446) holds
 * its body and its texts, and beside them the read of its target, taken before its turn: the
 * stored triples and the model, within the capacity of the store, not measured. A reading of a
 * model within the default capacity budget takes less than half a second, so eight wait some
 * seconds at most; behind two readings that run out their budget, a reading is refused at the end
 * of its wait whatever the length of the queue.
 */
export const READ_QUEUE_LENGTH = 8;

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
  | { readonly kind: 'source'; readonly bytes: Uint8Array; readonly options: UploadOptions }
  | {
      readonly kind: 'csv';
      readonly target: ArchimateModel;
      readonly files: CsvFiles;
      readonly options: Pick<UploadOptions, 'tripleBudget'> & { readonly rules?: CsvRules };
    };

/** The reading process's answer to a file (file-reading-worker.ts). */
export type ReadAnswer =
  | { readonly value: ModelUpload | TemplateUpload | SourceUpload | CsvSource }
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
  queue: {
    length: READ_QUEUE_LENGTH,
    full: (length) =>
      new UploadRefusal(
        'FileReadBusy',
        `The file was not read: ${String(length)} other files wait for their reading. Send it ` +
          'again',
      ),
  },
});

/** The reading process of this moment, if there is one: for a test. */
export function readingProcess(): ChildProcess | undefined {
  return readings.process();
}

/**
 * The capacity budget of a model that the reading checks: the most triples of a model that the
 * store that the import writes to takes, the configured budget or HealthyData's own limit when
 * that is lower (`ModelStore.capacity`), so that a model that the store would refuse does not
 * reach the thread of the requests either. Throws what the store throws.
 */
export async function capacityOf(store: {
  capacity(): Promise<number>;
}): Promise<Pick<UploadOptions, 'tripleBudget'>> {
  return { tripleBudget: await store.capacity() };
}

/**
 * The limits of a reading under a capacity budget (issue #358): the constants above up to the
 * budgets for which they are measured, and beyond them in proportion to the capacity budget, 5 s
 * of time and 10 s of wait per 200,000 triples and 1,024 MiB per two million, up to the most that
 * a reading may take under any budget ({@link READ_MAX_BUDGET_MS}, {@link READ_MAX_WAIT_MS},
 * {@link READ_MAX_MEMORY_MB}). The start of a process does not depend on it.
 */
export function readingLimitsOf(tripleBudget: number | undefined): ReadingLimits {
  const budget = tripleBudget ?? 0;
  const time = Math.max(1, budget / READ_LIMITS_TRIPLES);
  return {
    budgetMs: Math.min(READ_MAX_BUDGET_MS, Math.ceil(READ_BUDGET_MS * time)),
    waitMs: Math.min(READ_MAX_WAIT_MS, Math.ceil(READ_WAIT_MS * time)),
    memoryMb: Math.min(
      READ_MAX_MEMORY_MB,
      Math.ceil(READ_MEMORY_MB * Math.max(1, budget / READ_MEMORY_TRIPLES)),
    ),
    startMs: READ_START_MS,
  };
}

/** The limits of a reading: those of its capacity budget, unless a test sets others. */
function limitsOf(
  options: Pick<UploadOptions, 'tripleBudget'>,
  limits: Partial<ReadingLimits>,
): ReadingLimits {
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

/**
 * The model that Archi's CSV files give to import into a target (`readCsvSource`), made in the
 * reading process within the limits of a reading (issue #446). The target travels without its
 * views, which the importer leaves out of its copy, so that the process is not sent what it drops.
 * Throws {@link UploadRefusal}.
 */
export async function readCsvFiles(
  target: ArchimateModel,
  files: CsvFiles,
  options: Pick<UploadOptions, 'tripleBudget'> & { readonly rules?: CsvRules },
  limits: Partial<ReadingLimits> = {},
): Promise<CsvSource> {
  return (await readings.run(
    { kind: 'csv', target: withoutViews(target), files, options },
    limitsOf(options, limits),
  )) as CsvSource;
}

/** The model with its folder of views emptied, as the CSV importer copies it (`CsvImporter`). */
function withoutViews(model: ArchimateModel): ArchimateModel {
  return {
    ...model,
    folders: model.folders.map((folder) =>
      folder.type === 'diagrams' ? { ...folder, folders: [], elements: [] } : folder,
    ),
  };
}
