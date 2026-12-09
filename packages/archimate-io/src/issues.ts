// The problems that reading a .archimate file can report, following Archi's split into
// catastrophic errors that reject the file and acceptable problems that it reports
// (ModelCompatibility.isCatastrophicException).

/** Problems that reject the file. */
export const ARCHIMATE_ERROR_CODES = [
  /** The text is not well-formed XML, has a DOCTYPE, or cannot be decoded. */
  'XmlError',
  /**
   * The elements nest deeper than WebArchi reads (`MAX_XML_DEPTH`). A refusal that is WebArchi's
   * own: Archi, which reads a trusted local file, has no such limit.
   */
  'NestingTooDeep',
  /**
   * A zip archive that unpacks to more than the reader's limit (`maxUnpackedBytes`, issue #294),
   * or whose directory declares more entries than the reader takes (`MAX_ARCHIVE_ENTRIES`, issue
   * #358). WebArchi's own refusal too, made before any entry is unpacked. Archi has no such limit.
   */
  'ArchiveTooLarge',
  /**
   * A zip archive that cannot be read, has no model.xml, or has a compressed entry whose stream
   * holds more than the entry declares (issue #358).
   */
  'ArchiveError',
  /** The root element is a known class, but not a model. */
  'NotAModel',
  /** An element uses a namespace other than Archi's, for example a canvas model. */
  'UnknownPackage',
  /** An element names a class that does not exist or is abstract. */
  'UnknownClass',
  /** A reference names an ID that no object has. */
  'UnresolvedReference',
] as const;

/** Problems that are reported while the file is still read. */
export const ARCHIMATE_WARNING_CODES = [
  /** An attribute or element that the class does not have; it is left out. */
  'UnknownFeature',
  /**
   * Text directly in the element of an object, other than white space; it is left out. Archi
   * leaves it out without a word (issue #326).
   */
  'UnexpectedText',
  /** A value that cannot be read, or an object or reference of the wrong class; it is left out. */
  'IllegalValue',
  /** The model was saved by a later version of Archi than the one WebArchi follows. */
  'LaterModelVersion',
  /** An image path of the model has no image in the file (Archi then shows no image). */
  'MissingImage',
] as const;

export type ArchimateErrorCode = (typeof ARCHIMATE_ERROR_CODES)[number];
export type ArchimateWarningCode = (typeof ARCHIMATE_WARNING_CODES)[number];
export type ArchimateIssueCode = ArchimateErrorCode | ArchimateWarningCode;

const WARNING_CODES: ReadonlySet<ArchimateIssueCode> = new Set(ARCHIMATE_WARNING_CODES);
/** The refusals that are WebArchi's own limits, where Archi may well open the file. */
const OWN_LIMIT_CODES: ReadonlySet<ArchimateIssueCode> = new Set([
  'NestingTooDeep',
  'ArchiveTooLarge',
]);

/** Whether a problem rejects the file (`error`) or is only reported (`warning`). */
export function issueSeverity(code: ArchimateIssueCode): 'error' | 'warning' {
  return WARNING_CODES.has(code) ? 'warning' : 'error';
}

export interface ArchimateIssue {
  readonly code: ArchimateIssueCode;
  readonly severity: 'error' | 'warning';
  readonly message: string;
  /** Line and column in the XML where the problem was found, when known (1-based line). */
  readonly line?: number;
  readonly column?: number;
}

/** Thrown when a file cannot be read; `issues` holds every error and warning found. */
export class ArchimateParseError extends Error {
  readonly issues: readonly ArchimateIssue[];

  constructor(issues: readonly ArchimateIssue[]) {
    super(
      issues
        .filter((issue) => issue.severity === 'error')
        .map((issue) => issue.message)
        .join('\n'),
    );
    this.name = 'ArchimateParseError';
    this.issues = issues;
  }

  /**
   * The sentence of a refusal that is WebArchi's own, when the file was refused for nothing else:
   * its one error is the limit on nesting, on the unpacked size, or on the entries of an archive,
   * so Archi may well open the file. A caller answers this sentence then, and otherwise that the file is no model that Archi
   * opens. A file with another error too, which Archi refuses as well, has none.
   */
  get ownLimitMessage(): string | undefined {
    const errors = this.issues.filter((issue) => issue.severity === 'error');
    const [only] = errors;
    return errors.length === 1 && only !== undefined && OWN_LIMIT_CODES.has(only.code)
      ? only.message
      : undefined;
  }
}
