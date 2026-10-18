// Validates an exchange file against the XSDs of the format, as Archi's XMLValidator does before
// every import and, by default, after every export. Ported from Archi (MIT, see
// THIRD_PARTY_NOTICES.md):
//   org.opengroup.archimate.xmlexchange/…/XMLValidator.java   the schemas, the local copy of
//                                                              xml.xsd, and the tolerated errors
//
// Archi builds one schema of the Diagram XSD and the Dublin Core XSD and resolves the W3C's
// xml.xsd to its local copy. libxml2 (through xmllint-wasm) takes one schema, so a schema that
// imports both namespaces stands in for the pair, and the locations of xml.xsd become the local
// file. As in Archi, an element of an unknown namespace where the format allows any ("the matching
// wildcard is strict, but no declaration can be found") is not an error.

import { validateXML } from 'xmllint-wasm';

import { EXCHANGE_XSD_FILES } from '../generated/exchange-xsd.ts';
import { ARCHIMATE3_NAMESPACE, DC_NAMESPACE } from './globals.ts';

export interface ExchangeValidationIssue {
  readonly message: string;
  /** The line of the file, from 1, when the validator names one. */
  readonly line?: number;
}

export interface ExchangeValidation {
  readonly valid: boolean;
  readonly issues: readonly ExchangeValidationIssue[];
}

const ENTRY_SCHEMA = 'exchange.xsd';
const FILE_NAME = 'model.xml';

const ENTRY_SCHEMA_TEXT = `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:import namespace="${ARCHIMATE3_NAMESPACE}" schemaLocation="archimate3_Diagram.xsd"/>
  <xs:import namespace="${DC_NAMESPACE}" schemaLocation="dc.xsd"/>
</xs:schema>
`;

/** The schemas with xml.xsd at its local name, as Archi's ResourceResolver resolves it. */
const SCHEMAS = EXCHANGE_XSD_FILES.map((schema) => ({
  fileName: schema.fileName,
  contents: schema.contents
    .replaceAll('"http://www.w3.org/2001/xml.xsd"', '"xml.xsd"')
    .replaceAll('"http://www.w3.org/2001/03/xml.xsd"', '"xml.xsd"'),
}));

/** libxml2's message for an element of an unknown namespace in a strict wildcard. */
const STRICT_WILDCARD =
  'No matching global element declaration available, but demanded by the strict wildcard';

/** 16 MiB pages of WebAssembly memory up to 2 GiB, enough for a model at the capacity budget. */
const MAX_MEMORY_PAGES = 32768;

/** Whether the text of an exchange file is valid against the XSDs of the format. */
export async function validateExchangeXml(text: string): Promise<ExchangeValidation> {
  const result = await validateXML({
    xml: { fileName: FILE_NAME, contents: text },
    schema: { fileName: ENTRY_SCHEMA, contents: ENTRY_SCHEMA_TEXT },
    preload: SCHEMAS,
    maxMemoryPages: MAX_MEMORY_PAGES,
  });
  const issues = result.errors
    .filter((error) => !error.message.includes(STRICT_WILDCARD))
    .map((error) => {
      const message = error.message.replace(/^(Schemas validity error|parser error)\s*:\s*/, '');
      return error.loc?.fileName !== FILE_NAME
        ? { message }
        : { message, line: error.loc.lineNumber };
    });
  if (result.valid || (issues.length === 0 && result.errors.length > 0)) {
    return { valid: true, issues: [] };
  }
  return {
    valid: false,
    issues: issues.length > 0 ? issues : [{ message: 'The file could not be validated.' }],
  };
}
