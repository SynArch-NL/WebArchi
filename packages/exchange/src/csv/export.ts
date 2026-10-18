// Writes a model as Archi's three CSV files, exactly as its exporter does. Ported from Archi (MIT,
// see THIRD_PARTY_NOTICES.md):
//   com.archimatetool.csv/…/export/CSVExporter.java
//
// elements.csv holds a row of the model and the elements of each top folder (and its sub-folders),
// sorted by class and then by name; relations.csv the relationships, sorted the same way;
// properties.csv the properties of the model and of every concept, in the model's order, with the
// attributes of influence, access, and association relationships and of junctions as special
// properties. Every field is quoted, CRLF separates the records, and no record ends the file.
// Views are not exported.
//
// The encodings are Archi's: UTF-8, UTF-8 with a byte order mark, and ANSI, which is the code page
// of the platform; WebArchi writes Windows-1252, ANSI on Windows, where a character that it lacks
// becomes "?", as Java writes an unmappable character.

import { zipSync, type Zippable } from 'fflate';

import {
  isElementType,
  isRelationshipType,
  visitModel,
  type ArchimateModel,
  type Folder,
  type ModelObject,
} from '@webarchi/core';

import {
  ACCESS_TYPE,
  ACCESS_TYPES,
  ARCHIMATE_MODEL_TYPE,
  ASSOCIATION_DIRECTED,
  CRLF,
  ELEMENTS_FILENAME,
  INFLUENCE_STRENGTH,
  JUNCTION_AND,
  JUNCTION_OR,
  JUNCTION_TYPE,
  MODEL_ELEMENTS_HEADER,
  PROPERTIES_FILENAME,
  PROPERTIES_HEADER,
  RELATIONSHIPS_HEADER,
  RELATIONS_FILENAME,
  csvFileName,
  type CsvDelimiter,
  type CsvEncoding,
} from './constants.ts';

export interface CsvExportOptions {
  readonly delimiter?: CsvDelimiter;
  /** The prefix of the three file names. */
  readonly prefix?: string;
  readonly encoding?: CsvEncoding;
  readonly stripNewlines?: boolean;
  readonly excelCompatible?: boolean;
}

/** A file of the export: its name and its bytes. */
export interface CsvFile {
  readonly name: string;
  readonly bytes: Uint8Array;
}

type Fields = Readonly<Record<string, unknown>>;

const ELEMENT_FOLDERS = [
  'strategy',
  'business',
  'application',
  'technology',
  'motivation',
  'implementation_migration',
  'other',
] as const;

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Whether a class is an ArchiMate concept (`IArchimateConcept`). */
function isConcept(eClass: string): boolean {
  return isElementType(eClass) || isRelationshipType(eClass);
}

/** The Writer of CSVExporter. */
export class CsvWriter {
  readonly #delimiter: string;
  readonly #stripNewlines: boolean;
  readonly #excelCompatible: boolean;

  constructor(options: CsvExportOptions = {}) {
    this.#delimiter = options.delimiter ?? ',';
    this.#stripNewlines = options.stripNewlines === true;
    this.#excelCompatible = options.excelCompatible === true;
  }

  /** `createHeader`. */
  header(fields: readonly string[]): string {
    return fields.map((field) => `"${field}"`).join(this.#delimiter);
  }

  /** `normalise`: newlines to spaces when stripped, tabs to spaces, quotes doubled. */
  normalise(value: string | undefined): string {
    let result = value ?? '';
    if (this.#stripNewlines) {
      result = result.replace(/\r\n|\r|\n/g, ' ');
    }
    return result.replaceAll('\t', ' ').replaceAll('"', '""');
  }

  /** `needsLeadingCharHack`: a leading space or zero, which Excel would lose. */
  needsLeadingCharHack(value: string | undefined): boolean {
    return (
      value !== undefined &&
      this.#excelCompatible &&
      (value.startsWith(' ') || value.startsWith('0'))
    );
  }

  /** `needsLeadingCharFormulaHack`: a leading =, +, -, or @, which Excel would take for a formula. */
  needsLeadingCharFormulaHack(value: string | undefined): boolean {
    return value !== undefined && this.#excelCompatible && /^[=+\-@]/.test(value);
  }

  /** `surroundWithQuotes`. */
  quote(value: string): string {
    if (this.needsLeadingCharHack(value)) {
      return `"=""${value}"""`;
    }
    return `"${this.needsLeadingCharFormulaHack(value) ? ` ${value}` : value}"`;
  }

  row(values: readonly string[]): string {
    return values.join(this.#delimiter);
  }

  /** `createModelRow`. */
  modelRow(model: ArchimateModel): string {
    return this.row([
      this.quote(model.id),
      this.quote(ARCHIMATE_MODEL_TYPE),
      this.quote(this.normalise(model.name)),
      this.quote(this.normalise(model.purpose)),
      '""',
    ]);
  }

  /** `createElementRow`, with the name of the first specialization. */
  elementRow(concept: object, specialization: string): string {
    const element = concept as Fields;
    return this.row([
      this.quote(text(element.id)),
      this.quote(text(element.eClass)),
      this.quote(this.normalise(text(element.name))),
      this.quote(this.normalise(text(element.documentation))),
      this.quote(this.normalise(specialization)),
    ]);
  }

  /** `createRelationshipRow`. */
  relationshipRow(concept: object, specialization: string): string {
    const relationship = concept as Fields;
    const end = (value: unknown) => (typeof value === 'string' ? this.quote(value) : '""');
    return this.row([
      this.quote(text(relationship.id)),
      this.quote(text(relationship.eClass)),
      this.quote(this.normalise(text(relationship.name))),
      this.quote(this.normalise(text(relationship.documentation))),
      end(relationship.source),
      end(relationship.target),
      this.quote(this.normalise(specialization)),
    ]);
  }

  /** `createPropertyRow`. */
  propertyRow(id: string, key: string, value: string): string {
    return this.row([
      this.quote(id),
      this.quote(this.normalise(key)),
      this.quote(this.normalise(value)),
    ]);
  }
}

/** The concepts of a folder and its sub-folders: its own first (`getConcepts`). */
function conceptsOf(folder: Folder | undefined): Fields[] {
  if (folder === undefined) {
    return [];
  }
  const list: Fields[] = [];
  for (const object of folder.elements) {
    if (isConcept(object.eClass)) {
      list.push(object as unknown as Fields);
    }
  }
  for (const sub of folder.folders) {
    list.push(...conceptsOf(sub));
  }
  return list;
}

/** Java's `String.compareTo`, by UTF-16 code units. */
function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** `sort`: by class, then by name in lower case without surrounding white space; stable. */
export function sortConcepts<T extends object>(concepts: T[]): T[] {
  return concepts.sort((left, right) => {
    const a = left as Fields;
    const b = right as Fields;
    if (a.eClass === b.eClass) {
      return compareStrings(text(a.name).toLowerCase().trim(), text(b.name).toLowerCase().trim());
    }
    return compareStrings(text(a.eClass).toLowerCase(), text(b.eClass).toLowerCase());
  });
}

/** The text of the three files, without their encoding. */
export function csvTexts(
  model: ArchimateModel,
  options: CsvExportOptions = {},
): { readonly elements: string; readonly relations: string; readonly properties: string } {
  const writer = new CsvWriter(options);
  const profileNames = new Map(model.profiles.map((profile) => [profile.id, profile.name]));
  const primary = (concept: Fields) => {
    const ids = concept.profiles;
    return Array.isArray(ids) && typeof ids[0] === 'string' ? (profileNames.get(ids[0]) ?? '') : '';
  };
  const folder = (type: string) => model.folders.find((each) => each.type === type);

  let elements = writer.header(MODEL_ELEMENTS_HEADER) + CRLF + writer.modelRow(model);
  for (const type of ELEMENT_FOLDERS) {
    for (const concept of sortConcepts(conceptsOf(folder(type)))) {
      if (isElementType(text(concept.eClass))) {
        elements += CRLF + writer.elementRow(concept, primary(concept));
      }
    }
  }

  let relations = writer.header(RELATIONSHIPS_HEADER);
  for (const concept of sortConcepts(conceptsOf(folder('relations')))) {
    if (isRelationshipType(text(concept.eClass))) {
      relations += CRLF + writer.relationshipRow(concept, primary(concept));
    }
  }

  const properties: string[] = [writer.header(PROPERTIES_HEADER)];
  for (const property of model.properties) {
    properties.push(writer.propertyRow(model.id, property.key, property.value));
  }
  visitModel(model, (object: ModelObject) => {
    const concept = object as unknown as Fields;
    const eClass = text(concept.eClass);
    if (!isConcept(eClass)) {
      return;
    }
    const id = text(concept.id);
    for (const property of (concept.properties as readonly Fields[] | undefined) ?? []) {
      properties.push(writer.propertyRow(id, text(property.key), text(property.value)));
    }
    if (eClass === 'InfluenceRelationship') {
      const strength = text(concept.strength);
      if (strength !== '') {
        properties.push(writer.propertyRow(id, INFLUENCE_STRENGTH, strength));
      }
    } else if (eClass === 'AccessRelationship') {
      const accessType = typeof concept.accessType === 'number' ? concept.accessType : 0;
      properties.push(writer.propertyRow(id, ACCESS_TYPE, ACCESS_TYPES[accessType] ?? ''));
    } else if (eClass === 'AssociationRelationship') {
      properties.push(
        writer.propertyRow(id, ASSOCIATION_DIRECTED, concept.directed === true ? 'true' : 'false'),
      );
    } else if (eClass === 'Junction') {
      properties.push(
        writer.propertyRow(id, JUNCTION_TYPE, concept.type === 'or' ? JUNCTION_OR : JUNCTION_AND),
      );
    }
  });
  return { elements, relations, properties: properties.join(CRLF) };
}

/** The characters of Windows-1252 from 0x80 to 0x9f; the others are those of ISO-8859-1. */
const CP1252_HIGH = [
  0x20ac, 0, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152,
  0, 0x017d, 0, 0, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161,
  0x203a, 0x0153, 0, 0x017e, 0x0178,
];

const CP1252: ReadonlyMap<number, number> = new Map(
  CP1252_HIGH.flatMap((codePoint, index) => (codePoint === 0 ? [] : [[codePoint, 0x80 + index]])),
);

/** Text as Windows-1252, with "?" for a character that it lacks. */
function windows1252(value: string): Uint8Array {
  const bytes: number[] = [];
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0x3f;
    if (codePoint < 0x80 || (codePoint >= 0xa0 && codePoint <= 0xff)) {
      bytes.push(codePoint);
    } else {
      bytes.push(CP1252.get(codePoint) ?? 0x3f);
    }
  }
  return new Uint8Array(bytes);
}

/** The TextEncoder of browsers and Node (no DOM or Node types in this package). */
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}

/** The bytes of a file in an encoding of Archi's dialog. */
export function encodeCsv(value: string, encoding: CsvEncoding = 'UTF-8'): Uint8Array {
  if (encoding === 'ANSI') {
    return windows1252(value);
  }
  return new TextEncoder().encode(encoding === 'UTF-8 BOM' ? `\uFEFF${value}` : value);
}

/** The three files of Archi's "Export Model to CSV", with their names and bytes. */
export function writeCsv(model: ArchimateModel, options: CsvExportOptions = {}): CsvFile[] {
  const prefix = options.prefix ?? '';
  const texts = csvTexts(model, options);
  return [
    {
      name: csvFileName(prefix, ELEMENTS_FILENAME),
      bytes: encodeCsv(texts.elements, options.encoding),
    },
    {
      name: csvFileName(prefix, RELATIONS_FILENAME),
      bytes: encodeCsv(texts.relations, options.encoding),
    },
    {
      name: csvFileName(prefix, PROPERTIES_FILENAME),
      bytes: encodeCsv(texts.properties, options.encoding),
    },
  ];
}

/** A fixed time for the entries of a zip, so that the same files give the same bytes. */
const ZIP_ENTRY_TIME = new Date(1980, 0, 1);

/** The three files in one zip, as a browser saves one file where Archi writes three. */
export function zipCsv(files: readonly CsvFile[]): Uint8Array {
  const entries: Zippable = {};
  for (const file of files) {
    entries[file.name] = [file.bytes, { mtime: ZIP_ENTRY_TIME }];
  }
  return zipSync(entries);
}
