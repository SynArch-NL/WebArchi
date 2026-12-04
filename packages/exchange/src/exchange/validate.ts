// Validates an exchange file against the XSDs of the format, as Archi's XMLValidator does before
// every import and, by default, after every export. Ported from Archi (MIT, see
// THIRD_PARTY_NOTICES.md):
//   org.opengroup.archimate.xmlexchange/…/XMLValidator.java   the schemas, the local copy of
//                                                              xml.xsd, and the tolerated errors
//
// Archi builds one schema of the Diagram XSD and the Dublin Core XSD and resolves the W3C's
// xml.xsd to its local copy. libxml2 (through libxml2-wasm) takes one schema, so a schema that
// imports both namespaces stands in for the pair, and the locations of xml.xsd become the local
// file, which an input provider serves from memory. The schema is compiled once and kept. As in
// Archi, an element of an unknown namespace where the format allows any ("the matching wildcard
// is strict, but no declaration can be found") is not an error.
//
// Deviation from Archi: Archi's validator has no error handler, so Java stops at the first error,
// and when that is the error of the strict wildcard, which Archi tolerates, nothing after it is
// validated. libxml2 reports every error, and only the wildcard's are tolerated, so a file with
// such an element and a later error is refused here where Archi accepts it.
//
// What the library raises for a file (libxml2-wasm 0.7.2; issue #326):
// - the parsing raises `XmlParseError`, a subclass of `XmlLibError`, for every document that it
//   refuses. Its base class `XmlError` comes there only from the library's own accessors
//   ("Access with null pointer") and for an option that this call never passes, so it is no
//   verdict on the file and is thrown on;
// - the validation raises `XmlValidateError`, also an `XmlLibError`, with the violations. For a
//   document that libxml2 cannot validate at all, such as one whose DOCTYPE declares an entity
//   that the text uses, it raises the base class with the one message of
//   `UNPROCESSABLE_MESSAGE`, without details. That is the verdict "the file cannot be
//   validated". libxml2 gives the same answer for a failure of its own there, which the library
//   does not tell apart; any other base error is thrown on.
// Archi refuses every DOCTYPE before it validates (JDOMUtils, `disallow-doctype-decl`); here the
// reader does, after the validation (xml/read.ts), so a DOCTYPE that libxml2 can validate past
// is refused there.

import {
  ParseOption,
  XmlBufferInputProvider,
  XmlDocument,
  XmlError,
  XmlLibError,
  XsdValidator,
  xmlRegisterInputProvider,
  type ErrorDetail,
} from 'libxml2-wasm';

import { EXCHANGE_XSD_FILES } from '../generated/exchange-xsd.ts';
import { ARCHIMATE3_NAMESPACE, DC_NAMESPACE } from './globals.ts';

/** The TextEncoder of browsers and Node (no DOM or Node types in this package). */
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}

export interface ExchangeValidationIssue {
  readonly message: string;
  /** The line of the file, from 1, when the validator names one. */
  readonly line?: number;
}

export interface ExchangeValidation {
  readonly valid: boolean;
  readonly issues: readonly ExchangeValidationIssue[];
}

/** The schema that imports both namespaces, under a name that no other file uses. */
const ENTRY_SCHEMA = 'webarchi-exchange-entry.xsd';

const ENTRY_SCHEMA_TEXT = `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:import namespace="${ARCHIMATE3_NAMESPACE}" schemaLocation="archimate3_Diagram.xsd"/>
  <xs:import namespace="${DC_NAMESPACE}" schemaLocation="dc.xsd"/>
</xs:schema>
`;

/** libxml2's message for an element of an unknown namespace in a strict wildcard. */
const STRICT_WILDCARD =
  'No matching global element declaration available, but demanded by the strict wildcard';

/** Line numbers above 65,535 as they are; no network and no external entities. */
const PARSE_OPTIONS: number =
  ParseOption.XML_PARSE_BIG_LINES | ParseOption.XML_PARSE_NONET | ParseOption.XML_PARSE_NO_XXE;

let validator: XsdValidator | undefined;

/** The compiled schema, made on first use. */
function compiledSchema(): XsdValidator {
  if (validator === undefined) {
    const encoder = new TextEncoder();
    const files: Record<string, Uint8Array> = {};
    for (const schema of EXCHANGE_XSD_FILES) {
      // The location of the W3C's xml.xsd becomes the local copy, as Archi's ResourceResolver.
      files[schema.fileName] = encoder.encode(
        schema.contents
          .replaceAll('"http://www.w3.org/2001/xml.xsd"', '"xml.xsd"')
          .replaceAll('"http://www.w3.org/2001/03/xml.xsd"', '"xml.xsd"'),
      );
    }
    xmlRegisterInputProvider(new XmlBufferInputProvider(files));
    const schemaDocument = XmlDocument.fromString(ENTRY_SCHEMA_TEXT, { url: ENTRY_SCHEMA });
    try {
      validator = XsdValidator.fromDoc(schemaDocument);
    } finally {
      schemaDocument.dispose();
    }
  }
  return validator;
}

function issuesOf(details: readonly ErrorDetail[]): ExchangeValidationIssue[] {
  return details
    .filter((detail) => !detail.message.includes(STRICT_WILDCARD))
    .map((detail) => {
      const message = detail.message.trim();
      return detail.line > 0 ? { message, line: detail.line } : { message };
    });
}

/** The message of the library's base error when libxml2 cannot validate a document at all. */
const UNPROCESSABLE_MESSAGE = 'Invalid input or internal error';

/** Whether an error of the validation says that libxml2 could not validate the document at all. */
function isUnprocessable(error: unknown): error is XmlError {
  return (
    error instanceof XmlError &&
    !(error instanceof XmlLibError) &&
    error.message === UNPROCESSABLE_MESSAGE
  );
}

/**
 * The verdict when libxml2 could not process the document at all and names no line, as for a
 * DOCTYPE with an entity that the text uses.
 */
function unprocessable(error: XmlError): ExchangeValidation {
  return {
    valid: false,
    issues: [{ message: `The file cannot be validated: ${error.message.trim()}` }],
  };
}

/** Whether the text of an exchange file is valid against the XSDs of the format. */
export function validateExchangeXml(text: string): ExchangeValidation {
  const schema = compiledSchema();
  let document: XmlDocument;
  try {
    document = XmlDocument.fromString(text, {
      // The options are flags, which libxml2 combines; the enum names each flag alone.
      // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-assignment
      option: PARSE_OPTIONS,
    });
  } catch (error: unknown) {
    if (error instanceof XmlLibError) {
      const issues = issuesOf(error.details);
      return {
        valid: false,
        issues: issues.length > 0 ? issues : [{ message: error.message.trim() }],
      };
    }
    throw error;
  }
  try {
    schema.validate(document);
    return { valid: true, issues: [] };
  } catch (error: unknown) {
    if (error instanceof XmlLibError) {
      const issues = issuesOf(error.details);
      return issues.length === 0 ? { valid: true, issues: [] } : { valid: false, issues };
    }
    if (isUnprocessable(error)) {
      return unprocessable(error);
    }
    throw error;
  } finally {
    document.dispose();
  }
}
