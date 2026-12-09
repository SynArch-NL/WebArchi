// The import of a model into another, as Archi's "Import ▸ Another Model Into Selected Model"
// does it. Ported from Archi (MIT, see THIRD_PARTY_NOTICES.md):
//   com.archimatetool.modelimporter/…/ModelImporter.java          the walk, the updates, and the
//                                                                  reconnection of connections
//   com.archimatetool.modelimporter/…/AbstractImporter.java       the parent folder, the images
//   com.archimatetool.modelimporter/…/ConceptImporter.java        concepts, relationship ends,
//                                                                  specializations
//   com.archimatetool.modelimporter/…/FolderImporter.java         folders
//   com.archimatetool.modelimporter/…/ViewImporter.java           views, rebuilt from the source
//   com.archimatetool.modelimporter/…/ProfileImporter.java        specializations
//   com.archimatetool.modelimporter/…/DefaultObjectMatcher.java   matching by ID, specializations
//                                                                  by concept type and name
//   com.archimatetool.modelimporter/…/StatusMessage.java and messages.properties   the status log
//
// Objects are matched by ID, specializations by their concept type and their name without case,
// and top-level folders also by their type. What the target lacks is copied with its ID into the
// folder of the source, or the default folder of its type. With `update`, what both have takes
// the source's attributes, properties (as a whole), features, folder, specializations, and
// relationship ends, and a view takes the source's content, rebuilt; with `updateAll`, also the
// model's name, purpose, properties, and features, and the top-level folders'. Nothing is deleted,
// but the content of an updated view and the connections whose relationship ends changed: each
// such connection is reconnected to the first object of the new end in its view, or removed.
//
// Archi builds commands and executes them as one undoable command; this function computes the
// result of executing them, on a copy of the target. Where Archi resolves something only when the
// commands execute, after the whole walk (the specializations of concepts, view references, the
// reconnection), this function does it after the walk too. Deviations, recorded in the commit
// summary:
// - the connections of a rebuilt view are connected in the order of the source, and the lists of
//   connections that end at its objects keep the source's order, that of the first source object
//   with the ID (issue #358), where Archi takes them from a hash table, in no defined order;
// - a reconnection or removal of a connection that an earlier removal took away is skipped, where
//   Archi's commands act on the detached connection;
// - the message of a class mismatch names the class and ID, where Archi prints the Java object.

import { createImagePath, addImage } from './images.ts';
import { allFeatures, defaultFolderType, visitModel } from './model.ts';
import { defaultName } from './tree.ts';
import type { ArchimateModel, ModelObject } from './generated/model-types.ts';

/** A model with the images of its archive, by their path. */
export interface ModelWithImages {
  readonly model: ArchimateModel;
  readonly images: ReadonlyMap<string, Uint8Array>;
}

export interface ImportModelOptions {
  /** "Update existing objects and folders". */
  readonly update?: boolean;
  /** "Update model information and top-level folders"; it implies `update`. */
  readonly updateAll?: boolean;
  /** Makes the path of an image whose path the target uses for other bytes. */
  readonly newImagePath?: (fileName: string) => string;
}

/** The messages of Archi's status log, by their key in its messages.properties. */
export type ImportStatusCode =
  | 'ModelSynchronized'
  | 'FolderAdded'
  | 'FolderSynchronized'
  | 'FolderNotUpdated'
  | 'ElementAdded'
  | 'RelationshipAdded'
  | 'ElementSynchronized'
  | 'RelationshipSynchronized'
  | 'ElementNotUpdated'
  | 'RelationshipNotUpdated'
  | 'ViewAdded'
  | 'ViewSynchronized'
  | 'ViewNotUpdated'
  | 'RelationshipReconnected'
  | 'SpecializationAdded'
  | 'SpecializationSynchronized'
  | 'SpecializationNotUpdated'
  | 'ConnectionSourceChanged'
  | 'ConnectionTargetChanged'
  | 'ConnectionRemoved';

/** A line of Archi's status log: its level, its message, and the labels it names. */
export interface ImportStatusMessage {
  readonly level: 'info' | 'warning';
  readonly code: ImportStatusCode;
  /** The labels of the objects, in the order of the message's arguments, as Archi shows them. */
  readonly labels: readonly string[];
  /** The IDs of those objects in the result. */
  readonly objectIds: readonly string[];
}

export interface ImportModelResult {
  readonly model: ArchimateModel;
  /** The target's images and those that the import added, by their path. */
  readonly images: ReadonlyMap<string, Uint8Array>;
  readonly messages: readonly ImportStatusMessage[];
}

export type ImportModelErrorCode =
  /** An object of the target has the ID of a source object of another class. */
  | 'ClassMismatch'
  /** The folder of an element or a folder is not in the target. */
  | 'MissingParentFolder'
  /** An object of a view references a concept that the target does not have. */
  | 'MissingConcept'
  /** A connection of a view has an end that the view does not have. */
  | 'MissingSource'
  | 'MissingTarget'
  /** An image of the source is no image that Archi takes. */
  | 'InvalidImage';

/** Archi's ImportException: the import is refused, and nothing changes. */
export class ModelImportConflict extends Error {
  readonly code: ImportModelErrorCode;
  readonly objectId: string | undefined;

  constructor(code: ImportModelErrorCode, message: string, objectId?: string) {
    super(message);
    this.name = 'ModelImportConflict';
    this.code = code;
    this.objectId = objectId;
  }
}

type Mutable = Record<string, unknown> & { eClass: string };

const FOLDER = 'Folder';
const PROFILE = 'Profile';

/** Attributes that the import never copies (`IGNORED_EATTRIBUTES`) or that are no data. */
const IGNORED_ATTRIBUTES: ReadonlySet<string> = new Set(['id', 'imagePath', 'version', 'file']);

function isConcept(eClass: string): boolean {
  return defaultFolderType(eClass) !== undefined && !isView(eClass);
}

function isElement(eClass: string): boolean {
  return isConcept(eClass) && !eClass.endsWith('Relationship');
}

function isRelationship(eClass: string): boolean {
  return eClass.endsWith('Relationship');
}

function isView(eClass: string): boolean {
  return eClass === 'ArchimateDiagramModel' || eClass === 'SketchModel' || eClass === 'CanvasModel';
}

function isConnection(eClass: string): boolean {
  return eClass === 'DiagramModelConnection' || eClass === 'DiagramModelArchimateConnection';
}

function list(object: Mutable, feature: string): Mutable[] {
  const value = object[feature];
  if (Array.isArray(value)) {
    return value as Mutable[];
  }
  const empty: Mutable[] = [];
  object[feature] = empty;
  return empty;
}

function ids(object: Mutable, feature: string): string[] {
  return list(object, feature) as unknown as string[];
}

function idOf(object: Mutable): string {
  return typeof object.id === 'string' ? object.id : '';
}

/** A deep copy of a value of a model (plain objects, lists, and scalars), as EcoreUtil.copy makes. */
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

/** A copy of a diagram object or connection without the lists that the import rebuilds. */
function copyWithout(source: Mutable, features: readonly string[]): Mutable {
  const clone = copy(source);
  for (const feature of features) {
    if (Array.isArray(source[feature])) {
      clone[feature] = [];
    }
  }
  return clone;
}

/** Java's `String.toLowerCase` for the key of a specialization (`DefaultObjectMatcher`). */
function profileKey(profile: Mutable): string {
  const conceptType = typeof profile.conceptType === 'string' ? profile.conceptType : '';
  const name = typeof profile.name === 'string' ? profile.name : '';
  return `${conceptType}${name.toLowerCase()}`;
}

/** `EcoreUtil.equals` of two lists of properties or features: the same keys and values in order. */
function sameEntries(left: readonly Mutable[], right: readonly Mutable[]): boolean {
  return (
    left.length === right.length &&
    left.every((entry, index) => JSON.stringify(entry) === JSON.stringify(right[index]))
  );
}

class Importer {
  readonly #update: boolean;
  readonly #updateAll: boolean;
  readonly #newImagePath: (fileName: string) => string;
  readonly #target: Mutable;
  readonly #source: ArchimateModel;
  readonly #sourceImages: ReadonlyMap<string, Uint8Array>;
  #images: ReadonlyMap<string, Uint8Array>;
  /** `DefaultObjectMatcher`: every object of the target by its ID, specializations by their key. */
  readonly #matcher = new Map<string, Mutable>();
  /** The folder or model that contains each folder, concept, and view of the target. */
  readonly #containers = new Map<Mutable, Mutable>();
  /** The source's specializations by their ID. */
  readonly #sourceProfiles: ReadonlyMap<string, Mutable>;
  /** The concepts whose specializations are set after the walk (`UpdateProfilesCommand`). */
  readonly #profileUpdates: (readonly [Mutable, Mutable])[] = [];
  /** The objects of rebuilt views whose list of the connections that end at them is ordered. */
  readonly #ordered = new Set<Mutable>();
  readonly #messages: { level: 'info' | 'warning'; code: ImportStatusCode; objects: Mutable[] }[] =
    [];

  constructor(target: ModelWithImages, source: ModelWithImages, options: ImportModelOptions) {
    this.#updateAll = options.updateAll === true;
    this.#update = options.update === true || this.#updateAll;
    this.#newImagePath = options.newImagePath ?? createImagePath;
    this.#target = copy(target.model) as unknown as Mutable;
    this.#source = source.model;
    this.#sourceImages = source.images;
    this.#images = target.images;
    this.#sourceProfiles = new Map(
      source.model.profiles.map((profile) => [profile.id, profile as unknown as Mutable]),
    );
    visitModel(this.#target as unknown as ModelObject, (object, parent) => {
      const mutable = object as unknown as Mutable;
      if (mutable !== this.#target) {
        this.#add(mutable);
      }
      if (
        parent !== undefined &&
        (mutable.eClass === FOLDER || isConcept(mutable.eClass) || isView(mutable.eClass))
      ) {
        this.#containers.set(mutable, parent as unknown as Mutable);
      }
    });
  }

  run(): ImportModelResult {
    if (this.#updateAll) {
      this.#updateObject(this.#source as unknown as Mutable, this.#target);
      this.#log('info', 'ModelSynchronized', this.#target);
    }
    visitModel(this.#source, (object) => {
      const source = object as unknown as Mutable;
      if (source === (this.#source as unknown as Mutable)) {
        return;
      }
      if (source.eClass === FOLDER) {
        this.#importFolder(source);
      } else if (isConcept(source.eClass)) {
        this.#importConcept(source);
      } else if (isView(source.eClass)) {
        this.#importView(source);
      } else if (source.eClass === PROFILE) {
        this.#importProfile(source);
      }
    });
    for (const [source, target] of this.#profileUpdates) {
      this.#setProfiles(source, target);
    }
    this.#reconnect();
    return {
      model: this.#target as unknown as ArchimateModel,
      images: this.#images,
      messages: this.#messages.map(({ level, code, objects }) => ({
        level,
        code,
        labels: objects.map((object) => this.#label(object)),
        objectIds: objects.map(idOf),
      })),
    };
  }

  // ========================================= Matching ======================================

  #key(object: Mutable): string | undefined {
    if (object.eClass === PROFILE) {
      return profileKey(object);
    }
    return typeof object.id === 'string' ? object.id : undefined;
  }

  #add(object: Mutable): void {
    const key = this.#key(object);
    if (key !== undefined) {
      this.#matcher.set(key, object);
    }
  }

  /** `findObjectInTargetModel`: the target's object, refused when it is of another class. */
  #find(source: Mutable): Mutable | undefined {
    const key = this.#key(source);
    const found = key === undefined ? undefined : this.#matcher.get(key);
    if (found === undefined) {
      return undefined;
    }
    if (found.eClass !== source.eClass) {
      throw new ModelImportConflict(
        'ClassMismatch',
        `Found object with same id but different class: ${source.eClass} ${idOf(source)}`,
        idOf(source),
      );
    }
    return found;
  }

  #findById(id: string): Mutable | undefined {
    return this.#matcher.get(id);
  }

  /** `cloneObject`: a copy with the source's ID, without its specializations, known to the matcher. */
  #clone(source: Mutable): Mutable {
    let clone: Mutable;
    if (source.eClass === FOLDER) {
      // A folder is no ICloneable: a new one with the source's attributes, properties, features.
      clone = { eClass: FOLDER, folders: [], elements: [], properties: [], features: [] };
      this.#updateObject(source, clone);
    } else {
      clone = copy(source);
      if (Array.isArray(clone.profiles)) {
        clone.profiles = [];
      }
      if (isRelationship(clone.eClass)) {
        Reflect.deleteProperty(clone, 'source');
        Reflect.deleteProperty(clone, 'target');
      }
    }
    clone.id = source.id;
    this.#add(clone);
    return clone;
  }

  // ========================================= Updates ======================================

  /** `updateObject`: the attributes, then the properties and the features as a whole. */
  #updateObject(source: Mutable, target: Mutable): void {
    for (const feature of allFeatures(source.eClass)) {
      if (
        feature.kind !== 'attribute' ||
        IGNORED_ATTRIBUTES.has(feature.name) ||
        feature.id === true ||
        feature.transient === true
      ) {
        continue;
      }
      // EObjectFeatureCommand: the source's value, including one left at its default.
      const value = source[feature.name];
      if (value === undefined) {
        Reflect.deleteProperty(target, feature.name);
      } else {
        target[feature.name] = copy(value);
      }
    }
    for (const name of ['properties', 'features']) {
      const sourceList = source[name];
      if (Array.isArray(sourceList) && Array.isArray(target[name])) {
        if (!sameEntries(sourceList as Mutable[], target[name] as Mutable[])) {
          target[name] = copy(sourceList);
        }
      }
    }
  }

  // ========================================= Folders ======================================

  #topFolder(type: string): Mutable | undefined {
    return list(this.#target, 'folders').find((folder) => folder.type === type);
  }

  #isUserFolder(folder: Mutable): boolean {
    return folder.type === 'user';
  }

  /** The folder that contains an object of the source. */
  #sourceParent(object: Mutable): Mutable {
    const parent = this.#sourceContainers.get(object);
    if (parent === undefined) {
      throw new Error(`The source has no folder of ${idOf(object)}`);
    }
    return parent;
  }

  #sourceContainersCache: Map<Mutable, Mutable> | undefined;

  get #sourceContainers(): Map<Mutable, Mutable> {
    if (this.#sourceContainersCache === undefined) {
      const containers = new Map<Mutable, Mutable>();
      visitModel(this.#source, (object, parent) => {
        if (parent !== undefined) {
          containers.set(object as unknown as Mutable, parent as unknown as Mutable);
        }
      });
      this.#sourceContainersCache = containers;
    }
    return this.#sourceContainersCache;
  }

  #importFolder(source: Mutable): void {
    let created = false;
    let target = this.#find(source);
    if (target === undefined) {
      target = this.#topFolder(String(source.type));
      if (target === undefined) {
        target = this.#clone(source);
        created = true;
        this.#log('info', 'FolderAdded', target);
      } else if (this.#updateAll) {
        this.#updateObject(source, target);
        this.#log('info', 'FolderSynchronized', target);
      }
    } else if (
      (this.#isUserFolder(source) && this.#update) ||
      (!this.#isUserFolder(source) && this.#updateAll)
    ) {
      this.#updateObject(source, target);
      this.#log('info', 'FolderSynchronized', target);
    } else if (this.#isUserFolder(source)) {
      this.#log('info', 'FolderNotUpdated', target);
    }
    if ((created || this.#update) && this.#isUserFolder(source)) {
      const sourceParent = this.#sourceParent(source);
      let parent: Mutable | undefined;
      if (sourceParent.eClass === FOLDER && this.#isUserFolder(sourceParent)) {
        parent = this.#find(sourceParent);
        if (parent === undefined) {
          throw new ModelImportConflict(
            'MissingParentFolder',
            'Target parent folder was null',
            idOf(source),
          );
        }
      } else {
        parent = this.#topFolder(String(sourceParent.type));
      }
      if (parent !== undefined) {
        this.#move(target, parent, 'folders');
      }
    }
  }

  /** AddObjectCommand and AddFolderCommand: into the parent at its end, out of its old parent. */
  #move(object: Mutable, parent: Mutable, feature: 'folders' | 'elements'): void {
    const contents = list(parent, feature);
    if (contents.includes(object)) {
      return;
    }
    const old = this.#containers.get(object);
    if (old !== undefined) {
      const oldContents = list(old, feature);
      const index = oldContents.indexOf(object);
      if (index >= 0) {
        oldContents.splice(index, 1);
      }
    }
    contents.push(object);
    this.#containers.set(object, parent);
  }

  /** `addToParentFolder` of a concept or view. */
  #addToParentFolder(source: Mutable, target: Mutable): void {
    const sourceParent = this.#sourceParent(source);
    if (this.#isUserFolder(sourceParent)) {
      const parent = this.#find(sourceParent);
      if (parent !== undefined) {
        this.#move(target, parent, 'elements');
      } else if (!isRelationship(source.eClass)) {
        throw new ModelImportConflict(
          'MissingParentFolder',
          'Target parent folder was null',
          idOf(source),
        );
      }
    } else {
      const type = defaultFolderType(target.eClass);
      const parent = type === undefined ? undefined : this.#topFolder(type);
      if (parent !== undefined) {
        this.#move(target, parent, 'elements');
      }
    }
  }

  // ========================================= Concepts ======================================

  #importConcept(source: Mutable): Mutable {
    let created = false;
    let target = this.#find(source);
    const element = isElement(source.eClass);
    if (target === undefined) {
      target = this.#clone(source);
      created = true;
      this.#log('info', element ? 'ElementAdded' : 'RelationshipAdded', target);
    } else if (this.#update) {
      this.#updateObject(source, target);
      this.#log('info', element ? 'ElementSynchronized' : 'RelationshipSynchronized', target);
    } else {
      this.#log('info', element ? 'ElementNotUpdated' : 'RelationshipNotUpdated', target);
    }
    if (this.#update || created) {
      if (isRelationship(source.eClass)) {
        this.#setRelationshipEnds(source, target);
      }
      this.#addToParentFolder(source, target);
      this.#profileUpdates.push([source, target]);
    }
    return target;
  }

  #sourceConcept(id: unknown): Mutable | undefined {
    if (typeof id !== 'string') {
      return undefined;
    }
    this.#sourceConceptsCache ??= this.#indexSourceConcepts();
    return this.#sourceConceptsCache.get(id);
  }

  #sourceConceptsCache: Map<string, Mutable> | undefined;

  #indexSourceConcepts(): Map<string, Mutable> {
    const concepts = new Map<string, Mutable>();
    visitModel(this.#source, (object) => {
      const mutable = object as unknown as Mutable;
      if (isConcept(mutable.eClass) || isView(mutable.eClass)) {
        concepts.set(idOf(mutable), mutable);
      }
    });
    return concepts;
  }

  #setRelationshipEnds(source: Mutable, target: Mutable): void {
    const sourceEnd = this.#sourceConcept(source.source);
    const targetEnd = this.#sourceConcept(source.target);
    if (sourceEnd === undefined || targetEnd === undefined) {
      throw new Error(`The relationship ${idOf(source)} of the source has no ends`);
    }
    const newSource = this.#find(sourceEnd) ?? this.#importConcept(sourceEnd);
    const newTarget = this.#find(targetEnd) ?? this.#importConcept(targetEnd);
    target.source = idOf(newSource);
    target.target = idOf(newTarget);
  }

  /** `UpdateProfilesCommand`: the target's specializations that match the source's. */
  #setProfiles(source: Mutable, target: Mutable): void {
    const next: string[] = [];
    for (const id of ids(source, 'profiles')) {
      const sourceProfile = this.#sourceProfiles.get(id);
      const targetProfile = sourceProfile === undefined ? undefined : this.#find(sourceProfile);
      if (targetProfile !== undefined) {
        next.push(idOf(targetProfile));
      }
    }
    target.profiles = next;
  }

  // ========================================= Specializations ======================================

  #importProfile(source: Mutable): void {
    const target = this.#find(source);
    if (target === undefined) {
      const clone = this.#clone(source);
      list(this.#target, 'profiles').push(clone);
      this.#importImageBytes(source, clone);
      this.#log('info', 'SpecializationAdded', clone);
    } else if (this.#update) {
      this.#updateObject(source, target);
      this.#importImageBytes(source, target);
      this.#log('info', 'SpecializationSynchronized', source);
    } else {
      this.#log('info', 'SpecializationNotUpdated', source);
    }
  }

  /** `importImageBytes`: the source's image, kept once by its bytes, under a free path. */
  #importImageBytes(source: Mutable, target: Mutable): void {
    const path = source.imagePath;
    if (typeof path !== 'string') {
      return;
    }
    const bytes = this.#sourceImages.get(path);
    let newPath = path;
    if (bytes !== undefined) {
      try {
        const added = addImage(this.#images, path, bytes, this.#newImagePath);
        this.#images = added.images;
        newPath = added.path;
      } catch (error: unknown) {
        throw new ModelImportConflict(
          'InvalidImage',
          error instanceof Error ? error.message : String(error),
          idOf(source),
        );
      }
    }
    target.imagePath = newPath;
  }

  // ========================================= Views ======================================

  #importView(source: Mutable): void {
    let target = this.#find(source);
    if (target === undefined) {
      target = this.#clone(source);
      target.children = [];
      this.#createChildren(source, target);
      this.#addToParentFolder(source, target);
      this.#log('info', 'ViewAdded', target);
    } else if (this.#update) {
      this.#updateObject(source, target);
      this.#createChildren(source, target);
      this.#addToParentFolder(source, target);
      this.#log('info', 'ViewSynchronized', target);
    } else {
      this.#log('info', 'ViewNotUpdated', target);
    }
  }

  /** The view's content rebuilt from the source (`createChildren`, `SetViewChildrenCommand`). */
  #createChildren(source: Mutable, view: Mutable): void {
    view.children = this.#createChildObjects(list(source, 'children'));
    this.#createConnections(source);
    this.#orderTargetConnections(source);
  }

  #createChildObjects(sources: readonly Mutable[]): Mutable[] {
    const children: Mutable[] = [];
    for (const source of sources) {
      // getCopy of a diagram object: without its children and connections.
      const clone = copyWithout(source, ['children', 'sourceConnections', 'targetConnections']);
      this.#add(clone);
      children.push(clone);
      if (clone.eClass === 'DiagramModelArchimateObject') {
        this.#setConcept(source, clone, 'archimateElement');
      }
      if ('imagePath' in source) {
        this.#importImageBytes(source, clone);
      }
      if (Array.isArray(source.children)) {
        clone.children = this.#createChildObjects(source.children as Mutable[]);
      }
    }
    return children;
  }

  /** `setArchimateConcept`: the target's concept with the ID of the source's. */
  #setConcept(
    source: Mutable,
    clone: Mutable,
    feature: 'archimateElement' | 'archimateRelationship',
  ): void {
    const concept = this.#sourceConcept(source[feature]);
    const target = concept === undefined ? undefined : this.#find(concept);
    if (target === undefined) {
      throw new ModelImportConflict(
        'MissingConcept',
        `Could not find concept in target: ${idOf(source)}`,
        idOf(source),
      );
    }
    clone[feature] = idOf(target);
  }

  #createConnections(view: Mutable): void {
    const pairs: (readonly [Mutable, Mutable])[] = [];
    /** The source view's objects and connections by their ID, the ends of its connections. */
    const components = new Map<string, Mutable>();
    visitModel(view as unknown as ModelObject, (object) => {
      const source = object as unknown as Mutable;
      if (source !== view && typeof source.id === 'string') {
        components.set(source.id, source);
      }
      if (isConnection(source.eClass)) {
        // getCopy of a connection: without its ends and the connections on it.
        const clone = copyWithout(source, ['sourceConnections', 'targetConnections']);
        Reflect.deleteProperty(clone, 'source');
        Reflect.deleteProperty(clone, 'target');
        this.#add(clone);
        pairs.push([source, clone]);
      }
    });
    const end = (id: unknown): Mutable | undefined => {
      const component = typeof id === 'string' ? components.get(id) : undefined;
      return component === undefined ? undefined : this.#find(component);
    };
    const ends = pairs.map(([source, clone]) => {
      const sourceEnd = end(source.source);
      if (sourceEnd === undefined) {
        throw new ModelImportConflict(
          'MissingSource',
          `Could not find source component: ${String(source.source)}`,
          idOf(source),
        );
      }
      const targetEnd = end(source.target);
      if (targetEnd === undefined) {
        throw new ModelImportConflict(
          'MissingTarget',
          `Could not find target component: ${String(source.target)}`,
          idOf(source),
        );
      }
      if (clone.eClass === 'DiagramModelArchimateConnection') {
        this.#setConcept(source, clone, 'archimateRelationship');
      }
      return [clone, sourceEnd, targetEnd] as const;
    });
    for (const [clone, sourceEnd, targetEnd] of ends) {
      this.#connect(clone, sourceEnd, targetEnd);
      if (clone.eClass === 'DiagramModelArchimateConnection') {
        // ArchimateConnectionCommand: connect sets the relationship's ends.
        const relationship = this.#findById(String(clone.archimateRelationship));
        const newSource = this.#conceptOf(sourceEnd);
        const newTarget = this.#conceptOf(targetEnd);
        if (relationship !== undefined && newSource !== undefined && newTarget !== undefined) {
          if (relationship.source !== newSource || relationship.target !== newTarget) {
            relationship.source = newSource;
            relationship.target = newTarget;
            this.#log(
              'warning',
              'RelationshipReconnected',
              relationship,
              this.#findById(newSource) ?? relationship,
              this.#findById(newTarget) ?? relationship,
            );
          }
        }
      }
    }
  }

  /**
   * The connections that end at each object of a rebuilt view in the order of the source's list,
   * which Archi leaves to the order of a hash table. Each object is ordered once, by the first
   * source object with its ID: source objects of a view that share an ID, which the model checker
   * refuses in the model that the import gives, would sort the list of the one object that the ID
   * finds once each, in time that grows with their number times its length (issue #358).
   */
  #orderTargetConnections(view: Mutable): void {
    visitModel(view as unknown as ModelObject, (object) => {
      const source = object as unknown as Mutable;
      if (
        source === view ||
        !Array.isArray(source.targetConnections) ||
        typeof source.id !== 'string'
      ) {
        return;
      }
      const clone = this.#findById(source.id);
      if (
        clone === undefined ||
        !Array.isArray(clone.targetConnections) ||
        this.#ordered.has(clone)
      ) {
        return;
      }
      this.#ordered.add(clone);
      const order = new Map((source.targetConnections as string[]).map((id, index) => [id, index]));
      const ids = clone.targetConnections as string[];
      ids.sort((a, b) => (order.get(a) ?? ids.length) - (order.get(b) ?? ids.length));
    });
  }

  #conceptOf(component: Mutable): string | undefined {
    const id =
      component.eClass === 'DiagramModelArchimateObject'
        ? component.archimateElement
        : component.archimateRelationship;
    return typeof id === 'string' ? id : undefined;
  }

  /** `connect`: out of the old ends' lists, into the new ones' at their end. */
  #connect(connection: Mutable, source: Mutable, target: Mutable): void {
    const oldSource =
      typeof connection.source === 'string' ? this.#findById(connection.source) : undefined;
    const oldTarget =
      typeof connection.target === 'string' ? this.#findById(connection.target) : undefined;
    if (oldSource === source && oldTarget === target) {
      return;
    }
    if (oldSource !== undefined) {
      const contents = list(oldSource, 'sourceConnections');
      const index = contents.indexOf(connection);
      if (index >= 0) {
        contents.splice(index, 1);
      }
    }
    if (oldTarget !== undefined) {
      const contents = ids(oldTarget, 'targetConnections');
      const index = contents.indexOf(idOf(connection));
      if (index >= 0) {
        contents.splice(index, 1);
      }
    }
    connection.source = idOf(source);
    connection.target = idOf(target);
    list(source, 'sourceConnections').push(connection);
    ids(target, 'targetConnections').push(idOf(connection));
  }

  // ========================================= Reconnection ======================================

  /**
   * `SetArchimateReconnectionCommand`: every ArchiMate connection of the target whose
   * relationship has another end than its object's concept goes to the first object of that end
   * in its view, or is removed with the connections on it. The checks see the model before any of
   * them is carried out, as Archi's commands are added first and executed after.
   */
  #reconnect(): void {
    const actions: (() => void)[] = [];
    const removed = new Set<Mutable>();
    for (const view of this.#views()) {
      visitModel(view as unknown as ModelObject, (object) => {
        const connection = object as unknown as Mutable;
        if (connection.eClass !== 'DiagramModelArchimateConnection') {
          return;
        }
        const relationship = this.#findById(String(connection.archimateRelationship));
        const sourceEnd = this.#findById(String(connection.source));
        const targetEnd = this.#findById(String(connection.target));
        if (relationship === undefined || sourceEnd === undefined || targetEnd === undefined) {
          return;
        }
        if (this.#conceptOf(sourceEnd) !== relationship.source) {
          const match = this.#firstComponent(view, String(relationship.source));
          if (match !== undefined) {
            actions.push(() => {
              if (!removed.has(connection)) {
                const target = this.#findById(String(connection.target));
                if (target !== undefined) {
                  this.#connect(connection, match, target);
                }
              }
            });
            this.#log('warning', 'ConnectionSourceChanged', connection, view);
          } else {
            actions.push(() => {
              this.#remove(connection, removed);
            });
            this.#log('warning', 'ConnectionRemoved', connection, view);
          }
        }
        if (this.#conceptOf(targetEnd) !== relationship.target) {
          const match = this.#firstComponent(view, String(relationship.target));
          if (match !== undefined) {
            actions.push(() => {
              if (!removed.has(connection)) {
                const source = this.#findById(String(connection.source));
                if (source !== undefined) {
                  this.#connect(connection, source, match);
                }
              }
            });
            this.#log('warning', 'ConnectionTargetChanged', connection, view);
          } else {
            actions.push(() => {
              this.#remove(connection, removed);
            });
            this.#log('warning', 'ConnectionRemoved', connection, view);
          }
        }
      });
    }
    for (const action of actions) {
      action();
    }
  }

  #views(): Mutable[] {
    const views: Mutable[] = [];
    visitModel(this.#target as unknown as ModelObject, (object) => {
      if (isView(object.eClass)) {
        views.push(object as unknown as Mutable);
      }
    });
    return views;
  }

  /** `findDiagramModelComponentsForArchimateConcept`: the first in the view's order. */
  #firstComponent(view: Mutable, conceptId: string): Mutable | undefined {
    let found: Mutable | undefined;
    visitModel(view as unknown as ModelObject, (object) => {
      const component = object as unknown as Mutable;
      if (
        found === undefined &&
        (component.eClass === 'DiagramModelArchimateObject' ||
          component.eClass === 'DiagramModelArchimateConnection') &&
        this.#conceptOf(component) === conceptId
      ) {
        found = component;
      }
    });
    return found;
  }

  /** `createDeleteDiagramConnectionCommand`: the connection and every connection on it. */
  #remove(connection: Mutable, removed: Set<Mutable>): void {
    if (removed.has(connection)) {
      return;
    }
    removed.add(connection);
    for (const attached of [...list(connection, 'sourceConnections')]) {
      this.#remove(attached, removed);
    }
    for (const id of [...ids(connection, 'targetConnections')]) {
      const attached = this.#findById(id);
      if (attached !== undefined) {
        this.#remove(attached, removed);
      }
    }
    const source = this.#findById(String(connection.source));
    const target = this.#findById(String(connection.target));
    if (source !== undefined) {
      const contents = list(source, 'sourceConnections');
      const index = contents.indexOf(connection);
      if (index >= 0) {
        contents.splice(index, 1);
      }
    }
    if (target !== undefined) {
      const contents = ids(target, 'targetConnections');
      const index = contents.indexOf(idOf(connection));
      if (index >= 0) {
        contents.splice(index, 1);
      }
    }
  }

  // ========================================= Status log ======================================

  #log(level: 'info' | 'warning', code: ImportStatusCode, ...objects: Mutable[]): void {
    this.#messages.push({ level, code, objects });
  }

  /**
   * `ArchiLabelProvider.getLabel`, when the log is shown: the name, or the default name of the
   * class; an ArchiMate connection is named by its relationship.
   */
  #label(object: Mutable): string {
    let name = object.name;
    if (object.eClass === 'DiagramModelArchimateConnection') {
      name = this.#findById(String(object.archimateRelationship))?.name;
    }
    return typeof name === 'string' && name !== '' ? name : defaultName(object.eClass);
  }
}

/**
 * The target with the source imported into it, as Archi's "Another Model Into Selected Model"
 * makes it, with its status log; the target is not changed. Throws {@link ModelImportConflict}
 * where Archi refuses the import.
 */
export function importModel(
  target: ModelWithImages,
  source: ModelWithImages,
  options: ImportModelOptions = {},
): ImportModelResult {
  return new Importer(target, source, options).run();
}
