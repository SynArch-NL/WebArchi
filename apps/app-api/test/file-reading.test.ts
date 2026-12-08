// The reading of an uploaded file in a process of its own (file-reading.ts, issue #358): the file
// is read off the thread of the requests, one at a time, within a budget of time and of memory,
// and a refusal of the file crosses the process as the imports answer it. The process itself is
// the layout's (work-process.ts), whose tests are in layout.test.ts.

import type { ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { MAX_XML_DEPTH } from '@webarchi/archimate-io';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { loadConfig } from '../src/config.ts';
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
  readModelFile,
  readSourceFile,
  readTemplateFile,
  readingLimitsOf,
  readingProcess,
  type ReadingLimits,
} from '../src/models/file-reading.ts';
import { MAX_ISSUES, UploadRefusal } from '../src/models/uploads.ts';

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
      expect([READ_LIMITS_TRIPLES, READ_MEMORY_TRIPLES]).toEqual([200_000, 2_000_000]);
      expect([READ_MAX_BUDGET_MS, READ_MAX_WAIT_MS, READ_MAX_MEMORY_MB, READ_QUEUE_LENGTH]).toEqual(
        [15_000, 30_000, 2_048, 8],
      );
    });

    it("leaves the write its timeout within the time that the web's proxy gives a request", () => {
      // Under any capacity budget, a reading that waits and runs out its time, and then the one
      // write of an import of a model or a template with its own timeout, end before nginx
      // answers 504 while the app-api goes on. An import into a model writes as an edit does, a
      // dry run and a commit with that timeout each, in up to three attempts that each read the
      // file again, which can pass it: a known limit (ADR-0010, "What this does not bound").
      const nginx = readFileSync(new URL('../../web/nginx.conf', import.meta.url), 'utf8');
      const proxyMs = Number(/proxy_read_timeout (\d+)s;/.exec(nginx)?.[1]) * 1000;
      expect(proxyMs).toBe(180_000);
      const { healthyDataWriteTimeoutMs } = loadConfig({});
      const most = readingLimitsOf(10_000_000);
      expect(most.waitMs + most.budgetMs + healthyDataWriteTimeoutMs).toBeLessThan(proxyMs);
    });

    it('reads within limits that grow with the capacity budget beyond the default', async () => {
      const limits = (budgetMs: number, waitMs: number, memoryMb: number) => ({
        budgetMs,
        waitMs,
        memoryMb,
        startMs: 5_000,
      });
      // Up to the default budget, the limits above; beyond it 5 s and 10 s per 200,000 triples
      // and 1,024 MiB per two million, so that a model within a larger budget is read, up to
      // 15 s, 30 s, and 2,048 MiB under any budget.
      for (const budget of [undefined, 1_000, 200_000]) {
        expect(readingLimitsOf(budget), String(budget)).toEqual(limits(5_000, 10_000, 1_024));
      }
      expect(readingLimitsOf(300_000)).toEqual(limits(7_500, 15_000, 1_024));
      expect(readingLimitsOf(600_000)).toEqual(limits(15_000, 30_000, 1_024));
      expect(readingLimitsOf(2_000_000)).toEqual(limits(15_000, 30_000, 1_024));
      expect(readingLimitsOf(3_000_000)).toEqual(limits(15_000, 30_000, 1_536));
      expect(readingLimitsOf(4_000_000)).toEqual(limits(15_000, 30_000, 2_048));
      expect(readingLimitsOf(10_000_000)).toEqual(limits(15_000, 30_000, 2_048));
      // A reading takes the limits of the budget that it is given: its process has that heap.
      const heap = () => readingProcess()?.spawnargs.find((arg) => arg.startsWith('--max-old'));
      await readModelFile(actors(2), { maxUnpackedBytes: LIMIT, tripleBudget: 4_000_000 });
      expect(heap()).toBe('--max-old-space-size=2048');
      await small();
      expect(heap()).toBe('--max-old-space-size=1024');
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
      const capacity = { tripleBudget: 100 };
      const refused = await refusalOf(
        readModelFile(actors(40), { maxUnpackedBytes: LIMIT, ...capacity }),
      );
      expect(refused.code).toBe('ModelAboveCapacity');
      expect(refused.message).toMatch(
        /^The model of the file has \d+ triples; a dataset holds at most 100 in all$/,
      );
      // Within the budget it is read.
      expect(
        (await readModelFile(actors(2), { maxUnpackedBytes: LIMIT, ...capacity })).model.name,
      ).toBe('Read');
    });

    it('lists the first problems and warnings of a file, and how many more there are', async () => {
      // Some kilobytes whose every element is a feature that the model lacks: one warning each.
      // Millions of them took seconds of the thread of the requests to take in and to answer.
      const unknown = (count: number, end: string) =>
        zipSync({ 'model.xml': strToU8(`${HEAD}${'<a/>'.repeat(count)}${end}`) }, { level: 9 });
      const notListed = (count: number, kind: string) => ({
        code: 'IssuesNotListed',
        message: `${String(count)} more ${kind} are not listed`,
      });
      const read = await readModelFile(unknown(20_000, '</archimate:model>'), {
        maxUnpackedBytes: LIMIT,
      });
      expect(read.warnings).toHaveLength(MAX_ISSUES + 1);
      expect(read.warnings[0]).toMatchObject({ code: 'UnknownFeature' });
      expect(read.warnings.at(-1)).toEqual(notListed(20_000 - MAX_ISSUES, 'warnings'));
      // A file that is refused lists its errors first, which come last in the file.
      const refused = await refusalOf(
        readModelFile(unknown(20_000, ''), { maxUnpackedBytes: LIMIT }),
      );
      expect(refused.issues).toHaveLength(MAX_ISSUES + 1);
      expect(refused.issues[0]).toMatchObject({ code: 'XmlError' });
      expect(refused.issues[1]).toMatchObject({ code: 'UnknownFeature' });
      expect(refused.issues.at(-1)).toEqual(notListed(20_001 - MAX_ISSUES, 'problems'));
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
        // With the time since the last tick: a hold that ends with the answer is counted too.
        longest = Math.max(longest, performance.now() - last);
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
      // A file that takes some ten seconds to read, so that it still runs at its budget on any
      // machine: the second waits less than that budget, the third more.
      const first = readModelFile(slowFile(16), { maxUnpackedBytes: LIMIT }, { budgetMs: 1500 });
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

    it('refuses at once a reading beyond those that wait, as busy', async () => {
      await small();
      // A file that still runs at its budget on any machine, and as many behind it as may wait.
      const first = readModelFile(slowFile(16), { maxUnpackedBytes: LIMIT }, { budgetMs: 1000 });
      const waiting = Array.from({ length: READ_QUEUE_LENGTH }, () => small());
      const started = performance.now();
      const beyond = await refusalOf(small());
      // At once, not at the end of its wait of 10 s, nor behind the first.
      expect(performance.now() - started).toBeLessThan(500);
      expect(beyond.code).toBe('FileReadBusy');
      expect(beyond.message).toBe(
        `The file was not read: ${String(READ_QUEUE_LENGTH)} other files wait for their reading. Send it again`,
      );
      expect((await refusalOf(first)).code).toBe('FileReadTimeout');
      // Those that waited are read, and the next one with them.
      for (const read of await Promise.all(waiting)) {
        expect(read.model.name).toBe('Read');
      }
      expect((await small()).model.name).toBe('Read');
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
