// The export of a model as an Open Exchange file (iteration 17), with the options of Archi's export
// dialog (org.opengroup.archimate.xmlexchange/…/wizard/ExportToXMLPage.java and
// ExportToXMLPageMetadata.java; Archi's own code, MIT), kept per browser as Archi keeps them in its
// preferences: Include Folder Organization and Validate after export (both on by default), the
// language code (the browser's, else en), and the Dublin Core metadata. The app-api writes and
// validates the file; the browser saves it under the name the dialog gives. The metadata, which
// the user typed for a model, is kept for the user's session only (#301, browserStorage.ts).

import { pathSegment } from '@webarchi/app-api-client';
import { safeFileName } from '@webarchi/core';

import { readStoredJson, writeStoredJson } from '../browserStorage.ts';
import { download } from '../download.ts';
import { ISO_LANGUAGES } from './languages.ts';

/** The Dublin Core terms of the metadata, in the order of Archi's table. */
export const DUBLIN_CORE_TERMS = [
  'title',
  'creator',
  'subject',
  'description',
  'publisher',
  'contributor',
  'date',
  'type',
  'format',
  'identifier',
  'source',
  'language',
  'relation',
  'coverage',
  'rights',
] as const;

export type DublinCoreTerm = (typeof DUBLIN_CORE_TERMS)[number];

export interface ExchangeExportOptions {
  readonly organizations: boolean;
  readonly validate: boolean;
  readonly language: string;
  readonly metadata: Readonly<Record<DublinCoreTerm, string>>;
}

function emptyMetadata(): Record<DublinCoreTerm, string> {
  return Object.fromEntries(DUBLIN_CORE_TERMS.map((term) => [term, ''])) as Record<
    DublinCoreTerm,
    string
  >;
}

/** The browser's language when it is one of the codes, else en (Archi: the system's, else en). */
function defaultLanguage(): string {
  const code = (typeof navigator === 'undefined' ? '' : navigator.language)
    .slice(0, 2)
    .toLowerCase();
  return ISO_LANGUAGES.includes(code) ? code : 'en';
}

/** The options of the last export from this browser, or Archi's defaults. */
export function exchangeExportOptions(): ExchangeExportOptions {
  const defaults: ExchangeExportOptions = {
    organizations: true,
    validate: true,
    language: defaultLanguage(),
    metadata: emptyMetadata(),
  };
  const stored = readStoredJson('exchangeExport');
  if (typeof stored !== 'object' || stored === null) {
    return defaults;
  }
  const value = stored as Partial<Record<keyof ExchangeExportOptions, unknown>>;
  const metadata = emptyMetadata();
  if (typeof value.metadata === 'object' && value.metadata !== null) {
    for (const term of DUBLIN_CORE_TERMS) {
      const entry = (value.metadata as Record<string, unknown>)[term];
      if (typeof entry === 'string') {
        metadata[term] = entry;
      }
    }
  }
  return {
    organizations:
      typeof value.organizations === 'boolean' ? value.organizations : defaults.organizations,
    validate: typeof value.validate === 'boolean' ? value.validate : defaults.validate,
    language:
      typeof value.language === 'string' && ISO_LANGUAGES.includes(value.language)
        ? value.language
        : defaults.language,
    metadata,
  };
}

/** Keeps the options for the next export, as Archi stores its preferences on Finish. */
export function setExchangeExportOptions(options: ExchangeExportOptions): void {
  // A browser without storage forgets them, as a new installation of Archi would.
  writeStoredJson('exchangeExport', options);
}

/** The URL of the export of a model as an exchange file with the options. */
export function exchangeExportUrl(modelId: string, options: ExchangeExportOptions): string {
  const query = new URLSearchParams({
    format: 'exchange',
    organizations: String(options.organizations),
    validate: String(options.validate),
    language: options.language,
  });
  for (const term of DUBLIN_CORE_TERMS) {
    const value = options.metadata[term].trim();
    if (value !== '') {
      query.set(`dc.${term}`, value);
    }
  }
  return `/api/models/${pathSegment(modelId, 'modelId')}/export?${query.toString()}`;
}

/** A failed export, with the problems of the XSD validation when there are any. */
export class ExchangeExportError extends Error {
  readonly issues: readonly { readonly message: string; readonly line?: number }[];

  constructor(message: string, issues: ExchangeExportError['issues'] = []) {
    super(message);
    this.name = 'ExchangeExportError';
    this.issues = issues;
  }
}

/** The default file name of an export: the model's name with .xml, or exported.xml. */
export function exchangeFileName(modelName: string): string {
  return `${safeFileName(modelName, 'exported')}.xml`;
}

/** Asks the app-api for the exchange file and saves it under the file name. */
export async function exportExchangeFile(
  modelId: string,
  options: ExchangeExportOptions,
  fileName: string,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(exchangeExportUrl(modelId, options), {
      headers: { accept: 'application/xml, application/json' },
    });
  } catch (error: unknown) {
    throw new ExchangeExportError(error instanceof Error ? error.message : String(error));
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      message?: unknown;
      issues?: unknown;
    };
    const issues = Array.isArray(body.issues)
      ? (body.issues as { message?: unknown; line?: unknown }[]).map((issue) => ({
          message: typeof issue.message === 'string' ? issue.message : '',
          ...(typeof issue.line === 'number' ? { line: issue.line } : {}),
        }))
      : [];
    throw new ExchangeExportError(
      typeof body.message === 'string' ? body.message : `HTTP ${String(response.status)}`,
      issues,
    );
  }
  download(await response.blob(), fileName.trim());
}
