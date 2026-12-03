// The problems that reading a .archimate file can report, following Archi's split into
// catastrophic errors that reject the file and acceptable problems that it reports
// (ModelCompatibility.isCatastrophicException).

/** Problems that reject the file. */
export const ARCHIMATE_ERROR_CODES = [
  /** The text is not well-formed XML, has a DOCTYPE, or cannot be decoded. */
  'XmlError',
  /**
   * The elements nest deeper than WebArchi reads (`MAX_XML_DEPTH`). The one refusal that is
   * WebArchi's own: Archi, which reads a trusted local file, has no such limit.
   */
  'NestingTooDeep',
  /** A zip archive that cannot be read, is too large, or has no model.xml. */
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
   * its one error is the limit on nesting, so Archi may well open the file. A caller answers this
   * sentence then, and otherwise that the file is no model that Archi opens. A file with another
   * error too, which Archi refuses as well, has none.
   */
  get ownLimitMessage(): string | undefined {
    const errors = this.issues.filter((issue) => issue.severity === 'error');
    const [only] = errors;
    return errors.length === 1 && only?.code === 'NestingTooDeep' ? only.message : undefined;
  }
}
