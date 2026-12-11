/**
 * The limits of a reading in the reading process (`file-reading.ts`), apart from it so that the
 * contracts that describe them do not depend on the reading itself (issue #470).
 */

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
 * stored triples and the model, within the capacity of the store, not measured. A replaceModel
 * (issue #470) holds its body and the content parsed from it, and beside them the read of its
 * model, the stored triples and the model, also taken before its turn. A reading of a
 * model within the default capacity budget takes less than half a second, so eight wait some
 * seconds at most; behind two readings that run out their budget, a reading is refused at the end
 * of its wait whatever the length of the queue.
 */
export const READ_QUEUE_LENGTH = 8;
