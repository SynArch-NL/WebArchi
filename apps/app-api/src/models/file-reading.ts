/**
 * The reading of an uploaded file in a process of its own (issue #358), as the layout of Generate
 * View has one (issue #294, `work-process.ts`): the imports of a model, of a template, and into a
 * model read their file there (`uploads.ts`, `file-reading-worker.ts`), and the CSV import into a
 * model applies its texts there (issue #446), and `replaceModel` checks, maps, and compares the
 * content of its body there (issue #470), one at a time, within a budget of time and of memory.
 * On the thread of the requests the reading held every request and event stream for as long as it
 * took: 19 s for 32 MiB of XML at the nesting limit, from an archive of 32 kB. The
 * upload travels to the process and the model back, by the engine's structured clone; what the
 * import does with the model afterwards, its mapping to triples and its storing, stays on the
 * thread of the requests (ADR-0010 has what that costs).
 */

import type { ChildProcess } from 'node:child_process';

import type { ArchimateModel } from '@webarchi/core';
import type { CsvFiles } from '@webarchi/exchange';

import { createWorkProcess, type WorkLimits } from '../work-process.ts';
import {
  ReplacementRefusal,
  type ReplacedContent,
  type ReplacementIssue,
  type ReplacementRefusalCode,
  type ReplaceTask,
} from './model-replacement.ts';
import {
  READ_BUDGET_MS,
  READ_LIMITS_TRIPLES,
  READ_MAX_BUDGET_MS,
  READ_MAX_MEMORY_MB,
  READ_MAX_WAIT_MS,
  READ_MEMORY_MB,
  READ_MEMORY_TRIPLES,
  READ_QUEUE_LENGTH,
  READ_START_MS,
  READ_WAIT_MS,
} from './reading-limits.ts';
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

/** The limits of a reading, for the modules and tests that use them with the reading. */
export {
  READ_BUDGET_MS,
  READ_LIMITS_TRIPLES,
  READ_MAX_BUDGET_MS,
  READ_MAX_MEMORY_MB,
  READ_MAX_WAIT_MS,
  READ_MEMORY_MB,
  READ_MEMORY_TRIPLES,
  READ_QUEUE_LENGTH,
  READ_START_MS,
  READ_WAIT_MS,
};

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
    }
  | { readonly kind: 'replace'; readonly task: ReplaceTask };

/** The reading process's answer to a file (file-reading-worker.ts). */
export type ReadAnswer =
  | { readonly value: ModelUpload | TemplateUpload | SourceUpload | CsvSource | ReplacedContent }
  | {
      readonly refusal: {
        readonly code: UploadRefusalCode;
        readonly message: string;
        readonly issues: readonly ImportIssue[];
        readonly model?: string;
      };
    }
  /** The refusal of the content of a `replaceModel`, with the editor's code (issue #470). */
  | {
      readonly replacementRefusal: {
        readonly code: ReplacementRefusalCode;
        readonly message: string;
        readonly issues: readonly ReplacementIssue[];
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
    if ('replacementRefusal' in answer) {
      const { code, message, issues } = answer.replacementRefusal;
      return { error: new ReplacementRefusal(code, message, issues) };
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

/**
 * The work of a `replaceModel` (`replaceContent` of `model-replacement.ts`): the check of the
 * content of its body, its mapping, and the comparison with the stored triples, made in the
 * reading process within the limits of a reading under the capacity budget (issue #470). A
 * content above the capacity is refused there unless it restores a content that the model held
 * (`task.restores`, issue #488), so that the undo or the redo of an import into a model that edits
 * made larger than the budget is still written. Throws {@link ReplacementRefusal}, and
 * {@link UploadRefusal} for the limits.
 */
export async function replaceModelContent(
  task: ReplaceTask,
  options: Pick<UploadOptions, 'tripleBudget'>,
  limits: Partial<ReadingLimits> = {},
): Promise<ReplacedContent> {
  return (await readings.run(
    { kind: 'replace', task: { ...task, tripleBudget: options.tripleBudget } },
    limitsOf(options, limits),
  )) as ReplacedContent;
}
