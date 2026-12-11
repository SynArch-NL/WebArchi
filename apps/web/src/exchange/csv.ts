// Archi's CSV files in the browser (iteration 17): the options of its export dialog
// (com.archimatetool.csv/…/export/ExportAsCSVPage.java; Archi's own code, MIT), kept per browser as
// Archi keeps them in its preferences, the export as one zip, and Archi's rule by which the import
// knows the three files by their names (CSVImporter.isElementsFileName and the others). The prefix
// of the file names, which the user typed for a model, is kept for the user's session only (#301,
// browserStorage.ts).

import { pathSegment } from '@webarchi/app-api-client';
import { safeFileName } from '@webarchi/core';

import { readStoredJson, writeStoredJson } from '../browserStorage.ts';
import { download } from '../download.ts';

export const CSV_DELIMITERS = ['comma', 'semicolon', 'tab'] as const;
export type CsvDelimiterName = (typeof CSV_DELIMITERS)[number];

export const CSV_ENCODINGS = ['UTF-8', 'UTF-8 BOM', 'ANSI'] as const;
export type CsvEncodingName = (typeof CSV_ENCODINGS)[number];

export interface CsvExportOptions {
  readonly delimiter: CsvDelimiterName;
  readonly prefix: string;
  readonly encoding: CsvEncodingName;
  readonly stripNewlines: boolean;
  readonly excelCompatible: boolean;
}

const DEFAULTS: CsvExportOptions = {
  delimiter: 'comma',
  prefix: '',
  encoding: 'UTF-8',
  stripNewlines: false,
  excelCompatible: false,
};

export function csvExportOptions(): CsvExportOptions {
  const stored = readStoredJson('csvExport');
  if (typeof stored !== 'object' || stored === null) {
    return DEFAULTS;
  }
  const value = stored as Partial<Record<keyof CsvExportOptions, unknown>>;
  return {
    delimiter: CSV_DELIMITERS.includes(value.delimiter as CsvDelimiterName)
      ? (value.delimiter as CsvDelimiterName)
      : DEFAULTS.delimiter,
    prefix: typeof value.prefix === 'string' ? value.prefix : DEFAULTS.prefix,
    encoding: CSV_ENCODINGS.includes(value.encoding as CsvEncodingName)
      ? (value.encoding as CsvEncodingName)
      : DEFAULTS.encoding,
    stripNewlines: value.stripNewlines === true,
    excelCompatible: value.excelCompatible === true,
  };
}

export function setCsvExportOptions(options: CsvExportOptions): void {
  // A browser without storage forgets them.
  writeStoredJson('csvExport', options);
}

/** The names of the three files with a prefix, as the dialog's "Output Files" shows them. */
export function csvFileNames(prefix: string): readonly string[] {
  return ['elements', 'relations', 'properties'].map((name) => `${prefix}${name}.csv`);
}

export function csvExportUrl(modelId: string, options: CsvExportOptions): string {
  const query = new URLSearchParams({
    format: 'csv',
    delimiter: options.delimiter,
    prefix: options.prefix.trim(),
    encoding: options.encoding,
    stripNewlines: String(options.stripNewlines),
    excel: String(options.excelCompatible),
  });
  return `/api/models/${pathSegment(modelId, 'modelId')}/export?${query.toString()}`;
}

/** Asks the app-api for the zip of the three files and saves it. */
export async function exportCsvFiles(
  modelId: string,
  modelName: string,
  options: CsvExportOptions,
): Promise<void> {
  const response = await fetch(csvExportUrl(modelId, options), {
    headers: { accept: 'application/zip, application/json' },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: unknown };
    throw new Error(
      typeof body.message === 'string' ? body.message : `HTTP ${String(response.status)}`,
    );
  }
  download(await response.blob(), `${safeFileName(modelName, 'model')}.zip`);
}

/** Which of the three files a file is, by Archi's rule: its base name ends with the kind. */
export function csvFileKind(fileName: string): 'elements' | 'relations' | 'properties' | undefined {
  const dot = fileName.lastIndexOf('.');
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  for (const kind of ['elements', 'relations', 'properties'] as const) {
    if (base.endsWith(kind)) {
      return kind;
    }
  }
  return undefined;
}
