// The names and values of Archi's CSV files. Ported from Archi (MIT, see THIRD_PARTY_NOTICES.md):
//   com.archimatetool.csv/…/CSVConstants.java

export const MODEL_ELEMENTS_HEADER = ['ID', 'Type', 'Name', 'Documentation', 'Specialization'];
export const RELATIONSHIPS_HEADER = [
  'ID',
  'Type',
  'Name',
  'Documentation',
  'Source',
  'Target',
  'Specialization',
];
export const PROPERTIES_HEADER = ['ID', 'Key', 'Value'];

export const ELEMENTS_FILENAME = 'elements';
export const RELATIONS_FILENAME = 'relations';
export const PROPERTIES_FILENAME = 'properties';
export const FILE_EXTENSION = '.csv';

export const CRLF = '\r\n';
export const ARCHIMATE_MODEL_TYPE = 'ArchimateModel';

/** The delimiters of Archi's dialog: comma, semicolon, and tab. */
export const DELIMITERS = [',', ';', '\t'] as const;
export type CsvDelimiter = (typeof DELIMITERS)[number];

/** The encodings of Archi's dialog. ANSI is the platform's code page, Windows-1252 on Windows. */
export const ENCODINGS = ['UTF-8', 'UTF-8 BOM', 'ANSI'] as const;
export type CsvEncoding = (typeof ENCODINGS)[number];

/** The special properties of relationship and junction attributes. */
export const INFLUENCE_STRENGTH = 'Influence_Strength';
export const ACCESS_TYPE = 'Access_Type';
/** The access types by their value: Write 0 (the default), Read 1, Access 2, ReadWrite 3. */
export const ACCESS_TYPES = ['Write', 'Read', 'Access', 'ReadWrite'];
export const ASSOCIATION_DIRECTED = 'Directed';
export const JUNCTION_TYPE = 'Junction_Type';
export const JUNCTION_AND = 'And';
export const JUNCTION_OR = 'Or';

/** The name of one of the three files with a prefix (`createElementsFileName` and the others). */
export function csvFileName(prefix: string, base: string): string {
  return `${prefix}${base}${FILE_EXTENSION}`;
}
