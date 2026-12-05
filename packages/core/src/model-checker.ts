// The integrity checks of a model that Archi runs before it saves one (and refuses to save when
// one fails): identifiers, the ends of relationships and connections, the elements and
// relationships that diagram objects show, folder placement, and specialization profiles.
//
// Ported from Archi (MIT, see THIRD_PARTY_NOTICES.md): ModelChecker and its messages
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/model/ModelChecker.java
// and messages.properties). In Archi references are objects, which can be "orphaned" from the
// model; here they are IDs, and an ID that no object of the model has counts as orphaned.
//
// Deviation from Archi (ADR-0007, issue #326): Archi's checkHasIdentifier asks only that an ID is
// set. Here an ID is also refused (InvalidIdentifier) when a file, an IRI, or an address cannot
// hold it (archiIdProblem in ids.ts); Archi makes no such ID itself.

import { DEFAULT_NAMES } from './generated/metamodel.ts';
import {
  ARCHI_ID_PROBLEM_TEXT,
  archiIdProblem,
  isAddressOnlyProblem,
  shownArchiId,
} from './ids.ts';
import type {
  AnyDiagramModel,
  ArchimateModel,
  Folder,
  ModelObject,
} from './generated/model-types.ts';
import { isConceptType, isSubtypeOf } from './metamodel.ts';
import { containedObjects, defaultFolderType, indexModel, type ModelIndex } from './model.ts';

export type ModelCheckCode =
  | 'MissingIdentifier'
  | 'DuplicateIdentifier'
  | 'InvalidIdentifier'
  | 'MissingRelationshipSource'
  | 'OrphanedRelationshipSource'
  | 'MissingRelationshipTarget'
  | 'OrphanedRelationshipTarget'
  | 'MissingElement'
  | 'OrphanedElement'
  | 'MissingConnectionSource'
  | 'MissingConnectionTarget'
  | 'MissingRelationship'
  | 'OrphanedRelationship'
  | 'OrphanedConnectionRelationshipSource'
  | 'OrphanedConnectionRelationshipTarget'
  | 'WrongConnectionSource'
  | 'WrongConnectionTarget'
  | 'WrongFolder'
  | 'WrongFolderChild'
  | 'MultipleProfiles'
  | 'OrphanedProfile'
  | 'WrongProfileConceptType';

export interface ModelCheckIssue {
  readonly code: ModelCheckCode;
  /** Archi's message for the problem. */
  readonly message: string;
  /** The ID of the object with the problem, when it has one. */
  readonly objectId?: string;
}

type Values = Readonly<Record<string, unknown>>;

function values(object: ModelObject): Values {
  return object as unknown as Values;
}

function stringValue(object: ModelObject, name: string): string | undefined {
  const value = values(object)[name];
  return typeof value === 'string' ? value : undefined;
}

/** The name of an object, or the default name of its concept type (ArchiLabelProvider.getLabel). */
function label(object: ModelObject): string {
  const name = stringValue(object, 'name');
  if (name !== undefined && name !== '') {
    return name;
  }
  return isConceptType(object.eClass) ? DEFAULT_NAMES[object.eClass] : object.eClass;
}

/** How Archi names the place of a diagram component: its view and its ID. */
function placeOf(id: string, diagram: AnyDiagramModel | undefined): string {
  return diagram === undefined ? '(unknown)' : `'${diagram.name}' (${id})`;
}

class ModelChecker {
  readonly issues: ModelCheckIssue[] = [];
  readonly #model: ArchimateModel;
  readonly #index: ModelIndex;
  readonly #profiles: ReadonlyMap<string, ArchimateModel['profiles'][number]>;
  readonly #isStoredId: (id: string) => boolean;

  constructor(model: ArchimateModel, isStoredId: (id: string) => boolean = () => false) {
    this.#model = model;
    this.#isStoredId = isStoredId;
    this.#index = indexModel(model);
    this.#profiles = new Map(model.profiles.map((profile) => [profile.id, profile]));
  }

  check(): readonly ModelCheckIssue[] {
    this.#checkIdentifier(this.#model);
    for (const child of containedObjects(this.#model)) {
      this.#visit(child, [], undefined);
    }
    for (const id of this.#index.duplicateIds) {
      this.#add('DuplicateIdentifier', `Identifier '${id}' is used by more than one object`, id);
    }
    return this.issues;
  }

  #add(code: ModelCheckCode, message: string, objectId?: string) {
    this.issues.push(objectId === undefined ? { code, message } : { code, message, objectId });
  }

  /** Whether an ID is the ID of an object of the model. */
  #inModel(id: string | undefined): boolean {
    return id !== undefined && this.#index.byId.has(id);
  }

  #visit(object: ModelObject, folders: readonly Folder[], diagram: AnyDiagramModel | undefined) {
    const id = stringValue(object, 'id');
    this.#checkIdentifier(object);
    if (isSubtypeOf(object.eClass, 'ArchimateRelationship')) {
      this.#checkRelationship(object, id ?? '');
    }
    if (object.eClass === 'DiagramModelArchimateObject') {
      this.#checkDiagramObject(object.archimateElement, placeOf(object.id, diagram), object.id);
    }
    if (isSubtypeOf(object.eClass, 'DiagramModelConnection')) {
      this.#checkConnection(object, placeOf(id ?? '', diagram), id);
    }
    if (isConceptType(object.eClass) || isSubtypeOf(object.eClass, 'DiagramModel')) {
      this.#checkFolder(object, folders);
    }
    if (object.eClass === 'Folder') {
      this.#checkFolderChildren(object);
    }
    if (isConceptType(object.eClass)) {
      this.#checkProfiles(object, id ?? '');
    }
    const childFolders = object.eClass === 'Folder' ? [...folders, object] : folders;
    const childDiagram = isSubtypeOf(object.eClass, 'DiagramModel')
      ? (object as AnyDiagramModel)
      : diagram;
    for (const child of containedObjects(object)) {
      this.#visit(child, childFolders, childDiagram);
    }
  }

  #checkIdentifier(object: ModelObject) {
    if (!('id' in object)) {
      return;
    }
    if (object.id === '') {
      this.#add('MissingIdentifier', `No identifier set on '${label(object)}'`);
      return;
    }
    const problem = archiIdProblem(object.id);
    // The model is not named by its own ID: its address and its IRI hold the ID of its storage
    // (ADR-0007), so what only an address cannot hold is no problem of the model's ID.
    // Nor is it a problem of an object that is stored already: the rule is asked where an ID
    // comes in, so that what is stored can still be written to a file and imported into.
    if (
      problem === undefined ||
      (isAddressOnlyProblem(problem) &&
        (object.eClass === 'ArchimateModel' || this.#isStoredId(object.id)))
    ) {
      return;
    }
    this.#add(
      'InvalidIdentifier',
      `Identifier '${shownArchiId(object.id)}' of '${label(object)}' ${ARCHI_ID_PROBLEM_TEXT[problem]}`,
      object.id,
    );
  }

  #checkRelationship(relationship: ModelObject, id: string) {
    const name = `(${id})`;
    const source = stringValue(relationship, 'source');
    const target = stringValue(relationship, 'target');
    if (source === undefined) {
      this.#add(
        'MissingRelationshipSource',
        `Relationship has missing referenced source element ${name}`,
        id,
      );
    } else if (!this.#inModel(source)) {
      this.#add(
        'OrphanedRelationshipSource',
        `Relationship has orphaned source element ${name}`,
        id,
      );
    }
    if (target === undefined) {
      this.#add(
        'MissingRelationshipTarget',
        `Relationship has missing referenced target element ${name}`,
        id,
      );
    } else if (!this.#inModel(target)) {
      this.#add(
        'OrphanedRelationshipTarget',
        `Relationship has orphaned target element ${name}`,
        id,
      );
    }
  }

  #checkDiagramObject(element: string | undefined, place: string, id: string) {
    if (element === undefined) {
      this.#add(
        'MissingElement',
        `Diagram Element has missing referenced ArchiMate element in ${place}`,
        id,
      );
    } else if (!this.#inModel(element)) {
      this.#add(
        'OrphanedElement',
        `Diagram Element has orphaned ArchiMate element in ${place}`,
        id,
      );
    }
  }

  #checkConnection(connection: ModelObject, place: string, id: string | undefined) {
    const source = stringValue(connection, 'source');
    const target = stringValue(connection, 'target');
    // An end that no object of the model has is as good as missing.
    if (!this.#inModel(source)) {
      this.#add(
        'MissingConnectionSource',
        `Diagram Connection has missing source end in ${place}`,
        id,
      );
    }
    if (!this.#inModel(target)) {
      this.#add(
        'MissingConnectionTarget',
        `Diagram Connection has missing target end in ${place}`,
        id,
      );
    }
    if (connection.eClass !== 'DiagramModelArchimateConnection') {
      return;
    }
    const relationshipId = connection.archimateRelationship;
    if (relationshipId === undefined) {
      this.#add(
        'MissingRelationship',
        `Diagram Connection has missing referenced ArchiMate relation in ${place}`,
        id,
      );
      return;
    }
    const relationship = this.#index.byId.get(relationshipId);
    if (relationship === undefined) {
      this.#add(
        'OrphanedRelationship',
        `Diagram Connection has orphaned ArchiMate relation in ${place}`,
        id,
      );
      return;
    }
    const relationshipSource = stringValue(relationship, 'source');
    const relationshipTarget = stringValue(relationship, 'target');
    if (relationshipSource !== undefined && !this.#inModel(relationshipSource)) {
      this.#add(
        'OrphanedConnectionRelationshipSource',
        `Diagram Connection has orphaned ArchiMate source element in ${place}`,
        id,
      );
    }
    if (relationshipTarget !== undefined && !this.#inModel(relationshipTarget)) {
      this.#add(
        'OrphanedConnectionRelationshipTarget',
        `Diagram Connection has orphaned ArchiMate target element in ${place}`,
        id,
      );
    }
    if (this.#shownConcept(source) !== relationshipSource && this.#isArchimateComponent(source)) {
      this.#add(
        'WrongConnectionSource',
        `Diagram connection relationship has wrong source end component in ${place}`,
        id,
      );
    }
    if (this.#shownConcept(target) !== relationshipTarget && this.#isArchimateComponent(target)) {
      this.#add(
        'WrongConnectionTarget',
        `Diagram connection relationship has wrong target end component in ${place}`,
        id,
      );
    }
  }

  /** Whether the object with this ID shows an ArchiMate concept (an ArchiMate object or connection). */
  #isArchimateComponent(id: string | undefined): boolean {
    const eClass = id === undefined ? undefined : this.#index.byId.get(id)?.eClass;
    return eClass === 'DiagramModelArchimateObject' || eClass === 'DiagramModelArchimateConnection';
  }

  /** The ID of the concept that the diagram component with this ID shows. */
  #shownConcept(id: string | undefined): string | undefined {
    const component = id === undefined ? undefined : this.#index.byId.get(id);
    if (component?.eClass === 'DiagramModelArchimateObject') {
      return component.archimateElement;
    }
    return component?.eClass === 'DiagramModelArchimateConnection'
      ? component.archimateRelationship
      : undefined;
  }

  /** A concept or view must be in the top folder for its type or one of its subfolders. */
  #checkFolder(object: ModelObject, folders: readonly Folder[]) {
    const folder = folders.at(-1);
    if (folder === undefined) {
      return;
    }
    const type = defaultFolderType(object.eClass);
    const top = this.#model.folders.find((item) => item.type === type);
    if (top === undefined || !folders.includes(top)) {
      const id = stringValue(object, 'id') ?? '';
      this.#add(
        'WrongFolder',
        `Object is in wrong folder type: '${stringValue(object, 'name') ?? ''}' (${id}) is in folder '${folder.name}'`,
        id,
      );
    }
  }

  #checkFolderChildren(folder: Folder) {
    for (const element of folder.elements as readonly ModelObject[]) {
      if (!isConceptType(element.eClass) && !isSubtypeOf(element.eClass, 'DiagramModel')) {
        const id = stringValue(element, 'id') ?? '';
        this.#add(
          'WrongFolderChild',
          `Folder contains wrong child object (Folder: ${folder.id} Object: ${id})`,
          folder.id,
        );
      }
    }
  }

  #checkProfiles(concept: ModelObject, id: string) {
    const profiles = values(concept).profiles as readonly string[] | undefined;
    if (profiles === undefined) {
      return;
    }
    if (profiles.length > 1) {
      this.#add('MultipleProfiles', `Concept has more than one Specialization Profile: ${id}`, id);
    }
    for (const profileId of profiles) {
      const profile = this.#profiles.get(profileId);
      if (profile === undefined) {
        this.#add('OrphanedProfile', `Profile reference is orphaned: ${profileId}`, id);
        continue;
      }
      if (profile.conceptType !== concept.eClass) {
        this.#add('WrongProfileConceptType', `Profile has wrong concept type: ${profileId}`, id);
      }
    }
  }
}

export interface CheckModelOptions {
  /**
   * Whether an object with this ID is stored already. Of such an object the two rules of an
   * address (`.` and `..`, more than 200 characters) are not asked: they are asked where an ID
   * comes in (ADR-0007, issue #326). Without it, every object is asked them.
   */
  readonly isStoredId?: (id: string) => boolean;
}

/**
 * The integrity problems of a model, as Archi's ModelChecker finds them, plus identifiers that
 * more than one object uses or that a file, an IRI, or an address cannot hold (white space, half
 * of a surrogate pair, `.` and `..`, more than 200 characters). Archi refuses to save a model with
 * any of the problems that it finds itself.
 */
export function checkModel(
  model: ArchimateModel,
  options: CheckModelOptions = {},
): readonly ModelCheckIssue[] {
  return new ModelChecker(model, options.isStoredId).check();
}
