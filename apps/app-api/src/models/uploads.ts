/**
 * The reading of an uploaded file into a model, as the imports take it (issue #358): the import of
 * a model (an `.archimate` file, an exchange file, or a template), the import of a template, and
 * the import into a model. It detects the format, unpacks the archive, reads the XML, runs the
 * compatibility handlers and Archi's model checker, and keeps the images that the model uses:
 * everything of an import that depends on the file alone; and it applies the CSV files of an
 * import into a model to a copy of the target (issue #446). It runs in the reading process
 * (`file-reading.ts`), off the thread of the requests; what it returns travels back by the engine's
 * structured clone, and a refusal as an {@link UploadRefusal}.
 */

import {
  ArchimateParseError,
  decodeXml,
  imagePathsOf,
  isZip,
  loadArchimateFile,
  NESTING_TOO_DEEP_MESSAGE,
  objectNestingProblem,
  type ArchimateIssue,
} from '@webarchi/archimate-io';
import {
  checkModel,
  RelationshipsMatrix,
  type ArchimateModel,
  type ModelCheckIssue,
  type RelationshipMatrixTable,
  type RelationshipType,
} from '@webarchi/core';
import { modelTripleCount } from '@webarchi/model-rdf';
import {
  applyCsv,
  CsvParseError,
  ExchangeImportError,
  isExchangeXml,
  isTemplateFile,
  modelFromTemplate,
  nestsTooDeep,
  parseExchangeXml,
  readTemplate,
  TemplateReadError,
  validateExchangeXml,
  XmlReadError,
  type CsvFiles,
  type TemplateManifest,
} from '@webarchi/exchange';

/** The formats of a file that an import reads. */
export const IMPORT_FORMATS = ['archimate', 'exchange', 'template'] as const;
export type ImportFormat = (typeof IMPORT_FORMATS)[number];

/** A problem or warning about the file or the model. */
export interface ImportIssue {
  readonly code: string;
  readonly message: string;
  readonly objectId?: string;
  readonly line?: number;
  readonly column?: number;
}

/** Archi's message when the copy of a model fails the model checker (SaveArchimateModelAsTemplateWizard_4). */
export const TEMPLATE_MODEL_CHECK_MESSAGE = 'Error in model! Please check the error log.';

export type UploadRefusalCode =
  /** The file is no model or template that Archi opens, or passes a limit of WebArchi's own. */
  | 'InvalidFile'
  /** Archi's model checker finds problems in the model; Archi would not save it. */
  | 'ModelCheckFailed'
  /** The model maps to more triples than the capacity budget of a model. */
  | 'ModelAboveCapacity'
  /** The reading did not finish within its budget of time (`file-reading.ts`). */
  | 'FileReadTimeout'
  /** The reading took more memory than it may. */
  | 'FileReadOutOfMemory'
  /** The reading was not begun in time, behind the reading of other files. */
  | 'FileReadBusy';

/** An uploaded file that is refused, with the problems found; each import answers it its own way. */
export class UploadRefusal extends Error {
  override readonly name = 'UploadRefusal';
  readonly code: UploadRefusalCode;
  readonly issues: readonly ImportIssue[];
  /** The name of the model with the problems, for `ModelCheckFailed`. */
  readonly model: string | undefined;

  constructor(
    code: UploadRefusalCode,
    message: string,
    issues: readonly ImportIssue[] = [],
    model?: string,
  ) {
    super(message);
    this.code = code;
    this.issues = issues;
    this.model = model;
  }
}

function toIssue(issue: ArchimateIssue | ModelCheckIssue): ImportIssue {
  return {
    code: issue.code,
    message: issue.message,
    ...('objectId' in issue ? { objectId: issue.objectId } : {}),
    ...('line' in issue ? { line: issue.line } : {}),
    ...('column' in issue ? { column: issue.column } : {}),
  };
}

/** The most problems or warnings of a file that an answer lists. */
export const MAX_ISSUES = 100;

/**
 * The first {@link MAX_ISSUES} problems or warnings, and then one that says how many more there
 * are (`IssuesNotListed`). A file of some kilobytes can hold millions of them, one for each of its
 * elements, which would travel back from the reading process and into the answer, on the thread
 * of the requests, in seconds (issue #358). Of a list that is cut, the errors come first, so that
 * the answer names what refused the file.
 */
function listed<Issue extends object>(
  issues: readonly Issue[],
  kind: 'problems' | 'warnings',
  toImportIssue: (issue: Issue) => ImportIssue,
): ImportIssue[] {
  const isError = (issue: Issue) => 'severity' in issue && issue.severity === 'error';
  const ordered =
    issues.length > MAX_ISSUES
      ? [...issues.filter(isError), ...issues.filter((issue) => !isError(issue))]
      : issues;
  const shown = ordered.slice(0, MAX_ISSUES).map(toImportIssue);
  const more = issues.length - shown.length;
  return more > 0
    ? [
        ...shown,
        { code: 'IssuesNotListed', message: `${String(more)} more ${kind} are not listed` },
      ]
    : shown;
}

/** The language whose texts an exchange import takes, where Archi takes its locale's. */
const EXCHANGE_IMPORT_LANGUAGE = 'en';

const MODEL_CHECK_MESSAGE =
  "Archi's model checker finds problems in the model, so Archi would not save it";

/**
 * The format of a file by its content: an archive with a manifest and no model.xml is a template,
 * any other archive an `.archimate` file with images, XML whose root is the exchange format's
 * `model` an exchange file, anything else is read as `.archimate`.
 */
export function importFormatOf(bytes: Uint8Array): ImportFormat {
  if (isZip(bytes)) {
    return isTemplateFile(bytes) ? 'template' : 'archimate';
  }
  try {
    return isExchangeXml(decodeXml(bytes)) ? 'exchange' : 'archimate';
  } catch {
    // Not text at all: the .archimate reader refuses it with its reason.
    return 'archimate';
  }
}

/**
 * The model of an exchange file, as Archi imports one (XMLExchangeImportHandler): validated
 * against the XSDs of the format first, then read.
 */
function readExchangeFile(bytes: Uint8Array): ArchimateModel {
  let text: string;
  try {
    text = decodeXml(bytes);
  } catch (error: unknown) {
    throw new UploadRefusal('InvalidFile', 'The file is no Open Exchange file', [
      { code: 'XmlError', message: error instanceof Error ? error.message : String(error) },
    ]);
  }
  // A file that nests too deep is refused for it in the words of a model file, before the
  // validation, whose library refuses the same depth in its own words (issue #360).
  if (nestsTooDeep(text)) {
    throw new UploadRefusal('InvalidFile', NESTING_TOO_DEEP_MESSAGE, [
      { code: 'NestingTooDeep', message: NESTING_TOO_DEEP_MESSAGE },
    ]);
  }
  const validation = validateExchangeXml(text);
  if (!validation.valid) {
    throw new UploadRefusal(
      'InvalidFile',
      'The file is not valid against the XSDs of the Open Exchange format',
      listed(validation.issues, 'problems', (issue) => ({
        code: 'SchemaViolation',
        message: issue.message,
        ...(issue.line === undefined ? {} : { line: issue.line }),
      })),
    );
  }
  try {
    return parseExchangeXml(text, { language: EXCHANGE_IMPORT_LANGUAGE });
  } catch (error: unknown) {
    if (error instanceof ExchangeImportError) {
      throw new UploadRefusal('InvalidFile', 'The file is no model that Archi imports', [
        {
          code: 'ExchangeError',
          message: error.message,
          ...(error.line === undefined ? {} : { line: error.line }),
        },
      ]);
    }
    // What the reader itself refuses and the validation let through, such as a DOCTYPE, which
    // the XSDs do not see: a refusal of the file, never a failure of the app-api. (A file that
    // nests too deep does not get here: it is refused before the validation.)
    if (error instanceof XmlReadError) {
      throw new UploadRefusal('InvalidFile', 'The file is no Open Exchange file', [
        {
          code: 'XmlError',
          message: error.message,
          ...(error.line === undefined ? {} : { line: error.line }),
        },
      ]);
    }
    throw error;
  }
}

/** The images of a model that it uses, as Archi keeps them when it saves the model. */
function usedImages(
  model: ArchimateModel,
  images: ReadonlyMap<string, Uint8Array>,
): Map<string, Uint8Array> {
  const used = new Map<string, Uint8Array>();
  for (const path of imagePathsOf(model)) {
    const bytes = images.get(path);
    if (bytes !== undefined) {
      used.set(path, bytes);
    }
  }
  return used;
}

export interface UploadOptions {
  /**
   * The most bytes that an uploaded archive may unpack to: its model and its images, or the
   * entries of a template and then the model file inside it, each archive on its own (ADR-0010,
   * issue #294).
   */
  readonly maxUnpackedBytes: number;
  /**
   * The capacity of the store that the import writes to (`ModelStore.capacity`: the capacity
   * budget, or HealthyData's own limit where it is lower): a model whose triples are more is
   * refused where it is read, so that it does not travel back to the thread of the requests, which
   * would map it, and for an import into a model merge it, before the store refused it (issue
   * #358). Without it only the store checks its capacity.
   */
  readonly tripleBudget?: number;
}

/**
 * Refuses a model whose triples, with those of the images that it uses, are more than the capacity
 * budget, counted as the mapping would give them (`modelTripleCount`), also of a model that the
 * mapping refuses for something else, which the import refuses afterwards, and with every entry of
 * a list of connections that the mapping leaves out, which the import into a model runs over. The work that the
 * thread of the requests does with the model follows its objects: the import of a model or a
 * template maps it, and the import into a model runs Archi's importer over all of the file's
 * objects, which grows faster than they do, whatever the model that it gives (issue #447). So the
 * import into a model is refused for the file's own count, also without "Update existing objects",
 * where the model that it gives keeps the target's objects and may hold fewer triples. The CSV
 * import into a model (`readCsvSource`) is refused so too, naming its model in the message
 * (`subject`; issue #446).
 */
function refuseAboveCapacity(
  model: ArchimateModel,
  images: ReadonlyMap<string, Uint8Array>,
  tripleBudget: number | undefined,
  subject = 'The model of the file',
): void {
  if (tripleBudget === undefined) {
    return;
  }
  const triples = modelTripleCount(model, images);
  if (triples > tripleBudget) {
    throw new UploadRefusal(
      'ModelAboveCapacity',
      `${subject} has ${String(triples)} triples; a dataset holds at most ` +
        `${String(tripleBudget)} in all`,
    );
  }
}

/** Refuses a model whose objects lie deeper than an edit may put them (issue #360). */
function refuseTooDeep(model: ArchimateModel): void {
  const tooDeep = objectNestingProblem(model);
  if (tooDeep !== undefined) {
    throw new UploadRefusal('InvalidFile', tooDeep, [{ code: 'NestingTooDeep', message: tooDeep }]);
  }
}

/** The model of an uploaded file for a new model, with what the import reports of it. */
export interface ModelUpload {
  readonly model: ArchimateModel;
  /** The images that the model uses. */
  readonly images: Map<string, Uint8Array>;
  /** Problems that did not stop the import, such as an unknown attribute or a missing image. */
  readonly warnings: readonly ImportIssue[];
  /** The compatibility handlers that converted an older model, in the order they ran. */
  readonly compatibilityHandlers: readonly string[];
}

/**
 * The model of a file for a new model (`POST /api/models/import`): an exchange file as Archi
 * imports one, a template's model with new IDs and the name "(new) <name>", as Archi's Open... of
 * New Model From Template (without keeping the template), or an `.archimate` file as Archi opens
 * it. A model with problems of Archi's model checker is refused, because Archi would not save it.
 */
export function readModelUpload(
  bytes: Uint8Array,
  options: UploadOptions & { readonly format?: ImportFormat },
): ModelUpload {
  const format = options.format ?? importFormatOf(bytes);
  if (format === 'exchange') {
    const model = readExchangeFile(bytes);
    const problems = checkModel(model);
    if (problems.length > 0) {
      throw new UploadRefusal(
        'ModelCheckFailed',
        MODEL_CHECK_MESSAGE,
        listed(problems, 'problems', toIssue),
        model.name,
      );
    }
    refuseTooDeep(model);
    refuseAboveCapacity(model, new Map(), options.tripleBudget);
    return { model, images: new Map(), warnings: [], compatibilityHandlers: [] };
  }
  let modelBytes = bytes;
  if (format === 'template') {
    try {
      modelBytes = readTemplate(bytes, { maxUnpackedBytes: options.maxUnpackedBytes }).modelFile;
    } catch (error: unknown) {
      if (error instanceof TemplateReadError) {
        throw new UploadRefusal('InvalidFile', error.message, [
          { code: error.code, message: error.message },
        ]);
      }
      throw error;
    }
  }
  let file;
  try {
    file = loadArchimateFile(modelBytes, { maxUnpackedBytes: options.maxUnpackedBytes });
  } catch (error: unknown) {
    if (error instanceof ArchimateParseError) {
      throw new UploadRefusal(
        'InvalidFile',
        error.ownLimitMessage ?? 'The file is no model that Archi opens',
        listed(error.issues, 'problems', toIssue),
      );
    }
    throw error;
  }
  if (file.modelCheck.length > 0) {
    throw new UploadRefusal(
      'ModelCheckFailed',
      MODEL_CHECK_MESSAGE,
      listed(file.modelCheck, 'problems', toIssue),
      file.model.name,
    );
  }
  const model = format === 'template' ? modelFromTemplate(file.model) : file.model;
  const images = usedImages(model, file.images);
  refuseTooDeep(model);
  refuseAboveCapacity(model, images, options.tripleBudget);
  return {
    model,
    images,
    warnings: listed(file.warnings, 'warnings', toIssue),
    compatibilityHandlers: file.compatibilityHandlers,
  };
}

/** The template of an uploaded `.architemplate` file, its model opened and checked. */
export interface TemplateUpload {
  readonly manifest: TemplateManifest;
  readonly model: ArchimateModel;
  /** The images that the model uses. */
  readonly images: Map<string, Uint8Array>;
  /** The thumbnails by their number, in the order of the archive. */
  readonly thumbnails: Map<number, Uint8Array>;
}

/**
 * The template of a file for a new template (`POST /api/templates/import`): its manifest, its
 * thumbnails, and its model, opened as Archi opens a `.archimate` file, which passes Archi's model
 * checker and whose objects lie no deeper than an edit may put them, as a model's (issue #360).
 */
export function readTemplateUpload(bytes: Uint8Array, options: UploadOptions): TemplateUpload {
  let template;
  try {
    template = readTemplate(bytes, { maxUnpackedBytes: options.maxUnpackedBytes });
  } catch (error: unknown) {
    if (error instanceof TemplateReadError) {
      throw new UploadRefusal('InvalidFile', error.message, [
        { code: error.code, message: error.message },
      ]);
    }
    throw error;
  }
  let file;
  try {
    file = loadArchimateFile(template.modelFile, { maxUnpackedBytes: options.maxUnpackedBytes });
  } catch (error: unknown) {
    if (error instanceof ArchimateParseError) {
      throw new UploadRefusal(
        'InvalidFile',
        error.ownLimitMessage ?? 'The model of the template is no model that Archi opens',
        listed(error.issues, 'problems', ({ code, message }) => ({ code, message })),
      );
    }
    throw error;
  }
  if (file.modelCheck.length > 0) {
    throw new UploadRefusal(
      'ModelCheckFailed',
      TEMPLATE_MODEL_CHECK_MESSAGE,
      listed(file.modelCheck, 'problems', ({ code, message }) => ({ code, message })),
    );
  }
  refuseTooDeep(file.model);
  const images = usedImages(file.model, file.images);
  refuseAboveCapacity(file.model, images, options.tripleBudget);
  return {
    manifest: template.manifest,
    model: file.model,
    images,
    thumbnails: new Map(template.thumbnails),
  };
}

/** The model and the images of a file to import into a model (`importModel`). */
export interface SourceUpload {
  readonly model: ArchimateModel;
  /** Every image of the file: the import keeps those that the model it gives uses. */
  readonly images: Map<string, Uint8Array>;
}

/** An `.archimate` file to import into a model, opened as Archi opens it. */
export function readSourceUpload(bytes: Uint8Array, options: UploadOptions): SourceUpload {
  let file;
  try {
    file = loadArchimateFile(bytes, { maxUnpackedBytes: options.maxUnpackedBytes });
  } catch (error: unknown) {
    if (error instanceof ArchimateParseError) {
      throw new UploadRefusal(
        'InvalidFile',
        error.ownLimitMessage ?? 'The file is no model that Archi opens',
        listed(error.issues, 'problems', (issue) => ({
          code: issue.code,
          message: issue.message,
          ...(issue.line === undefined ? {} : { line: issue.line }),
          ...(issue.column === undefined ? {} : { column: issue.column }),
        })),
      );
    }
    throw error;
  }
  refuseAboveCapacity(file.model, usedImages(file.model, file.images), options.tripleBudget);
  return { model: file.model, images: new Map(file.images) };
}

/**
 * The relationship rules that the CSV import checks relationships with, as they cross to the
 * reading process: the table of the installed matrix and its key letters, as a matrix's private
 * fields do not cross a structured clone (`RelationshipsMatrix.table`).
 */
export interface CsvRules {
  readonly table: RelationshipMatrixTable;
  readonly keyLetters: Readonly<Record<string, RelationshipType>>;
}

/** The rules of a matrix as they cross to the reading process. */
export function csvRulesOf(matrix: RelationshipsMatrix): CsvRules {
  return { table: matrix.table(), keyLetters: Object.fromEntries(matrix.getRelationKeyMap()) };
}

/** The model that the CSV import imports into its target (`importCsv` of the exchange package). */
export interface CsvSource {
  readonly model: ArchimateModel;
}

/**
 * Archi's three CSV files applied to a copy of the target without its views (`applyCsv`), the
 * model that the operation `importCsv` then imports into the target with update-all, as Archi's
 * importer does (issue #446). The files are texts of up to the limit on a request, which the
 * importer parses and applies with work that grows with them, so this runs in the reading process
 * (`file-reading.ts`), as the reading of a file does; the merge into the target stays on the thread
 * of the requests, as for the import of a model file. A file that Archi refuses is refused with
 * its message (`InvalidFile`, the problem `CsvError`), and a model above the capacity budget with
 * `ModelAboveCapacity`: the copy holds the target's concepts and folders and what the files add,
 * all of which the import keeps, so the model that it would give holds more.
 */
export function readCsvSource(
  target: ArchimateModel,
  files: CsvFiles,
  options: { readonly rules?: CsvRules; readonly tripleBudget?: number },
): CsvSource {
  const { rules } = options;
  let model;
  try {
    model = applyCsv(target, files, {
      ...(rules === undefined
        ? {}
        : { matrix: new RelationshipsMatrix(rules.table, rules.keyLetters) }),
    });
  } catch (error: unknown) {
    if (error instanceof CsvParseError) {
      throw new UploadRefusal('InvalidFile', error.message, [
        { code: 'CsvError', message: error.message },
      ]);
    }
    throw error;
  }
  refuseAboveCapacity(
    model,
    new Map(),
    options.tripleBudget,
    'The model with the CSV files applied',
  );
  return { model };
}
