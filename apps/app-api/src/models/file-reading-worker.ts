// The process that reads uploaded files (file-reading.ts, issue #358) and applies the CSV files of
// an import into a model (issue #446): the readers and the CSV importer run here, off the process
// that serves the requests, one file at a time, within the memory that it is started with. It
// says when it has loaded the readers, and then answers every file it is given with what was read
// of it, with the refusal of the file, or with the message of a failure. It ends with the process
// that started it.

import type { ReadAnswer, ReadTask } from './file-reading.ts';
import {
  readCsvSource,
  readModelUpload,
  readSourceUpload,
  readTemplateUpload,
  UploadRefusal,
} from './uploads.ts';

function read(task: ReadTask): ReadAnswer {
  try {
    switch (task.kind) {
      case 'model':
        return { value: readModelUpload(task.bytes, task.options) };
      case 'template':
        return { value: readTemplateUpload(task.bytes, task.options) };
      case 'source':
        return { value: readSourceUpload(task.bytes, task.options) };
      case 'csv':
        return { value: readCsvSource(task.target, task.files, task.options) };
    }
  } catch (error: unknown) {
    if (error instanceof UploadRefusal) {
      const { code, message, issues, model } = error;
      return { refusal: { code, message, issues, ...(model === undefined ? {} : { model }) } };
    }
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

process.on('message', (task: ReadTask) => {
  process.send?.(read(task));
});
process.on('disconnect', () => {
  process.exit(0);
});
process.send?.({ ready: true });
