// Imports Archi's three CSV files into a model, as Archi's importer does. Ported from Archi (MIT,
// see THIRD_PARTY_NOTICES.md):
//   com.archimatetool.csv/…/importer/CSVImporter.java
//
// The files are applied to a copy of the model without its views: an element or relationship
// with a known ID is updated, one with an unknown or empty ID is created in its default folder; a
// relationship whose ends change becomes a new one with the same ID, which the import then takes
// as the relationship's new ends; the properties of an object are updated by key or added, and the
// special properties set the attributes of influence, access, and association relationships and
// of junctions. The copy is then imported into the model with update-all, as Archi's
// ModelImporter does, so that nothing is deleted.
//
// Deviations, recorded in the commit summary:
// - an empty relations file, a header with more columns than Archi's, and a record of too few
//   columns are refused with Archi's messages of a wrong header or record size, where Archi fails
//   with an exception of Java;
// - the relationships are connected in the order of the file, where Archi takes them from a hash
//   table, which decides only which of several problems is reported first.

import {
  createArchiId,
  createObject,
  defaultFolderType,
  importModel,
  isElementType,
  isRelationshipType,
  isSubtypeOf,
  profileByNameAndType,
  relationshipsMatrix,
  visitModel,
  type ArchimateModel,
  type ConceptType,
  type ImportModelResult,
  type ModelObject,
  type ModelWithImages,
  type RelationshipType,
  type RelationshipsMatrix,
} from '@webarchi/core';

import {
  ACCESS_TYPE,
  ACCESS_TYPES,
  ARCHIMATE_MODEL_TYPE,
  ASSOCIATION_DIRECTED,
  ELEMENTS_FILENAME,
  INFLUENCE_STRENGTH,
  JUNCTION_AND,
  JUNCTION_TYPE,
  MODEL_ELEMENTS_HEADER,
  PROPERTIES_FILENAME,
  PROPERTIES_HEADER,
  RELATIONSHIPS_HEADER,
  RELATIONS_FILENAME,
} from './constants.ts';
import { CsvParseError, parseCsv, recordText, type CsvRecord } from './parse.ts';

/** The texts of the three files; a missing one is not imported. */
export interface CsvFiles {
  readonly elements?: string;
  readonly relations?: string;
  readonly properties?: string;
}

export interface CsvImportOptions {
  /** The relationship rules, the ones installed in OneDB; core's generated matrix by default. */
  readonly matrix?: RelationshipsMatrix;
  /** Creates the IDs of new concepts without one and of new specializations. */
  readonly newId?: () => string;
}

type Mutable = Record<string, unknown> & { eClass: string };

function list(object: Mutable, feature: string): Mutable[] {
  const value = object[feature];
  if (Array.isArray(value)) {
    return value as Mutable[];
  }
  const empty: Mutable[] = [];
  object[feature] = empty;
  return empty;
}

function copy<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item: unknown) => copy(item)) as T;
  }
  if (typeof value === 'object' && value !== null) {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = copy(item);
    }
    return result as T;
  }
  return value;
}

/** `normalise` of the importer: line breaks and tabs to one space each. */
export function normaliseCsvText(value: string | undefined): string {
  return (value ?? '').replace(/\r\n|\r|\n|\t/g, ' ');
}

/** `checkIDForInvalidCharacters`. */
export function checkCsvId(id: string): void {
  if (!/^[a-zA-Z0-9._-]+$/.test(id)) {
    throw new CsvParseError(`Invalid character found in ID: ${id}`);
  }
}

/** Java's `String.equalsIgnoreCase`. */
function equalsIgnoreCase(a: string, b: string): boolean {
  return (
    a.length === b.length &&
    a.toLowerCase() === b.toLowerCase() &&
    a.toUpperCase() === b.toUpperCase()
  );
}

/** `isHeaderRecord`: the first record, its fields Archi's names without case. */
function isHeaderRecord(record: CsvRecord, fields: readonly string[]): boolean {
  if (record.number !== 1 || record.values.length > fields.length) {
    return false;
  }
  return record.values.every((value, index) => equalsIgnoreCase(value, fields[index] ?? ''));
}

function value(record: CsvRecord, index: number): string {
  const found = record.values[index];
  if (found === undefined) {
    throw new CsvParseError(`Incorrect record size - ${recordText(record)}`);
  }
  return found;
}

/** The base name of a file, without its extension (`FileUtils.getFileNameWithoutExtension`). */
function baseName(fileName: string): string {
  const name = fileName.split(/[\\/]/).at(-1) ?? fileName;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/** Which of the three files a file name is, by Archi's rule: its base name ends with the kind. */
export function csvFileKind(fileName: string): 'elements' | 'relations' | 'properties' | undefined {
  const name = baseName(fileName);
  if (name.endsWith(ELEMENTS_FILENAME)) {
    return 'elements';
  }
  if (name.endsWith(RELATIONS_FILENAME)) {
    return 'relations';
  }
  if (name.endsWith(PROPERTIES_FILENAME)) {
    return 'properties';
  }
  return undefined;
}

/** `getMatchingFile`: the name of another of the three files beside a file. */
export function matchingCsvFileName(
  fileName: string,
  target: 'elements' | 'relations' | 'properties',
): string | undefined {
  const kind = csvFileKind(fileName);
  if (kind === undefined) {
    return undefined;
  }
  const index = fileName.lastIndexOf(kind);
  return fileName.slice(0, index) + target + fileName.slice(index + kind.length);
}

/** `getProperty`: the first property of an object with the key. */
export function getProperty(owner: object, key: string) {
  const properties = (owner as Readonly<Record<string, unknown>>).properties;
  return Array.isArray(properties)
    ? (properties as Mutable[]).find((property) => property.key === key)
    : undefined;
}

/** Archi's CSVImporter: the files applied to a copy of a model, as its tests reach it. */
export class CsvImporter {
  readonly #model: Mutable;
  readonly #matrix: RelationshipsMatrix;
  readonly #newId: () => string;
  /** `objectLookup`: the folders, concepts, and specializations of the copy by ID. */
  readonly lookup = new Map<string, Mutable>();
  /** `newRelations`: the relationships that the relations file creates, by ID. */
  readonly newRelations = new Map<string, Mutable>();
  readonly #ends = new Map<Mutable, readonly [string, string]>();
  /** `newProperties`: the properties that the properties file adds, by their object. */
  readonly newProperties = new Map<Mutable, Mutable[]>();

  constructor(target: ArchimateModel, options: CsvImportOptions = {}) {
    this.#matrix = options.matrix ?? relationshipsMatrix;
    this.#newId = options.newId ?? createArchiId;
    // copyModel: a copy without its views.
    this.#model = copy(target) as unknown as Mutable;
    const diagrams = list(this.#model, 'folders').find((folder) => folder.type === 'diagrams');
    if (diagrams !== undefined) {
      diagrams.folders = [];
      diagrams.elements = [];
    }
    visitModel(this.#model as unknown as ModelObject, (object) => {
      const mutable = object as unknown as Mutable;
      if (mutable !== this.#model && typeof mutable.id === 'string') {
        this.lookup.set(mutable.id, mutable);
      }
    });
  }

  get model(): ArchimateModel {
    return this.#model as unknown as ArchimateModel;
  }

  /** `findObjectInModel`: the object, refused when it is not of the class. */
  findObjectInModel(id: string, eClass: string): Mutable | undefined {
    const found = this.lookup.get(id);
    if (found === undefined) {
      return undefined;
    }
    if (!isSubtypeOf(found.eClass, eClass)) {
      throw new CsvParseError(`Found concept with same id but different class: ${id}`);
    }
    return found;
  }

  #defaultFolder(eClass: string): Mutable {
    const type = defaultFolderType(eClass) ?? 'other';
    const folder = list(this.#model, 'folders').find((each) => each.type === type);
    if (folder === undefined) {
      throw new Error(`The model has no ${type} folder`);
    }
    return folder;
  }

  #id(record: CsvRecord): string {
    const id = value(record, 0);
    if (id === '') {
      return this.#newId();
    }
    checkCsvId(id);
    return id;
  }

  /** `setProfileForNewConcept`. */
  #specialize(concept: Mutable, name: string): void {
    const profiles = list(this.#model, 'profiles');
    let profile = profileByNameAndType(
      profiles as unknown as { name: string; conceptType?: string; id: string }[],
      name,
      concept.eClass,
    ) as Mutable | undefined;
    if (profile === undefined) {
      profile = createObject(
        'Profile',
        { name, conceptType: concept.eClass },
        { newId: this.#newId },
      ) as unknown as Mutable;
      profiles.push(profile);
      this.lookup.set(String(profile.id), profile);
    }
    const ids = list(concept, 'profiles') as unknown as string[];
    if (!ids.includes(String(profile.id))) {
      ids.push(String(profile.id));
    }
  }

  importElements(text: string): void {
    const records = parseCsv(text);
    const [header] = records;
    if (header === undefined) {
      throw new CsvParseError('No element records in file.');
    }
    if (!isHeaderRecord(header, MODEL_ELEMENTS_HEADER)) {
      throw new CsvParseError('Incorrect Header in Elements file');
    }
    for (const record of records.slice(1)) {
      if (record.values.length !== header.values.length) {
        throw new CsvParseError(`Incorrect record size - ${recordText(record)}`);
      }
      if (record.values[1] === ARCHIMATE_MODEL_TYPE) {
        this.#modelRecord(record);
      } else {
        this.#element(record);
      }
    }
  }

  /** `parseModelRecord`: the name and purpose, and the ID as another name of the model. */
  #modelRecord(record: CsvRecord): void {
    const id = value(record, 0);
    if (id !== '') {
      this.lookup.set(id, this.#model);
    }
    this.#model.name = value(record, 2);
    this.#model.purpose = value(record, 3);
  }

  #element(record: CsvRecord): void {
    const id = this.#id(record);
    const type = value(record, 1);
    if (!isElementType(type)) {
      throw new CsvParseError('Type should be of ArchiMate element type');
    }
    let element = this.findObjectInModel(id, type);
    if (element === undefined) {
      element = createObject(type as 'BusinessActor', { id }) as unknown as Mutable;
      list(this.#defaultFolder(type), 'elements').push(element);
      this.lookup.set(id, element);
    }
    element.name = normaliseCsvText(value(record, 2));
    element.documentation = value(record, 3);
    const specialization = record.values.length > 4 ? record.values[4] : undefined;
    if (specialization !== undefined && specialization !== '') {
      this.#specialize(element, specialization);
    }
  }

  importRelations(text: string): void {
    const records = parseCsv(text);
    const [header] = records;
    if (header === undefined || !isHeaderRecord(header, RELATIONSHIPS_HEADER)) {
      throw new CsvParseError('Incorrect Header in Relations file');
    }
    for (const record of records.slice(1)) {
      if (record.values.length !== header.values.length) {
        throw new CsvParseError(`Incorrect record size - ${recordText(record)}`);
      }
      this.#relationship(record);
    }
    for (const relationship of this.newRelations.values()) {
      const [sourceId, targetId] = this.#ends.get(relationship) ?? ['', ''];
      const source = this.findReferencedConcept(sourceId);
      const target = this.findReferencedConcept(targetId);
      if (
        !this.#matrix.isValidRelationship(
          source.eClass as ConceptType,
          target.eClass as ConceptType,
          relationship.eClass as RelationshipType,
        )
      ) {
        throw new CsvParseError(`Invalid relationship: ${String(relationship.id)}`);
      }
      relationship.source = source.id;
      relationship.target = target.id;
    }
  }

  #relationship(record: CsvRecord): void {
    const id = this.#id(record);
    const type = value(record, 1);
    if (!isRelationshipType(type)) {
      throw new CsvParseError(`Type should be of ArchiMate relationship type: ${id}`);
    }
    const sourceId = value(record, 4);
    const targetId = value(record, 5);
    let relationship = this.findObjectInModel(id, type);
    if (
      relationship !== undefined &&
      (relationship.source === undefined || relationship.target === undefined)
    ) {
      throw new CsvParseError(`Duplicate relation declared with Id: ${id}`);
    }
    if (sourceId !== relationship?.source || targetId !== relationship.target) {
      // A new relationship, also for a known ID with other ends: the import takes its ends.
      relationship = createObject(type as 'AssignmentRelationship', { id }) as unknown as Mutable;
      Reflect.deleteProperty(relationship, 'source');
      Reflect.deleteProperty(relationship, 'target');
      list(this.#defaultFolder(type), 'elements').push(relationship);
      this.newRelations.set(id, relationship);
      this.lookup.set(id, relationship);
    }
    this.#ends.set(relationship, [sourceId, targetId]);
    relationship.name = normaliseCsvText(value(record, 2));
    relationship.documentation = value(record, 3);
    const specialization = record.values.length > 6 ? record.values[6] : undefined;
    if (specialization !== undefined && specialization !== '') {
      this.#specialize(relationship, specialization);
    }
  }

  /** `findReferencedConcept`. */
  findReferencedConcept(id: string | undefined): Mutable & { id: string } {
    const found = id === undefined ? undefined : this.lookup.get(id);
    if (found === undefined) {
      throw new CsvParseError(`Could not find concept: ${String(id)}`);
    }
    if (!isElementType(found.eClass) && !isRelationshipType(found.eClass)) {
      throw new CsvParseError(`Type should be of ArchiMate concept type: ${String(id)}`);
    }
    return found as Mutable & { id: string };
  }

  importProperties(text: string): void {
    for (const record of parseCsv(text)) {
      if (record.values.length !== PROPERTIES_HEADER.length) {
        throw new CsvParseError('Incorrect record size - {0}');
      }
      if (!isHeaderRecord(record, PROPERTIES_HEADER)) {
        this.#property(record);
      }
    }
    for (const [owner, properties] of this.newProperties) {
      list(owner, 'properties').push(...properties);
    }
  }

  #property(record: CsvRecord): void {
    const id = value(record, 0);
    if (id === '') {
      throw new CsvParseError('ID not found');
    }
    checkCsvId(id);
    const owner = this.findObjectInModel(id, 'Properties');
    if (owner === undefined) {
      throw new CsvParseError(`Could not locate concept from Property id: ${id}`);
    }
    const key = normaliseCsvText(value(record, 1));
    const text = normaliseCsvText(value(record, 2));
    if (key === INFLUENCE_STRENGTH && owner.eClass === 'InfluenceRelationship') {
      owner.strength = text;
      return;
    }
    if (key === ACCESS_TYPE && owner.eClass === 'AccessRelationship') {
      owner.accessType = ACCESS_TYPES.indexOf(text);
      return;
    }
    // Archi tests "Directed".endsWith(key), so that a key that ends it, such as "", matches too.
    if (ASSOCIATION_DIRECTED.endsWith(key) && owner.eClass === 'AssociationRelationship') {
      owner.directed = text.toLowerCase() === 'true';
      return;
    }
    if (key === JUNCTION_TYPE && owner.eClass === 'Junction') {
      owner.type = text === JUNCTION_AND ? '' : 'or';
      return;
    }
    const existing = getProperty(owner, key);
    if (existing !== undefined) {
      existing.value = text;
      return;
    }
    const added = this.newProperties.get(owner) ?? [];
    added.push(createObject('Property', { key, value: text }) as unknown as Mutable);
    this.newProperties.set(owner, added);
  }
}

/**
 * The model with the CSV files applied, as the copy that Archi's importer imports: without views.
 * Throws {@link CsvParseError} with Archi's message for a file that it refuses.
 */
export function applyCsv(
  target: ArchimateModel,
  files: CsvFiles,
  options: CsvImportOptions = {},
): ArchimateModel {
  const importer = new CsvImporter(target, options);
  if (files.elements !== undefined) {
    importer.importElements(files.elements);
  }
  if (files.relations !== undefined) {
    importer.importRelations(files.relations);
  }
  if (files.properties !== undefined) {
    importer.importProperties(files.properties);
  }
  return importer.model;
}

/**
 * The target with the CSV files imported, as Archi's "CSV Data Into Selected Model" makes it: the
 * files applied to a copy, which is imported into the target with update-all (`doImport`).
 */
export function importCsv(
  target: ModelWithImages,
  files: CsvFiles,
  options: CsvImportOptions = {},
): ImportModelResult {
  const source = applyCsv(target.model, files, options);
  return importModel(
    target,
    { model: source, images: target.images },
    { update: true, updateAll: true },
  );
}
