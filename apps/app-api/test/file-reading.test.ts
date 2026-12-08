// The reading of an uploaded file in a process of its own (file-reading.ts, issue #358): the file
// is read off the thread of the requests, one at a time, within a budget of time and of memory,
// and a refusal of the file crosses the process as the imports answer it. The process itself is
// the layout's (work-process.ts), whose tests are in layout.test.ts.

import type { ChildProcess } from 'node:child_process';

import { MAX_XML_DEPTH } from '@webarchi/archimate-io';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  READ_BUDGET_MS,
  READ_MEMORY_MB,
  READ_START_MS,
  READ_WAIT_MS,
  readModelFile,
  readSourceFile,
  readTemplateFile,
  readingProcess,
  type ReadingLimits,
} from '../src/models/file-reading.ts';
import { UploadRefusal } from '../src/models/uploads.ts';

const MIB = 1024 * 1024;
const LIMIT = 32 * MIB;
const HEAD =
  '<?xml version="1.0" encoding="UTF-8"?>\n<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
  'xmlns:archimate="http://www.archimatetool.com/archimate" name="Read" id="m1" version="5.0.0">';

/**
 * A model file whose reading takes seconds: `mib` MiB of empty elements at the nesting limit, an
 * archive of some kilobytes (the measurement of ADR-0010: 0.6 s per MiB, more under load).
 */
function slowFile(mib: number): Uint8Array {
  const open = '<a>'.repeat(MAX_XML_DEPTH - 2);
  const close = '</a>'.repeat(MAX_XML_DEPTH - 2);
  const count = Math.floor((mib * MIB - HEAD.length - open.length - close.length - 20) / 4);
  return zipSync(
    { 'model.xml': strToU8(`${HEAD}${open}${'<a/>'.repeat(count)}${close}</archimate:model>`) },
    { level: 9 },
  );
}

/** A model file of `count` business actors, which its reading turns into as many objects. */
function actors(count: number): Uint8Array {
  const elements = Array.from(
    { length: count },
    (_, index) => `<element xsi:type="archimate:BusinessActor" name="a" id="e${String(index)}"/>`,
  ).join('');
  return zipSync(
    {
      'model.xml': strToU8(
        `${HEAD}<folder name="Business" id="fb" type="business">${elements}</folder></archimate:model>`,
      ),
    },
    { level: 9 },
  );
}

const small = (limits: Partial<ReadingLimits> = {}) =>
  readModelFile(actors(2), { maxUnpackedBytes: LIMIT }, limits);

/** The refusal of a reading. */
async function refusalOf(reading: Promise<unknown>): Promise<UploadRefusal> {
  try {
    await reading;
  } catch (error: unknown) {
    if (error instanceof UploadRefusal) {
      return error;
    }
    throw error;
  }
  throw new Error('The file was read');
}

/** Whether a process has ended, waiting for it up to `ms`. */
const ended = (process: ChildProcess | undefined, ms: number) =>
  new Promise<boolean>((resolve) => {
    if (process?.exitCode !== null || process.signalCode !== null) {
      resolve(true);
      return;
    }
    const timer = setTimeout(() => {
      resolve(false);
    }, ms);
    process.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });

describe(
  'the reading of an uploaded file in a process of its own (#358)',
  { timeout: 60_000 },
  () => {
    it('has the limits that the documents record', () => {
      // ADR-0010.
      expect([READ_BUDGET_MS, READ_WAIT_MS, READ_MEMORY_MB, READ_START_MS]).toEqual([
        5_000, 10_000, 1_024, 5_000,
      ]);
    });

    it('reads the three kinds of upload, and answers a refusal of the file as the imports do', async () => {
      const model = await small();
      expect(
        model.model.folders.find((folder) => folder.type === 'business')?.elements,
      ).toHaveLength(2);
      expect(readingProcess()).toBeDefined();
      const source = await readSourceFile(actors(3), { maxUnpackedBytes: LIMIT });
      expect(source.model.name).toBe('Read');
      // A refusal crosses the process with its code, sentence, and problems.
      const refused = await refusalOf(
        readModelFile(strToU8('not XML'), { maxUnpackedBytes: LIMIT }),
      );
      expect(refused).toMatchObject({
        code: 'InvalidFile',
        message: 'The file is no model that Archi opens',
        issues: [{ code: 'XmlError' }],
      });
      const template = await refusalOf(
        readTemplateFile(zipSync({ 'model.archimate': actors(1) }), { maxUnpackedBytes: LIMIT }),
      );
      expect(template).toMatchObject({
        code: 'InvalidFile',
        issues: [{ code: 'ManifestMissing', message: 'Template manifest is missing.' }],
      });
    });

    it('refuses a model above the capacity budget where it reads it', async () => {
      const capacity = { baseIri: 'https://example.org/id/', tripleBudget: 100 };
      const refused = await refusalOf(
        readModelFile(actors(40), { maxUnpackedBytes: LIMIT, capacity }),
      );
      expect(refused.code).toBe('ModelAboveCapacity');
      expect(refused.message).toMatch(
        /^The model of the file has \d+ triples; a dataset holds at most 100 in all$/,
      );
      // Within the budget it is read.
      expect(
        (await readModelFile(actors(2), { maxUnpackedBytes: LIMIT, capacity })).model.name,
      ).toBe('Read');
    });

    it('stops a reading that takes longer, while the thread of the requests goes on', async () => {
      await small();
      const running = readingProcess();
      const file = slowFile(4);
      // The longest that this thread did not come round to a timer of 10 ms.
      let last = performance.now();
      let longest = 0;
      const ticking = setInterval(() => {
        const now = performance.now();
        longest = Math.max(longest, now - last);
        last = now;
      }, 10);
      const started = performance.now();
      let refused: UploadRefusal;
      try {
        refused = await refusalOf(
          readModelFile(file, { maxUnpackedBytes: LIMIT }, { budgetMs: 300 }),
        );
      } finally {
        clearInterval(ticking);
      }
      const took = performance.now() - started;

      expect(refused.code).toBe('FileReadTimeout');
      expect(refused.message).toBe(
        'The file was not read within 0.3 s, the time that the reading of an uploaded file may take',
      );
      // Refused at the budget, long before the reading would have ended.
      expect(took).toBeGreaterThanOrEqual(299);
      expect(took).toBeLessThan(3000);
      // On this thread the reading would have held every timer for as long as it took.
      expect(longest).toBeLessThan(1000);
      // The process that read the file is stopped, and the next file is read by a new one.
      expect(await ended(running, 2000)).toBe(true);
      expect((await small()).model.name).toBe('Read');
      expect(readingProcess()).not.toBe(running);
    });

    it('reads one file at a time, and refuses one that waits too long as busy', async () => {
      await small();
      const first = readModelFile(slowFile(4), { maxUnpackedBytes: LIMIT }, { budgetMs: 1500 });
      // A file read in milliseconds by itself waits for its turn behind the first: with less time
      // to wait than the first still runs, it is not begun.
      const second = small({ waitMs: 300 });
      const third = small();

      const busy = await refusalOf(second);
      expect(busy.code).toBe('FileReadBusy');
      expect(busy.message).toBe(
        'The file was not read: it waited 0.3 s behind the reading of other files. Send it again',
      );
      expect((await refusalOf(first)).code).toBe('FileReadTimeout');
      // The one behind them, with the wait of every reading, is read once the first is stopped.
      expect((await third).model.name).toBe('Read');
    });

    it('refuses a reading that takes more memory than it may, and reads the next', async () => {
      // Some hundred thousand objects, read with a quarter of the memory that they take.
      const refused = await refusalOf(
        readModelFile(
          actors(150_000),
          { maxUnpackedBytes: LIMIT },
          { memoryMb: 64, budgetMs: 50_000 },
        ),
      );
      expect(refused.code).toBe('FileReadOutOfMemory');
      expect(refused.message).toBe(
        'The reading of the file took more than 64 MiB, the memory that the reading of an uploaded file may take',
      );
      // The process that serves the requests goes on, and the next file is read.
      expect((await small()).model.name).toBe('Read');
    });
  },
);
