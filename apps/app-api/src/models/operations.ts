/**
 * The editor of stored models (ADR-0014): every edit is one operation, applied as one transaction.
 *
 * An operation reads the object it changes with what it owns (its properties, features, and
 * metadata), checks the version that the client expected, changes the object, writes it with the
 * partial mapping of `model-rdf`, and replaces the last change of the model in the same
 * transaction. When another write touched the same resources in between, the model store builds
 * the change again from a new read (ADR-0014). The answer carries the new versions and the inverse
 * operation, which a client sends for an undo.
 *
 * Archi sources (Archi's own code, MIT): `RenameCommandHandler` (what can be renamed: no top-level
 * folder), `EObjectFeatureCommand` (an unchanged value is no change), the Main tab of the properties
 * (`AbstractECorePropertySection`: name and documentation), and `ArchimateModelSection` (purpose).
 * Relationships: `ArchimateModelUtils.isValidRelationship` (ported in `core`),
 * `ArchimateModel.getDefaultFolderForObject`, and the sections `AccessRelationshipSection`,
 * `AssociationRelationshipSection`, `InfluenceRelationshipSection`, and `JunctionTypeSection`.
 * Specializations: `SetProfileCommand` (`canExecute`: a specialization of exactly the concept's
 * class, at most one). Duplicates: `DuplicateCommandHandler` (see `duplicate.ts`).
 * Moves: `MoveFolderCommand` and `MoveObjectCommand` (undo at the previous parent and place).
 */

import { AsyncLocalStorage } from 'node:async_hooks';

import { MAX_XML_DEPTH, objectTooDeepMessage } from '@webarchi/archimate-io';
import {
  RDF_CLASSES,
  RDF_FEATURES,
  RDF_TERMS,
  ARCHI_ID_PROBLEM_TEXT,
  allFeatures,
  appearanceDefaultsOf,
  appearanceDefaultsProblem,
  archiIdProblem,
  armSettingsOf,
  canHaveProfileImage,
  canPaste,
  changesPropertyKeys,
  componentKindOf,
  circularConnectionBendpoints,
  createArchiId,
  createImagePath,
  createObject,
  createRelationshipGraph,
  defaultFolderType,
  defaultName,
  FORMAT_NAMES,
  formatsOf,
  generatedViewContent,
  getViewpoint,
  formatValueProblem,
  getValidRelationships,
  hasFormat,
  hasLabelExpression,
  imageFormat,
  isAllowedConcept,
  isElementType,
  isSubtypeOf,
  invertedBendpoints,
  LABEL_EXPRESSION,
  isValidPlainConnection,
  isValidProfileName,
  MAX_IMAGE_BYTES,
  shownArchiId,
  PROFILE_CONCEPT_TYPES,
  matchingProfile,
  newComponent,
  newComponentFormats,
  pasteMakesCopies,
  pastePlan,
  snapshotComponents,
  snapshotConceptIds,
  isValidRelationship,
  PLAIN_CONNECTION,
  putFeature,
  readFormat,
  visitModel,
  withAppearanceDefaults,
  withChangedKeys,
  withArmSettings,
  writeFormats,
  type ComponentKind,
  type Formats as CoreFormats,
  type ConceptRef,
  type ConceptType,
  type AppearanceDefaults,
  type CopySnapshot as CoreCopySnapshot,
  type Feature,
  type ModelObject,
  type Profile,
  type RdfClassMapping,
  type RelationshipRef,
  type RelationshipType,
  type RelationshipsMatrix,
} from '@webarchi/core';
import {
  ModelRdfError,
  XSD_DATE_TIME,
  XSD_STRING,
  fromHex,
  imageIri,
  imageToTriples,
  iri,
  isModelId,
  isPropertyOf,
  literal,
  metadataIri,
  modelIri,
  objectsToTriples,
  propertyIri,
  refOf,
  resourceIri,
  svgBytes,
  svgSource,
  toHex,
  triplesToObjects,
  tripleChange,
  type RdfTriple,
  type StoredRdfTriple,
} from '@webarchi/model-rdf';
import { defaultSize } from '@webarchi/notation';

import { METAMODEL_UNAVAILABLE_MESSAGE } from '../errors.ts';
import type {
  HealthyDataClient,
  HealthyDataViolation,
  StoredTriple,
  SubjectGraph,
  TripleChange,
} from '../healthydata/client.ts';
import { Permits } from '../healthydata/permits.ts';
import { requestActor } from './actor.ts';
import { base64Bytes, base64Text } from './base64.ts';
import { changeOrigin, operationTypes, type ModelChanges } from './changes.ts';
import {
  classOf,
  gatherDeletion,
  impactOf,
  listOf,
  restorableOf,
  type DeleteImpact,
} from './deletion.ts';
import {
  ModelStoreError,
  toTripleInput,
  type ModelStore,
  type ModelStoreErrorCode,
} from './model-store.ts';
import type {
  AddComponentsOperation,
  AddImageOperation,
  ChangePropertyKeysOperation,
  CreateProfileOperation,
  DeleteImageOperation,
  DeleteProfileOperation,
  ProfileTarget,
  SetProfileOperation,
  SetPropertyListsOperation,
  ImportModelOperation,
  ImportCsvOperation,
  ReplaceModelOperation,
  ChangeIdOperation,
  VersionedTarget,
  Bendpoint,
  Bounds,
  ComponentContainer,
  Conflict,
  CreateElementOperation,
  InvertRelationshipsOperation,
  ReconnectOperation,
  SetConnectionEndsOperation,
  CreateFolderOperation,
  CreateRelationshipOperation,
  CompoundOperation,
  CreateViewOperation,
  DeleteOperation,
  DuplicateOperation,
  GenerateViewOperation,
  MoveOperation,
  Operation,
  OperationRequest,
  OperationResult,
  PasteOperation,
  ReorderComponentsOperation,
  ReparentComponentsOperation,
  RestoreOperation,
  SetBendpointsOperation,
  SetBoundsOperation,
  SingleOperation,
  Target,
  TargetVersion,
} from './operations-contract.ts';
import { isOperation, refusedOnlyForListLength } from './operations-contract.ts';
import { operationSizeProblem } from './operation-size.ts';
import type { LastChange } from './read-contract.ts';
import { copyObject } from './duplicate.ts';
import type { ReadingLimits } from './file-reading.ts';
import {
  LayoutBusy,
  LayoutOutOfMemory,
  LayoutTimeout,
  LayoutTooDeep,
  layeredLayout,
  type LayoutLimits,
} from './layout.ts';
import {
  CLASS_BY_IRI,
  IMAGE_USER_CLASSES,
  OWNED_CLASSES,
  chunked,
  predicateOf,
} from './mapping.ts';
import { unknownClassAt } from './model-classes.ts';
import { idChanges } from './change-id.ts';
import { modelReplacement, type ImportProblem } from './model-import.ts';
import { objectLeftTooDeep } from './nesting.ts';
import { overlayClient } from './overlay.ts';
import { restoreProofs, type RestoreKeys } from './restore-proof.ts';
import { belongsTo, objectVersion, objectVersions, storedRdf, storedVersions } from './versions.ts';
import { firstNonXmlCharacter } from './xml-text.ts';

export type OperationErrorCode =
  /** No model with the ID is stored. */
  | 'ModelNotFound'
  /** The model has no object of the kind with the ID. */
  | 'ObjectNotFound'
  /** A top-level folder keeps its name (Archi: RenameCommandHandler). */
  | 'FixedFolder'
  /** The text holds characters that an .archimate file (XML 1.0) cannot hold. */
  | 'InvalidText'
  /** A restored object is not one that the model can hold. */
  | 'InvalidObject'
  /** An object to restore or create is stored already. */
  | 'ObjectExists'
  /** A folder that cannot hold the object: not of the top-level folder of its class. */
  | 'WrongFolder'
  /** A class that the operation cannot create, such as a relationship for createElement. */
  | 'UnknownType'
  /** A place in a list that the list does not have. */
  | 'InvalidIndex'
  /** A folder that would move into itself or into a folder below it. */
  | 'IntoOwnSubtree'
  /**
   * An object that the edit would leave deeper in the model's file than an object may lie
   * (`MAX_OBJECT_DEPTH`, issue #360), so that the export would not open again.
   */
  | 'NestingTooDeep'
  /** A container that cannot hold a diagram object: a note, a junction, a reference, an image, or another view. */
  | 'WrongContainer'
  /** A relationship that the installed relationship rules do not allow. */
  | 'InvalidRelationship'
  /** A plain connection without a note, a group, or a view reference at one of its ends. */
  | 'InvalidConnection'
  /**
   * An attribute or a profile that does not apply to the class of the object, such as the
   * strength of a serving or a profile of another concept type.
   */
  | 'NotApplicable'
  /** A viewpoint that is not installed in OneDB. */
  | 'UnknownViewpoint'
  /** generateView: the layout of the view did not finish within its budget (issue #294). */
  | 'LayoutTimeout'
  /** generateView: the layout of the view took more memory than it may (issue #294). */
  | 'LayoutOutOfMemory'
  /** generateView: the graph of the view is too deep for the stack of its layout (issue #294). */
  | 'LayoutTooDeep'
  /**
   * generateView: the layout of the view was not begun in time behind other layouts, or was refused
   * at once because as many layouts as may wait already wait (issue #451).
   */
  | 'LayoutBusy'
  /** A value that a format does not take, such as a colour that is not #rrggbb. */
  | 'InvalidFormat'
  /** The relationship rules or the viewpoints are not loaded from OneDB yet. */
  | 'MetamodelUnavailable'
  /** The stored model is not one Archi would save, such as a folder outside the top folders. */
  | 'StoredModelInvalid'
  /** An image of more than {@link MAX_IMAGE_BYTES} (decision K). */
  | 'ImageTooLarge'
  /** A file that is no image that Archi shows: PNG, JPEG, GIF, BMP, TIFF, ICO, or SVG. */
  | 'UnsupportedImage'
  /** An image that a diagram object or a specialization of the model shows. */
  | 'ImageInUse'
  /**
   * A specialization's name that is blank, or that another specialization of its concept type
   * has, compared without case (ProfilesManagerDialog.isValidProfileNameAndType).
   */
  | 'InvalidName'
  /** A change of the concept type of a specialization that a concept has. */
  | 'ProfileInUse'
  /** importModel: the file is no model that Archi opens; importCsv: a file that Archi refuses. */
  | 'InvalidFile'
  /**
   * importModel and importCsv: the file, or the CSV texts, were not read within the limits of
   * their reading (issues #358 and #446); replaceModel: its content was not checked within them
   * (issue #470).
   */
  | 'FileReadTimeout'
  | 'FileReadOutOfMemory'
  | 'FileReadBusy'
  /** importModel: Archi's importer refuses it, as for an object of another class with an ID. */
  | 'ImportConflict'
  /** importModel and replaceModel: the model has problems of Archi's model checker. */
  | 'ModelCheckFailed'
  | ModelStoreErrorCode;

export class OperationError extends Error {
  override readonly name = 'OperationError';
  readonly code: OperationErrorCode;
  /** The objects that changed since the client read them (ConflictingChange). */
  readonly conflicts: readonly Conflict[];
  /** HealthyData's SHACL violations (ValidationFailed). */
  readonly violations: readonly HealthyDataViolation[];
  /** The problems of an imported file or of the model it gives. */
  readonly issues: readonly ImportProblem[];

  constructor(
    code: OperationErrorCode,
    message: string,
    details: {
      readonly conflicts?: readonly Conflict[];
      readonly violations?: readonly HealthyDataViolation[];
      readonly issues?: readonly ImportProblem[];
      /** The error behind this one, for the log (#308). */
      readonly cause?: unknown;
    } = {},
  ) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.code = code;
    this.conflicts = details.conflicts ?? [];
    this.violations = details.violations ?? [];
    this.issues = details.issues ?? [];
  }
}

/**
 * The error of an edit that needs the metamodel while it could not be loaded. The failed load's
 * own text is internal (HealthyData's answer or the network error, #308): it is the cause, for the
 * log, and the client reads a fixed message.
 */
function metamodelUnavailable(cause: unknown): OperationError {
  return new OperationError('MetamodelUnavailable', METAMODEL_UNAVAILABLE_MESSAGE, { cause });
}

/** The HealthyData reads of the edit that runs: the permits they share, and whether it ended. */
interface EditCalls {
  readonly permits: Permits;
  ended: boolean;
}
const editCalls = new AsyncLocalStorage<EditCalls>();
/** What a read that waited is answered once its edit has ended; nobody waits for it any more. */
const EDIT_ENDED = new Error('The edit of this read has ended');

/**
 * A HealthyData client whose reads share the permits of the edit that runs (`CALLS_AT_ONCE`,
 * issue #294). An operation over many objects asks for each of them, and starts those reads
 * together; without the permits, as many calls would be open at HealthyData as the operation
 * names objects. A read that still waits when its edit has answered, as after the refusal of one
 * object among thousands, is not started any more. Outside an edit the client is the one given.
 */
function readsWithinEdit(client: HealthyDataClient): HealthyDataClient {
  const read = <T>(call: () => Promise<T>): Promise<T> => {
    const calls = editCalls.getStore();
    return calls === undefined
      ? call()
      : calls.permits.run(() => (calls.ended ? Promise.reject(EDIT_ENDED) : call()));
  };
  return {
    probeHealth: () => client.probeHealth(),
    capabilities: () => client.capabilities(),
    triplesWithPredicate: (predicate) => read(() => client.triplesWithPredicate(predicate)),
    triplesOfSubject: (subject) => read(() => client.triplesOfSubject(subject)),
    subjectGraphsOfType: (type) => read(() => client.subjectGraphsOfType(type)),
    subjectGraphsWith: (predicate, objectIri) =>
      read(() => client.subjectGraphsWith(predicate, objectIri)),
    subjectGraphsMatching: (patterns, searchOptions) =>
      read(() => client.subjectGraphsMatching(patterns, searchOptions)),
    insertAll: (items, insertOptions) => client.insertAll(items, insertOptions),
    dryRun: (change) => client.dryRun(change),
    commit: (change, stateHash) => client.commit(change, stateHash),
  };
}

/**
 * What the caller of an operation may do beyond the model that the operation edits, which the
 * route authorised (ADR-0021). An operation that reads another model asks here first, and reads
 * nothing of that model without the right.
 */
export interface OperationCaller {
  /** Whether the caller may copy from the model with the ID (a paste from another model). */
  mayCopyFrom(modelId: string): Promise<boolean>;
}

/** Whether a part of a snapshot names an image, at any depth: a non-empty `imagePath`. */
function namesImage(part: unknown): boolean {
  // Without recursion and without spreading: a snapshot's objects nest as deep and lie as wide
  // as the request's body allows.
  const waiting: unknown[] = [part];
  while (waiting.length > 0) {
    const item = waiting.pop();
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    if (!Array.isArray(item)) {
      const { imagePath } = item as { readonly imagePath?: unknown };
      if (typeof imagePath === 'string' && imagePath !== '') {
        return true;
      }
    }
    for (const value of Object.values(item)) {
      waiting.push(value);
    }
  }
  return false;
}

/**
 * The other models that an operation reads, by ID (#289): the model that the snapshot of a paste
 * names, for a paste by itself or in a compound, when it is another model than the one edited and
 * the snapshot names an image. Those images are the one thing a paste reads of the model copied
 * from; everything else comes with the snapshot. A name that is no model ID names no model. The
 * paste reads a model only when the caller's rights hold it, and they hold nothing but what this
 * function named.
 */
export function copySourcesOf(operation: Operation, modelId: string): string[] {
  const singles = operation.type === 'compound' ? operation.operations : [operation];
  const sources = new Set<string>();
  for (const single of singles) {
    if (single.type === 'paste') {
      const { snapshot } = single;
      if (
        snapshot.model !== modelId &&
        isModelId(snapshot.model) &&
        namesImage([snapshot.objects, snapshot.profiles])
      ) {
        sources.add(snapshot.model);
      }
    }
  }
  return [...sources];
}

/** The other models that the caller of an operation may copy from, of those it reads. */
type CopyRights = ReadonlySet<string>;
/** No other model: what a builder has when nobody asked the caller. */
const NO_COPY_RIGHTS: CopyRights = new Set();

export interface ModelEditor {
  /**
   * Applies one operation to a stored model, or only validates it with `dryRun`. The route
   * authorised the model; `caller` answers for every other model that the operation reads
   * (`copySourcesOf`), before each build of the change. A paste leaves out the images of a model
   * that the caller may not copy from, as it leaves out an image that the model no longer holds:
   * its answer is the same whether that model is stored or not.
   */
  apply(
    modelId: string,
    request: OperationRequest,
    caller: OperationCaller,
  ): Promise<OperationResult>;
  /**
   * Deletes a stored model with everything it holds, in one transaction. Archi closes a model and
   * leaves its file, so there is no inverse.
   */
  deleteModel(modelId: string): Promise<void>;
}

export interface ModelEditorOptions {
  readonly client: HealthyDataClient;
  readonly store: ModelStore;
  /** The base of instance IRIs (`SEMANTIC_BASE_IRI`). */
  readonly baseIri: string;
  /**
   * The most bytes that the archive of an importModel may unpack to, its model and its images. The
   * server passes its limit on the file itself (`WEBARCHI_IMPORT_MAX_BYTES`; ADR-0010, issue #294).
   */
  readonly maxUnpackedBytes: number;
  /**
   * The limits of the layout of a generated view, where a test sets others than the constants of
   * layout.ts: its time, its wait for its turn, its memory, and the start of its process.
   */
  readonly layoutLimits?: Partial<LayoutLimits>;
  /** The limits of the reading of the file of an importModel, where a test sets others (#358). */
  readonly readingLimits?: Partial<ReadingLimits>;
  /** The time of a change; the clock by default. */
  readonly now?: () => Date;
  /** The relationship rules installed in OneDB (ADR-0003), from the metamodel. */
  readonly rules: () => Promise<RelationshipsMatrix>;
  /** The IDs of the viewpoints installed in OneDB (ADR-0006), from the metamodel. */
  readonly viewpoints: () => Promise<readonly string[]>;
  /**
   * The IDs of the triples outside the model's scope that go with the model when it is deleted
   * (ADR-0016: its grants), read in the same transaction.
   */
  readonly relatedTripleIds?: (modelIri: string) => Promise<readonly string[]>;
  /**
   * Runs the model's deletion, which takes those triples along (#245: the kept roles hold while it
   * runs, and after it fails).
   */
  readonly whileDeleting?: <T>(work: () => Promise<T>) => Promise<T>;
  /**
   * Hears every committed change and deletion (ADR-0019), for the event streams of the open
   * models; a dry run and an operation that changes nothing are no change.
   */
  readonly changes?: Pick<ModelChanges, 'publish'>;
  /**
   * The keys that sign the proof of the content that the inverse of an import or of a replaceModel
   * restores (issue #488): the session keys; without them a key of this process, which a restart
   * voids, so that an undo after it is held to the capacity budget.
   */
  readonly restoreKeys?: RestoreKeys;
}

/** The expected class of each stored reference, from the generated metamodel and mapping. */
const REFERENCE_TYPES: ReadonlyMap<string, string> = new Map(
  Object.keys(RDF_CLASSES).flatMap((className) =>
    allFeatures(className).flatMap((feature) => {
      const mapping = RDF_FEATURES[`${feature.owner}.${feature.name}`];
      return feature.kind === 'reference' && mapping?.kind === 'reference'
        ? [[mapping.predicate, feature.type] as const]
        : [];
    }),
  ),
);

const ARCHI_ID = (() => {
  const mapping = RDF_FEATURES['Identifier.id'];
  if (mapping === undefined || !('predicate' in mapping)) {
    throw new Error('The RDF mapping stores no Archi ID');
  }
  return mapping.predicate;
})();

const LAST_CHANGE = [
  RDF_TERMS.lastChangedBy,
  RDF_TERMS.lastChangedAt,
  RDF_TERMS.lastOperation,
] as const;

/**
 * The resources that objects own without an Archi ID (properties, features, bendpoints), by the
 * object that contains them; the entries of the model's metadata go to the model. A lookup per
 * object, where a filter over all of them for every object grows with the square of their number.
 */
function ownedByContainer(
  model: string,
  graphs: readonly SubjectGraph[],
): Map<string, SubjectGraph[]> {
  const result = new Map<string, SubjectGraph[]>();
  for (const graph of graphs) {
    const container = graph.triples.find(
      (triple) => triple.predicate === RDF_TERMS.container,
    )?.object;
    const owner = container === metadataIri(model) ? model : container;
    if (owner !== undefined) {
      const list = result.get(owner);
      if (list === undefined) {
        result.set(owner, [graph]);
      } else {
        list.push(graph);
      }
    }
  }
  return result;
}

/** The bytes of a stored image, from its hexadecimal or its SVG source (decision K). */
function imageBytes(triples: readonly StoredTriple[]): Uint8Array | undefined {
  const data = triples.find((triple) => triple.predicate === RDF_TERMS.imageData)?.object;
  if (data !== undefined) {
    return fromHex(data);
  }
  const source = triples.find((triple) => triple.predicate === RDF_TERMS.imageSvg)?.object;
  return source === undefined ? undefined : svgBytes(source);
}

function assertXmlText(text: string, what: string): void {
  const character = firstNonXmlCharacter(text);
  if (character !== undefined) {
    throw new OperationError(
      'InvalidText',
      `The ${what} holds the character ${character}, which an .archimate file cannot hold`,
    );
  }
}

/**
 * Checks every text of a restored object and of what it contains: a restore takes its objects from
 * the client, as every other write takes its texts.
 */
function assertXmlTexts(value: unknown, where: string): void {
  if (typeof value === 'string') {
    assertXmlText(value, where);
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => {
      assertXmlTexts(item, `${where}[${String(index)}]`);
    });
  } else if (typeof value === 'object' && value !== null) {
    for (const [name, item] of Object.entries(value)) {
      assertXmlTexts(item, `${where}.${name}`);
    }
  }
}

/**
 * The objects that an operation holds above an object of the model: a compound, the operation in
 * it, and what holds the object there, such as a restored object or a snapshot.
 */
const OPERATION_ENVELOPE_DEPTH = 3;

/**
 * Refuses an operation whose JSON nests deeper than a model file may (issue #294): an object of
 * the model that a restore, a paste, or a replaceModel carries holds at most `MAX_XML_DEPTH`
 * objects inside one another, as the readers of a model file take, below the few objects of the
 * operation itself. The walks over those objects recurse as deep as they nest, so one nested some
 * thousands deep, a few kilobytes of JSON, overflowed the stack and answered 500. This walk does
 * not recurse; an array directly inside an array counts as a level, as an object does.
 */
function assertNesting(operation: unknown): void {
  const limit = MAX_XML_DEPTH + OPERATION_ENVELOPE_DEPTH;
  const values: unknown[] = [operation];
  const depths: number[] = [0];
  while (values.length > 0) {
    const value = values.pop();
    const depth = depths.pop() ?? 0;
    if (typeof value !== 'object' || value === null) {
      continue;
    }
    const inArray = Array.isArray(value);
    for (const item of inArray ? value : Object.values(value)) {
      if (typeof item !== 'object' || item === null) {
        continue;
      }
      // An array is a list of its parent object, on the same level; anything else is one deeper.
      const next = Array.isArray(item) && !inArray ? depth : depth + 1;
      if (next >= limit) {
        throw new OperationError(
          'InvalidObject',
          `The operation nests its objects deeper than ${String(MAX_XML_DEPTH)} levels`,
        );
      }
      values.push(item);
      depths.push(next);
    }
  }
}

/**
 * Refuses an operation that is larger than an operation may be, before anything is read: the
 * items inside the objects of the model that it carries, which the contract does not describe
 * (issue #359). The arrays and records of the contract are refused by its schema first.
 */
function assertSize(operation: unknown): void {
  const problem = operationSizeProblem(operation);
  if (problem !== undefined) {
    throw new OperationError('InvalidObject', problem);
  }
}

/**
 * Refuses an edit whose inverse the route could not answer, before anything is written: a stored
 * value that the contract does not take would otherwise leave the edit stored without an undo.
 * An inverse that is larger than an operation may be is refused as too large (issue #359): one
 * with more items than an operation takes, which a model can hold when its dataset has a capacity
 * budget far above the default (ADR-0010), or one with a list longer than the contract takes for
 * it, as the bendpoints of a connection that a model file brought can be, when that is all the
 * contract refuses in it; any other stored value that it refuses is 500, wherever it is. An edit of fewer objects
 * avoids it only where the inverse grows with the objects edited: not for an import, whose inverse
 * carries the whole model, nor for the undo of an import, nor for the delete or edit of one object
 * that alone holds too much.
 */
function assertInverse(built: { readonly inverse: Operation }): void {
  const problem = operationSizeProblem(built.inverse);
  if (problem !== undefined) {
    throw new OperationError(
      'RequestTooLarge',
      `The ${built.inverse.type} that would undo this edit is larger than an operation may be: ${problem}`,
    );
  }
  const fits = isOperation(built.inverse);
  if (!fits && refusedOnlyForListLength(built.inverse)) {
    throw new OperationError(
      'RequestTooLarge',
      `The ${built.inverse.type} that would undo this edit is larger than an operation may be: ` +
        'a list of it holds more items than the operations contract takes for that list',
    );
  }
  if (!fits) {
    throw new OperationError(
      'StoredModelInvalid',
      `The ${built.inverse.type} that would undo this edit does not fit the operations contract`,
    );
  }
}

/**
 * An operation of a compound with the path of each new image that an addImage before it found
 * under another path: the model held the same bytes already, as when another session stored them
 * after a dry run told the path (ADR-0007).
 */
function withImagePaths(
  operation: SingleOperation,
  moved: ReadonlyMap<string, string>,
): SingleOperation {
  const path = (value: string | null | undefined) =>
    value === null || value === undefined ? undefined : moved.get(value);
  switch (operation.type) {
    case 'setFormat': {
      const found = path(operation.formats.imagePath);
      return found === undefined
        ? operation
        : { ...operation, formats: { ...operation.formats, imagePath: found } };
    }
    case 'createProfile':
    case 'setProfile': {
      const found = path(operation.imagePath);
      return found === undefined ? operation : { ...operation, imagePath: found };
    }
    default:
      return operation;
  }
}

/** Refuses an object that names no class of the metamodel, or that contains such an object. */
function assertModelClasses(value: unknown, where: string): void {
  const found = unknownClassAt(value, where);
  if (found !== undefined) {
    throw new OperationError('InvalidObject', `${found} names no class of the metamodel`);
  }
}

/** The operations that change a text feature of one object. */
type TextOperation = Exclude<
  Operation,
  | DeleteOperation
  | RestoreOperation
  | CreateElementOperation
  | CreateFolderOperation
  | CreateViewOperation
  | CreateRelationshipOperation
  | DuplicateOperation
  | MoveOperation
  | AddComponentsOperation
  | SetBoundsOperation
  | ReparentComponentsOperation
  | ReorderComponentsOperation
  | SetBendpointsOperation
  | ReconnectOperation
  | InvertRelationshipsOperation
  | SetConnectionEndsOperation
  | PasteOperation
  | GenerateViewOperation
  | AddImageOperation
  | DeleteImageOperation
  | CreateProfileOperation
  | SetProfileOperation
  | DeleteProfileOperation
  | ChangePropertyKeysOperation
  | SetPropertyListsOperation
  | ImportModelOperation
  | ImportCsvOperation
  | ReplaceModelOperation
  | ChangeIdOperation
  | CompoundOperation
>;

/** The order of keys when properties are sorted, as Archi's Collator sorts them. */
const KEY_ORDER = new Intl.Collator('en');

interface PropertyItem {
  readonly key: string;
  readonly value: string;
}

/** The properties of an object as key and value. */
function propertiesOf(object: ModelObject): PropertyItem[] {
  const { properties } = object as { readonly properties?: unknown };
  return Array.isArray(properties)
    ? (properties as readonly Record<string, unknown>[]).map((item) => ({
        key: typeof item.key === 'string' ? item.key : '',
        value: typeof item.value === 'string' ? item.value : '',
      }))
    : [];
}

/** The object with the given properties. */
function withProperties(object: ModelObject, items: readonly PropertyItem[]): ModelObject {
  return {
    ...object,
    properties: items.map(({ key, value }) => ({ eClass: 'Property', key, value })),
  } as unknown as ModelObject;
}

/**
 * The places taken in lists, by the key of the list, with a heap of the places of each list: an
 * object placed at the end of a list finds it without a walk over the list, so that placing n
 * objects in one list costs about n log n steps, never a walk per object (issues #359 and #426).
 * Exported for its test, which also counts the steps over the heaps that `newHeap` makes.
 *
 * The end is the place after the highest one taken, also after a release of that highest place:
 * each list keeps its places on a heap, highest first, from which a released place leaves only
 * when it reaches the top. Every place enters the heap once per claim and leaves it at most once,
 * so the end costs the logarithm of the list per claim, never a walk over the list.
 */
export class ListPlaces {
  readonly #taken: Map<string, Set<number>>;
  readonly #heaps = new Map<string, number[]>();
  readonly #newHeap: () => number[];

  constructor(taken = new Map<string, Set<number>>(), newHeap = (): number[] => []) {
    this.#taken = taken;
    this.#newHeap = newHeap;
  }

  /** The place that is wanted when no object has it, else the end of the list; now taken. */
  claim(key: string, wanted?: number): number {
    const used = this.#taken.get(key) ?? new Set<number>();
    this.#taken.set(key, used);
    let heap = this.#heaps.get(key);
    if (heap === undefined) {
      heap = this.#newHeap();
      for (const place of used) {
        heap.push(place);
      }
      heapify(heap);
      this.#heaps.set(key, heap);
    }
    const place = wanted !== undefined && !used.has(wanted) ? wanted : endOf(heap, used);
    used.add(place);
    pushOnHeap(heap, place);
    return place;
  }

  /** Takes the place when no object has it; whether it did. */
  claimIfFree(key: string, wanted: number): boolean {
    if (this.#taken.get(key)?.has(wanted) === true) {
      return false;
    }
    this.claim(key, wanted);
    return true;
  }

  /**
   * Frees a place, which a later claim may take. A later claim without a wanted place comes after
   * the highest place that remains, as when the list had never held the freed one.
   */
  release(key: string, place: number): void {
    this.#taken.get(key)?.delete(place);
  }
}

/** The place after the highest one taken: the places freed since are dropped from the top first. */
function endOf(heap: number[], used: ReadonlySet<number>): number {
  while (heap.length > 0 && !used.has(heap[0] ?? 0)) {
    const last = heap.pop() ?? 0;
    if (heap.length > 0) {
      heap[0] = last;
      siftDown(heap, 0);
    }
  }
  return (heap[0] ?? -1) + 1;
}

function heapify(heap: number[]): void {
  for (let index = Math.floor(heap.length / 2) - 1; index >= 0; index--) {
    siftDown(heap, index);
  }
}

function pushOnHeap(heap: number[], place: number): void {
  let index = heap.push(place) - 1;
  while (index > 0) {
    const parent = (index - 1) >> 1;
    if ((heap[parent] ?? 0) >= place) {
      break;
    }
    heap[index] = heap[parent] ?? 0;
    index = parent;
  }
  heap[index] = place;
}

function siftDown(heap: number[], from: number): void {
  const place = heap[from] ?? 0;
  let index = from;
  for (;;) {
    let child = 2 * index + 1;
    if (child >= heap.length) {
      break;
    }
    if (child + 1 < heap.length && (heap[child + 1] ?? 0) > (heap[child] ?? 0)) {
      child++;
    }
    if ((heap[child] ?? 0) <= place) {
      break;
    }
    heap[index] = heap[child] ?? 0;
    index = child;
  }
  heap[index] = place;
}

function assertIndex(index: number, size: number, what: string): void {
  if (index >= size) {
    throw new OperationError(
      'InvalidIndex',
      `The ${what} ${String(index)} lies beyond the list of ${String(size)} properties`,
    );
  }
}

/** The operations that set the whole content of a model, which they check whole. */
const WHOLE_MODEL_OPERATIONS: ReadonlySet<Operation['type']> = new Set<Operation['type']>([
  'importModel',
  'importCsv',
  'replaceModel',
]);

/** The operations that create an object at the end of a folder. */
type CreateOperation =
  | CreateElementOperation
  | CreateFolderOperation
  | CreateViewOperation
  | CreateRelationshipOperation;

/** The access types of the operations and the read model, by their stored value. */
const ACCESS_VALUES = { write: 0, read: 1, access: 2, readWrite: 3 } as const;
type AccessName = keyof typeof ACCESS_VALUES;

const RELATIONSHIP_SOURCE = predicateOf('ArchimateRelationship.source');
/** The reference from a concept to its specialization (Profiles.profiles). */
const PROFILE_REFERENCE = predicateOf('Profiles.profiles');
const NAME = predicateOf('Nameable.name');
const CONCEPT_TYPE = predicateOf('Profile.conceptType');
const PROPERTY_KEY = predicateOf('Property.key');
const PROPERTY_VALUE = predicateOf('Property.value');

/** The target of an object with properties, by its IRI. */
function ownerTarget(subject: string, ref: ReturnType<typeof refOf>): Target {
  if (ref === undefined || ref.kind === 'profile') {
    throw new OperationError('NotApplicable', `${subject} has no properties of its own`);
  }
  return { kind: ref.kind, id: ref.id };
}
const CONNECTION_TARGET = predicateOf('DiagramModelConnection.target');
const RELATIONSHIP_TARGET = predicateOf('ArchimateRelationship.target');

/** The names of new objects in Archi's model tree (TreeModelViewActionFactory, messages). */
const NEW_NAMES: Readonly<Record<string, string>> = {
  Folder: 'New Folder',
  ArchimateDiagramModel: 'New ArchiMate View',
  SketchModel: 'New Sketch',
};

/** The folder types by the IRI of their value. */
const FOLDER_TYPES: ReadonlyMap<string, string> = (() => {
  const mapping = RDF_FEATURES['Folder.type'];
  if (mapping?.kind !== 'value') {
    throw new Error('The RDF mapping stores no folder types');
  }
  return new Map(Object.entries(mapping.values).map(([name, iri]) => [iri, name]));
})();

const CONCEPT_CLASSES = new Set(
  Object.entries(RDF_CLASSES as Readonly<Record<string, RdfClassMapping>>)
    .filter(([, mapping]) => mapping.iriKind === 'concept')
    .map(([name]) => name),
);

function targetOf(operation: TextOperation): Target {
  return operation.type === 'setPurpose' ||
    operation.type === 'setArmSettings' ||
    operation.type === 'setAppearanceDefaults'
    ? { kind: 'model' }
    : operation.target;
}

/** The operations on the property list of an object (Archi: UserPropertiesSection). */
const PROPERTY_OPERATIONS: ReadonlySet<TextOperation['type']> = new Set<TextOperation['type']>([
  'addProperty',
  'setProperty',
  'removeProperty',
  'moveProperty',
  'sortProperties',
  'setProperties',
]);

const FOLDER_TYPE = (() => {
  const mapping = RDF_FEATURES['Folder.type'];
  if (mapping === undefined || !('predicate' in mapping)) {
    throw new Error('The RDF mapping stores no folder type');
  }
  return mapping.predicate;
})();

/** The IDs of an object and of everything it contains. */
function idsIn(object: ModelObject): string[] {
  const ids: string[] = [];
  visitModel(object, (item) => {
    const { id } = item as { readonly id?: unknown };
    if (typeof id === 'string') {
      ids.push(id);
    }
  });
  return ids;
}

function describe(target: VersionedTarget): string {
  return target.kind === 'model' ? 'the model' : `${target.kind} ${target.id}`;
}

/**
 * The version of each target, the first given for it, found without a walk over the versions
 * (issue #359); empty for a target without one.
 */
function versionsByTarget(
  versions: readonly { readonly target: VersionedTarget; readonly version: string }[],
): (target: VersionedTarget) => string {
  const found = new Map<string, string>();
  for (const { target, version } of versions) {
    const key = describe(target);
    if (!found.has(key)) {
      found.set(key, version);
    }
  }
  return (target) => found.get(describe(target)) ?? '';
}

/**
 * The versions of an answer, each object of `before` with the version that it had: the objects
 * that an operation changes without expecting their versions, which the app-api read and expected
 * itself, as the connections that a turn of their relationship takes along. A client follows its
 * own change from that version (ADR-0014, issue #365).
 */
function withPrevious(
  versions: readonly TargetVersion[],
  before: readonly { readonly target: VersionedTarget; readonly expected: string }[],
): TargetVersion[] {
  const previous = new Map(before.map(({ target, expected }) => [describe(target), expected]));
  return versions.map((version) => {
    const was = previous.get(describe(version.target));
    return was === undefined || was === version.version ? version : { ...version, previous: was };
  });
}

/** What a component or folder is, for a message: its class, with that of its concept. */
function kindName(kind: ComponentKind): string {
  if (kind.legend === true) {
    return 'legend';
  }
  return kind.conceptType === undefined ? kind.eClass : `${kind.eClass} of a ${kind.conceptType}`;
}

/**
 * Refuses diagram components among the targets of an operation of the model tree: a component is
 * added to, moved within, and removed from its view by the view operations (iteration 11).
 */
function refuseComponents(targets: readonly Target[], what: string): void {
  const component = targets.find((target) => target.kind === 'component');
  if (component !== undefined) {
    throw new OperationError(
      'NotApplicable',
      `${describe(component)} is a diagram component, which is ${what}`,
    );
  }
}

/**
 * Refuses an operation that names a target twice, before it reads anything (issue #359): each
 * would be read again, and the inverse of an edit names each object once.
 */
function refuseTwice(targets: readonly VersionedTarget[], what: string): void {
  const named = new Set<string>();
  for (const target of targets) {
    const key = describe(target);
    if (named.has(key)) {
      throw new OperationError('InvalidObject', `The ${what} names ${key} twice`);
    }
    named.add(key);
  }
}

/** What an operation reads of its target. */
interface Snapshot {
  readonly subject: string;
  /** The triples of the mapping of the target and what it owns, with their IDs. */
  readonly stored: readonly StoredRdfTriple[];
  /** The raw triples of the target's own resource. */
  readonly own: readonly StoredTriple[];
  /** The raw triples of the model resource, for its last change. */
  readonly modelOwn: readonly StoredTriple[];
  readonly version: string;
}

/** What an operation changes, and what it answers. */
interface Built {
  /** The change to write; none when the operation changes nothing. */
  readonly change: TripleChange | undefined;
  readonly versions: OperationResult['versions'];
  readonly inverse: Operation;
  /** What a delete takes along. */
  readonly impact?: DeleteImpact;
  /** The other views whose connections a reconnect moves or deletes. */
  readonly affectedViews?: readonly string[];
  /** The top-level objects that a paste added. */
  readonly pasted?: readonly string[];
  /** The path of the image that addImage added or found. */
  readonly image?: string;
  /** importModel: Archi's status log. */
  readonly importLog?: OperationResult['importLog'];
  /**
   * The stored objects that the change moves to another container, each with its container
   * before: what they contain moves along, which the check of the depth reads (issue #360).
   */
  readonly moved?: ReadonlyMap<string, string>;
  /** Whether the builds of the steps of the operation have checked the depth of their changes. */
  readonly nestingChecked?: boolean;
  /** The reads of the build, each subject once, which the check of the depth shares. */
  readonly reads?: (subject: string) => Promise<readonly StoredTriple[]>;
}

export function createModelEditor(options: ModelEditorOptions): ModelEditor {
  const { store } = options;
  const healthyData = readsWithinEdit(options.client);
  const now = options.now ?? (() => new Date());
  const proofs = restoreProofs(options.restoreKeys);
  /** The actor of the request that runs, read at every use, as a client may serve many users. */
  const actorNow = () => requestActor(options.baseIri);

  /** The builders of the operations over a client: HealthyData, or the overlay of a compound. */
  function builderFor(client: HealthyDataClient) {
    function subjectOf(model: string, target: VersionedTarget): string {
      return target.kind === 'model' ? model : resourceIri(model, target.kind, target.id);
    }

    function classesOf(triples: readonly StoredTriple[]): RdfClassMapping[] {
      return triples.flatMap((triple) => {
        const mapping =
          triple.predicate === RDF_TERMS.type ? CLASS_BY_IRI.get(triple.object)?.[1] : undefined;
        return mapping === undefined ? [] : [mapping];
      });
    }

    async function read<T>(task: () => Promise<T>): Promise<T> {
      try {
        return await task();
      } catch (error: unknown) {
        throw new OperationError(
          'StorageUnavailable',
          error instanceof Error ? error.message : String(error),
        );
      }
    }

    async function snapshot(
      model: string,
      modelId: string,
      target: VersionedTarget,
    ): Promise<Snapshot> {
      const subject = subjectOf(model, target);
      const [own, owned, modelTriples] = await read(() =>
        Promise.all([
          client.triplesOfSubject(subject),
          client.subjectGraphsMatching([
            {
              predicate: RDF_TERMS.container,
              objects: [subject, metadataIri(subject)].map((value) => ({
                termType: 'iri' as const,
                value,
              })),
            },
            {
              predicate: RDF_TERMS.type,
              objects: OWNED_CLASSES.map((value) => ({ termType: 'iri' as const, value })),
            },
          ]),
          target.kind === 'model' ? Promise.resolve(undefined) : client.triplesOfSubject(model),
        ]),
      );
      const modelOwn = modelTriples ?? own;
      if (!classesOf(modelOwn).some((mapping) => mapping.iriKind === 'model')) {
        throw new OperationError('ModelNotFound', `No model ${modelId} is stored`);
      }
      if (!classesOf(own).some((mapping) => mapping.iriKind === target.kind)) {
        throw new OperationError('ObjectNotFound', `The model has no ${describe(target)}`);
      }
      const stored = storedRdf([...own, ...owned.flatMap((graph) => graph.triples)]).filter(
        ({ triple }) => belongsTo(subject, triple.subject),
      );
      return {
        subject,
        stored,
        own,
        modelOwn,
        version: objectVersion(
          subject,
          stored.map(({ triple }) => triple),
        ),
      };
    }

    /** The new last change of the model, replacing the stored one. */
    function lastChange(
      model: string,
      modelOwn: readonly StoredTriple[],
      change: LastChange,
    ): { readonly deleteIds: string[]; readonly insert: RdfTriple[] } {
      const stored = modelOwn.filter((triple) =>
        (LAST_CHANGE as readonly string[]).includes(triple.predicate),
      );
      // Every write replaces triples of the model that it read, so that a write built on an
      // earlier read meets a missing triple and is built again (ADR-0014). A model without a last
      // change yet, just imported or installed, offers none: the write then replaces its Archi
      // ID, unchanged. Not its class: every resource of the model refers to the model with
      // `sh:class mdl:Model` (shape:ModelResource-model), so a new class triple makes HealthyData
      // validate the whole model again, about 3 s for Archisurance at each dry run and commit
      // (iteration 10, workset 6). Only a model without an Archi ID replaces its class.
      const archiId = modelOwn.find((triple) => triple.predicate === ARCHI_ID);
      const classTriple = modelOwn.find(
        (triple) => triple.predicate === RDF_TERMS.type && triple.object === RDF_TERMS.modelClass,
      );
      const lock = stored.length > 0 ? undefined : (archiId ?? classTriple);
      return {
        deleteIds: [...stored, ...(lock === undefined ? [] : [lock])].map((triple) => triple.id),
        insert: [
          ...(lock === undefined
            ? []
            : lock === archiId
              ? [{ subject: model, predicate: ARCHI_ID, object: literal(lock.object, XSD_STRING) }]
              : [{ subject: model, predicate: RDF_TERMS.type, object: iri(RDF_TERMS.modelClass) }]),
          { subject: model, predicate: RDF_TERMS.lastChangedBy, object: iri(change.by) },
          {
            subject: model,
            predicate: RDF_TERMS.lastChangedAt,
            object: literal(change.at, XSD_DATE_TIME),
          },
          {
            subject: model,
            predicate: RDF_TERMS.lastOperation,
            object: literal(change.operation, XSD_STRING),
          },
        ],
      };
    }

    /** The object with a text feature changed, with the inverse that sets it back. */
    function changeText(
      object: ModelObject,
      operation: TextOperation,
      /** What a diagram component is, with the class of its concept, for its formats. */
      kind: ComponentKind = componentKindOf(object as unknown as Readonly<Record<string, unknown>>),
    ): { readonly changed: ModelObject; readonly inverse: (version: string) => Operation } {
      const values = object as unknown as Readonly<Record<string, unknown>>;
      const old = (name: string) => {
        const value = values[name];
        return typeof value === 'string' ? value : '';
      };
      const requireClass = (eClass: string, attribute: string) => {
        if (object.eClass !== eClass) {
          throw new OperationError(
            'NotApplicable',
            `${describe(targetOf(operation))} is a ${object.eClass}, which has no ${attribute}`,
          );
        }
      };
      // Archi's interfaces decide which objects have the attribute of their own: a diagram
      // component that shows a concept (DiagramModelArchimateComponent) or a view
      // (DiagramModelReference) takes its name from it, and only Documentable, TextContent, and
      // Properties objects have documentation, text, and properties.
      const requireInterface = (name: string, attribute: string) => {
        if (!isSubtypeOf(object.eClass, name)) {
          throw new OperationError(
            'NotApplicable',
            `${describe(targetOf(operation))} is a ${object.eClass}, which has no ${attribute} of its own`,
          );
        }
      };
      if (PROPERTY_OPERATIONS.has(operation.type)) {
        requireInterface('Properties', 'properties');
      }
      switch (operation.type) {
        case 'setAccessType': {
          requireClass('AccessRelationship', 'access type');
          const stored = typeof values.accessType === 'number' ? values.accessType : 0;
          const previous =
            (Object.keys(ACCESS_VALUES) as AccessName[]).find(
              (name) => ACCESS_VALUES[name] === stored,
            ) ?? 'write';
          return {
            changed: { ...object, accessType: ACCESS_VALUES[operation.accessType] } as ModelObject,
            inverse: (version) => ({
              type: 'setAccessType',
              target: operation.target,
              accessType: previous,
              expected: version,
            }),
          };
        }
        case 'setDirected': {
          requireClass('AssociationRelationship', 'direction');
          const previous = values.directed === true;
          return {
            changed: { ...object, directed: operation.directed } as ModelObject,
            inverse: (version) => ({
              type: 'setDirected',
              target: operation.target,
              directed: previous,
              expected: version,
            }),
          };
        }
        case 'setStrength': {
          requireClass('InfluenceRelationship', 'strength');
          assertXmlText(operation.strength, 'strength');
          const previous = old('strength');
          return {
            changed: { ...object, strength: operation.strength } as ModelObject,
            inverse: (version) => ({
              type: 'setStrength',
              target: operation.target,
              strength: previous,
              expected: version,
            }),
          };
        }
        case 'setSpecialization': {
          const [previous] = Array.isArray(values.profiles)
            ? (values.profiles as unknown[]).filter((id): id is string => typeof id === 'string')
            : [];
          return {
            changed: {
              ...object,
              profiles: operation.profile === undefined ? [] : [operation.profile],
            } as ModelObject,
            inverse: (version) => ({
              type: 'setSpecialization',
              target: operation.target,
              ...(previous === undefined ? {} : { profile: previous }),
              expected: version,
              restore: true,
            }),
          };
        }
        case 'setViewpoint': {
          requireClass('ArchimateDiagramModel', 'viewpoint');
          // A restore asks no installed viewpoint (issue #386), but its text is one that a model
          // file can hold, as every text.
          assertXmlText(operation.viewpoint, 'viewpoint');
          const previous = old('viewpoint');
          return {
            changed: { ...object, viewpoint: operation.viewpoint } as ModelObject,
            inverse: (version) => ({
              type: 'setViewpoint',
              target: operation.target,
              viewpoint: previous,
              expected: version,
              restore: true,
            }),
          };
        }
        case 'setConnectionRouter': {
          requireInterface('DiagramModel', 'connection router');
          const stored = values.connectionRouterType;
          const previous = stored === 1 || stored === 2 ? stored : 0;
          return {
            changed: {
              ...object,
              connectionRouterType: operation.connectionRouterType,
            } as ModelObject,
            inverse: (version) => ({
              type: 'setConnectionRouter',
              target: operation.target,
              connectionRouterType: previous,
              expected: version,
            }),
          };
        }
        case 'setJunctionType': {
          requireClass('Junction', 'junction type');
          const previous = values.type === 'or' ? 'or' : 'and';
          return {
            changed: {
              ...object,
              type: operation.junctionType === 'or' ? 'or' : '',
            } as ModelObject,
            inverse: (version) => ({
              type: 'setJunctionType',
              target: operation.target,
              junctionType: previous,
              expected: version,
            }),
          };
        }
        case 'rename': {
          assertXmlText(operation.name, 'name');
          if (object.eClass === 'Folder' && values.type !== undefined && values.type !== 'user') {
            throw new OperationError(
              'FixedFolder',
              `The top-level folder ${describe(operation.target)} keeps its name`,
            );
          }
          if (isSubtypeOf(object.eClass, 'DiagramModelArchimateComponent')) {
            throw new OperationError(
              'NotApplicable',
              `${describe(operation.target)} shows a concept, whose name it takes: rename the concept`,
            );
          }
          if (object.eClass === 'DiagramModelReference') {
            throw new OperationError(
              'NotApplicable',
              `${describe(operation.target)} shows a view, whose name it takes: rename the view`,
            );
          }
          const previous = old('name');
          return {
            changed: { ...object, name: operation.name } as ModelObject,
            inverse: (version) => ({
              type: 'rename',
              target: operation.target,
              name: previous,
              expected: version,
            }),
          };
        }
        case 'setDocumentation': {
          requireInterface('Documentable', 'documentation');
          assertXmlText(operation.documentation, 'documentation');
          const previous = old('documentation');
          return {
            changed: { ...object, documentation: operation.documentation } as ModelObject,
            inverse: (version) => ({
              type: 'setDocumentation',
              target: operation.target,
              documentation: previous,
              expected: version,
            }),
          };
        }
        case 'setContent': {
          requireInterface('TextContent', 'text');
          assertXmlText(operation.content, 'content');
          const previous = old('content');
          return {
            changed: { ...object, content: operation.content } as ModelObject,
            inverse: (version) => ({
              type: 'setContent',
              target: operation.target,
              content: previous,
              expected: version,
            }),
          };
        }
        case 'addProperty': {
          assertXmlText(operation.key, 'key');
          assertXmlText(operation.value, 'value');
          const items = propertiesOf(object);
          const index = operation.index ?? items.length;
          assertIndex(index, items.length + 1, 'index');
          items.splice(index, 0, { key: operation.key, value: operation.value });
          return {
            changed: withProperties(object, items),
            inverse: (version) => ({
              type: 'removeProperty',
              target: operation.target,
              index,
              expected: version,
            }),
          };
        }
        case 'setProperty': {
          const items = propertiesOf(object);
          assertIndex(operation.index, items.length, 'index');
          const previous = items[operation.index] ?? { key: '', value: '' };
          const key = operation.key ?? previous.key;
          const value = operation.value ?? previous.value;
          assertXmlText(key, 'key');
          assertXmlText(value, 'value');
          items[operation.index] = { key, value };
          return {
            changed: withProperties(object, items),
            inverse: (version) => ({
              type: 'setProperty',
              target: operation.target,
              index: operation.index,
              key: previous.key,
              value: previous.value,
              expected: version,
            }),
          };
        }
        case 'removeProperty': {
          const items = propertiesOf(object);
          assertIndex(operation.index, items.length, 'index');
          const [removed] = items.splice(operation.index, 1);
          return {
            changed: withProperties(object, items),
            inverse: (version) => ({
              type: 'addProperty',
              target: operation.target,
              index: operation.index,
              key: removed?.key ?? '',
              value: removed?.value ?? '',
              expected: version,
            }),
          };
        }
        case 'moveProperty': {
          const items = propertiesOf(object);
          assertIndex(operation.from, items.length, 'place');
          assertIndex(operation.to, items.length, 'place');
          const [moved] = items.splice(operation.from, 1);
          if (moved !== undefined) {
            items.splice(operation.to, 0, moved);
          }
          return {
            changed: withProperties(object, items),
            inverse: (version) => ({
              type: 'moveProperty',
              target: operation.target,
              from: operation.to,
              to: operation.from,
              expected: version,
            }),
          };
        }
        case 'sortProperties':
        case 'setProperties': {
          const previous = propertiesOf(object);
          const items =
            operation.type === 'sortProperties'
              ? [...previous].sort((a, b) => KEY_ORDER.compare(a.key, b.key))
              : operation.properties.map(({ key, value }) => ({ key, value }));
          for (const { key, value } of items) {
            assertXmlText(key, 'key');
            assertXmlText(value, 'value');
          }
          return {
            changed: withProperties(object, items),
            inverse: (version) => ({
              type: 'setProperties',
              target: operation.target,
              properties: previous,
              expected: version,
            }),
          };
        }
        case 'setArmSettings': {
          // Stored as features of the model, in place of those of the settings.
          const features = (Array.isArray(values.features) ? values.features : []) as {
            readonly name: string;
            readonly value: string;
          }[];
          const previous = armSettingsOf(features);
          return {
            changed: {
              ...object,
              features: withArmSettings(features, operation.settings, (name, value) =>
                createObject('Feature', { name, value }),
              ),
            } as unknown as ModelObject,
            inverse: (version) => ({
              type: 'setArmSettings',
              settings: {
                ...previous,
                newRelationsTypes: [...previous.newRelationsTypes],
                newReverseRelationsTypes: [...previous.newReverseRelationsTypes],
                hiddenRelationsTypes: [...previous.hiddenRelationsTypes],
              },
              expected: version,
            }),
          };
        }
        case 'setPurpose': {
          assertXmlText(operation.purpose, 'purpose');
          const previous = old('purpose');
          return {
            changed: { ...object, purpose: operation.purpose } as ModelObject,
            inverse: (version) => ({ type: 'setPurpose', purpose: previous, expected: version }),
          };
        }
        case 'setFormat': {
          // Archi's sections show a format only for the components that have it (their filters
          // and the UI providers' shouldExposeFeature), and offer only the values it takes.
          const formats = operation.formats as CoreFormats;
          const names = FORMAT_NAMES.filter((name) => name in formats);
          // The schema leaves out names that are not formats, which may leave none.
          if (names.length === 0) {
            throw new OperationError('InvalidFormat', 'The operation names no format');
          }
          for (const name of names) {
            // A text of a format (a font, an image path) is stored as every other text: one that
            // an .archimate file cannot hold would not come back from an export.
            const formatValue: unknown = formats[name];
            if (typeof formatValue === 'string') {
              assertXmlText(formatValue, name);
            }
            if (!hasFormat(kind, name)) {
              throw new OperationError(
                'NotApplicable',
                `${describe(targetOf(operation))} is a ${kindName(kind)}, which has no ${name}`,
              );
            }
            const problem = formatValueProblem(kind, name, formats[name]);
            if (problem !== undefined) {
              throw new OperationError('InvalidFormat', problem);
            }
          }
          // A stored value that no control offers, which an imported file may hold, is set back
          // as its default: the inverse takes only values that the formats take.
          const previous = Object.fromEntries(
            names.map((name) => {
              const value = readFormat(values, kind, name);
              return [
                name,
                formatValueProblem(kind, name, value) === undefined
                  ? value
                  : readFormat({}, kind, name),
              ];
            }),
          );
          return {
            changed: writeFormats(values, kind, formats) as unknown as ModelObject,
            inverse: (version) => ({
              type: 'setFormat',
              target: operation.target,
              formats: previous,
              expected: version,
              restore: true,
            }),
          };
        }
        case 'setLabelExpression': {
          if (!hasLabelExpression(kind)) {
            throw new OperationError(
              'NotApplicable',
              `${describe(targetOf(operation))} is a ${kindName(kind)}, which has no label expression`,
            );
          }
          assertXmlText(operation.expression, 'label expression');
          const features = (Array.isArray(values.features) ? values.features : []) as Feature[];
          const previous =
            features.find((feature) => feature.name === LABEL_EXPRESSION)?.value ?? '';
          return {
            changed: {
              ...object,
              features: putFeature(features, LABEL_EXPRESSION, operation.expression, ''),
            } as unknown as ModelObject,
            inverse: (version) => ({
              type: 'setLabelExpression',
              target: operation.target,
              expression: previous,
              expected: version,
            }),
          };
        }
        case 'setAppearanceDefaults': {
          const problem = appearanceDefaultsProblem(operation.defaults);
          if (problem !== undefined) {
            throw new OperationError('InvalidFormat', problem);
          }
          // Stored as features of the model, in place of those of the defaults.
          const features = (Array.isArray(values.features) ? values.features : []) as Feature[];
          const previous = appearanceDefaultsOf(features);
          return {
            changed: {
              ...object,
              features: withAppearanceDefaults(features, operation.defaults, (name, value) =>
                createObject('Feature', { name, value }),
              ),
            } as unknown as ModelObject,
            inverse: (version) => ({
              type: 'setAppearanceDefaults',
              defaults: {
                ...previous,
                fillColours: { ...previous.fillColours },
                figures: { ...previous.figures },
              },
              expected: version,
            }),
          };
        }
      }
    }

    /** The triples of one resource. */
    function ownTriples(subject: string): Promise<readonly StoredTriple[]> {
      return read(() => client.triplesOfSubject(subject));
    }

    /** Refuses an image path that the model holds no image for (ADR-0007). */
    async function checkImage(model: string, path: string): Promise<void> {
      const triples = await ownTriples(imageIri(model, path));
      if (
        !triples.some(
          (triple) => triple.predicate === RDF_TERMS.type && triple.object === RDF_TERMS.imageClass,
        )
      ) {
        throw new OperationError('ObjectNotFound', `The model has no image ${path}`);
      }
    }

    const isImageResource = (triples: readonly StoredTriple[]) =>
      triples.some(
        (triple) => triple.predicate === RDF_TERMS.type && triple.object === RDF_TERMS.imageClass,
      );

    /**
     * The path of the image of the model with the same bytes, if it holds one: Archi keeps bytes
     * once (ArchiveManager.addByteContentEntry). The bytes are stored as hexadecimal, or as SVG
     * source when they are the text of an SVG file, so both forms are searched; a stored value is
     * found by its exact literal. Of several, the first path.
     */
    async function pathOfBytes(model: string, bytes: Uint8Array): Promise<string | undefined> {
      const inModel = {
        predicate: RDF_TERMS.model,
        objects: [{ termType: 'iri' as const, value: model }],
      };
      const source = svgSource('image.svg', bytes);
      const found = await read(() =>
        Promise.all([
          client.subjectGraphsMatching([
            inModel,
            {
              predicate: RDF_TERMS.imageData,
              objects: [{ termType: 'literal', value: toHex(bytes), datatype: 'xsd:hexBinary' }],
            },
          ]),
          source === undefined
            ? Promise.resolve([] as SubjectGraph[])
            : client.subjectGraphsMatching([
                inModel,
                {
                  predicate: RDF_TERMS.imageSvg,
                  objects: [{ termType: 'literal', value: source, datatype: 'xsd:string' }],
                },
              ]),
        ]),
      );
      const paths = found
        .flat()
        .filter((graph) => isImageResource(graph.triples))
        .flatMap((graph) =>
          graph.triples
            .filter((triple) => triple.predicate === RDF_TERMS.imagePath)
            .map((triple) => triple.object),
        )
        .sort();
      return paths[0];
    }

    /**
     * Adds an image (Archi: ArchiveManager.addImageFromFile and addByteContentEntry): bytes that the
     * model holds keep their path and change nothing; others take the path of the operation. A
     * restore, the inverse of a delete, puts the image back under its path as it was.
     */
    async function buildAddImage(
      model: string,
      modelId: string,
      operation: AddImageOperation,
      at: string,
    ): Promise<Built> {
      const bytes = base64Bytes(operation.data);
      if (bytes === undefined) {
        throw new OperationError('UnsupportedImage', 'The image data is not base64');
      }
      if (bytes.length > MAX_IMAGE_BYTES) {
        throw new OperationError(
          'ImageTooLarge',
          `The image has ${String(bytes.length)} bytes; at most ${String(MAX_IMAGE_BYTES)} can be stored`,
        );
      }
      const restore = operation.restore === true;
      if (!restore && imageFormat(bytes) === undefined) {
        throw new OperationError(
          'UnsupportedImage',
          'Not a supported image file: a PNG, JPEG, GIF, BMP, TIFF, ICO, or SVG file is',
        );
      }
      assertXmlText(operation.path, 'image path');
      const modelOwn = await read(() => client.triplesOfSubject(model));
      if (!classesOf(modelOwn).some((mapping) => mapping.iriKind === 'model')) {
        throw new OperationError('ModelNotFound', `No model ${modelId} is stored`);
      }
      const existing = restore ? undefined : await pathOfBytes(model, bytes);
      if (existing !== undefined) {
        return { change: undefined, versions: [], inverse: operation, image: existing };
      }
      if (isImageResource(await ownTriples(imageIri(model, operation.path)))) {
        throw new OperationError(
          'ObjectExists',
          `The model holds another image under ${operation.path}`,
        );
      }
      const last = lastChange(model, modelOwn, { by: actorNow(), at, operation: operation.type });
      return {
        change: {
          deleteTripleIds: last.deleteIds,
          insert: [...imageToTriples(model, operation.path, bytes), ...last.insert].map(
            toTripleInput,
          ),
        },
        versions: [],
        inverse: { type: 'deleteImage', path: operation.path },
        image: operation.path,
      };
    }

    /**
     * Deletes an image that no diagram object or specialization of the model shows, as the image
     * gallery deletes one; Archi drops such images when it saves the model.
     */
    async function buildDeleteImage(
      model: string,
      modelId: string,
      operation: DeleteImageOperation,
      at: string,
    ): Promise<Built> {
      const subject = imageIri(model, operation.path);
      const [modelOwn, own, users] = await read(() =>
        Promise.all([
          client.triplesOfSubject(model),
          client.triplesOfSubject(subject),
          client.subjectGraphsMatching([
            { predicate: RDF_TERMS.model, objects: [{ termType: 'iri', value: model }] },
            {
              predicate: RDF_TERMS.imagePath,
              objects: [{ termType: 'literal', value: operation.path, datatype: 'xsd:string' }],
            },
            {
              predicate: RDF_TERMS.type,
              objects: IMAGE_USER_CLASSES.map((value) => ({ termType: 'iri' as const, value })),
            },
          ]),
        ]),
      );
      if (!classesOf(modelOwn).some((mapping) => mapping.iriKind === 'model')) {
        throw new OperationError('ModelNotFound', `No model ${modelId} is stored`);
      }
      if (!isImageResource(own)) {
        throw new OperationError('ObjectNotFound', `The model has no image ${operation.path}`);
      }
      const user = users.find((graph) => graph.subject !== subject);
      if (user !== undefined) {
        const id = refOf(model, user.subject)?.id;
        throw new OperationError(
          'ImageInUse',
          `The image ${operation.path} is shown by ${id === undefined ? 'an object' : `the object ${id}`}`,
        );
      }
      const bytes = imageBytes(own);
      if (bytes === undefined) {
        throw new OperationError(
          'StoredModelInvalid',
          `The stored image ${operation.path} has no readable bytes`,
        );
      }
      const last = lastChange(model, modelOwn, { by: actorNow(), at, operation: operation.type });
      return {
        change: {
          deleteTripleIds: [...own.map((triple) => triple.id), ...last.deleteIds],
          insert: last.insert.map(toTripleInput),
        },
        versions: [],
        // The image as it was: an imported model may hold a format that an upload is not, or the
        // same bytes under two paths.
        inverse: { type: 'addImage', path: operation.path, data: base64Text(bytes), restore: true },
      };
    }

    /** An object with user properties, read for a change of its list. */
    interface PropertyOwner {
      readonly subject: string;
      readonly target: Target;
      readonly className: string;
      /** Its stored triples and those of what it owns, with their IDs. */
      readonly stored: readonly StoredRdfTriple[];
      /** Its properties in their order, with the subjects that hold them. */
      readonly properties: readonly PropertyItem[];
      readonly version: string;
    }

    /**
     * Objects with properties, read in a few searches: their own triples, and what they own
     * (properties, features, bendpoints, and for the model its metadata).
     */
    async function propertyOwners(
      model: string,
      modelId: string,
      subjects: readonly string[],
    ): Promise<Map<string, PropertyOwner>> {
      const unique = [...new Set(subjects)];
      const ids = unique.flatMap((subject) => {
        const ref = refOf(model, subject);
        return ref === undefined ? [] : [ref.id];
      });
      const containers = unique.flatMap((subject) =>
        subject === model ? [subject, metadataIri(model)] : [subject],
      );
      const [modelOwn, graphs, owned] = await Promise.all([
        unique.includes(model)
          ? read(() => client.triplesOfSubject(model))
          : Promise.resolve([] as readonly StoredTriple[]),
        ids.length === 0 ? Promise.resolve(new Map<string, SubjectGraph>()) : byIds(model, ids),
        read(() =>
          Promise.all(
            chunked(containers).map((chunk) =>
              client.subjectGraphsMatching([
                {
                  predicate: RDF_TERMS.container,
                  objects: chunk.map((value) => ({ termType: 'iri' as const, value })),
                },
                {
                  predicate: RDF_TERMS.type,
                  objects: OWNED_CLASSES.map((value) => ({ termType: 'iri' as const, value })),
                },
              ]),
            ),
          ),
        ),
      ]);
      const ownedBy = ownedByContainer(model, owned.flat());
      const owners = new Map<string, PropertyOwner>();
      for (const subject of unique) {
        const ref = refOf(model, subject);
        // The object of the ID, when it is of the kind of the target.
        const graph = ref === undefined ? undefined : graphs.get(ref.id);
        const own =
          subject === model ? modelOwn : graph?.subject === subject ? graph.triples : undefined;
        if (own === undefined || own.length === 0) {
          throw new OperationError(
            subject === model ? 'ModelNotFound' : 'ObjectNotFound',
            subject === model
              ? `No model ${modelId} is stored`
              : `The model has no ${ref === undefined ? 'object' : `${ref.kind} ${ref.id}`}`,
          );
        }
        const mine = ownedBy.get(subject) ?? [];
        const stored = storedRdf([...own, ...mine.flatMap((graph) => graph.triples)]).filter(
          ({ triple }) => belongsTo(subject, triple.subject),
        );
        const properties = mine
          .filter(
            (graph) =>
              graph.triples.some(
                (triple) => triple.predicate === RDF_TERMS.container && triple.object === subject,
              ) &&
              graph.triples.some(
                (triple) =>
                  triple.predicate === RDF_TERMS.type && triple.object === RDF_CLASSES.Property.iri,
              ),
          )
          .map((graph) => {
            const value = (predicate: string) =>
              graph.triples.find((triple) => triple.predicate === predicate)?.object;
            return {
              position: Number(value(RDF_TERMS.position) ?? 0),
              item: { key: value(PROPERTY_KEY) ?? '', value: value(PROPERTY_VALUE) ?? '' },
            };
          })
          .sort((a, b) => a.position - b.position)
          .map(({ item }) => item);
        const [className = ''] = classOf(own) ?? [];
        owners.set(subject, {
          subject,
          target: subject === model ? { kind: 'model' } : ownerTarget(subject, ref),
          className,
          stored,
          properties,
          version: objectVersion(
            subject,
            stored.map(({ triple }) => triple),
          ),
        });
      }
      return owners;
    }

    /**
     * The change that gives an object another list of properties, written as the partial mapping
     * writes properties (`<owner>/property/<index>`), with the version after it.
     */
    function propertyListChange(
      owner: PropertyOwner,
      modelId: string,
      items: readonly PropertyItem[],
    ): {
      readonly deleteIds: readonly string[];
      readonly insert: readonly RdfTriple[];
      readonly version: string;
    } {
      const isProperty = (subject: string) => isPropertyOf(subject, owner.subject);
      const old = owner.stored.filter(({ triple }) => isProperty(triple.subject));
      const next = objectsToTriples(
        items.map((item, index) => ({
          object: { eClass: 'Property', key: item.key, value: item.value },
          container: owner.subject,
          position: index,
          iri: propertyIri(owner.subject, index),
        })),
        { baseIri: options.baseIri, modelId },
      );
      const set = tripleChange(old, next);
      return {
        deleteIds: set.deleteIds,
        insert: set.insert,
        version: objectVersion(owner.subject, [
          ...owner.stored
            .filter(({ triple }) => !isProperty(triple.subject))
            .map(({ triple }) => triple),
          ...next,
        ]),
      };
    }

    /**
     * Renames and deletes keys of the user properties across the model (Archi:
     * UserPropertiesManagerDialog, RenamePropertyKeyCommand, DeletePropertyKeyCommand), each
     * property decided by the key it had (`withChangedKeys` of `core`). The model's metadata entries
     * are no user properties.
     */
    async function buildChangePropertyKeys(
      model: string,
      modelId: string,
      operation: ChangePropertyKeysOperation,
      at: string,
    ): Promise<Built> {
      const renamed = operation.renames.map((rename) => rename.key);
      const keys = [...renamed, ...operation.deletes];
      if (new Set(keys).size !== keys.length) {
        throw new OperationError(
          'NotApplicable',
          'A key is renamed or deleted more than once in one change',
        );
      }
      for (const rename of operation.renames) {
        assertXmlText(rename.newKey, 'key');
      }
      const change = {
        renames: new Map(operation.renames.map((rename) => [rename.key, rename.newKey])),
        deletes: new Set(operation.deletes),
      };
      const modelOwn = await read(() => client.triplesOfSubject(model));
      if (!classesOf(modelOwn).some((mapping) => mapping.iriKind === 'model')) {
        throw new OperationError('ModelNotFound', `No model ${modelId} is stored`);
      }
      const nothing: Operation = { type: 'changePropertyKeys', renames: [], deletes: [] };
      if (!changesPropertyKeys(change)) {
        return { change: undefined, versions: [], inverse: nothing };
      }
      // The properties with the keys; an empty key is not stored, so its properties are those
      // without one.
      const inModel = {
        predicate: RDF_TERMS.model,
        objects: [{ termType: 'iri' as const, value: model }],
      };
      const isProperty = {
        predicate: RDF_TERMS.type,
        objects: [{ termType: 'iri' as const, value: RDF_CLASSES.Property.iri }],
      };
      const stated = keys.filter((key) => key !== '');
      const found = await read(() =>
        keys.includes('')
          ? client.subjectGraphsMatching([inModel, isProperty])
          : Promise.all(
              chunked(stated).map((chunk) =>
                client.subjectGraphsMatching([
                  inModel,
                  isProperty,
                  {
                    predicate: PROPERTY_KEY,
                    objects: chunk.map((value) => ({
                      termType: 'literal' as const,
                      value,
                      datatype: 'xsd:string',
                    })),
                  },
                ]),
              ),
            ).then((pages) => pages.flat()),
      );
      const metadata = metadataIri(model);
      const containers = [
        ...new Set(
          found.flatMap((graph) => {
            const key =
              graph.triples.find((triple) => triple.predicate === PROPERTY_KEY)?.object ?? '';
            const container = graph.triples.find(
              (triple) => triple.predicate === RDF_TERMS.container,
            )?.object;
            return container === undefined || container === metadata || !keys.includes(key)
              ? []
              : [container];
          }),
        ),
      ];
      const owners = await propertyOwners(model, modelId, containers);
      const deleteIds: string[] = [];
      const insert: RdfTriple[] = [];
      const versions: TargetVersion[] = [];
      const lists: { target: Target; properties: PropertyItem[]; expected: string }[] = [];
      for (const owner of owners.values()) {
        const items = withChangedKeys(owner.properties, change);
        if (items === undefined) {
          continue;
        }
        const written = propertyListChange(owner, modelId, items);
        deleteIds.push(...written.deleteIds);
        insert.push(...written.insert);
        // The operation expects no version of the objects it changes: the answer gives the one it
        // replaced, from which the client follows its own change (issue #365).
        versions.push({ target: owner.target, version: written.version, previous: owner.version });
        lists.push({
          target: owner.target,
          properties: [...owner.properties],
          expected: written.version,
        });
      }
      if (lists.length === 0) {
        return { change: undefined, versions: [], inverse: nothing };
      }
      const last = lastChange(model, modelOwn, { by: actorNow(), at, operation: operation.type });
      return {
        change: {
          deleteTripleIds: [...deleteIds, ...last.deleteIds],
          insert: [...insert, ...last.insert].map(toTripleInput),
        },
        versions,
        inverse: { type: 'setPropertyLists', lists },
      };
    }

    /** Sets the properties of several objects, each at its expected version. */
    async function buildSetPropertyLists(
      model: string,
      modelId: string,
      operation: SetPropertyListsOperation,
      at: string,
    ): Promise<Built> {
      const modelOwn = await read(() => client.triplesOfSubject(model));
      if (!classesOf(modelOwn).some((mapping) => mapping.iriKind === 'model')) {
        throw new OperationError('ModelNotFound', `No model ${modelId} is stored`);
      }
      const subjects = operation.lists.map((list) => subjectOf(model, list.target));
      if (new Set(subjects).size !== subjects.length) {
        throw new OperationError('NotApplicable', 'An object has more than one list of properties');
      }
      const owners = await propertyOwners(model, modelId, subjects);
      const conflicts = operation.lists.flatMap((list, index) => {
        const owner = owners.get(subjects[index] ?? '');
        return owner === undefined || owner.version === list.expected
          ? []
          : [{ target: list.target, expected: list.expected, version: owner.version }];
      });
      if (conflicts.length > 0) {
        throw new OperationError('ConflictingChange', 'An object has changed since it was read', {
          conflicts,
        });
      }
      const deleteIds: string[] = [];
      const insert: RdfTriple[] = [];
      const versions: TargetVersion[] = [];
      const lists: { target: Target; properties: PropertyItem[]; expected: string }[] = [];
      operation.lists.forEach((list, index) => {
        const owner = owners.get(subjects[index] ?? '');
        if (owner === undefined) {
          return;
        }
        if (!isSubtypeOf(owner.className, 'Properties')) {
          throw new OperationError(
            'NotApplicable',
            `${describe(list.target)} is a ${owner.className}, which has no properties of its own`,
          );
        }
        for (const item of list.properties) {
          assertXmlText(item.key, 'key');
          assertXmlText(item.value, 'value');
        }
        const written = propertyListChange(owner, modelId, list.properties);
        deleteIds.push(...written.deleteIds);
        insert.push(...written.insert);
        versions.push({ target: list.target, version: written.version });
        lists.push({
          target: list.target,
          properties: [...owner.properties],
          expected: written.version,
        });
      });
      const inverse: Operation = { type: 'setPropertyLists', lists };
      if (deleteIds.length === 0 && insert.length === 0) {
        return { change: undefined, versions, inverse };
      }
      const last = lastChange(model, modelOwn, { by: actorNow(), at, operation: operation.type });
      return {
        change: {
          deleteTripleIds: [...deleteIds, ...last.deleteIds],
          insert: [...insert, ...last.insert].map(toTripleInput),
        },
        versions,
        inverse,
      };
    }

    /** The specializations of a model with their stored triples. */
    async function profilesOfModel(model: string): Promise<SubjectGraph[]> {
      return read(() =>
        client.subjectGraphsMatching([
          { predicate: RDF_TERMS.model, objects: [{ termType: 'iri', value: model }] },
          {
            predicate: RDF_TERMS.type,
            objects: [{ termType: 'iri', value: RDF_CLASSES.Profile.iri }],
          },
        ]),
      );
    }

    /** What the rules of specializations need of a stored one. */
    function profileOf(graph: SubjectGraph) {
      const value = (predicate: string) =>
        graph.triples.find((triple) => triple.predicate === predicate)?.object;
      return {
        subject: graph.subject,
        name: value(NAME) ?? '',
        conceptType: value(CONCEPT_TYPE) ?? '',
        position: Number(value(RDF_TERMS.position) ?? -1),
      };
    }

    /** The concepts of the model that have a specialization, with their own triples. */
    function conceptsWithProfile(model: string, profile: string): Promise<SubjectGraph[]> {
      return read(() =>
        client.subjectGraphsMatching([
          { predicate: RDF_TERMS.model, objects: [{ termType: 'iri', value: model }] },
          { predicate: PROFILE_REFERENCE, objects: [{ termType: 'iri', value: profile }] },
        ]),
      );
    }

    /**
     * Concepts written again with a change, as the partial mapping writes them: their own triples
     * and what they own (properties, features), each checked against the version expected of it.
     */
    async function rewriteConcepts(
      model: string,
      modelId: string,
      graphs: readonly SubjectGraph[],
      change: (concept: ModelObject) => ModelObject,
      expected: ReadonlyMap<string, string> = new Map(),
    ): Promise<{
      readonly deleteIds: string[];
      readonly insert: RdfTriple[];
      readonly versions: TargetVersion[];
    }> {
      const subjects = graphs.map((graph) => graph.subject);
      const owned = await read(() =>
        Promise.all(
          chunked(subjects).map((chunk) =>
            client.subjectGraphsMatching([
              {
                predicate: RDF_TERMS.container,
                objects: chunk.map((value) => ({ termType: 'iri' as const, value })),
              },
              {
                predicate: RDF_TERMS.type,
                objects: OWNED_CLASSES.map((value) => ({ termType: 'iri' as const, value })),
              },
            ]),
          ),
        ),
      );
      const ownedBy = ownedByContainer(model, owned.flat());
      const deleteIds: string[] = [];
      const insert: RdfTriple[] = [];
      const versions: TargetVersion[] = [];
      const conflicts: Conflict[] = [];
      for (const graph of graphs) {
        const id = refOf(model, graph.subject)?.id ?? '';
        const mine = (ownedBy.get(graph.subject) ?? []).flatMap((each) => each.triples);
        const stored = storedRdf([...graph.triples, ...mine]).filter(({ triple }) =>
          belongsTo(graph.subject, triple.subject),
        );
        const version = objectVersion(
          graph.subject,
          stored.map(({ triple }) => triple),
        );
        const wanted = expected.get(id);
        if (wanted !== undefined && wanted !== version) {
          conflicts.push({ target: { kind: 'concept', id }, expected: wanted, version });
          continue;
        }
        const object = triplesToObjects(
          stored.map(({ triple }) => triple),
          model,
          [graph.subject],
        ).get(graph.subject);
        if (object === undefined) {
          throw new OperationError('ObjectNotFound', `The model has no concept ${id}`);
        }
        const value = (predicate: string) =>
          graph.triples.find((triple) => triple.predicate === predicate)?.object;
        const container = value(RDF_TERMS.container);
        const position = value(RDF_TERMS.position);
        const next = objectsToTriples(
          [
            {
              object: change(object),
              ...(container === undefined ? {} : { container }),
              ...(position === undefined ? {} : { position: Number(position) }),
            },
          ],
          { baseIri: options.baseIri, modelId },
        );
        const set = tripleChange(stored, next);
        deleteIds.push(...set.deleteIds);
        insert.push(...set.insert);
        // A concept whose version the operation does not expect, as those of a deleted
        // specialization, is answered with the version it had (issue #365).
        versions.push({
          target: { kind: 'concept', id },
          version: objectVersion(graph.subject, next),
          ...(wanted === undefined ? { previous: version } : {}),
        });
      }
      if (conflicts.length > 0) {
        throw new OperationError('ConflictingChange', 'A concept has changed since it was read', {
          conflicts,
        });
      }
      return { deleteIds, insert, versions };
    }

    /** The specialization that a profile operation addresses, checked against its version. */
    async function profileSnapshot(
      model: string,
      modelId: string,
      target: ProfileTarget,
      expected: string,
    ): Promise<{ readonly stored: Snapshot; readonly object: Readonly<Record<string, unknown>> }> {
      const stored = await snapshot(model, modelId, target);
      if (stored.version !== expected) {
        throw new OperationError(
          'ConflictingChange',
          `${describe(target)} has changed since it was read`,
          { conflicts: [{ target, expected, version: stored.version }] },
        );
      }
      const object = triplesToObjects(
        stored.stored.map(({ triple }) => triple),
        model,
        [stored.subject],
      ).get(stored.subject);
      if (object === undefined) {
        throw new OperationError('ObjectNotFound', `The model has no ${describe(target)}`);
      }
      return { stored, object: object as unknown as Readonly<Record<string, unknown>> };
    }

    function checkConceptType(conceptType: string): void {
      if (!PROFILE_CONCEPT_TYPES.includes(conceptType)) {
        throw new OperationError(
          'UnknownType',
          `${conceptType} is no element or relationship type that a specialization can restrict to`,
        );
      }
    }

    function checkProfileImage(conceptType: string): void {
      if (!canHaveProfileImage(conceptType)) {
        throw new OperationError(
          'NotApplicable',
          `A specialization of ${conceptType} has no image: only those of elements other than a Junction have one`,
        );
      }
    }

    function invalidName(conceptType: string): OperationError {
      return new OperationError(
        'InvalidName',
        `A specialization of ${conceptType} needs a name that is not blank and that no other one has`,
      );
    }

    /**
     * Creates a specialization (Archi: ProfilesManagerDialog, AddListMemberCommand) at the end of
     * the model's list or at its stored place, and gives it to concepts, as the inverse of a
     * delete does.
     */
    async function buildCreateProfile(
      model: string,
      modelId: string,
      operation: CreateProfileOperation,
      at: string,
    ): Promise<Built> {
      const modelOwn = await read(() => client.triplesOfSubject(model));
      if (!classesOf(modelOwn).some((mapping) => mapping.iriKind === 'model')) {
        throw new OperationError('ModelNotFound', `No model ${modelId} is stored`);
      }
      // A restore puts back what was stored, which an imported model may hold although a new
      // specialization could not be (a blank or shared name, no concept type).
      const restore = operation.restore === true;
      if (!restore) {
        checkConceptType(operation.conceptType);
      }
      assertXmlText(operation.name, 'name');
      assertXmlText(operation.conceptType, 'concept type');
      for (const feature of operation.features ?? []) {
        assertXmlText(feature.name, 'feature name');
        assertXmlText(feature.value, 'feature value');
      }
      // Also of a restore, which asks no image that the model holds (issue #386).
      if (operation.imagePath !== undefined) {
        assertXmlText(operation.imagePath, 'image path');
      }
      const conceptIds = (operation.concepts ?? []).map((concept) => concept.id);
      const [taken, profiles, concepts] = await Promise.all([
        byIds(model, [operation.id]),
        profilesOfModel(model),
        conceptIds.length === 0
          ? Promise.resolve(new Map<string, SubjectGraph>())
          : byIds(model, conceptIds),
      ]);
      if (taken.size > 0) {
        throw new OperationError('ObjectExists', `The model has an object ${operation.id} already`);
      }
      const others = profiles.map(profileOf);
      if (!restore && !isValidProfileName(others, operation.name, operation.conceptType)) {
        throw invalidName(operation.conceptType);
      }
      // An image that the model does not hold, as an imported model may name (issue #386).
      if (operation.imagePath !== undefined && !restore) {
        checkProfileImage(operation.conceptType);
        await checkImage(model, operation.imagePath);
      }
      if (
        operation.position !== undefined &&
        others.some((profile) => profile.position === operation.position)
      ) {
        throw new OperationError(
          'InvalidIndex',
          `Another specialization has the place ${String(operation.position)}`,
        );
      }
      const position =
        operation.position ?? Math.max(-1, ...others.map((profile) => profile.position)) + 1;
      const profile = {
        ...createObject('Profile', {
          id: operation.id,
          name: operation.name,
          ...(operation.conceptType === '' ? {} : { conceptType: operation.conceptType }),
          specialization: operation.specialization ?? true,
          features: (operation.features ?? []).map((feature) =>
            createObject('Feature', { name: feature.name, value: feature.value }),
          ),
        }),
        ...(operation.imagePath === undefined ? {} : { imagePath: operation.imagePath }),
      } as unknown as ModelObject;
      const triples = objectsToTriples([{ object: profile, container: model, position }], {
        baseIri: options.baseIri,
        modelId,
      });
      const subject = resourceIri(model, 'profile', operation.id);
      // The concepts that take it back, each of its concept type.
      const graphs = conceptIds.map((id) => {
        const graph = concepts.get(id);
        if (graph === undefined) {
          throw new OperationError('ObjectNotFound', `The model has no concept ${id}`);
        }
        const [className] = classOf(graph.triples) ?? [];
        if (!restore && className !== operation.conceptType) {
          throw new OperationError(
            'NotApplicable',
            `The concept ${id} is a ${className ?? 'resource'}, not a ${operation.conceptType}`,
          );
        }
        return graph;
      });
      // Each concept takes it beside the specializations it has. A concept's specializations are
      // stored without an order (ADR-0007, `mdl:profile`); Archi gives a concept one.
      const given = await rewriteConcepts(
        model,
        modelId,
        graphs,
        (concept) => {
          const profiles = (concept as unknown as { profiles?: readonly string[] }).profiles ?? [];
          return profiles.includes(operation.id)
            ? concept
            : ({ ...concept, profiles: [...profiles, operation.id] } as ModelObject);
        },
        new Map((operation.concepts ?? []).map((concept) => [concept.id, concept.expected])),
      );
      const version = objectVersion(subject, triples);
      const last = lastChange(model, modelOwn, { by: actorNow(), at, operation: operation.type });
      const target: ProfileTarget = { kind: 'profile', id: operation.id };
      return {
        change: {
          deleteTripleIds: [...given.deleteIds, ...last.deleteIds],
          insert: [...triples, ...given.insert, ...last.insert].map(toTripleInput),
        },
        versions: [{ target, version }, ...given.versions],
        inverse: { type: 'deleteProfile', target, expected: version },
      };
    }

    /**
     * Changes the name, concept type, or image of a specialization (Archi: ProfilesManagerDialog,
     * ChangeProfileCommand, which swaps the changed copy in; its ID and its concepts stay).
     */
    async function buildSetProfile(
      model: string,
      modelId: string,
      operation: SetProfileOperation,
      at: string,
    ): Promise<Built> {
      const { target } = operation;
      const { stored, object } = await profileSnapshot(model, modelId, target, operation.expected);
      const text = (name: string) => {
        const value = object[name];
        return typeof value === 'string' ? value : '';
      };
      const current = {
        name: text('name'),
        conceptType: text('conceptType'),
        imagePath: text('imagePath') === '' ? undefined : text('imagePath'),
      };
      const next = {
        name: operation.name ?? current.name,
        conceptType: operation.conceptType ?? current.conceptType,
        imagePath:
          operation.imagePath === undefined
            ? current.imagePath
            : (operation.imagePath ?? undefined),
      };
      // A restore puts back what was stored, as the inverse of a change does (see createProfile).
      const restore = operation.restore === true;
      if (operation.name !== undefined) {
        assertXmlText(operation.name, 'name');
      }
      // Also of a restore, which asks no image that the model holds (issue #386).
      if (typeof operation.imagePath === 'string') {
        assertXmlText(operation.imagePath, 'image path');
      }
      if (next.conceptType !== current.conceptType) {
        if (!restore) {
          checkConceptType(next.conceptType);
        }
        assertXmlText(next.conceptType, 'concept type');
        const users = await conceptsWithProfile(model, stored.subject);
        if (users.length > 0) {
          throw new OperationError(
            'ProfileInUse',
            `${String(users.length)} concepts have ${describe(target)}, so its concept type stays`,
          );
        }
      }
      if (!restore && (next.name !== current.name || next.conceptType !== current.conceptType)) {
        const others = (await profilesOfModel(model))
          .map(profileOf)
          .filter((profile) => profile.subject !== stored.subject);
        if (!isValidProfileName(others, next.name, next.conceptType)) {
          throw invalidName(next.conceptType);
        }
      }
      // An image that the model does not hold, as an imported model may name (issue #386).
      if (next.imagePath !== undefined && !restore) {
        checkProfileImage(next.conceptType);
        if (next.imagePath !== current.imagePath) {
          await checkImage(model, next.imagePath);
        }
      }
      const changed: Record<string, unknown> = { ...object, name: next.name };
      // A specialization without a concept type stays without one, rather than taking ''.
      if (next.conceptType === '') {
        delete changed.conceptType;
      } else {
        changed.conceptType = next.conceptType;
      }
      if (next.imagePath === undefined) {
        delete changed.imagePath;
      } else {
        changed.imagePath = next.imagePath;
      }
      const position = stored.own.find((triple) => triple.predicate === RDF_TERMS.position)?.object;
      const triples = objectsToTriples(
        [
          {
            object: changed as unknown as ModelObject,
            container: model,
            ...(position === undefined ? {} : { position: Number(position) }),
          },
        ],
        { baseIri: options.baseIri, modelId },
      );
      const version = objectVersion(stored.subject, triples);
      const set = tripleChange(stored.stored, triples);
      const inverse: Operation = {
        type: 'setProfile',
        target,
        ...(operation.name === undefined ? {} : { name: current.name }),
        ...(operation.conceptType === undefined ? {} : { conceptType: current.conceptType }),
        ...(operation.imagePath === undefined ? {} : { imagePath: current.imagePath ?? null }),
        expected: version,
        restore: true,
      };
      const versions = [{ target, version }];
      if (set.deleteIds.length === 0 && set.insert.length === 0) {
        return { change: undefined, versions, inverse };
      }
      const last = lastChange(model, stored.modelOwn, {
        by: actorNow(),
        at,
        operation: operation.type,
      });
      return {
        change: {
          deleteTripleIds: [...set.deleteIds, ...last.deleteIds],
          insert: [...set.insert, ...last.insert].map(toTripleInput),
        },
        versions,
        inverse,
      };
    }

    /**
     * Deletes a specialization (Archi: DeleteProfileCommand): the concepts that have it lose it
     * first. The inverse creates it again at its place and gives it back to them.
     */
    async function buildDeleteProfile(
      model: string,
      modelId: string,
      operation: DeleteProfileOperation,
      at: string,
    ): Promise<Built> {
      const { target } = operation;
      const { stored, object } = await profileSnapshot(model, modelId, target, operation.expected);
      const users = await conceptsWithProfile(model, stored.subject);
      const taken = await rewriteConcepts(model, modelId, users, (concept) => {
        const profiles = (concept as unknown as { profiles?: readonly string[] }).profiles ?? [];
        return { ...concept, profiles: profiles.filter((id) => id !== target.id) } as ModelObject;
      });
      const text = (name: string) => {
        const value = object[name];
        return typeof value === 'string' ? value : '';
      };
      const features = Array.isArray(object.features)
        ? (object.features as readonly Record<string, unknown>[]).map((feature) => ({
            name: typeof feature.name === 'string' ? feature.name : '',
            value: typeof feature.value === 'string' ? feature.value : '',
          }))
        : [];
      const position = stored.own.find((triple) => triple.predicate === RDF_TERMS.position)?.object;
      const last = lastChange(model, stored.modelOwn, {
        by: actorNow(),
        at,
        operation: operation.type,
      });
      return {
        change: {
          deleteTripleIds: [
            ...stored.stored.map(({ id }) => id),
            ...taken.deleteIds,
            ...last.deleteIds,
          ],
          insert: [...taken.insert, ...last.insert].map(toTripleInput),
        },
        versions: taken.versions,
        inverse: {
          type: 'createProfile',
          id: target.id,
          name: text('name'),
          conceptType: text('conceptType'),
          ...(text('imagePath') === '' ? {} : { imagePath: text('imagePath') }),
          ...(object.specialization === false ? { specialization: false } : {}),
          ...(features.length === 0 ? {} : { features }),
          position: Number(position ?? 0),
          restore: true,
          ...(taken.versions.length === 0
            ? {}
            : {
                concepts: taken.versions.map(({ target: concept, version }) => ({
                  id: concept.kind === 'model' ? '' : concept.id,
                  expected: version,
                })),
              }),
        },
      };
    }

    async function buildText(
      model: string,
      modelId: string,
      operation: TextOperation,
      at: string,
    ): Promise<Built> {
      const target = targetOf(operation);
      const read = await snapshot(model, modelId, target);
      if (read.version !== operation.expected) {
        throw new OperationError(
          'ConflictingChange',
          `${describe(target)} has changed since it was read`,
          { conflicts: [{ target, expected: operation.expected, version: read.version }] },
        );
      }
      const object = triplesToObjects(
        read.stored.map(({ triple }) => triple),
        model,
        [read.subject],
      ).get(read.subject);
      if (object === undefined) {
        throw new OperationError('ObjectNotFound', `The model has no ${describe(target)}`);
      }
      // A restore, which the inverse of these is, puts back a value that was stored, which an
      // imported model may hold against the rules of a new edit (issue #386).
      if (operation.type === 'setSpecialization' && operation.profile !== undefined) {
        await checkProfile(model, operation.profile, object.eClass, operation.restore === true);
      }
      if (
        operation.type === 'setViewpoint' &&
        operation.restore !== true &&
        operation.viewpoint !== '' &&
        object.eClass === 'ArchimateDiagramModel' &&
        !(await viewpoints()).includes(operation.viewpoint)
      ) {
        throw new OperationError(
          'UnknownViewpoint',
          `No viewpoint ${operation.viewpoint} is installed`,
        );
      }
      // A component's formats depend on the class of the concept it shows (a junction, a
      // grouping), and an image that it shows is one that the model holds.
      const conceptId =
        target.kind === 'component' &&
        (operation.type === 'setFormat' || operation.type === 'setLabelExpression')
          ? ((object as { archimateElement?: string; archimateRelationship?: string })
              .archimateElement ??
            (object as { archimateRelationship?: string }).archimateRelationship)
          : undefined;
      const conceptType =
        conceptId === undefined
          ? undefined
          : classOf(await ownTriples(resourceIri(model, 'concept', conceptId)))?.[0];
      if (
        operation.type === 'setFormat' &&
        operation.restore !== true &&
        typeof operation.formats.imagePath === 'string'
      ) {
        await checkImage(model, operation.formats.imagePath);
      }
      const { changed, inverse } = changeText(
        object,
        operation,
        componentKindOf(object as unknown as Readonly<Record<string, unknown>>, conceptType),
      );
      const value = (predicate: string) =>
        read.own.find((triple) => triple.predicate === predicate)?.object;
      const container = value(RDF_TERMS.container);
      const position = value(RDF_TERMS.position);
      // A connection keeps its place among the connections that end at its target, which the part
      // written here (the connection alone) cannot tell.
      const targetPosition = value(RDF_TERMS.targetPosition);
      const next = objectsToTriples(
        [
          {
            object: changed,
            ...(container === undefined ? {} : { container }),
            ...(position === undefined ? {} : { position: Number(position) }),
          },
        ],
        {
          baseIri: options.baseIri,
          modelId,
          ...(targetPosition === undefined || target.kind === 'model'
            ? {}
            : { targetPositions: new Map([[target.id, Number(targetPosition)]]) }),
        },
      );
      const version = objectVersion(read.subject, next);
      const set = tripleChange(read.stored, next);
      const versions = [{ target, version }];
      if (set.deleteIds.length === 0 && set.insert.length === 0) {
        return { change: undefined, versions, inverse: inverse(version) };
      }
      const last = lastChange(model, read.modelOwn, {
        by: actorNow(),
        at,
        operation: operation.type,
      });
      return {
        change: {
          deleteTripleIds: [...set.deleteIds, ...last.deleteIds],
          insert: [...set.insert, ...last.insert].map(toTripleInput),
        },
        versions,
        inverse: inverse(version),
      };
    }

    /** Deletes the targets with everything they take along (deletion.ts). */
    async function buildDelete(
      model: string,
      operation: DeleteOperation,
      at: string,
    ): Promise<Built> {
      const { targets } = operation;
      refuseTwice(
        targets.map(({ target }) => target),
        'delete',
      );
      const [owns, modelOwn] = await read(() =>
        Promise.all([
          Promise.all(
            targets.map(({ target }) => client.triplesOfSubject(subjectOf(model, target))),
          ),
          client.triplesOfSubject(model),
        ]),
      );
      if (!classesOf(modelOwn).some((mapping) => mapping.iriKind === 'model')) {
        throw new OperationError('ModelNotFound', 'No such model is stored');
      }
      const roots: SubjectGraph[] = targets.map(({ target }, index) => {
        const own = owns[index] ?? [];
        if (classOf(own)?.[1].iriKind !== target.kind) {
          throw new OperationError('ObjectNotFound', `The model has no ${describe(target)}`);
        }
        // Archi deletes user folders only (DeleteCommandHandler.canDelete); a top-level folder has
        // its folder type stored, a user folder none.
        if (target.kind === 'folder' && own.some((triple) => triple.predicate === FOLDER_TYPE)) {
          throw new OperationError('FixedFolder', `The top-level ${describe(target)} stays`);
        }
        return { subject: subjectOf(model, target), triples: own };
      });
      const deletion = await read(() => gatherDeletion(client, model, roots));
      const deleted = [...deletion.values()].flat();
      const conflicts: Conflict[] = [];
      const versions = storedVersions(
        targets.map(({ target }) => subjectOf(model, target)),
        deleted,
      );
      for (const { target, expected } of targets) {
        const version = versions.get(subjectOf(model, target)) ?? '';
        if (version !== expected) {
          conflicts.push({ target, expected, version });
        }
      }
      if (conflicts.length > 0) {
        throw new OperationError(
          'ConflictingChange',
          'An object to delete has changed since it was read',
          {
            conflicts,
          },
        );
      }
      const restorable = restorableOf(model, deletion);
      const last = lastChange(model, modelOwn, { by: actorNow(), at, operation: operation.type });
      return {
        change: {
          deleteTripleIds: [...new Set(deleted.map((triple) => triple.id)), ...last.deleteIds],
          insert: last.insert.map(toTripleInput),
        },
        versions: [],
        inverse: {
          type: 'restore',
          targets: targets.map(({ target }) => target),
          objects: restorable.objects.map(({ container, position, object }) => ({
            container,
            ...(position === undefined ? {} : { position }),
            object: object as unknown as Record<string, unknown>,
          })) as RestoreOperation['objects'],
          targetPositions: restorable.targetPositions,
          positions: restorable.positions,
        },
        impact: impactOf(model, deletion),
      };
    }

    /** Restores what a delete deleted: the inverse of a delete. */
    async function buildRestore(
      model: string,
      modelId: string,
      operation: RestoreOperation,
      at: string,
      /** The name of the operation in the model's last change: a restore, or an addComponents. */
      as: string = operation.type,
    ): Promise<Built> {
      refuseTwice(operation.targets, 'restore');
      operation.objects.forEach((item, index) => {
        assertModelClasses(item.object, `restored object ${String(index)}`);
        assertXmlTexts(item.object, `restored object ${String(index)}`);
      });
      const objects = operation.objects.map((item) => ({
        ...item,
        object: item.object as unknown as ModelObject,
      }));
      const ids = objects.flatMap((item) => idsIn(item.object));
      const restored = new Set(ids);
      const containers = [
        ...new Map(
          objects.map((item) => [
            resourceIri(model, item.container.kind, item.container.id),
            item.container,
          ]),
        ),
      ];
      const outside = containers.filter(([, ref]) => !restored.has(ref.id));
      // The restored connections that end at a stored component, which other connections may end
      // at too.
      const connectionTargets = new Map<string, string>();
      for (const item of objects) {
        visitModel(item.object, (object) => {
          const values = object as unknown as { readonly id?: unknown; readonly target?: unknown };
          if (
            isSubtypeOf(object.eClass, 'DiagramModelConnection') &&
            typeof values.id === 'string' &&
            typeof values.target === 'string' &&
            !restored.has(values.target)
          ) {
            connectionTargets.set(values.id, resourceIri(model, 'component', values.target));
          }
        });
      }
      const storedTargets = [...new Set(connectionTargets.values())];
      const [modelOwn, existing, containerGraphs, siblings, endingAt] = await read(() =>
        Promise.all([
          client.triplesOfSubject(model),
          Promise.all(
            chunked([...restored]).map((chunk) =>
              client.subjectGraphsMatching([
                { predicate: RDF_TERMS.model, objects: [{ termType: 'iri', value: model }] },
                {
                  predicate: ARCHI_ID,
                  objects: chunk.map((value) => ({
                    termType: 'literal' as const,
                    value,
                    datatype: 'xsd:string',
                  })),
                },
              ]),
            ),
          ),
          Promise.all(outside.map(([subject]) => client.triplesOfSubject(subject))),
          outside.length === 0
            ? Promise.resolve([])
            : client.subjectGraphsMatching([
                {
                  predicate: RDF_TERMS.container,
                  objects: outside.map(([subject]) => ({
                    termType: 'iri' as const,
                    value: subject,
                  })),
                },
              ]),
          storedTargets.length === 0
            ? Promise.resolve([])
            : client.subjectGraphsMatching([
                {
                  predicate: CONNECTION_TARGET,
                  objects: storedTargets.map((value) => ({ termType: 'iri' as const, value })),
                },
              ]),
        ]),
      );
      if (!classesOf(modelOwn).some((mapping) => mapping.iriKind === 'model')) {
        throw new OperationError('ModelNotFound', `No model ${modelId} is stored`);
      }
      const stored = existing.flat();
      if (stored.length > 0) {
        const found = stored.flatMap((graph) => {
          const ref = refOf(model, graph.subject);
          return ref === undefined ? [] : [ref.id];
        });
        throw new OperationError(
          'ObjectExists',
          `The model has ${found.join(', ')} already, which the restore would add`,
        );
      }
      outside.forEach(([subject, ref], index) => {
        if (classOf(containerGraphs[index] ?? [])?.[1].iriKind !== ref.kind) {
          throw new OperationError(
            'ConflictingChange',
            `The ${ref.kind} ${ref.id} that held a deleted object is gone; ${subject} cannot take it back`,
          );
        }
      });
      // An object goes back to its place, or to the end of its list when another object took it.
      const taken = new Map<string, Set<number>>();
      const listKey = (container: string, className: string) => `${container} ${listOf(className)}`;
      for (const graph of siblings) {
        const container = graph.triples.find((triple) => triple.predicate === RDF_TERMS.container);
        const position = graph.triples.find((triple) => triple.predicate === RDF_TERMS.position);
        const className = classOf(graph.triples)?.[0];
        if (container !== undefined && position !== undefined && className !== undefined) {
          const key = listKey(container.object, className);
          taken.set(key, (taken.get(key) ?? new Set()).add(Number(position.object)));
        }
      }
      const places = new ListPlaces(taken);
      const placed = objects.map(({ container, position, object }) => {
        const containerIri = resourceIri(model, container.kind, container.id);
        const place = places.claim(listKey(containerIri, object.eClass), position);
        return { object, container: containerIri, position: place };
      });
      // A connection to a stored component takes its place among the connections that end there:
      // the place it is given when no other connection has it, else after the last one. The given
      // places go first, so that a connection without one does not take another's.
      const targetPositions = new Map(Object.entries(operation.targetPositions));
      const takenAt = new Map<string, Set<number>>();
      for (const graph of endingAt) {
        const target = graph.triples.find((triple) => triple.predicate === CONNECTION_TARGET);
        const position = graph.triples.find(
          (triple) => triple.predicate === RDF_TERMS.targetPosition,
        );
        if (target !== undefined && position !== undefined) {
          takenAt.set(
            target.object,
            (takenAt.get(target.object) ?? new Set()).add(Number(position.object)),
          );
        }
      }
      const placesAt = new ListPlaces(takenAt);
      const unplaced: string[] = [];
      for (const [id, target] of connectionTargets) {
        const wanted = targetPositions.get(id);
        if (wanted === undefined || !placesAt.claimIfFree(target, wanted)) {
          unplaced.push(id);
        }
      }
      for (const id of unplaced) {
        targetPositions.set(id, placesAt.claim(connectionTargets.get(id) ?? ''));
      }
      let next: RdfTriple[];
      try {
        next = objectsToTriples(placed, {
          baseIri: options.baseIri,
          modelId,
          targetPositions,
          positions: new Map(Object.entries(operation.positions ?? {})),
        });
      } catch (error: unknown) {
        if (error instanceof ModelRdfError) {
          throw new OperationError('InvalidObject', error.message);
        }
        throw error;
      }
      await checkRestoredReferences(model, next);
      const versionOf = objectVersions(
        operation.targets.map((target) => subjectOf(model, target)),
        next,
      );
      const versions = operation.targets.map((target) => ({
        target,
        version: versionOf.get(subjectOf(model, target)) ?? '',
      }));
      const last = lastChange(model, modelOwn, { by: actorNow(), at, operation: as });
      return {
        change: {
          deleteTripleIds: last.deleteIds,
          insert: [...next, ...last.insert].map(toTripleInput),
        },
        versions,
        inverse: {
          type: 'delete',
          targets: versions.map(({ target, version }) => ({
            target,
            expected: version,
          })),
        },
      };
    }

    /**
     * The partial mapper resolves outside references by IRI only. A restore must check them
     * against the current model: another edit may have deleted an endpoint since the delete.
     * This covers every stored reference, also those within restored views and user folders.
     */
    async function checkRestoredReferences(
      model: string,
      next: readonly RdfTriple[],
    ): Promise<void> {
      const classes = new Map<string, string>();
      for (const triple of next) {
        if (triple.predicate === RDF_TERMS.type) {
          const found = CLASS_BY_IRI.get(triple.object.value);
          if (found !== undefined) {
            classes.set(triple.subject, found[0]);
          }
        }
      }
      const references = next.filter((triple) => REFERENCE_TYPES.has(triple.predicate));
      const outside = [...new Set(references.map((triple) => triple.object.value))].filter(
        (subject) => !classes.has(subject),
      );
      for (const chunk of chunked(outside)) {
        const graphs = await read(() =>
          client.subjectGraphsMatching([
            { predicate: RDF_TERMS.model, objects: [{ termType: 'iri', value: model }] },
            {
              predicate: ARCHI_ID,
              objects: chunk.map((subject) => ({
                termType: 'literal' as const,
                value: refOf(model, subject)?.id ?? '',
                datatype: 'xsd:string',
              })),
            },
          ]),
        );
        for (const graph of graphs) {
          const found = classOf(graph.triples);
          if (found !== undefined) {
            classes.set(graph.subject, found[0]);
          }
        }
      }
      for (const triple of references) {
        const actual = classes.get(triple.object.value);
        const expected = REFERENCE_TYPES.get(triple.predicate) ?? '';
        if (actual === undefined) {
          throw new OperationError(
            'ConflictingChange',
            `The restored object ${triple.subject} refers to ${triple.object.value}, which is gone`,
          );
        }
        if (actual !== expected && !isSubtypeOf(actual, expected)) {
          throw new OperationError(
            'InvalidObject',
            `The restored object ${triple.subject} refers to a ${actual} where a ${expected} is required`,
          );
        }
      }
    }

    /** The folder and the type of the top-level folder that it is in, or is. */
    async function folderOf(
      model: string,
      folderId: string,
      own: (subject: string) => Promise<readonly StoredTriple[]> = (subject) =>
        read(() => client.triplesOfSubject(subject)),
    ): Promise<{
      readonly subject: string;
      readonly topType: string;
      /** The folder and the folders above it, up to and with its top-level folder. */
      readonly chain: readonly string[];
    }> {
      const subject = resourceIri(model, 'folder', folderId);
      const chain: string[] = [];
      let current = subject;
      // As deep as a model file may nest its folders.
      for (let depth = 0; depth < MAX_XML_DEPTH; depth++) {
        chain.push(current);
        const triples = await own(current);
        if (classOf(triples)?.[0] !== 'Folder') {
          if (current === subject) {
            throw new OperationError('ObjectNotFound', `The model has no folder ${folderId}`);
          }
          break;
        }
        const type = triples.find((triple) => triple.predicate === FOLDER_TYPE)?.object;
        if (type !== undefined) {
          return { subject, topType: FOLDER_TYPES.get(type) ?? '', chain };
        }
        const container = triples.find(
          (triple) => triple.predicate === RDF_TERMS.container,
        )?.object;
        if (container === undefined) {
          break;
        }
        current = container;
      }
      throw new OperationError(
        'StoredModelInvalid',
        `The folder ${folderId} is not within a top-level folder`,
      );
    }

    /**
     * Checks that a profile is a specialization of the class (SetProfileCommand.canExecute), and
     * answers its name.
     */
    async function checkProfile(
      model: string,
      profileId: string,
      className: string,
      /**
       * A specialization given back as it was stored: also one that is no specialization, which an
       * imported model may hold (Archi's model checker asks only its concept type; issue #386).
       */
      restore = false,
    ): Promise<string> {
      const own = await read(() =>
        client.triplesOfSubject(resourceIri(model, 'profile', profileId)),
      );
      if (classOf(own)?.[0] !== 'Profile') {
        throw new OperationError('ObjectNotFound', `The model has no profile ${profileId}`);
      }
      const value = (feature: string) =>
        own.find((triple) => triple.predicate === predicateOf(feature))?.object;
      if (!restore && value('Profile.specialization') === 'false') {
        throw new OperationError('NotApplicable', `The profile ${profileId} is no specialization`);
      }
      const conceptType = value('Profile.conceptType');
      if (conceptType !== className) {
        throw new OperationError(
          'NotApplicable',
          `The profile ${profileId} specializes ${conceptType ?? 'no type'}, not ${className}`,
        );
      }
      return value('Nameable.name') ?? '';
    }

    /** The IDs of the viewpoints installed in OneDB. */
    async function viewpoints(): Promise<readonly string[]> {
      try {
        return await options.viewpoints();
      } catch (error) {
        throw metamodelUnavailable(error);
      }
    }

    /** The relationship rules installed in OneDB. */
    async function rules(): Promise<RelationshipsMatrix> {
      try {
        return await options.rules();
      } catch (error) {
        throw metamodelUnavailable(error);
      }
    }

    /** The Archi ID of a top-level folder of the model, by its folder type. */
    async function topFolderId(model: string, modelId: string, type: string): Promise<string> {
      const value = [...FOLDER_TYPES].find(([, name]) => name === type)?.[0] ?? '';
      const [found] = await read(() =>
        client.subjectGraphsMatching([
          { predicate: RDF_TERMS.container, objects: [{ termType: 'iri', value: model }] },
          { predicate: FOLDER_TYPE, objects: [{ termType: 'iri', value }] },
        ]),
      );
      const ref = found === undefined ? undefined : refOf(model, found.subject);
      if (ref?.kind === 'folder') {
        return ref.id;
      }
      const modelOwn = await read(() => client.triplesOfSubject(model));
      if (!classesOf(modelOwn).some((mapping) => mapping.iriKind === 'model')) {
        throw new OperationError('ModelNotFound', `No model ${modelId} is stored`);
      }
      throw new OperationError('StoredModelInvalid', `The model has no ${type} folder`);
    }

    /**
     * Checks a new relationship against the installed rules, as Archi's isValidRelationship does
     * (ported in core): with the relationships at both ends, for the junction rules and
     * hasDirectRelationship.
     */
    async function checkRelationship(
      model: string,
      type: RelationshipType,
      sourceId: string,
      targetId: string,
      /** A relationship that moves to these ends, which the rules do not see at its old ones. */
      moving?: string,
    ): Promise<void> {
      const ends = [sourceId, targetId].map((id) => resourceIri(model, 'concept', id));
      const endObjects = ends.map((value) => ({ termType: 'iri' as const, value }));
      const [sourceOwn, targetOwn, outgoing, incoming, matrix] = await Promise.all([
        read(() => client.triplesOfSubject(ends[0] ?? '')),
        read(() => client.triplesOfSubject(ends[1] ?? '')),
        read(() =>
          client.subjectGraphsMatching([{ predicate: RELATIONSHIP_SOURCE, objects: endObjects }]),
        ),
        read(() =>
          client.subjectGraphsMatching([{ predicate: RELATIONSHIP_TARGET, objects: endObjects }]),
        ),
        rules(),
      ]);
      const conceptOf = (id: string, own: readonly StoredTriple[]): ConceptRef => {
        const found = classOf(own);
        if (found?.[1].iriKind !== 'concept') {
          throw new OperationError('ObjectNotFound', `The model has no concept ${id}`);
        }
        return { id, type: found[0] as ConceptType };
      };
      const source = conceptOf(sourceId, sourceOwn);
      const target = conceptOf(targetId, targetOwn);
      // The relationships at both ends, and the types of the concepts at their other ends.
      const relationships = new Map(
        [...outgoing, ...incoming].map((graph) => [graph.subject, graph.triples]),
      );
      const types = new Map<string, ConceptType>([
        [ends[0] ?? '', source.type],
        [ends[1] ?? '', target.type],
      ]);
      const endOf = (triples: readonly StoredTriple[], predicate: string) =>
        triples.find((triple) => triple.predicate === predicate)?.object;
      const others = new Set<string>();
      for (const triples of relationships.values()) {
        for (const end of [
          endOf(triples, RELATIONSHIP_SOURCE),
          endOf(triples, RELATIONSHIP_TARGET),
        ]) {
          if (end !== undefined && !types.has(end)) {
            others.add(end);
          }
        }
      }
      for (const chunk of chunked([...others])) {
        const graphs = await read(() =>
          client.subjectGraphsMatching([
            { predicate: RDF_TERMS.model, objects: [{ termType: 'iri', value: model }] },
            {
              predicate: ARCHI_ID,
              objects: chunk.map((subject) => ({
                termType: 'literal' as const,
                value: refOf(model, subject)?.id ?? '',
                datatype: 'xsd:string',
              })),
            },
          ]),
        );
        for (const graph of graphs) {
          const found = classOf(graph.triples);
          if (found !== undefined) {
            types.set(graph.subject, found[0] as ConceptType);
          }
        }
      }
      const refs = [...relationships].flatMap(([subject, triples]): RelationshipRef[] => {
        const relationship = classOf(triples)?.[0];
        const ref = refOf(model, subject);
        const [from, to] = [
          endOf(triples, RELATIONSHIP_SOURCE),
          endOf(triples, RELATIONSHIP_TARGET),
        ];
        const fromType = from === undefined ? undefined : types.get(from);
        const toType = to === undefined ? undefined : types.get(to);
        const fromId = from === undefined ? undefined : refOf(model, from)?.id;
        const toId = to === undefined ? undefined : refOf(model, to)?.id;
        if (
          relationship === undefined ||
          ref === undefined ||
          fromType === undefined ||
          toType === undefined ||
          fromId === undefined ||
          toId === undefined
        ) {
          return [];
        }
        return [
          {
            id: ref.id,
            type: relationship as RelationshipType,
            source: { id: fromId, type: fromType },
            target: { id: toId, type: toType },
          },
        ];
      });
      const graph = createRelationshipGraph(refs.filter((ref) => ref.id !== moving));
      if (!isValidRelationship(graph, source, target, type, matrix)) {
        const valid = getValidRelationships(graph, source, target, matrix);
        throw new OperationError(
          'InvalidRelationship',
          `A ${type} from ${source.type} ${sourceId} to ${target.type} ${targetId} is not allowed; ` +
            `allowed: ${valid.length === 0 ? 'none' : valid.join(', ')}`,
        );
      }
    }

    /** Creates an element, a relationship, a folder, or a view at the end of a folder. */
    async function buildCreate(
      model: string,
      modelId: string,
      operation: CreateOperation,
      at: string,
    ): Promise<Built> {
      const className =
        operation.type === 'createElement'
          ? operation.elementType
          : operation.type === 'createRelationship'
            ? operation.relationshipType
            : operation.type === 'createFolder'
              ? 'Folder'
              : operation.viewType;
      const kind =
        operation.type === 'createElement' || operation.type === 'createRelationship'
          ? 'concept'
          : operation.type === 'createFolder'
            ? 'folder'
            : 'view';
      if (
        operation.type === 'createElement' &&
        (!CONCEPT_CLASSES.has(className) || isSubtypeOf(className, 'ArchimateRelationship'))
      ) {
        throw new OperationError('UnknownType', `${className} is no type of element`);
      }
      if (
        operation.type === 'createRelationship' &&
        (!CONCEPT_CLASSES.has(className) || !isSubtypeOf(className, 'ArchimateRelationship'))
      ) {
        throw new OperationError('UnknownType', `${className} is no type of relationship`);
      }
      const id = operation.id ?? createArchiId();
      const profile =
        operation.type === 'createElement' || operation.type === 'createRelationship'
          ? operation.profile
          : undefined;
      assertXmlText(id, 'ID');
      if (operation.name !== undefined) {
        assertXmlText(operation.name, 'name');
      }
      const folderId =
        operation.type === 'createFolder'
          ? operation.parent
          : operation.type === 'createRelationship'
            ? (operation.folder ?? (await topFolderId(model, modelId, 'relations')))
            : operation.folder;
      const [folder, modelOwn, existing, siblings] = await Promise.all([
        folderOf(model, folderId),
        read(() => client.triplesOfSubject(model)),
        read(() =>
          client.subjectGraphsMatching([
            { predicate: RDF_TERMS.model, objects: [{ termType: 'iri', value: model }] },
            {
              predicate: ARCHI_ID,
              objects: [{ termType: 'literal', value: id, datatype: 'xsd:string' }],
            },
          ]),
        ),
        read(() =>
          client.subjectGraphsMatching([
            {
              predicate: RDF_TERMS.container,
              objects: [{ termType: 'iri', value: resourceIri(model, 'folder', folderId) }],
            },
          ]),
        ),
      ]);
      if (!classesOf(modelOwn).some((mapping) => mapping.iriKind === 'model')) {
        throw new OperationError('ModelNotFound', `No model ${modelId} is stored`);
      }
      if (existing.length > 0) {
        throw new OperationError('ObjectExists', `The model has an object ${id} already`);
      }
      // Archi offers elements and views in the top-level folder of their class only
      // (TreeModelViewActionFactory, ArchimateModel.getDefaultFolderForObject); folders anywhere.
      const expectedType = className === 'Folder' ? undefined : defaultFolderType(className);
      if (expectedType !== undefined && expectedType !== folder.topType) {
        throw new OperationError(
          'WrongFolder',
          `A ${className} belongs in the ${expectedType} folder, not in the ${folder.topType} folder`,
        );
      }
      if (operation.type === 'createRelationship') {
        await checkRelationship(
          model,
          className as RelationshipType,
          operation.source,
          operation.target,
        );
      }
      // Archi's New menu names an element of a specialization after it, and adds it
      // (TreeModelViewActionFactory.createNewSpecializationAction).
      const profileName =
        profile === undefined ? undefined : await checkProfile(model, profile, className);
      // Archi gives a new relationship no name, also with a specialization
      // (CreateDiagramArchimateConnectionWithDialogCommand, ArchimateDiagramModelFactory).
      const name =
        operation.name ??
        (operation.type === 'createRelationship'
          ? ''
          : (profileName ?? NEW_NAMES[className] ?? defaultName(className)));
      assertXmlText(name, 'name');
      const list = listOf(className);
      const positions = siblings.flatMap((graph) => {
        const sibling = classOf(graph.triples)?.[0];
        const position = graph.triples.find((triple) => triple.predicate === RDF_TERMS.position);
        return sibling !== undefined && listOf(sibling) === list && position !== undefined
          ? [Number(position.object)]
          : [];
      });
      const object = {
        eClass: className,
        id,
        name,
        ...(operation.type === 'createRelationship'
          ? { source: operation.source, target: operation.target }
          : {}),
        ...(profile === undefined ? {} : { profiles: [profile] }),
      } as unknown as ModelObject;
      const next = objectsToTriples(
        [
          {
            object,
            container: folder.subject,
            position: positions.length === 0 ? 0 : Math.max(...positions) + 1,
          },
        ],
        { baseIri: options.baseIri, modelId },
      );
      const target = { kind, id } as const;
      const version = objectVersion(resourceIri(model, kind, id), next);
      const last = lastChange(model, modelOwn, { by: actorNow(), at, operation: operation.type });
      return {
        change: {
          deleteTripleIds: last.deleteIds,
          insert: [...next, ...last.insert].map(toTripleInput),
        },
        versions: [{ target, version }],
        inverse: { type: 'delete', targets: [{ target, expected: version }] },
      };
    }

    /**
     * The stored triples of an object and of everything it contains, one search per level, as the
     * reader reads a view. Resources without an Archi ID (bendpoints, properties, features) contain
     * nothing, so they end the descent.
     */
    async function subtreeOf(model: string, subject: string): Promise<StoredTriple[]> {
      const triples = [...(await read(() => client.triplesOfSubject(subject)))];
      let level = [subject];
      while (level.length > 0) {
        const graphs = (
          await Promise.all(
            chunked(level).map((chunk) =>
              read(() =>
                client.subjectGraphsMatching([
                  {
                    predicate: RDF_TERMS.container,
                    objects: chunk.map((value) => ({ termType: 'iri' as const, value })),
                  },
                ]),
              ),
            ),
          )
        ).flat();
        triples.push(...graphs.flatMap((graph) => graph.triples));
        level = graphs
          .map((graph) => graph.subject)
          .filter((child) => refOf(model, child) !== undefined);
      }
      return triples;
    }

    /** Duplicates elements and views at the end of the folders of their originals. */
    async function buildDuplicate(
      model: string,
      modelId: string,
      operation: DuplicateOperation,
      at: string,
    ): Promise<Built> {
      // Each copy reads and copies its original: a target named twice would be read and copied
      // again, as many times as the request names it (issue #359).
      refuseTwice(
        operation.targets.map(({ target }) => target),
        'duplicate',
      );
      const roots = operation.targets.map(({ target }) =>
        resourceIri(model, target.kind, target.id),
      );
      const [modelOwn, subtrees] = await Promise.all([
        read(() => client.triplesOfSubject(model)),
        Promise.all(roots.map((root) => subtreeOf(model, root))),
      ]);
      if (!classesOf(modelOwn).some((mapping) => mapping.iriKind === 'model')) {
        throw new OperationError('ModelNotFound', `No model ${modelId} is stored`);
      }
      const copies = operation.targets.map(({ target, id }, index) => {
        const root = roots[index] ?? '';
        const triples = subtrees[index] ?? [];
        const own = triples.filter((triple) => triple.subject === root);
        const found = classOf(own);
        if (found?.[1].iriKind !== target.kind) {
          throw new OperationError('ObjectNotFound', `The model has no ${describe(target)}`);
        }
        // Archi duplicates elements and views only (DuplicateCommandHandler.canDuplicate).
        if (isSubtypeOf(found[0], 'ArchimateRelationship')) {
          throw new OperationError(
            'NotApplicable',
            `${describe(target)} is a relationship; only elements and views are duplicated`,
          );
        }
        const container = own.find((triple) => triple.predicate === RDF_TERMS.container)?.object;
        const original = triplesToObjects(
          storedRdf(triples).map(({ triple }) => triple),
          model,
          [root],
        ).get(root);
        if (container === undefined || original === undefined) {
          throw new OperationError('ObjectNotFound', `The model has no ${describe(target)}`);
        }
        const copyId = id ?? createArchiId();
        assertXmlText(copyId, 'ID');
        return {
          kind: target.kind,
          copyId,
          container,
          className: found[0],
          object: copyObject(original, copyId),
        };
      });
      const copyIds = copies.map((copy) => copy.copyId);
      if (new Set(copyIds).size !== copyIds.length) {
        throw new OperationError('InvalidObject', 'Two copies have the same ID');
      }
      for (const chunk of chunked(copyIds)) {
        const existing = await read(() =>
          client.subjectGraphsMatching([
            { predicate: RDF_TERMS.model, objects: [{ termType: 'iri', value: model }] },
            {
              predicate: ARCHI_ID,
              objects: chunk.map((value) => ({
                termType: 'literal' as const,
                value,
                datatype: 'xsd:string',
              })),
            },
          ]),
        );
        if (existing.length > 0) {
          throw new OperationError(
            'ObjectExists',
            `The model has an object ${refOf(model, existing[0]?.subject ?? '')?.id ?? ''} already`,
          );
        }
      }
      // Archi appends each copy to the folder of its original (fParent.getElements().add).
      const places = new ListPlaces(
        await takenPositions([...new Set(copies.map((copy) => copy.container))]),
      );
      const placed = copies.map((copy) => ({
        object: copy.object,
        container: copy.container,
        position: places.claim(`${copy.container} ${listOf(copy.className)}`),
      }));
      let next: RdfTriple[];
      try {
        next = objectsToTriples(placed, { baseIri: options.baseIri, modelId });
      } catch (error) {
        if (error instanceof ModelRdfError) {
          throw new OperationError('StoredModelInvalid', error.message);
        }
        throw error;
      }
      const versionOf = objectVersions(
        copies.map((copy) => resourceIri(model, copy.kind, copy.copyId)),
        next,
      );
      const targets = copies.map((copy) => {
        const target = { kind: copy.kind, id: copy.copyId } as const;
        return {
          target,
          expected: versionOf.get(resourceIri(model, copy.kind, copy.copyId)) ?? '',
        };
      });
      const last = lastChange(model, modelOwn, { by: actorNow(), at, operation: operation.type });
      return {
        change: {
          deleteTripleIds: last.deleteIds,
          insert: [...next, ...last.insert].map(toTripleInput),
        },
        versions: targets.map(({ target, expected }) => ({ target, version: expected })),
        inverse: { type: 'delete', targets },
      };
    }

    /** The positions taken in each list of the given folders, by `<folder> <list>`. */
    async function takenPositions(folders: readonly string[]): Promise<Map<string, Set<number>>> {
      const taken = new Map<string, Set<number>>();
      if (folders.length === 0) {
        return taken;
      }
      const children = await read(() =>
        client.subjectGraphsMatching([
          {
            predicate: RDF_TERMS.container,
            objects: folders.map((value) => ({ termType: 'iri' as const, value })),
          },
        ]),
      );
      for (const graph of children) {
        const container = graph.triples.find((triple) => triple.predicate === RDF_TERMS.container);
        const position = graph.triples.find((triple) => triple.predicate === RDF_TERMS.position);
        const className = classOf(graph.triples)?.[0];
        if (container !== undefined && position !== undefined && className !== undefined) {
          const key = `${container.object} ${listOf(className)}`;
          taken.set(key, (taken.get(key) ?? new Set()).add(Number(position.object)));
        }
      }
      return taken;
    }

    /** Moves objects to folders within their top-level folder (MoveObjectCommand). */
    async function buildMove(
      model: string,
      modelId: string,
      operation: MoveOperation,
      at: string,
    ): Promise<Built> {
      refuseComponents(
        operation.moves.map(({ target }) => target),
        'moved within its view by a view operation',
      );
      refuseTwice(
        operation.moves.map(({ target }) => target),
        'move',
      );
      const reads = await Promise.all(
        operation.moves.map((move) => snapshot(model, modelId, move.target)),
      );
      const conflicts: Conflict[] = [];
      operation.moves.forEach((move, index) => {
        const version = reads[index]?.version ?? '';
        if (version !== move.expected) {
          conflicts.push({ target: move.target, expected: move.expected, version });
        }
      });
      if (conflicts.length > 0) {
        throw new OperationError(
          'ConflictingChange',
          'An object to move has changed since it was read',
          {
            conflicts,
          },
        );
      }
      const sources = reads.map((read, index) => {
        const target = operation.moves[index]?.target ?? { kind: 'model' };
        const container = read.own.find(
          (triple) => triple.predicate === RDF_TERMS.container,
        )?.object;
        const ref = container === undefined ? undefined : refOf(model, container);
        if (read.own.some((triple) => triple.predicate === FOLDER_TYPE) || ref?.kind !== 'folder') {
          throw new OperationError('FixedFolder', `The top-level ${describe(target)} stays`);
        }
        return {
          folder: ref.id,
          position: read.own.find((t) => t.predicate === RDF_TERMS.position),
        };
      });
      // The folders of the chains, which the check of the depth reads again (issue #360).
      const readOnce = sharedReads();
      const destinations = new Map(
        await Promise.all(
          [...new Set(operation.moves.map((move) => move.folder))].map(
            async (id) => [id, await folderOf(model, id, readOnce)] as const,
          ),
        ),
      );
      const origins = new Map(
        await Promise.all(
          [...new Set(sources.map((source) => source.folder))].map(
            async (id) => [id, await folderOf(model, id, readOnce)] as const,
          ),
        ),
      );
      const places = new ListPlaces(
        await takenPositions([...destinations.values()].map((folder) => folder.subject)),
      );
      // The folder above each folder on the chains read, and above each folder moved so far: a
      // folder never moves below itself, also not through an earlier move of the same operation.
      const above = new Map<string, string>();
      for (const folder of [...destinations.values(), ...origins.values()]) {
        folder.chain.forEach((subject, index) => {
          const parent = folder.chain[index + 1];
          if (parent !== undefined) {
            above.set(subject, parent);
          }
        });
      }
      const intoOwnSubtree = (moved: string, destination: string): boolean => {
        let current: string | undefined = destination;
        for (let depth = 0; current !== undefined && depth < 1000; depth++) {
          if (current === moved) {
            return true;
          }
          current = above.get(current);
        }
        return false;
      };
      const placed: { subject: string; next: RdfTriple[]; stored: readonly StoredRdfTriple[] }[] =
        [];
      const moved = new Map<string, string>();
      const inverse: MoveOperation['moves'] = [];
      const versions: OperationResult['versions'] = [];
      operation.moves.forEach((move, index) => {
        const read = reads[index];
        const source = sources[index];
        const destination = destinations.get(move.folder);
        const origin = source === undefined ? undefined : origins.get(source.folder);
        if (
          read === undefined ||
          source === undefined ||
          destination === undefined ||
          origin === undefined
        ) {
          return;
        }
        if (move.target.kind === 'folder') {
          if (intoOwnSubtree(read.subject, destination.subject)) {
            throw new OperationError(
              'IntoOwnSubtree',
              `${describe(move.target)} cannot move into itself or a folder below it`,
            );
          }
          above.set(read.subject, destination.subject);
        }
        if (destination.topType !== origin.topType) {
          throw new OperationError(
            'WrongFolder',
            `${describe(move.target)} lies in the ${origin.topType} folder and cannot move to the ${destination.topType} folder`,
          );
        }
        const object =
          source.folder === move.folder
            ? undefined
            : triplesToObjects(
                read.stored.map(({ triple }) => triple),
                model,
                [read.subject],
              ).get(read.subject);
        if (object === undefined) {
          // Archi leaves an object that is in the folder already where it is.
          versions.push({ target: move.target, version: read.version });
          return;
        }
        const position = places.claim(
          `${destination.subject} ${listOf(object.eClass)}`,
          move.position,
        );
        const next = objectsToTriples([{ object, container: destination.subject, position }], {
          baseIri: options.baseIri,
          modelId,
        });
        placed.push({ subject: read.subject, next, stored: read.stored });
        moved.set(read.subject, origin.subject);
        const version = objectVersion(read.subject, next);
        versions.push({ target: move.target, version });
        inverse.push({
          target: move.target,
          expected: version,
          folder: source.folder,
          ...(source.position === undefined ? {} : { position: Number(source.position.object) }),
        });
      });
      if (placed.length === 0) {
        return { change: undefined, versions, inverse: operation };
      }
      const modelOwn = reads[0]?.modelOwn ?? [];
      const last = lastChange(model, modelOwn, { by: actorNow(), at, operation: operation.type });
      const sets = placed.map(({ stored, next }) => tripleChange(stored, next));
      return {
        change: {
          deleteTripleIds: [...sets.flatMap((set) => set.deleteIds), ...last.deleteIds],
          insert: [...sets.flatMap((set) => set.insert), ...last.insert].map(toTripleInput),
        },
        versions,
        inverse: { type: 'move', moves: inverse.reverse() },
        moved,
        reads: readOnce,
      };
    }

    // ---- The view operations (iteration 11): the diagram objects of a view ----

    const COMPONENT_PREDICATES = {
      element: predicateOf('DiagramModelArchimateObject.archimateElement'),
      relationship: predicateOf('DiagramModelArchimateConnection.archimateRelationship'),
      referencedModel: predicateOf('DiagramModelReference.referencedModel'),
      source: predicateOf('ArchimateRelationship.source'),
      target: predicateOf('ArchimateRelationship.target'),
    };

    const valueIn = (triples: readonly StoredTriple[], predicate: string) =>
      triples.find((triple) => triple.predicate === predicate)?.object;

    /** Refuses an ID that no concept of the model has. */
    async function assertConcepts(model: string, ids: readonly string[]): Promise<void> {
      if (ids.length === 0) {
        return;
      }
      const found = await byIds(model, ids);
      for (const id of ids) {
        if (classOf(found.get(id)?.triples ?? [])?.[1].iriKind !== 'concept') {
          throw new OperationError('ObjectNotFound', `The model has no concept ${id}`);
        }
      }
    }

    /** The stored resources with the Archi IDs, by ID: at most one each. */
    async function byIds(
      model: string,
      ids: readonly string[],
    ): Promise<Map<string, SubjectGraph>> {
      const found = await read(() =>
        Promise.all(
          chunked([...new Set(ids)]).map((chunk) =>
            client.subjectGraphsMatching([
              { predicate: RDF_TERMS.model, objects: [{ termType: 'iri', value: model }] },
              {
                predicate: ARCHI_ID,
                objects: chunk.map((value) => ({
                  termType: 'literal' as const,
                  value,
                  datatype: 'xsd:string',
                })),
              },
            ]),
          ),
        ),
      );
      const result = new Map<string, SubjectGraph>();
      for (const graph of found.flat()) {
        const id = refOf(model, graph.subject)?.id;
        if (id !== undefined) {
          result.set(id, graph);
        }
      }
      return result;
    }

    /**
     * A diagram component with its containers up to its view, each with its stored triples: the
     * view is the last. A resource that is no component is a chain of itself alone.
     */
    async function ancestry(
      subject: string,
      own?: readonly StoredTriple[],
      readSubject: (subject: string) => Promise<readonly StoredTriple[]> = (each) =>
        read(() => client.triplesOfSubject(each)),
    ): Promise<{ readonly subject: string; readonly triples: readonly StoredTriple[] }[]> {
      const chain: { subject: string; triples: readonly StoredTriple[] }[] = [];
      let current = subject;
      let triples = own ?? (await readSubject(subject));
      // As deep as a model file may nest its diagram objects and connections.
      for (let depth = 0; depth < MAX_XML_DEPTH; depth++) {
        chain.push({ subject: current, triples });
        const container = valueIn(triples, RDF_TERMS.container);
        if (classOf(triples)?.[1].iriKind !== 'component' || container === undefined) {
          break;
        }
        current = container;
        triples = await readSubject(container);
      }
      return chain;
    }

    /**
     * What a move into containers reads of its destinations (performance plan F4, #248), all at
     * once and through the edit's shared reads: each destination's chain up to its view, the places
     * taken in it, and the class of the element it shows, which decides whether it can hold
     * objects. No move reads nothing.
     */
    async function readDestinations(
      model: string,
      moves: readonly Pick<ReparentComponentsOperation['moves'][number], 'container'>[],
      readOnce: (subject: string) => Promise<readonly StoredTriple[]>,
    ): Promise<{
      readonly chains: Map<string, Awaited<ReturnType<typeof ancestry>>>;
      readonly taken: Map<string, Set<number>>;
      readonly shown: Map<string, string | undefined>;
    }> {
      const iris = [
        ...new Set(moves.map((move) => resourceIri(model, move.container.kind, move.container.id))),
      ];
      const [chains, taken, shown] = await Promise.all([
        Promise.all(iris.map((iri) => ancestry(iri, undefined, readOnce))),
        takenPositions(iris),
        Promise.all(
          iris.map(async (iri) => {
            const triples = await readOnce(iri);
            const element =
              classOf(triples)?.[0] === 'DiagramModelArchimateObject'
                ? valueIn(triples, COMPONENT_PREDICATES.element)
                : undefined;
            return element === undefined
              ? undefined
              : (classOf(await readOnce(element))?.[0] ?? 'element');
          }),
        ),
      ]);
      return {
        chains: new Map(iris.map((iri, index) => [iri, chains[index] ?? []])),
        taken,
        shown: new Map(iris.map((iri, index) => [iri, shown[index]])),
      };
    }

    /** The reads of one build, shared: each subject is read once (performance plan F4, #248). */
    function sharedReads(): (subject: string) => Promise<readonly StoredTriple[]> {
      const reads = new Map<string, Promise<readonly StoredTriple[]>>();
      return (subject) => {
        let reading = reads.get(subject);
        if (reading === undefined) {
          reading = read(() => client.triplesOfSubject(subject));
          reads.set(subject, reading);
        }
        return reading;
      };
    }

    const viewOfChain = (chain: readonly { subject: string; triples: readonly StoredTriple[] }[]) =>
      chain.find((item) => classOf(item.triples)?.[1].iriKind === 'view')?.subject;

    /**
     * Whether a view or a diagram object can hold diagram objects: a view, a group, or an object
     * that shows an element other than a junction (Archi: IDiagramModelContainer; a junction is a
     * LeafEditPart). The class of a shown element is read when it is not given. A restore puts an
     * object back where it was stored, which may be the figure of a junction in an imported model
     * (issue #386): only that the container is one is asked.
     */
    async function assertCanHold(
      what: string,
      className: string | undefined,
      iriKind: string | undefined,
      element: string | undefined,
      elementClass?: string,
      restore = false,
    ): Promise<void> {
      if (iriKind === 'view') {
        return;
      }
      if (
        iriKind !== 'component' ||
        className === undefined ||
        !isSubtypeOf(className, 'DiagramModelContainer')
      ) {
        throw new OperationError(
          'WrongContainer',
          `${what} is a ${className ?? 'resource'}, which holds no diagram objects`,
        );
      }
      if (!restore && className === 'DiagramModelArchimateObject' && element !== undefined) {
        const shown =
          elementClass ??
          classOf(await read(() => client.triplesOfSubject(element)))?.[0] ??
          'element';
        if (shown === 'Junction') {
          throw new OperationError(
            'WrongContainer',
            `${what} shows a junction, which holds no diagram objects`,
          );
        }
      }
    }

    /** The bounds of a diagram object as stored, with Archi's defaults for what is not. */
    function boundsOf(object: ModelObject): Bounds {
      const stored = (object as { bounds?: Partial<Bounds> }).bounds ?? {};
      return {
        x: stored.x ?? 0,
        y: stored.y ?? 0,
        width: stored.width ?? -1,
        height: stored.height ?? -1,
      };
    }

    /** The bounds as an operation gives them: no size of 0, and no negative place in an object. */
    function checkBounds(what: string, bounds: Bounds, inObject: boolean): void {
      if (bounds.width === 0 || bounds.height === 0) {
        throw new OperationError('InvalidObject', `${what} cannot have a width or height of 0`);
      }
      if (inObject && (bounds.x < 0 || bounds.y < 0)) {
        throw new OperationError(
          'InvalidObject',
          `${what} cannot lie at a negative place in its container (Archi: SetConstraintObjectCommand)`,
        );
      }
    }

    /**
     * Adds diagram objects and connections to a view (AddDiagramObjectCommand,
     * AddDiagramModelReferenceCommand, CreateDiagramObjectCommand): the shape of each component
     * and its place in the view are checked here, and the restore builder writes them as it
     * writes deleted components back, with a delete of the components as the inverse.
     */
    async function buildAddComponents(
      model: string,
      modelId: string,
      operation: AddComponentsOperation,
      at: string,
    ): Promise<Built> {
      interface Values {
        readonly eClass?: unknown;
        readonly id?: unknown;
        readonly children?: unknown;
        readonly sourceConnections?: unknown;
        readonly source?: unknown;
        readonly target?: unknown;
        readonly archimateElement?: unknown;
        readonly archimateRelationship?: unknown;
        readonly referencedModel?: unknown;
      }
      const items = operation.components.map(({ container, position, object }, index) => {
        const values = object as Values;
        const eClass = typeof values.eClass === 'string' ? values.eClass : '';
        const known = eClass in RDF_CLASSES;
        const isObject = known && isSubtypeOf(eClass, 'DiagramModelObject');
        const isConnection = known && isSubtypeOf(eClass, 'DiagramModelConnection');
        const what = `component ${String(index)}`;
        if (!isObject && !isConnection) {
          throw new OperationError(
            'InvalidObject',
            `${what} is a ${eClass || 'object without a class'}, not a diagram object or connection`,
          );
        }
        if (typeof values.id !== 'string' || values.id === '') {
          throw new OperationError('InvalidObject', `${what} has no ID`);
        }
        const id = values.id;
        if (
          (Array.isArray(values.children) && values.children.length > 0) ||
          (Array.isArray(values.sourceConnections) && values.sourceConnections.length > 0)
        ) {
          throw new OperationError(
            'InvalidObject',
            `component ${id} brings children or connections; add them as components of their own`,
          );
        }
        const stringOr = (value: unknown, feature: string): string => {
          if (typeof value !== 'string' || value === '') {
            throw new OperationError('InvalidObject', `component ${id} has no ${feature}`);
          }
          return value;
        };
        const element =
          eClass === 'DiagramModelArchimateObject'
            ? stringOr(values.archimateElement, 'archimateElement')
            : undefined;
        const relationship =
          eClass === 'DiagramModelArchimateConnection'
            ? stringOr(values.archimateRelationship, 'archimateRelationship')
            : undefined;
        const referencedModel =
          eClass === 'DiagramModelReference'
            ? stringOr(values.referencedModel, 'referencedModel')
            : undefined;
        const source = isConnection ? stringOr(values.source, 'source') : undefined;
        const target = isConnection ? stringOr(values.target, 'target') : undefined;
        if (isConnection && (container.kind !== 'component' || container.id !== source)) {
          throw new OperationError(
            'InvalidObject',
            `the container of connection ${id} is its source, ${source ?? ''}`,
          );
        }
        // The bounds as the contract gives them, checked and in the form of the model.
        const given = (object as { bounds?: unknown }).bounds;
        let bounds: ModelObject | undefined;
        if (isObject) {
          const stored =
            typeof given === 'object' && given !== null ? (given as Partial<Bounds>) : {};
          const box: Bounds = {
            x: stored.x ?? 0,
            y: stored.y ?? 0,
            width: stored.width ?? -1,
            height: stored.height ?? -1,
          };
          for (const value of Object.values(box)) {
            if (!Number.isInteger(value)) {
              throw new OperationError('InvalidObject', `component ${id} has no whole bounds`);
            }
          }
          checkBounds(`component ${id}`, box, container.kind === 'component');
          bounds = createObject('Bounds', box);
        }
        return {
          container,
          ...(position === undefined ? {} : { position }),
          object: bounds === undefined ? object : { ...object, bounds },
          id,
          eClass,
          isConnection,
          element,
          relationship,
          referencedModel,
          source,
          target,
        };
      });
      const added = new Map(items.map((item) => [item.id, item]));
      if (added.size !== items.length) {
        throw new OperationError('InvalidObject', 'The components name an ID twice');
      }
      /** The stored container that an added component ends up in, through added containers. */
      const storedContainerOf = (item: (typeof items)[number]): ComponentContainer => {
        let container = item.container;
        for (let depth = 0; depth < items.length + 1; depth++) {
          const inside = container.kind === 'component' ? added.get(container.id) : undefined;
          if (inside === undefined) {
            return container;
          }
          container = inside.container;
        }
        throw new OperationError('IntoOwnSubtree', `component ${item.id} is nested in itself`);
      };
      const storedContainers = items.map(storedContainerOf);
      // The stored containers and connection ends, the referenced concepts and views, read at once.
      const endIds = items.flatMap((item) =>
        [item.source, item.target].filter((id): id is string => id !== undefined && !added.has(id)),
      );
      const referencedIds = items.flatMap((item) =>
        [item.element, item.relationship, item.referencedModel].filter(
          (id): id is string => id !== undefined,
        ),
      );
      const [containerChains, ends, referenced] = await Promise.all([
        Promise.all(
          [...new Map(storedContainers.map((ref) => [`${ref.kind} ${ref.id}`, ref])).values()].map(
            async (ref) =>
              [
                `${ref.kind} ${ref.id}`,
                await ancestry(resourceIri(model, ref.kind, ref.id)),
              ] as const,
          ),
        ),
        byIds(model, endIds),
        byIds(model, referencedIds),
      ]);
      const chainOf = new Map(containerChains);
      for (const [key, chain] of chainOf) {
        const [self] = chain;
        const [kind, id] = key.split(' ') as [string, string];
        if (self === undefined || classOf(self.triples)?.[1].iriKind !== kind) {
          throw new OperationError('ObjectNotFound', `The model has no ${kind} ${id}`);
        }
      }
      const viewOfItem = (item: (typeof items)[number]): string | undefined => {
        const ref = storedContainerOf(item);
        return viewOfChain(chainOf.get(`${ref.kind} ${ref.id}`) ?? []);
      };
      const viewOfEnd = async (id: string): Promise<string | undefined> => {
        const inside = added.get(id);
        if (inside !== undefined) {
          return viewOfItem(inside);
        }
        const graph = ends.get(id);
        if (graph === undefined || classOf(graph.triples)?.[1].iriKind !== 'component') {
          throw new OperationError('ObjectNotFound', `The model has no component ${id}`);
        }
        return viewOfChain(await ancestry(graph.subject, graph.triples));
      };
      /** The concept that a component, stored or added, shows: its element or relationship. */
      const conceptOf = (id: string): string | undefined => {
        const inside = added.get(id);
        if (inside !== undefined) {
          return inside.element ?? inside.relationship;
        }
        const triples = ends.get(id)?.triples ?? [];
        const iri =
          valueIn(triples, COMPONENT_PREDICATES.element) ??
          valueIn(triples, COMPONENT_PREDICATES.relationship);
        return iri === undefined ? undefined : refOf(model, iri)?.id;
      };
      for (const item of items) {
        const what = `component ${item.id}`;
        const view = viewOfItem(item);
        if (view === undefined) {
          throw new OperationError('WrongContainer', `${what} has no view to go in`);
        }
        // An object goes into a container that can hold it; a connection into its source.
        if (!item.isConnection) {
          const inside =
            item.container.kind === 'component' ? added.get(item.container.id) : undefined;
          if (inside !== undefined) {
            await assertCanHold(
              `component ${inside.id}`,
              inside.eClass,
              'component',
              inside.element,
              inside.element === undefined
                ? undefined
                : classOf(referenced.get(inside.element)?.triples ?? [])?.[0],
            );
          } else {
            const [self] = chainOf.get(`${item.container.kind} ${item.container.id}`) ?? [];
            const found = self === undefined ? undefined : classOf(self.triples);
            await assertCanHold(
              `${item.container.kind} ${item.container.id}`,
              found?.[0],
              found?.[1].iriKind,
              self === undefined ? undefined : valueIn(self.triples, COMPONENT_PREDICATES.element),
            );
          }
        }
        // The referenced concept or view exists, and is of the right kind.
        for (const [id, expected] of [
          [item.element, 'ArchimateElement'],
          [item.relationship, 'ArchimateRelationship'],
          [item.referencedModel, 'DiagramModel'],
        ] as const) {
          if (id === undefined) {
            continue;
          }
          const className = classOf(referenced.get(id)?.triples ?? [])?.[0];
          if (className === undefined || !isSubtypeOf(className, expected)) {
            throw new OperationError(
              'ObjectNotFound',
              `The model has no ${expected === 'DiagramModel' ? 'view' : expected === 'ArchimateElement' ? 'element' : 'relationship'} ${id}, which ${what} would show`,
            );
          }
          if (expected === 'DiagramModel' && referenced.get(id)?.subject === view) {
            throw new OperationError('InvalidObject', `${what} would refer to its own view`);
          }
        }
        // A connection joins two components of the same view, and shows a relationship between
        // the concepts they show (ArchimateDNDEditPolicy adds a connection only between them). It
        // may join an object to itself, as Archi's circular connections do; a plain connection has
        // a note, a group, or a view reference at one of its ends (ArchimateDiagramConnectionPolicy
        // isValidConnection).
        if (item.isConnection && item.source !== undefined && item.target !== undefined) {
          if (item.source === item.id || item.target === item.id) {
            throw new OperationError('InvalidObject', `${what} cannot connect to itself`);
          }
          if (item.eClass === PLAIN_CONNECTION) {
            const classOfEnd = (id: string) =>
              added.get(id)?.eClass ?? classOf(ends.get(id)?.triples ?? [])?.[0] ?? '';
            if (!isValidPlainConnection(classOfEnd(item.source), classOfEnd(item.target))) {
              throw new OperationError(
                'InvalidConnection',
                `${what} is a plain connection, which needs a note, a group, or a view reference at one of its ends`,
              );
            }
          }
          for (const end of [item.source, item.target]) {
            if ((await viewOfEnd(end)) !== view) {
              throw new OperationError(
                'WrongContainer',
                `${what} connects ${end}, which is in another view`,
              );
            }
          }
          if (item.relationship !== undefined) {
            const triples = referenced.get(item.relationship)?.triples ?? [];
            const sourceConcept = refOf(
              model,
              valueIn(triples, COMPONENT_PREDICATES.source) ?? '',
            )?.id;
            const targetConcept = refOf(
              model,
              valueIn(triples, COMPONENT_PREDICATES.target) ?? '',
            )?.id;
            if (
              sourceConcept !== conceptOf(item.source) ||
              targetConcept !== conceptOf(item.target)
            ) {
              throw new OperationError(
                'InvalidRelationship',
                `${what} shows relationship ${item.relationship}, whose ends are not the concepts that ${item.source} and ${item.target} show`,
              );
            }
          }
        }
        // The formats of a new component take the values that `setFormat` takes, and its image
        // is one that the model holds. Only the formats that its class shows are checked: Archi's
        // own factory stores others, such as the text alignment of a new legend.
        const concept = item.element ?? item.relationship;
        const kind = componentKindOf(
          item.object,
          concept === undefined ? undefined : classOf(referenced.get(concept)?.triples ?? [])?.[0],
        );
        for (const name of formatsOf(kind)) {
          const problem = formatValueProblem(kind, name, readFormat(item.object, kind, name));
          if (problem !== undefined) {
            throw new OperationError('InvalidFormat', `${what}: ${problem}`);
          }
        }
        const image = formatsOf(kind).includes('imagePath')
          ? readFormat(item.object, kind, 'imagePath')
          : null;
        if (image !== null) {
          await checkImage(model, image);
        }
      }
      const built = await buildRestore(
        model,
        modelId,
        {
          type: 'restore',
          targets: items.map(({ id }) => ({ kind: 'component', id })),
          objects: items.map(({ container, position, object }) => ({
            container,
            ...(position === undefined ? {} : { position }),
            object,
          })),
          targetPositions: operation.targetPositions ?? {},
        },
        at,
        operation.type,
      );
      return built;
    }

    const idOf = (object: ModelObject): string => {
      const { id } = object as { readonly id?: unknown };
      return typeof id === 'string' ? id : '';
    };

    /** The classes that each part of a snapshot may hold. */
    const SNAPSHOT_PARTS = [
      ['objects', 'DiagramModelObject'],
      ['connections', 'DiagramModelConnection'],
      ['concepts', 'ArchimateConcept'],
      ['profiles', 'Profile'],
    ] as const;

    /**
     * The images of a paste into another model (Archi: PasteCommand.copyImageToTargetModel and
     * ArchiveManager.copyImageBytes): an image whose bytes the target holds takes the path they
     * have there; one whose path is free in the target is copied under it; one whose path the
     * target holds with other bytes gets a new path of Archi's form. An image that the source no
     * longer holds is left out, and so is its path.
     */
    async function pastedImages(
      source: string | undefined,
      target: string,
      paths: ReadonlySet<string>,
    ): Promise<{ readonly paths: Map<string, string>; readonly insert: RdfTriple[] }> {
      const result = new Map<string, string>();
      const insert: RdfTriple[] = [];
      const dataOf = (triples: readonly StoredTriple[]) =>
        triples.find(
          (triple) =>
            triple.predicate === RDF_TERMS.imageData || triple.predicate === RDF_TERMS.imageSvg,
        );
      for (const path of paths) {
        const [from, at] = await read(() =>
          Promise.all([
            source === undefined
              ? Promise.resolve([] as readonly StoredTriple[])
              : client.triplesOfSubject(imageIri(source, path)),
            client.triplesOfSubject(imageIri(target, path)),
          ]),
        );
        const data = dataOf(from);
        const bytes = imageBytes(from);
        if (data === undefined || bytes === undefined) {
          continue;
        }
        const there = dataOf(at);
        if (there?.predicate === data.predicate && there.object === data.object) {
          result.set(path, path);
          continue;
        }
        const same = await pathOfBytes(target, bytes);
        if (same !== undefined) {
          result.set(path, same);
          continue;
        }
        const newPath = there === undefined ? path : createImagePath(path);
        result.set(path, newPath);
        const subject = imageIri(target, newPath);
        for (const { triple } of storedRdf(from)) {
          insert.push({
            subject,
            predicate: triple.predicate,
            object:
              triple.predicate === RDF_TERMS.model
                ? iri(target)
                : triple.predicate === RDF_TERMS.imagePath
                  ? literal(newPath, XSD_STRING)
                  : triple.object,
          });
        }
      }
      return { paths: result, insert };
    }

    /**
     * Pastes a snapshot into a view (Archi: CopySnapshot.getPasteCommand and its PasteCommand), with
     * the rules of `core` (copy-snapshot.ts). It is built as the operations that it consists of,
     * each against the state that the one before leaves (overlay.ts): the images and
     * specializations that another model needs, a restore of the copied concepts into the
     * top-level folders of their types, and an addComponents of the components, which checks them
     * as it checks every new component; in one change with one last change of the model.
     */
    async function buildPaste(
      model: string,
      modelId: string,
      operation: PasteOperation,
      at: string,
      copyRights: CopyRights,
    ): Promise<Built> {
      const { snapshot } = operation;
      for (const [part, superType] of SNAPSHOT_PARTS) {
        snapshot[part].forEach((item, index) => {
          const where = `snapshot ${part} ${String(index)}`;
          assertModelClasses(item, where);
          assertXmlTexts(item, where);
          if (!isSubtypeOf(String(item.eClass), superType) && item.eClass !== superType) {
            throw new OperationError('InvalidObject', `${where} is no ${superType}`);
          }
        });
      }
      const copied = snapshot as unknown as CoreCopySnapshot;
      const view = resourceIri(model, 'view', operation.view);
      const [viewOwn, modelOwn] = await read(() =>
        Promise.all([client.triplesOfSubject(view), client.triplesOfSubject(model)]),
      );
      if (!classesOf(modelOwn).some((mapping) => mapping.iriKind === 'model')) {
        throw new OperationError('ModelNotFound', `No model ${modelId} is stored`);
      }
      const viewClass = classOf(viewOwn);
      if (viewClass?.[1].iriKind !== 'view') {
        throw new OperationError('ObjectNotFound', `The model has no view ${operation.view}`);
      }
      const sameModel = snapshot.model === modelId;
      const conceptIds = snapshotConceptIds(copied);
      // Every concept that a component shows comes with the snapshot, as the snapshot read answers
      // it; a copy is made from it.
      const inSnapshot = new Set(snapshot.concepts.map((concept) => String(concept.id)));
      const absent = conceptIds.find((id) => !inSnapshot.has(id));
      if (absent !== undefined) {
        throw new OperationError('InvalidObject', `The snapshot has no concept ${absent}`);
      }
      const referencedViews = snapshotComponents(copied).flatMap((component) =>
        component.eClass === 'DiagramModelReference' &&
        typeof component.referencedModel === 'string'
          ? [component.referencedModel]
          : [],
      );
      const profileIds = copied.concepts.flatMap((concept) => {
        const ids: unknown = (concept as unknown as Readonly<Record<string, unknown>>).profiles;
        return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
      });
      const [existing, inView] = await Promise.all([
        sameModel
          ? byIds(model, [...conceptIds, ...referencedViews, ...profileIds])
          : Promise.resolve(new Map<string, SubjectGraph>()),
        subtreeOf(model, view),
      ]);
      const kindOfId = (id: string) => classOf(existing.get(id)?.triples ?? [])?.[1].iriKind;
      // A view reference to the view itself is left out: addComponents refuses one.
      const target = {
        viewClass: viewClass[0],
        hasView: (id: string) => sameModel && id !== operation.view && kindOfId(id) === 'view',
      };
      if (!canPaste(copied, target)) {
        throw new OperationError(
          'NotApplicable',
          `The snapshot holds nothing that ${describe({ kind: 'view', id: operation.view })} can take`,
        );
      }
      const shown = new Set(
        inView
          .filter(
            (triple) =>
              triple.predicate === COMPONENT_PREDICATES.element ||
              triple.predicate === COMPONENT_PREDICATES.relationship,
          )
          .map((triple) => refOf(model, triple.object)?.id),
      );
      const copies = pasteMakesCopies({
        sameModel,
        conceptMissing: conceptIds.some((id) => kindOfId(id) !== 'concept'),
        conceptInTargetView: conceptIds.some((id) => shown.has(id)),
        ...(operation.special === undefined ? {} : { special: operation.special }),
      });
      const plan = pastePlan(copied, {
        ...target,
        copies,
        sameModel,
        offset: operation.offset,
        newId: () => createArchiId(),
      });

      const overlay = overlayClient(client);
      const inner = builderFor(overlay.client);
      let objects = plan.objects as unknown as ModelObject[];
      let concepts = plan.concepts as unknown as ModelObject[];
      const withProfile = (concept: ModelObject, profile: string | undefined): ModelObject =>
        ({ ...concept, profiles: profile === undefined ? [] : [profile] }) as ModelObject;
      const firstProfile = (concept: ModelObject) =>
        (concept as unknown as { readonly profiles?: readonly string[] }).profiles?.[0];
      if (sameModel) {
        // A specialization that the model no longer has is left out.
        concepts = concepts.map((concept) => {
          const profile = firstProfile(concept);
          return withProfile(
            concept,
            profile !== undefined && kindOfId(profile) === 'profile' ? profile : undefined,
          );
        });
      } else {
        // Into another model: specializations matched or copied, images copied (copyProfiles).
        const profiles = await read(() =>
          client.subjectGraphsMatching([
            { predicate: RDF_TERMS.container, objects: [{ termType: 'iri', value: model }] },
            {
              predicate: RDF_TERMS.type,
              objects: [{ termType: 'iri', value: RDF_CLASSES.Profile.iri }],
            },
          ]),
        );
        const targetProfiles = [
          ...triplesToObjects(
            storedRdf(profiles.flatMap((graph) => graph.triples)).map(({ triple }) => triple),
            model,
            profiles.map((graph) => graph.subject),
          ).values(),
        ] as unknown as Profile[];
        const nextPlace =
          Math.max(
            -1,
            ...profiles.map((graph) => Number(valueIn(graph.triples, RDF_TERMS.position) ?? -1)),
          ) + 1;
        const newProfiles: Profile[] = [];
        const mapped = new Map<string, string>();
        for (const concept of concepts) {
          const id = firstProfile(concept);
          const source = copied.profiles.find((profile) => profile.id === id);
          if (id === undefined || source === undefined || mapped.has(id)) {
            continue;
          }
          const match = matchingProfile(
            [...targetProfiles, ...newProfiles],
            source.name,
            source.conceptType ?? '',
          );
          if (match !== undefined) {
            mapped.set(id, match.id);
          } else {
            const copy = { ...source, id: createArchiId() } as Profile;
            newProfiles.push(copy);
            mapped.set(id, copy.id);
          }
        }
        concepts = concepts.map((concept) => {
          const id = firstProfile(concept);
          return withProfile(concept, id === undefined ? undefined : mapped.get(id));
        });
        const paths = new Set<string>();
        const collectPaths = (object: ModelObject) => {
          visitModel(object, (item) => {
            const path = (item as unknown as { readonly imagePath?: unknown }).imagePath;
            if (typeof path === 'string' && path !== '') {
              paths.add(path);
            }
          });
        };
        objects.forEach(collectPaths);
        (newProfiles as unknown as ModelObject[]).forEach(collectPaths);
        // The model copied from is read only for a caller who may copy from it (#289): the rights
        // hold the models that `copySourcesOf` named and the caller answered for, and nothing
        // else. Without the right its images are left out, as those it no longer holds.
        const images = await pastedImages(
          copyRights.has(snapshot.model) ? modelIri(options.baseIri, snapshot.model) : undefined,
          model,
          paths,
        );
        const withImage = <T extends ModelObject>(object: T): T => {
          const values = object as unknown as Readonly<Record<string, unknown>>;
          const path = values.imagePath;
          const children = values.children;
          const result: Record<string, unknown> = { ...values };
          if (typeof path === 'string' && path !== '') {
            const newPath = images.paths.get(path);
            if (newPath === undefined) {
              delete result.imagePath;
            } else {
              result.imagePath = newPath;
            }
          }
          if (Array.isArray(children)) {
            result.children = (children as ModelObject[]).map(withImage);
          }
          return result as unknown as T;
        };
        objects = objects.map(withImage);
        const profileTriples = objectsToTriples(
          newProfiles.map((profile, index) => ({
            object: withImage(profile as unknown as ModelObject),
            container: model,
            position: nextPlace + index,
          })),
          { baseIri: options.baseIri, modelId },
        );
        const insert = [...images.insert, ...profileTriples];
        if (insert.length > 0) {
          overlay.apply(
            { deleteTripleIds: [], insert: insert.map(toTripleInput) },
            insert.map((triple) => triple.subject),
          );
        }
      }

      const inverses: SingleOperation[] = [];
      const versions: TargetVersion[] = [];
      // Both steps create every resource they write but the model's last change: a restore
      // refuses objects that are stored already (ObjectExists), so later searches need no read
      // of them.
      const run = async (step: SingleOperation) => {
        const built = await inner.build(model, modelId, step, at);
        if (built.change !== undefined) {
          overlay.apply(
            built.change,
            built.change.insert
              .map((input) => input.subject.value)
              .filter((subject) => subject !== model),
          );
        }
        if (built.inverse.type === 'compound') {
          inverses.unshift(...built.inverse.operations);
        } else {
          inverses.unshift(built.inverse);
        }
        versions.push(...built.versions);
      };
      if (concepts.length > 0) {
        // The top-level folders by their type, in one search.
        const tops = await read(() =>
          client.subjectGraphsMatching([
            { predicate: RDF_TERMS.container, objects: [{ termType: 'iri', value: model }] },
            {
              predicate: RDF_TERMS.type,
              objects: [{ termType: 'iri', value: RDF_CLASSES.Folder.iri }],
            },
          ]),
        );
        const folders = new Map(
          tops.flatMap((graph) => {
            const type = FOLDER_TYPES.get(valueIn(graph.triples, FOLDER_TYPE) ?? '');
            const ref = refOf(model, graph.subject);
            return type === undefined || ref?.kind !== 'folder' ? [] : [[type, ref.id] as const];
          }),
        );
        for (const concept of concepts) {
          const type = defaultFolderType(concept.eClass) ?? '';
          if (!folders.has(type)) {
            throw new OperationError('StoredModelInvalid', `The model has no ${type} folder`);
          }
        }
        await run({
          type: 'restore',
          targets: concepts.map((concept) => ({ kind: 'concept', id: idOf(concept) })),
          objects: concepts.map((concept) => ({
            container: {
              kind: 'folder',
              id: folders.get(defaultFolderType(concept.eClass) ?? '') ?? '',
            },
            object: concept as unknown as Record<string, unknown>,
          })),
          targetPositions: {},
        });
      }
      // The components, each in its container, a connection in its source (addComponents).
      const components: AddComponentsOperation['components'][number][] = [];
      const flat = (object: ModelObject, container: ComponentContainer) => {
        const values = object as unknown as Readonly<Record<string, unknown>>;
        components.push({
          container,
          object: { ...values, children: [], sourceConnections: [], targetConnections: [] },
        });
        const children = Array.isArray(values.children) ? (values.children as ModelObject[]) : [];
        for (const child of children) {
          flat(child, { kind: 'component', id: idOf(object) });
        }
      };
      for (const object of objects) {
        flat(object, { kind: 'view', id: operation.view });
      }
      for (const connection of plan.connections as unknown as ModelObject[]) {
        const values = connection as unknown as Readonly<Record<string, unknown>>;
        components.push({
          container: { kind: 'component', id: String(values.source) },
          object: { ...values, sourceConnections: [], targetConnections: [] },
        });
      }
      await run({ type: 'addComponents', components });
      const last = inner.lastChange(
        model,
        await inner.read(() => overlay.client.triplesOfSubject(model)),
        { by: actorNow(), at, operation: operation.type },
      );
      overlay.apply({ deleteTripleIds: last.deleteIds, insert: last.insert.map(toTripleInput) });
      return {
        change: overlay.change(),
        versions,
        inverse: { type: 'compound', operations: inverses },
        pasted: objects.map(idOf),
        nestingChecked: true,
      };
    }

    /** The model's appearance defaults, which new components take (setAppearanceDefaults). */
    async function appearanceOf(model: string, modelId: string): Promise<AppearanceDefaults> {
      const read = await snapshot(model, modelId, { kind: 'model' });
      const object = triplesToObjects(
        read.stored.map(({ triple }) => triple),
        model,
        [read.subject],
      ).get(read.subject);
      const features = (object as { readonly features?: unknown } | undefined)?.features;
      return appearanceDefaultsOf(Array.isArray(features) ? (features as Feature[]) : []);
    }

    /**
     * Generates a view for elements (Archi: GenerateViewCommand) with the rules of `core`
     * (generate-view.ts): it reads the relationships of the selected elements, of the elements
     * related to them, and of the relationships that get a connection, lays the objects out with
     * ELK (layout.ts), and writes the view as one restore into the top-level Views folder, so that
     * the inverse deletes it.
     */
    async function buildGenerateView(
      model: string,
      modelId: string,
      operation: GenerateViewOperation,
      at: string,
    ): Promise<Built> {
      assertXmlText(operation.name, 'name');
      if (operation.viewpoint !== '' && !(await viewpoints()).includes(operation.viewpoint)) {
        throw new OperationError(
          'UnknownViewpoint',
          `No viewpoint ${operation.viewpoint} is installed`,
        );
      }
      const viewpoint = getViewpoint(operation.viewpoint);
      /** The class of every concept read so far, and the ends of every relationship. */
      const classes = new Map<string, string>();
      const ends = new Map<string, { readonly source: string; readonly target: string }>();
      const endsOf = (triples: readonly StoredTriple[]) => {
        const source = refOf(model, valueIn(triples, COMPONENT_PREDICATES.source) ?? '')?.id;
        const target = refOf(model, valueIn(triples, COMPONENT_PREDICATES.target) ?? '')?.id;
        return source === undefined || target === undefined ? undefined : { source, target };
      };
      const loadClasses = async (ids: Iterable<string>) => {
        const missing = [...new Set(ids)].filter((id) => !classes.has(id));
        if (missing.length === 0) {
          return;
        }
        for (const [id, graph] of await byIds(model, missing)) {
          const found = classOf(graph.triples);
          if (found?.[1].iriKind === 'concept') {
            classes.set(id, found[0]);
            const pair = endsOf(graph.triples);
            if (pair !== undefined) {
              ends.set(id, pair);
            }
          }
        }
      };
      await loadClasses(operation.elements);
      for (const id of operation.elements) {
        const type = classes.get(id);
        if (type === undefined) {
          throw new OperationError('ObjectNotFound', `The model has no element ${id}`);
        }
        if (!isElementType(type)) {
          throw new OperationError('NotApplicable', `${id} is a ${type}, not an element`);
        }
        if (!isAllowedConcept(viewpoint, type)) {
          throw new OperationError(
            'NotApplicable',
            `The viewpoint ${viewpoint.name} does not allow ${type}`,
          );
        }
      }
      // The relationships at concepts, read once per concept, with the classes of their ends and
      // the ends of a relationship at an end.
      const readAt = new Set<string>();
      const readRelationships = async (ids: readonly string[]): Promise<number> => {
        const todo = ids.filter((id) => !readAt.has(id));
        todo.forEach((id) => readAt.add(id));
        if (todo.length === 0) {
          return 0;
        }
        const iris = todo.map((id) => resourceIri(model, 'concept', id));
        const graphs = (
          await Promise.all(
            chunked(iris).flatMap((chunk) =>
              [COMPONENT_PREDICATES.source, COMPONENT_PREDICATES.target].map((predicate) =>
                read(() =>
                  client.subjectGraphsMatching([
                    {
                      predicate,
                      objects: chunk.map((value) => ({ termType: 'iri' as const, value })),
                    },
                  ]),
                ),
              ),
            ),
          )
        ).flat();
        let added = 0;
        for (const graph of graphs) {
          const id = refOf(model, graph.subject)?.id;
          const found = classOf(graph.triples);
          const pair = endsOf(graph.triples);
          if (id !== undefined && found !== undefined && pair !== undefined && !ends.has(id)) {
            classes.set(id, found[0]);
            ends.set(id, pair);
            added++;
          }
        }
        const atEnds = [...ends.values()].flatMap(({ source, target }) => [source, target]);
        await loadClasses(atEnds);
        await loadClasses(
          [...ends.values()]
            .flatMap(({ source, target }) => [source, target])
            .flatMap((id) => {
              const pair = ends.get(id);
              return pair === undefined ? [] : [pair.source, pair.target];
            }),
        );
        return added;
      };
      const conceptRef = (id: string): ConceptRef => ({
        id,
        type: (classes.get(id) ?? 'AssociationRelationship') as ConceptType,
      });
      // In the order of their IDs, so that the same model gives the same view.
      const relationships = (): RelationshipRef[] =>
        [...ends]
          .filter(([id]) => classes.has(id))
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([id, pair]) => ({
            ...(conceptRef(id) as RelationshipRef),
            source: conceptRef(pair.source),
            target: conceptRef(pair.target),
          }));
      const selected = operation.elements.map(conceptRef);
      await readRelationships(operation.elements);
      let content = generatedViewContent(
        selected,
        relationships(),
        viewpoint,
        operation.allConnections,
      );
      await readRelationships([...content.selected, ...content.related].map(({ id }) => id));
      // The connections to connections, along their chains.
      for (let round = 0; round < 50; round++) {
        content = generatedViewContent(
          selected,
          relationships(),
          viewpoint,
          operation.allConnections,
        );
        if ((await readRelationships(content.connections.map(({ id }) => id))) === 0) {
          break;
        }
      }
      content = generatedViewContent(
        selected,
        relationships(),
        viewpoint,
        operation.allConnections,
      );

      // The objects at the default size of their figures, laid out, and their connections.
      const defaults = await appearanceOf(model, modelId);
      const nodes = [...content.selected, ...content.related].map((concept) => {
        const kind: ComponentKind = {
          eClass: 'DiagramModelArchimateObject',
          conceptType: concept.type,
        };
        const figure = newComponentFormats(kind, defaults).figure ?? 0;
        return {
          concept,
          kind,
          id: createArchiId(),
          ...defaultSize('DiagramModelArchimateObject', concept.type, figure),
        };
      });
      const componentOf = new Map(nodes.map((node) => [node.concept.id, node.id]));
      const connections = content.connections.map((relationship) => ({
        relationship,
        id: createArchiId(),
      }));
      for (const connection of connections) {
        componentOf.set(connection.relationship.id, connection.id);
      }
      // In a process of its own, in its turn, and within a budget of time and memory (layout.ts):
      // a layout that takes more is stopped, and the view is not generated. A layout that ran
      // out its budget or its stack is refused with the size of the view and the advice to take
      // fewer elements; one that never began, behind other layouts or beyond those that may wait,
      // with neither.
      const places = await layeredLayout(
        nodes,
        connections.map(({ relationship, id }) => ({
          id,
          source: componentOf.get(relationship.source.id) ?? '',
          target: componentOf.get(relationship.target.id) ?? '',
        })),
        options.layoutLimits,
      ).catch((error: unknown) => {
        const size =
          `The view would hold ${String(nodes.length)} objects and ` +
          `${String(connections.length)} connections`;
        if (error instanceof LayoutTimeout) {
          throw new OperationError(
            'LayoutTimeout',
            `${size}, and its layout did not finish within ` +
              `${String(error.budgetMs / 1000)} s; generate the view for fewer elements`,
          );
        }
        if (error instanceof LayoutOutOfMemory) {
          throw new OperationError(
            'LayoutOutOfMemory',
            `${size}, and its layout took more memory than the ` +
              `${String(error.memoryMb)} MiB it may; generate the view for fewer elements`,
          );
        }
        if (error instanceof LayoutTooDeep) {
          throw new OperationError(
            'LayoutTooDeep',
            `${size}, and too many of the objects follow one another along the ` +
              'relationships for its layout; generate the view for fewer elements',
          );
        }
        if (error instanceof LayoutBusy) {
          throw new OperationError(
            'LayoutBusy',
            error.waiting === undefined
              ? 'The layout of the view was not begun within ' +
                  `${String((error.waitMs ?? 0) / 1000)} s, behind the layouts of other views; ` +
                  'generate the view again in a moment'
              : `The layout of the view was not begun: the layouts of ${String(error.waiting)} ` +
                  'other views wait for their turn; generate the view again in a moment',
          );
        }
        throw error;
      });
      const objects = new Map<string, Record<string, unknown>>();
      for (const node of nodes) {
        const place = places.get(node.id) ?? { x: 0, y: 0 };
        objects.set(
          node.id,
          newComponent(
            createObject('DiagramModelArchimateObject', {
              id: node.id,
              archimateElement: node.concept.id,
              bounds: createObject('Bounds', {
                x: place.x,
                y: place.y,
                width: node.width,
                height: node.height,
              }),
            }) as unknown as Record<string, unknown>,
            node.kind,
            defaults,
          ),
        );
      }
      // Each connection in the list of its source: an object, or a connection before it.
      const owners = new Map(objects);
      for (const { relationship, id } of connections) {
        const source = componentOf.get(relationship.source.id) ?? '';
        const target = componentOf.get(relationship.target.id) ?? '';
        const circular = source === target ? nodes.find((node) => node.id === source) : undefined;
        const connection = newComponent(
          createObject('DiagramModelArchimateConnection', {
            id,
            source,
            target,
            archimateRelationship: relationship.id,
            bendpoints:
              circular === undefined
                ? []
                : circularConnectionBendpoints(circular.width, circular.height).map((offsets) =>
                    createObject('DiagramModelBendpoint', offsets),
                  ),
          }) as unknown as Record<string, unknown>,
          { eClass: 'DiagramModelArchimateConnection', conceptType: relationship.type },
          defaults,
        );
        const owner = owners.get(source);
        if (owner === undefined) {
          throw new Error(`No component ${source} holds the connection ${id}`);
        }
        owner.sourceConnections = [...(owner.sourceConnections as unknown[]), connection];
        owners.set(id, connection);
      }
      const viewId = operation.id ?? createArchiId();
      const view = createObject('ArchimateDiagramModel', {
        id: viewId,
        name: operation.name,
        viewpoint: operation.viewpoint,
        children: [...objects.values()] as unknown,
      } as Record<string, unknown>);
      return buildRestore(
        model,
        modelId,
        {
          type: 'restore',
          targets: [{ kind: 'view', id: viewId }],
          objects: [
            {
              container: { kind: 'folder', id: await topFolderId(model, modelId, 'diagrams') },
              object: view as unknown as Record<string, unknown>,
            },
          ],
          targetPositions: {},
        },
        at,
        operation.type,
      );
    }

    type ComponentEditOperation =
      | SetBoundsOperation
      | ReparentComponentsOperation
      | ReorderComponentsOperation
      | SetBendpointsOperation;

    /**
     * Edits the place of diagram objects in their view: their bounds (SetConstraintObjectCommand),
     * their container (the layout policy's AddObjectCommand), or their order among their siblings
     * (ObjectPositionAction); or the bendpoints of connections (the bendpoint commands). Every
     * component is read with its version, changed, and written back as a text operation writes
     * it, in one change with one last change of the model.
     */
    async function buildComponentEdits(
      model: string,
      modelId: string,
      operation: ComponentEditOperation,
      at: string,
    ): Promise<Built> {
      const items: readonly {
        readonly target: Target & { readonly kind: 'component' };
        readonly expected: string;
      }[] = operation.type === 'reparentComponents' ? operation.moves : operation.changes;
      // A restore, which the inverse of a move or resize is, puts back the bounds and the place that
      // were stored, which an imported model may hold against the rules of a new edit (issue #386).
      const restore = 'restore' in operation && operation.restore;
      const named = new Set<string>();
      for (const { target } of items) {
        if (named.has(target.id)) {
          throw new OperationError('InvalidObject', `The edit names component ${target.id} twice`);
        }
        named.add(target.id);
      }
      // A move into other containers reads what it needs of the destinations beside the objects
      // (F4, #248); another edit names none, and reads nothing for them.
      const readOnce = sharedReads();
      const destinationReads = readDestinations(
        model,
        operation.type === 'reparentComponents' ? operation.moves : [],
        readOnce,
      );
      // Handled here as well: a failed snapshot or a conflict leaves these reads unawaited.
      destinationReads.catch(() => undefined);
      const reads = await Promise.all(items.map((item) => snapshot(model, modelId, item.target)));
      const conflicts: Conflict[] = items.flatMap((item, index) => {
        const version = reads[index]?.version ?? '';
        return version === item.expected
          ? []
          : [{ target: item.target, expected: item.expected, version }];
      });
      if (conflicts.length > 0) {
        throw new OperationError(
          'ConflictingChange',
          'A diagram object to edit has changed since it was read',
          { conflicts },
        );
      }
      const objects = reads.map((read, index) => {
        const object = triplesToObjects(
          read.stored.map(({ triple }) => triple),
          model,
          [read.subject],
        ).get(read.subject);
        const target = items[index]?.target ?? { kind: 'component', id: '' };
        if (object === undefined) {
          throw new OperationError('ObjectNotFound', `The model has no ${describe(target)}`);
        }
        if (operation.type === 'setBendpoints') {
          if (!isSubtypeOf(object.eClass, 'DiagramModelConnection')) {
            throw new OperationError(
              'NotApplicable',
              `${describe(target)} is a ${object.eClass}, which has no bendpoints`,
            );
          }
        } else if (!isSubtypeOf(object.eClass, 'DiagramModelObject')) {
          throw new OperationError(
            'NotApplicable',
            `${describe(target)} is a ${object.eClass}, which has no bounds or place among the objects of a view`,
          );
        }
        return object;
      });
      // A connection keeps its place among the connections that end at its target, which the part
      // written here (the connection alone) cannot tell.
      const targetPositions = new Map(
        reads.flatMap((read, index) => {
          const value = valueIn(read.own, RDF_TERMS.targetPosition);
          const id = items[index]?.target.id;
          return value === undefined || id === undefined ? [] : [[id, Number(value)] as const];
        }),
      );
      const currentContainer = reads.map((read) => valueIn(read.own, RDF_TERMS.container) ?? '');
      const currentPosition = reads.map((read) =>
        Number(valueIn(read.own, RDF_TERMS.position) ?? 0),
      );
      const containerRef = (iri: string): ComponentContainer => {
        const ref = refOf(model, iri);
        if (ref === undefined || (ref.kind !== 'view' && ref.kind !== 'component')) {
          throw new OperationError('StoredModelInvalid', `${iri} holds a diagram object`);
        }
        return { kind: ref.kind, id: ref.id };
      };

      /** What is written per object: its new container, place, and object. */
      const placed: { container: string; position: number; changed: ModelObject }[] = [];
      /** The objects that move to another container, with what they contain (issue #360). */
      const moved = new Map<string, string>();
      let inverse: Operation;
      switch (operation.type) {
        case 'setBounds': {
          const back: SetBoundsOperation['changes'][number][] = [];
          operation.changes.forEach((change, index) => {
            const object = objects[index];
            if (object === undefined) {
              return;
            }
            if (!restore) {
              checkBounds(
                describe(change.target),
                change.bounds,
                refOf(model, currentContainer[index] ?? '')?.kind === 'component',
              );
            }
            placed.push({
              container: currentContainer[index] ?? '',
              position: currentPosition[index] ?? 0,
              changed: { ...object, bounds: createObject('Bounds', change.bounds) } as ModelObject,
            });
            back.push({ target: change.target, expected: '', bounds: boundsOf(object) });
          });
          inverse = { type: 'setBounds', changes: back, restore: true };
          break;
        }
        case 'reparentComponents': {
          // Each object's own chain, for its view and for the moves into an object's own subtree,
          // up through the containers that the destinations' chains have read already.
          const [{ chains: destinations, taken, shown: shownClass }, chains] = await Promise.all([
            destinationReads,
            Promise.all(reads.map((read) => ancestry(read.subject, read.own, readOnce))),
          ]);
          const places = new ListPlaces(taken);
          const above = new Map<string, string>();
          for (const chain of [...chains, ...destinations.values()]) {
            chain.forEach((item, index) => {
              const parent = chain[index + 1];
              if (parent !== undefined) {
                above.set(item.subject, parent.subject);
              }
            });
          }
          const back: ReparentComponentsOperation['moves'][number][] = [];
          for (const [index, move] of operation.moves.entries()) {
            const read = reads[index];
            const object = objects[index];
            const chain = chains[index];
            if (read === undefined || object === undefined || chain === undefined) {
              continue;
            }
            const what = describe(move.target);
            const destinationIri = resourceIri(model, move.container.kind, move.container.id);
            const destination = destinations.get(destinationIri) ?? [];
            const [self] = destination;
            const found = self === undefined ? undefined : classOf(self.triples);
            if (found?.[1].iriKind !== move.container.kind) {
              throw new OperationError(
                'ObjectNotFound',
                `The model has no ${move.container.kind} ${move.container.id}`,
              );
            }
            if (viewOfChain(destination) !== viewOfChain(chain)) {
              throw new OperationError(
                'WrongContainer',
                `${what} cannot move to ${move.container.kind} ${move.container.id}, which is in another view`,
              );
            }
            for (
              let current: string | undefined = destinationIri, depth = 0;
              current !== undefined && depth < 1000;
              current = above.get(current), depth++
            ) {
              if (current === read.subject) {
                throw new OperationError(
                  'IntoOwnSubtree',
                  `${what} cannot move into itself or an object nested in it`,
                );
              }
            }
            await assertCanHold(
              `${move.container.kind} ${move.container.id}`,
              found[0],
              found[1].iriKind,
              self === undefined ? undefined : valueIn(self.triples, COMPONENT_PREDICATES.element),
              shownClass.get(destinationIri),
              restore,
            );
            if (!restore) {
              checkBounds(what, move.bounds, move.container.kind === 'component');
            }
            above.set(read.subject, destinationIri);
            const key = `${destinationIri} contents`;
            if (currentContainer[index] === destinationIri) {
              places.release(key, currentPosition[index] ?? 0);
            }
            const position = places.claim(key, move.position);
            placed.push({
              container: destinationIri,
              position,
              changed: { ...object, bounds: createObject('Bounds', move.bounds) } as ModelObject,
            });
            if (currentContainer[index] !== destinationIri) {
              moved.set(read.subject, currentContainer[index] ?? '');
            }
            back.push({
              target: move.target,
              expected: '',
              container: containerRef(currentContainer[index] ?? ''),
              bounds: boundsOf(object),
              position: currentPosition[index] ?? 0,
            });
          }
          inverse = { type: 'reparentComponents', moves: back.reverse(), restore: true };
          break;
        }
        case 'reorderComponents': {
          const containers = [...new Set(currentContainer)];
          const taken = await takenPositions(containers);
          // The places that stay: those of the siblings that the edit does not name.
          const staying = new Map(
            containers.map((iri) => [iri, taken.get(`${iri} contents`) ?? new Set<number>()]),
          );
          currentContainer.forEach((iri, index) => {
            staying.get(iri)?.delete(currentPosition[index] ?? 0);
          });
          const back: ReorderComponentsOperation['changes'][number][] = [];
          operation.changes.forEach((change, index) => {
            const object = objects[index];
            const iri = currentContainer[index] ?? '';
            if (object === undefined) {
              return;
            }
            const used = staying.get(iri) ?? new Set<number>();
            if (used.has(change.position)) {
              throw new OperationError(
                'InvalidIndex',
                `${describe(change.target)} cannot take place ${String(change.position)}, which another object of its container has`,
              );
            }
            used.add(change.position);
            placed.push({ container: iri, position: change.position, changed: object });
            back.push({
              target: change.target,
              expected: '',
              position: currentPosition[index] ?? 0,
            });
          });
          inverse = { type: 'reorderComponents', changes: back };
          break;
        }
        case 'setBendpoints': {
          const back: SetBendpointsOperation['changes'][number][] = [];
          operation.changes.forEach((change, index) => {
            const object = objects[index];
            if (object === undefined) {
              return;
            }
            placed.push({
              container: currentContainer[index] ?? '',
              position: currentPosition[index] ?? 0,
              changed: {
                ...object,
                bendpoints: change.bendpoints.map((bendpoint) =>
                  createObject('DiagramModelBendpoint', { ...bendpoint }),
                ),
              } as ModelObject,
            });
            const stored = (object as { bendpoints?: readonly Partial<Bendpoint>[] }).bendpoints;
            back.push({
              target: change.target,
              expected: '',
              bendpoints: (stored ?? []).map((bendpoint) => ({
                startX: bendpoint.startX ?? 0,
                startY: bendpoint.startY ?? 0,
                endX: bendpoint.endX ?? 0,
                endY: bendpoint.endY ?? 0,
              })),
            });
          });
          inverse = { type: 'setBendpoints', changes: back };
          break;
        }
      }
      const versions: OperationResult['versions'] = [];
      const sets = placed.map(({ container, position, changed }, index) => {
        const read = reads[index];
        const target = items[index]?.target;
        if (read === undefined || target === undefined) {
          return { deleteIds: [], insert: [] };
        }
        const targetPosition = targetPositions.get(target.id);
        const next = objectsToTriples([{ object: changed, container, position }], {
          baseIri: options.baseIri,
          modelId,
          ...(targetPosition === undefined
            ? {}
            : { targetPositions: new Map([[target.id, targetPosition]]) }),
        });
        versions.push({ target, version: objectVersion(read.subject, next) });
        return tripleChange(read.stored, next);
      });
      // The inverse expects the versions that this edit produces, found by target (issue #359).
      const versionOf = versionsByTarget(versions);
      if (
        inverse.type === 'setBounds' ||
        inverse.type === 'reorderComponents' ||
        inverse.type === 'setBendpoints'
      ) {
        inverse = {
          ...inverse,
          changes: inverse.changes.map((change) => ({
            ...change,
            expected: versionOf(change.target),
          })),
        } as Operation;
      } else {
        inverse = {
          ...inverse,
          moves: inverse.moves.map((move) => ({ ...move, expected: versionOf(move.target) })),
        };
      }
      if (sets.every((set) => set.deleteIds.length === 0 && set.insert.length === 0)) {
        return { change: undefined, versions, inverse };
      }
      const last = lastChange(model, reads[0]?.modelOwn ?? [], {
        by: actorNow(),
        at,
        operation: operation.type,
      });
      return {
        change: {
          deleteTripleIds: [...sets.flatMap((set) => set.deleteIds), ...last.deleteIds],
          insert: [...sets.flatMap((set) => set.insert), ...last.insert].map(toTripleInput),
        },
        versions,
        inverse,
        moved,
        reads: readOnce,
      };
    }

    /** The connections of relationships, in every view: their stored resources. */
    async function connectionsOf(model: string, relationshipIds: readonly string[]) {
      if (relationshipIds.length === 0) {
        return [];
      }
      return read(() =>
        client.subjectGraphsMatching([
          {
            predicate: COMPONENT_PREDICATES.relationship,
            objects: relationshipIds.map((id) => ({
              termType: 'iri' as const,
              value: resourceIri(model, 'concept', id),
            })),
          },
        ]),
      );
    }

    /** The bendpoints of a connection as stored, with 0 for an offset that is not. */
    const bendpointsIn = (object: ModelObject | undefined): Bendpoint[] =>
      (
        (object as { bendpoints?: readonly Partial<Bendpoint>[] } | undefined)?.bendpoints ?? []
      ).map((bendpoint) => ({
        startX: bendpoint.startX ?? 0,
        startY: bendpoint.startY ?? 0,
        endX: bendpoint.endX ?? 0,
        endY: bendpoint.endY ?? 0,
      }));

    /** The object of a snapshot. */
    const objectIn = (snap: Snapshot, model: string): ModelObject | undefined =>
      triplesToObjects(
        snap.stored.map(({ triple }) => triple),
        model,
        [snap.subject],
      ).get(snap.subject);

    /** A string field of an object, or the empty string. */
    const idField = (object: ModelObject | undefined, name: string): string => {
      const value = (object as Readonly<Record<string, unknown>> | undefined)?.[name];
      return typeof value === 'string' ? value : '';
    };

    /** The concept that a stored component shows: its element or relationship. */
    const conceptShown = (model: string, triples: readonly StoredTriple[]) => {
      const iri =
        valueIn(triples, COMPONENT_PREDICATES.element) ??
        valueIn(triples, COMPONENT_PREDICATES.relationship);
      return iri === undefined ? undefined : refOf(model, iri)?.id;
    };

    /**
     * Sets the ends of connections and relationships exactly, with the places and bendpoints of
     * the connections: the inverse of reconnect and invertRelationships (Archi undoes
     * ReconnectDiagramConnectionCommand and InvertConnectionCommand by restoring the ends and the
     * places in the connection lists). Every component is read with its version, changed, and
     * written back, in one change with one last change of the model. A restore, which every inverse
     * of it is, puts back ends that were stored without the rules of a new connection (ADR-0014,
     * issue #386).
     */
    async function buildSetConnectionEnds(
      model: string,
      modelId: string,
      operation: SetConnectionEndsOperation,
      at: string,
      as: string = operation.type,
    ): Promise<Built> {
      const named = new Set<string>();
      for (const { target } of [...operation.relationships, ...operation.connections]) {
        if (named.has(describe(target))) {
          throw new OperationError('InvalidObject', `The edit names ${describe(target)} twice`);
        }
        named.add(describe(target));
      }
      if (named.size === 0) {
        throw new OperationError('InvalidObject', 'The edit names no connection or relationship');
      }
      const restore = operation.restore === true;
      const [relationshipReads, connectionReads] = await Promise.all([
        Promise.all(operation.relationships.map((item) => snapshot(model, modelId, item.target))),
        Promise.all(operation.connections.map((item) => snapshot(model, modelId, item.target))),
      ]);
      const conflicts: Conflict[] = [
        ...operation.relationships.map((item, index) => ({
          target: item.target,
          expected: item.expected,
          version: relationshipReads[index]?.version ?? '',
        })),
        ...operation.connections.map((item, index) => ({
          target: item.target,
          expected: item.expected,
          version: connectionReads[index]?.version ?? '',
        })),
      ].filter((conflict) => conflict.version !== conflict.expected);
      if (conflicts.length > 0) {
        throw new OperationError(
          'ConflictingChange',
          'A connection or relationship to edit has changed since it was read',
          { conflicts },
        );
      }

      // The relationships: new ends under the relationship rules, with every connection named.
      const relationshipEnds = new Map<string, { source: string; target: string }>();
      const relationships = operation.relationships.map((item, index) => {
        const snap = relationshipReads[index];
        if (snap === undefined) {
          throw new OperationError('ObjectNotFound', `The model has no ${describe(item.target)}`);
        }
        const object = objectIn(snap, model);
        if (object === undefined || !isSubtypeOf(object.eClass, 'ArchimateRelationship')) {
          throw new OperationError(
            'NotApplicable',
            `${describe(item.target)} is a ${object?.eClass ?? 'resource'}, not a relationship`,
          );
        }
        // A relationship is no end of itself; the rules below leave it out of the graph as it
        // moves, so they would not see it.
        if (item.ends.source === item.target.id || item.ends.target === item.target.id) {
          throw new OperationError(
            'InvalidRelationship',
            `${describe(item.target)} cannot be an end of itself`,
          );
        }
        relationshipEnds.set(item.target.id, item.ends);
        return {
          item,
          snap,
          object,
          before: { source: idField(object, 'source'), target: idField(object, 'target') },
        };
      });
      const changedRelationships = relationships.filter(
        ({ item, before }) =>
          item.ends.source !== before.source || item.ends.target !== before.target,
      );
      if (restore) {
        // Ends that were stored, which a stored model may hold against the rules, as an imported
        // one can (issue #386): only that they are concepts of the model is asked.
        await assertConcepts(
          model,
          changedRelationships.flatMap(({ item }) => [item.ends.source, item.ends.target]),
        );
      } else {
        for (const { item, object } of changedRelationships) {
          // The relationship moves: the rules see it as gone from its old ends.
          await checkRelationship(
            model,
            object.eClass as RelationshipType,
            item.ends.source,
            item.ends.target,
            item.target.id,
          );
        }
      }
      const namedConnections = new Set(operation.connections.map(({ target }) => target.id));
      for (const graph of await connectionsOf(
        model,
        changedRelationships.map(({ item }) => item.target.id),
      )) {
        const id = refOf(model, graph.subject)?.id;
        if (id !== undefined && !namedConnections.has(id)) {
          throw new OperationError(
            'InvalidRelationship',
            `connection ${id} shows a relationship whose ends change, and is not among the connections`,
          );
        }
      }

      // The connections: their ends in their view, showing their relationship's ends.
      const connections = operation.connections.map((item, index) => {
        const snap = connectionReads[index];
        if (snap === undefined) {
          throw new OperationError('ObjectNotFound', `The model has no ${describe(item.target)}`);
        }
        const object = objectIn(snap, model);
        if (object === undefined || !isSubtypeOf(object.eClass, 'DiagramModelConnection')) {
          throw new OperationError(
            'NotApplicable',
            `${describe(item.target)} is a ${object?.eClass ?? 'resource'}, which has no ends`,
          );
        }
        if (item.ends.source === item.target.id || item.ends.target === item.target.id) {
          throw new OperationError(
            'InvalidObject',
            `${describe(item.target)} cannot connect to itself`,
          );
        }
        const targetPosition = valueIn(snap.own, RDF_TERMS.targetPosition);
        return {
          item,
          snap,
          object,
          before: { source: idField(object, 'source'), target: idField(object, 'target') },
          relationship: idField(object, 'archimateRelationship'),
          bendpoints: bendpointsIn(object),
          container: valueIn(snap.own, RDF_TERMS.container) ?? '',
          position: Number(valueIn(snap.own, RDF_TERMS.position) ?? 0),
          targetPosition: targetPosition === undefined ? undefined : Number(targetPosition),
        };
      });
      const unread = [
        ...new Set(
          connections
            .map(({ relationship }) => relationship)
            .filter((id) => id !== '' && !relationshipEnds.has(id)),
        ),
      ];
      const [ends, others] = await Promise.all([
        byIds(
          model,
          connections.flatMap(({ item }) => [item.ends.source, item.ends.target]),
        ),
        byIds(model, unread),
      ]);
      for (const id of unread) {
        const triples = others.get(id)?.triples ?? [];
        relationshipEnds.set(id, {
          source: refOf(model, valueIn(triples, COMPONENT_PREDICATES.source) ?? '')?.id ?? '',
          target: refOf(model, valueIn(triples, COMPONENT_PREDICATES.target) ?? '')?.id ?? '',
        });
      }
      const classOfEnd = (id: string) => classOf(ends.get(id)?.triples ?? [])?.[0] ?? '';
      for (const { item, snap, object, before, relationship } of connections) {
        const what = describe(item.target);
        for (const end of [item.ends.source, item.ends.target]) {
          const graph = ends.get(end);
          if (graph === undefined || classOf(graph.triples)?.[1].iriKind !== 'component') {
            throw new OperationError('ObjectNotFound', `The model has no component ${end}`);
          }
        }
        const moved = [item.ends.source, item.ends.target].filter(
          (end) => end !== before.source && end !== before.target,
        );
        if (moved.length > 0) {
          const view = viewOfChain(await ancestry(snap.subject, snap.own));
          for (const end of moved) {
            const graph = ends.get(end);
            if (
              graph !== undefined &&
              viewOfChain(await ancestry(graph.subject, graph.triples)) !== view
            ) {
              throw new OperationError(
                'WrongContainer',
                `${what} connects ${end}, which is in another view`,
              );
            }
          }
        }
        if (object.eClass === PLAIN_CONNECTION) {
          if (
            !restore &&
            !isValidPlainConnection(classOfEnd(item.ends.source), classOfEnd(item.ends.target))
          ) {
            throw new OperationError(
              'InvalidConnection',
              `${what} is a plain connection, which needs a note, a group, or a view reference at one of its ends`,
            );
          }
        } else {
          const shown = relationshipEnds.get(relationship);
          if (
            shown === undefined ||
            conceptShown(model, ends.get(item.ends.source)?.triples ?? []) !== shown.source ||
            conceptShown(model, ends.get(item.ends.target)?.triples ?? []) !== shown.target
          ) {
            throw new OperationError(
              'InvalidRelationship',
              `${what} shows relationship ${relationship}, whose ends would not be the concepts that ${item.ends.source} and ${item.ends.target} show`,
            );
          }
        }
      }

      // The places: in the list of the source, and among the connections that end at the target.
      // The named connections leave their places first; one that keeps its source or target keeps
      // its place there, a given place is taken when it is free, and the others come after the
      // last one.
      const componentIri = (id: string) => resourceIri(model, 'component', id);
      const sources = [...new Set(connections.map(({ item }) => componentIri(item.ends.source)))];
      const targets = [...new Set(connections.map(({ item }) => componentIri(item.ends.target)))];
      const [takenInSources, endingAt] = await Promise.all([
        takenPositions(sources),
        read(() =>
          client.subjectGraphsMatching([
            {
              predicate: CONNECTION_TARGET,
              objects: targets.map((value) => ({ termType: 'iri' as const, value })),
            },
          ]),
        ),
      ]);
      const setOf = (taken: Map<string, Set<number>>, key: string): Set<number> => {
        let found = taken.get(key);
        if (found === undefined) {
          found = new Set<number>();
          taken.set(key, found);
        }
        return found;
      };
      const own = new Set(connections.map(({ snap }) => snap.subject));
      const takenAtTargets = new Map<string, Set<number>>();
      for (const graph of endingAt) {
        const target = valueIn(graph.triples, CONNECTION_TARGET);
        const position = valueIn(graph.triples, RDF_TERMS.targetPosition);
        if (!own.has(graph.subject) && target !== undefined && position !== undefined) {
          setOf(takenAtTargets, target).add(Number(position));
        }
      }
      for (const { container, position } of connections) {
        setOf(takenInSources, `${container} connections`).delete(position);
      }
      // The end of each list is found once, however many connections come after it (issue #426).
      const inSources = new ListPlaces(takenInSources);
      const atTargets = new ListPlaces(takenAtTargets);
      const claim = (list: ListPlaces, key: string, wanted: number | undefined) =>
        wanted !== undefined && list.claimIfFree(key, wanted) ? wanted : undefined;
      const places = connections.map(({ item, before, container, position, targetPosition }) => {
        const source = componentIri(item.ends.source);
        const target = componentIri(item.ends.target);
        return {
          source,
          target,
          position: claim(
            inSources,
            `${source} connections`,
            item.position ?? (source === container ? position : undefined),
          ),
          targetPosition: claim(
            atTargets,
            target,
            item.targetPosition ??
              (item.ends.target === before.target ? targetPosition : undefined),
          ),
        };
      });
      for (const place of places) {
        place.position ??= inSources.claim(`${place.source} connections`);
        place.targetPosition ??= atTargets.claim(place.target);
      }

      // Every component is written as a text operation writes it.
      const versions: OperationResult['versions'] = [];
      const sets: ReturnType<typeof tripleChange>[] = [];
      for (const { item, snap, object } of relationships) {
        const container = valueIn(snap.own, RDF_TERMS.container);
        const position = valueIn(snap.own, RDF_TERMS.position);
        const next = objectsToTriples(
          [
            {
              object: {
                ...object,
                source: item.ends.source,
                target: item.ends.target,
              } as ModelObject,
              ...(container === undefined ? {} : { container }),
              ...(position === undefined ? {} : { position: Number(position) }),
            },
          ],
          { baseIri: options.baseIri, modelId },
        );
        versions.push({ target: item.target, version: objectVersion(snap.subject, next) });
        sets.push(tripleChange(snap.stored, next));
      }
      /** The connections that move to another source, with what they contain (issue #360). */
      const moved = new Map<string, string>();
      connections.forEach(({ item, snap, object, container }, index) => {
        const place = places[index];
        if (place !== undefined && place.source !== container) {
          moved.set(snap.subject, container);
        }
        const next = objectsToTriples(
          [
            {
              object: {
                ...object,
                source: item.ends.source,
                target: item.ends.target,
                bendpoints: item.bendpoints.map((bendpoint) =>
                  createObject('DiagramModelBendpoint', { ...bendpoint }),
                ),
              } as ModelObject,
              container: place?.source ?? '',
              position: place?.position ?? 0,
            },
          ],
          {
            baseIri: options.baseIri,
            modelId,
            targetPositions: new Map([[item.target.id, place?.targetPosition ?? 0]]),
          },
        );
        versions.push({ target: item.target, version: objectVersion(snap.subject, next) });
        sets.push(tripleChange(snap.stored, next));
      });
      const versionOf = versionsByTarget(versions);
      const inverse: Operation = {
        type: 'setConnectionEnds',
        relationships: relationships.map(({ item, before }) => ({
          target: item.target,
          expected: versionOf(item.target),
          ends: before,
        })),
        connections: connections.map(({ item, before, position, targetPosition, bendpoints }) => ({
          target: item.target,
          expected: versionOf(item.target),
          ends: before,
          position,
          ...(targetPosition === undefined ? {} : { targetPosition }),
          bendpoints,
        })),
        restore: true,
      };
      if (sets.every((set) => set.deleteIds.length === 0 && set.insert.length === 0)) {
        return { change: undefined, versions, inverse };
      }
      const modelOwn = (relationshipReads[0] ?? connectionReads[0])?.modelOwn ?? [];
      const last = lastChange(model, modelOwn, { by: actorNow(), at, operation: as });
      return {
        change: {
          deleteTripleIds: [...sets.flatMap((set) => set.deleteIds), ...last.deleteIds],
          insert: [...sets.flatMap((set) => set.insert), ...last.insert].map(toTripleInput),
        },
        versions,
        inverse,
        moved,
      };
    }

    /**
     * The order of a component in the depth-first order of its view, in which Archi finds the
     * components of a concept (an iterator over the view's contents): the places from the view
     * down, the connections of an object before its children.
     */
    function orderOf(
      chain: readonly { readonly subject: string; readonly triples: readonly StoredTriple[] }[],
    ): number[] {
      return [...chain]
        .reverse()
        .slice(1)
        .flatMap(({ triples }) => {
          const position = Number(valueIn(triples, RDF_TERMS.position) ?? 0);
          const className = classOf(triples)?.[0] ?? '';
          return isSubtypeOf(className, 'DiagramModelConnection') ? [-1, position] : [position];
        });
    }

    /** Whether one order comes before another. */
    function comesBefore(a: readonly number[], b: readonly number[]): boolean {
      for (let index = 0; index < Math.min(a.length, b.length); index++) {
        const x = a[index] ?? 0;
        const y = b[index] ?? 0;
        if (x !== y) {
          return x < y;
        }
      }
      return a.length < b.length;
    }

    /**
     * Moves an end of a connection to another component of its view
     * (ReconnectDiagramConnectionCommand with the propagation of ArchimateDiagramConnectionPolicy):
     * the relationship's end in the model, its other connections in this view, the first component
     * of the new concept in every other view, or a delete of the connection where there is none; a
     * circular connection without bendpoints gets three. Built as a delete of those connections
     * and a setConnectionEnds of the others, whose inverses put everything back.
     */
    async function buildReconnect(
      model: string,
      modelId: string,
      operation: ReconnectOperation,
      at: string,
    ): Promise<Built> {
      const target = operation.target;
      const snap = await snapshot(model, modelId, target);
      if (snap.version !== operation.expected) {
        throw new OperationError(
          'ConflictingChange',
          `${describe(target)} has changed since it was read`,
          { conflicts: [{ target, expected: operation.expected, version: snap.version }] },
        );
      }
      const object = objectIn(snap, model);
      if (object === undefined || !isSubtypeOf(object.eClass, 'DiagramModelConnection')) {
        throw new OperationError(
          'NotApplicable',
          `${describe(target)} is a ${object?.eClass ?? 'resource'}, which has no ends`,
        );
      }
      const ends = { source: idField(object, 'source'), target: idField(object, 'target') };
      const isSource = operation.end === 'source';
      if (operation.component === (isSource ? ends.source : ends.target)) {
        return {
          change: undefined,
          versions: [{ target, version: snap.version }],
          inverse: { ...operation, expected: snap.version },
        };
      }
      if (operation.component === target.id) {
        throw new OperationError('InvalidObject', `${describe(target)} cannot connect to itself`);
      }
      const other = isSource ? ends.target : ends.source;
      const found = await byIds(model, [operation.component, other]);
      const newEnd = found.get(operation.component);
      if (newEnd === undefined || classOf(newEnd.triples)?.[1].iriKind !== 'component') {
        throw new OperationError(
          'ObjectNotFound',
          `The model has no component ${operation.component}`,
        );
      }
      const view = viewOfChain(await ancestry(snap.subject, snap.own));
      if (viewOfChain(await ancestry(newEnd.subject, newEnd.triples)) !== view) {
        throw new OperationError(
          'WrongContainer',
          `${describe(target)} cannot connect ${operation.component}, which is in another view`,
        );
      }
      const newClass = classOf(newEnd.triples)?.[0] ?? '';
      const otherClass = classOf(found.get(other)?.triples ?? [])?.[0] ?? '';
      const withEnd = (current: { source: string; target: string }, component: string) =>
        isSource ? { ...current, source: component } : { ...current, target: component };
      /** The connections that move, with their new ends, and those that leave their views. */
      const moves = new Map([[target.id, withEnd(ends, operation.component)]]);
      const deletes: string[] = [];
      const affected = new Set<string>();
      /**
       * Every component and relationship as read once: what decides its new ends, and the version
       * that the edit expects of it, so that a change by someone else while the reconnect is built
       * meets the conflict instead of being overwritten. The connection itself as checked above.
       */
      const reads = new Map<string, Snapshot>([[target.id, snap]]);
      let relationship:
        { id: string; ends: { source: string; target: string }; expected: string } | undefined;
      if (object.eClass === PLAIN_CONNECTION) {
        if (
          !isValidPlainConnection(
            isSource ? newClass : otherClass,
            isSource ? otherClass : newClass,
          )
        ) {
          throw new OperationError(
            'InvalidConnection',
            `${describe(target)} is a plain connection, which needs a note, a group, or a view reference at one of its ends`,
          );
        }
      } else {
        const newConcept = conceptShown(model, newEnd.triples);
        const isConnection = (className: string) =>
          isSubtypeOf(className, 'DiagramModelConnection');
        if (newConcept === undefined || (isConnection(newClass) && isConnection(otherClass))) {
          throw new OperationError(
            'InvalidConnection',
            `${describe(target)} shows a relationship, whose ends are concepts and not both relationships`,
          );
        }
        const relationshipId = idField(object, 'archimateRelationship');
        const stored = await snapshot(model, modelId, { kind: 'concept', id: relationshipId });
        const relationshipClass = classOf(stored.own)?.[0];
        if (relationshipClass === undefined) {
          throw new OperationError(
            'ObjectNotFound',
            `The model has no relationship ${relationshipId}`,
          );
        }
        const storedEnds = {
          source: refOf(model, valueIn(stored.own, COMPONENT_PREDICATES.source) ?? '')?.id ?? '',
          target: refOf(model, valueIn(stored.own, COMPONENT_PREDICATES.target) ?? '')?.id ?? '',
        };
        if (newConcept !== (isSource ? storedEnds.source : storedEnds.target)) {
          const next = withEnd(storedEnds, newConcept);
          // As ArchimateDiagramConnectionPolicy checks it: with the relationship where it is.
          await checkRelationship(
            model,
            relationshipClass as RelationshipType,
            next.source,
            next.target,
          );
          relationship = { id: relationshipId, ends: next, expected: stored.version };
          // Every connection of the relationship follows: in this view to the new component, in
          // another view to the first component of the new concept, or out of that view.
          const [all, candidates] = await Promise.all([
            connectionsOf(model, [relationshipId]),
            read(() =>
              client.subjectGraphsMatching([
                {
                  predicate: isConnection(newClass)
                    ? COMPONENT_PREDICATES.relationship
                    : COMPONENT_PREDICATES.element,
                  objects: [{ termType: 'iri', value: resourceIri(model, 'concept', newConcept) }],
                },
              ]),
            ),
          ]);
          const firstIn = new Map<string, { id: string; order: number[] }>();
          for (const candidate of candidates) {
            const chain = await ancestry(candidate.subject, candidate.triples);
            const candidateView = viewOfChain(chain);
            const id = refOf(model, candidate.subject)?.id;
            if (candidateView === undefined || id === undefined) {
              continue;
            }
            const order = orderOf(chain);
            const current = firstIn.get(candidateView);
            if (current === undefined || comesBefore(order, current.order)) {
              firstIn.set(candidateView, { id, order });
            }
          }
          const others = await Promise.all(
            all.flatMap((graph) => {
              const id = refOf(model, graph.subject)?.id;
              return id === undefined || graph.subject === snap.subject
                ? []
                : [
                    (async () =>
                      [id, await snapshot(model, modelId, { kind: 'component', id })] as const)(),
                  ];
            }),
          );
          for (const [id, other] of others) {
            reads.set(id, other);
            const connectionEnds = {
              source: refOf(model, valueIn(other.own, RDF_TERMS.container) ?? '')?.id ?? '',
              target: refOf(model, valueIn(other.own, CONNECTION_TARGET) ?? '')?.id ?? '',
            };
            const connectionView = viewOfChain(await ancestry(other.subject, other.own));
            if (connectionView === view) {
              moves.set(id, withEnd(connectionEnds, operation.component));
              continue;
            }
            if (connectionView === undefined) {
              continue;
            }
            affected.add(connectionView);
            const first = firstIn.get(connectionView);
            if (first === undefined) {
              deletes.push(id);
            } else {
              moves.set(id, withEnd(connectionEnds, first.id));
            }
          }
        }
      }
      // The versions as read above, and the bendpoints of a connection that becomes circular.
      const connectionChanges: SetConnectionEndsOperation['connections'][number][] = [];
      for (const [id, next] of moves) {
        const read = reads.get(id);
        if (read === undefined) {
          throw new OperationError('ObjectNotFound', `The model has no component ${id}`);
        }
        let bendpoints = bendpointsIn(objectIn(read, model));
        if (next.source === next.target && bendpoints.length === 0) {
          const end = objectIn(
            await snapshot(model, modelId, { kind: 'component', id: next.source }),
            model,
          );
          const bounds = end === undefined ? undefined : boundsOf(end);
          bendpoints = circularConnectionBendpoints(bounds?.width ?? -1, bounds?.height ?? -1);
        }
        connectionChanges.push({
          target: { kind: 'component', id },
          expected: read.version,
          ends: next,
          bendpoints,
        });
      }
      const relationshipChanges: SetConnectionEndsOperation['relationships'][number][] =
        relationship === undefined
          ? []
          : [
              {
                target: { kind: 'concept', id: relationship.id },
                expected: relationship.expected,
                ends: relationship.ends,
              },
            ];
      // A delete of the connections that leave their views, then the new ends, as one change.
      const overlay = overlayClient(client);
      const builder = builderFor(overlay.client);
      const removed =
        deletes.length === 0
          ? undefined
          : await builder.build(
              model,
              modelId,
              {
                type: 'delete',
                targets: deletes.map((id) => ({
                  target: { kind: 'component', id },
                  expected: reads.get(id)?.version ?? '',
                })),
              },
              at,
            );
      if (removed?.change !== undefined) {
        overlay.apply(removed.change);
      }
      const set = await builder.build(
        model,
        modelId,
        {
          type: 'setConnectionEnds',
          relationships: relationshipChanges,
          connections: connectionChanges,
        },
        at,
      );
      if (set.change !== undefined) {
        overlay.apply(set.change);
      }
      const inverse: Operation =
        removed === undefined
          ? set.inverse
          : {
              type: 'compound',
              operations: [set.inverse as SingleOperation, removed.inverse as SingleOperation],
            };
      const affectedViews = [...affected].flatMap((iri) => {
        const ref = refOf(model, iri);
        return ref === undefined ? [] : [ref.id];
      });
      // The client expects the version of the reconnected connection only: the relationship and
      // its other connections, in this view and in others, are answered with the versions they had
      // (#365).
      const versions = withPrevious(
        set.versions,
        [...relationshipChanges, ...connectionChanges].filter(
          (change) => describe(change.target) !== describe(target),
        ),
      );
      const sum = overlay.change();
      if (sum.deleteTripleIds.length === 0 && sum.insert.length === 0) {
        return { change: undefined, versions, inverse, affectedViews };
      }
      const modelOwn = await read(() => overlay.client.triplesOfSubject(model));
      const last = lastChange(model, modelOwn, { by: actorNow(), at, operation: operation.type });
      overlay.apply({ deleteTripleIds: last.deleteIds, insert: last.insert.map(toTripleInput) });
      return {
        change: overlay.change(),
        versions,
        inverse,
        affectedViews,
        nestingChecked: true,
      };
    }

    /**
     * Turns relationships round (InvertConnectionCommand): the relationship's ends swap, and so do
     * the ends of every connection of it in every view, whose bendpoints go in reverse order with
     * their offsets swapped. Only under the relationship rules the other way round, with the
     * relationship where it is, as Archi's canExecute checks it. Built as a setConnectionEnds.
     */
    async function buildInvert(
      model: string,
      modelId: string,
      operation: InvertRelationshipsOperation,
      at: string,
    ): Promise<Built> {
      const named = new Set<string>();
      for (const { target } of operation.targets) {
        if (named.has(target.id)) {
          throw new OperationError('InvalidObject', `The edit names ${describe(target)} twice`);
        }
        named.add(target.id);
      }
      const reads = await Promise.all(
        operation.targets.map(({ target }) => snapshot(model, modelId, target)),
      );
      const relationships = operation.targets.map(({ target, expected }, index) => {
        const snap = reads[index];
        if (snap === undefined) {
          throw new OperationError('ObjectNotFound', `The model has no ${describe(target)}`);
        }
        if (snap.version !== expected) {
          throw new OperationError(
            'ConflictingChange',
            `${describe(target)} has changed since it was read`,
            { conflicts: [{ target, expected, version: snap.version }] },
          );
        }
        const className = classOf(snap.own)?.[0] ?? '';
        if (!isSubtypeOf(className, 'ArchimateRelationship')) {
          throw new OperationError(
            'NotApplicable',
            `${describe(target)} is a ${className}, not a relationship`,
          );
        }
        return {
          target,
          expected,
          className,
          source: refOf(model, valueIn(snap.own, COMPONENT_PREDICATES.source) ?? '')?.id ?? '',
          end: refOf(model, valueIn(snap.own, COMPONENT_PREDICATES.target) ?? '')?.id ?? '',
        };
      });
      for (const { className, source, end } of relationships) {
        await checkRelationship(model, className as RelationshipType, end, source);
      }
      const graphs = await connectionsOf(
        model,
        relationships.map(({ target }) => target.id),
      );
      const connections = await Promise.all(
        graphs.map(async (graph) => {
          const id = refOf(model, graph.subject)?.id ?? '';
          const read = await snapshot(model, modelId, { kind: 'component', id });
          const stored = objectIn(read, model);
          return {
            target: { kind: 'component' as const, id },
            expected: read.version,
            ends: { source: idField(stored, 'target'), target: idField(stored, 'source') },
            bendpoints: invertedBendpoints(bendpointsIn(stored)),
          };
        }),
      );
      const built = await buildSetConnectionEnds(
        model,
        modelId,
        {
          type: 'setConnectionEnds',
          relationships: relationships.map(({ target, expected, source, end }) => ({
            target,
            expected,
            ends: { source: end, target: source },
          })),
          connections,
        },
        at,
        operation.type,
      );
      // The client expects the versions of the relationships only: the connections are answered
      // with the versions they had (issue #365).
      return { ...built, versions: withPrevious(built.versions, connections) };
    }

    const replacement = modelReplacement({
      client,
      baseIri: options.baseIri,
      maxUnpackedBytes: options.maxUnpackedBytes,
      readingLimits: options.readingLimits,
      capacity: () => options.store.capacity(),
      proofs,
      actor: actorNow,
      read,
      isModel: (own) => classesOf(own).some((mapping) => mapping.iriKind === 'model'),
      lastChange,
      rules: async () => {
        try {
          return await options.rules();
        } catch (error: unknown) {
          throw metamodelUnavailable(error);
        }
      },
      error: (code, message, issues) =>
        new OperationError(code, message, issues === undefined ? {} : { issues }),
    });

    const idChange = idChanges({
      client,
      actor: actorNow,
      read,
      isModel: (own) => classesOf(own).some((mapping) => mapping.iriKind === 'model'),
      lastChange,
      error: (code, message, conflicts) =>
        new OperationError(code, message, conflicts === undefined ? {} : { conflicts }),
    });

    /**
     * Builds an operation, and refuses one that gives an object an ID that no object can have
     * (`archiIdProblem` of core; ADR-0007, issue #326). Every way in which an operation makes an
     * object writes the object's ID, from the client or from a snapshot, as its `mdl:archiId`, so
     * the check is made here once, on what the operation adds. An object that is stored keeps its
     * ID through an edit, which adds no `mdl:archiId`.
     *
     * An inverse is not asked: a `restore`, an operation that says it restores, and a
     * `replaceModel`, the inverse of an import, put back what was stored (ADR-0014), also an object
     * whose ID a new object could not have, so that a delete of it, and an import that took it
     * away, can be undone. A `replaceModel` writes the difference of the triples, so every object
     * that it puts back is an added `mdl:archiId`; its own check of the model still refuses white
     * space and half of a surrogate pair.
     */
    async function build(
      model: string,
      modelId: string,
      operation: SingleOperation,
      at: string,
      copyRights: CopyRights = NO_COPY_RIGHTS,
    ): Promise<Built> {
      const built = await dispatch(model, modelId, operation, at, copyRights);
      const restores =
        operation.type === 'restore' ||
        operation.type === 'replaceModel' ||
        ('restore' in operation && operation.restore);
      for (const triple of restores ? [] : (built.change?.insert ?? [])) {
        const problem =
          triple.predicate.value === ARCHI_ID ? archiIdProblem(triple.object.value) : undefined;
        if (problem !== undefined) {
          throw new OperationError(
            'InvalidObject',
            `The ID '${shownArchiId(triple.object.value)}' ${ARCHI_ID_PROBLEM_TEXT[problem]}`,
          );
        }
      }
      // An import and a replaceModel check the depth of the whole next model (model-import.ts).
      if (!WHOLE_MODEL_OPERATIONS.has(operation.type) && built.nestingChecked !== true) {
        await assertDepth(model, built);
      }
      return built;
    }

    /**
     * Refuses a change that leaves an object deeper in the model's file than an object may lie
     * (issue #360), an inverse included: a restore puts objects back in containers that may have
     * moved deeper since they were deleted.
     */
    async function assertDepth(model: string, built: Built): Promise<void> {
      if (built.change === undefined) {
        return;
      }
      const found = await objectLeftTooDeep(model, built.change, built.moved ?? new Map(), {
        own: built.reads ?? ((subject) => read(() => client.triplesOfSubject(subject))),
        within: (containers) =>
          read(() =>
            client.subjectGraphsMatching([
              {
                predicate: RDF_TERMS.container,
                objects: containers.map((value) => ({ termType: 'iri' as const, value })),
              },
            ]),
          ),
      });
      if (found !== undefined) {
        const ref = refOf(model, found.subject);
        throw new OperationError(
          'NestingTooDeep',
          objectTooDeepMessage(
            ref === undefined ? found.subject : `The ${ref.kind} ${ref.id}`,
            found.depth,
            true,
          ),
        );
      }
    }

    function dispatch(
      model: string,
      modelId: string,
      operation: SingleOperation,
      at: string,
      copyRights: CopyRights,
    ): Promise<Built> {
      switch (operation.type) {
        case 'importModel':
          return replacement.buildImportModel(model, modelId, operation, at);
        case 'importCsv':
          return replacement.buildImportCsv(model, modelId, operation, at);
        case 'replaceModel':
          return replacement.buildReplaceModel(model, modelId, operation, at);
        case 'changeId':
          return idChange.buildChangeId(model, modelId, operation, at);
        case 'addComponents':
          return buildAddComponents(model, modelId, operation, at);
        case 'setBounds':
        case 'reparentComponents':
        case 'reorderComponents':
        case 'setBendpoints':
          return buildComponentEdits(model, modelId, operation, at);
        case 'setConnectionEnds':
          return buildSetConnectionEnds(model, modelId, operation, at);
        case 'reconnect':
          return buildReconnect(model, modelId, operation, at);
        case 'invertRelationships':
          return buildInvert(model, modelId, operation, at);
        case 'delete':
          return buildDelete(model, operation, at);
        case 'restore':
          return buildRestore(model, modelId, operation, at);
        case 'createElement':
        case 'createRelationship':
        case 'createFolder':
        case 'createView':
          return buildCreate(model, modelId, operation, at);
        case 'move':
          return buildMove(model, modelId, operation, at);
        case 'duplicate':
          return buildDuplicate(model, modelId, operation, at);
        case 'paste':
          return buildPaste(model, modelId, operation, at, copyRights);
        case 'generateView':
          return buildGenerateView(model, modelId, operation, at);
        case 'addImage':
          return buildAddImage(model, modelId, operation, at);
        case 'deleteImage':
          return buildDeleteImage(model, modelId, operation, at);
        case 'createProfile':
          return buildCreateProfile(model, modelId, operation, at);
        case 'setProfile':
          return buildSetProfile(model, modelId, operation, at);
        case 'deleteProfile':
          return buildDeleteProfile(model, modelId, operation, at);
        case 'changePropertyKeys':
          return buildChangePropertyKeys(model, modelId, operation, at);
        case 'setPropertyLists':
          return buildSetPropertyLists(model, modelId, operation, at);
        default:
          return buildText(model, modelId, operation, at);
      }
    }

    return { build, read, classesOf, lastChange };
  }

  const base = builderFor(healthyData);

  /**
   * Builds the operations of a compound one after another, each against the state that the ones
   * before it leave (see overlay.ts), as one change with one last change of the model.
   */
  async function buildCompound(
    model: string,
    modelId: string,
    operation: CompoundOperation,
    at: string,
    copyRights: CopyRights,
  ): Promise<Built> {
    const overlay = overlayClient(healthyData);
    const builder = builderFor(overlay.client);
    const inverses: SingleOperation[] = [];
    const versions = new Map<string, TargetVersion>();
    // The paths of new images that the model held already under another path when the compound
    // ran, as when another session stored the same bytes after a dry run told the path.
    const moved = new Map<string, string>();
    for (const original of operation.operations) {
      const item = withImagePaths(original, moved);
      const built = await builder.build(model, modelId, item, at, copyRights);
      if (item.type === 'addImage' && built.image !== undefined && built.image !== item.path) {
        moved.set(item.path, built.image);
      }
      if (built.change !== undefined) {
        // A restore creates every resource it writes but the model's last change (it refuses
        // objects that are stored already, ObjectExists), and so do an addComponents and a
        // generateView, which build through the restore; later searches need no read of them.
        overlay.apply(
          built.change,
          item.type === 'restore' || item.type === 'addComponents' || item.type === 'generateView'
            ? built.change.insert
                .map((input) => input.subject.value)
                .filter((subject) => subject !== model)
            : [],
        );
      }
      // A compound holds single operations only; an inverse that is a compound, as that of a
      // reconnect, gives its operations in their order.
      if (built.inverse.type === 'compound') {
        inverses.unshift(...built.inverse.operations);
      } else {
        inverses.unshift(built.inverse);
      }
      for (const version of built.versions) {
        // An object that an earlier operation of the compound changed keeps what that one gave
        // of its version before: none for an object it expected or made (issue #365).
        const key = JSON.stringify(version.target);
        const earlier = versions.get(key);
        const { previous, ...after } = version;
        const before = earlier === undefined ? previous : earlier.previous;
        versions.set(key, before === undefined ? after : { ...after, previous: before });
      }
    }
    const inverse: Operation = { type: 'compound', operations: inverses };
    const sum = overlay.change();
    if (sum.deleteTripleIds.length === 0 && sum.insert.length === 0) {
      return { change: undefined, versions: [...versions.values()], inverse };
    }
    // One last change for the compound, in place of the one of its last operation.
    const modelOwn = await builder.read(() => overlay.client.triplesOfSubject(model));
    const last = builder.lastChange(model, modelOwn, {
      by: actorNow(),
      at,
      operation: operation.type,
    });
    overlay.apply({ deleteTripleIds: last.deleteIds, insert: last.insert.map(toTripleInput) });
    return { change: overlay.change(), versions: [...versions.values()], inverse };
  }

  /**
   * Builds the change of an operation. The caller is asked first, at every build, for each other
   * model that the operation reads, so a retry after a collision asks again.
   */
  async function build(
    model: string,
    modelId: string,
    operation: Operation,
    at: string,
    caller: OperationCaller,
  ) {
    // One after another, as the operations of a compound are built: a compound may name as many
    // models as it holds pastes, and each question is a search in HealthyData.
    const copyRights = new Set<string>();
    for (const source of copySourcesOf(operation, modelId)) {
      if (await caller.mayCopyFrom(source)) {
        copyRights.add(source);
      }
    }
    return operation.type === 'compound'
      ? buildCompound(model, modelId, operation, at, copyRights)
      : base.build(model, modelId, operation, at, copyRights);
  }

  function storeFailure(error: unknown): unknown {
    return error instanceof ModelStoreError
      ? new OperationError(error.code, error.message, {
          violations: error.violations,
          cause: error.cause,
        })
      : error;
  }

  const editor: ModelEditor = {
    async deleteModel(modelId) {
      if (!isModelId(modelId)) {
        throw new OperationError('ModelNotFound', `No model ${modelId} is stored`);
      }
      const model = modelIri(options.baseIri, modelId);
      const deleting = options.whileDeleting ?? ((work) => work());
      try {
        // Every resource of a model names it with mdl:model (ADR-0007), the model itself aside.
        await deleting(() =>
          store.change(async () => {
            const [own, graphs, related] = await Promise.all([
              base.read(() => healthyData.triplesOfSubject(model)),
              base.read(() => healthyData.subjectGraphsWith(RDF_TERMS.model, model)),
              options.relatedTripleIds?.(model) ?? Promise.resolve([]),
            ]);
            if (!base.classesOf(own).some((mapping) => mapping.iriKind === 'model')) {
              throw new OperationError('ModelNotFound', `No model ${modelId} is stored`);
            }
            return {
              deleteTripleIds: [
                ...[...own, ...graphs.flatMap((graph) => graph.triples)].map((triple) => triple.id),
                ...related,
              ],
              insert: [],
            };
          }),
        );
      } catch (error: unknown) {
        throw storeFailure(error);
      }
      options.changes?.publish({ kind: 'deleted', model });
    },

    async apply(modelId, request, caller) {
      if (!isModelId(modelId)) {
        throw new OperationError('ModelNotFound', `No model ${modelId} is stored`);
      }
      const model = modelIri(options.baseIri, modelId);
      const { operation } = request;
      const at = now().toISOString();
      const first = await build(model, modelId, operation, at, caller);
      assertInverse(first);
      if (request.dryRun === true) {
        const check =
          first.change === undefined
            ? { valid: true, violations: [] }
            : await store.check(first.change).catch((error: unknown) => {
                throw storeFailure(error);
              });
        return {
          dryRun: true,
          changed: first.change !== undefined,
          valid: check.valid,
          violations: [...check.violations],
          versions: first.versions,
          inverse: first.inverse,
          ...(first.impact === undefined ? {} : { impact: first.impact }),
          ...(first.affectedViews === undefined ? {} : { affectedViews: [...first.affectedViews] }),
          ...(first.pasted === undefined ? {} : { pasted: [...first.pasted] }),
          ...(first.image === undefined ? {} : { image: first.image }),
          ...(first.importLog === undefined ? {} : { importLog: [...first.importLog] }),
        };
      }
      if (first.change === undefined) {
        return {
          dryRun: false,
          changed: false,
          valid: true,
          violations: [],
          versions: first.versions,
          inverse: first.inverse,
          ...(first.image === undefined ? {} : { image: first.image }),
          ...(first.importLog === undefined ? {} : { importLog: [...first.importLog] }),
        };
      }
      let latest = first;
      try {
        await store.change(async (attempt) => {
          if (attempt > 1) {
            latest = await build(model, modelId, operation, at, caller);
            assertInverse(latest);
          }
          return latest.change;
        });
      } catch (error: unknown) {
        throw storeFailure(error);
      }
      const lastChange =
        latest.change === undefined ? undefined : { by: actorNow(), at, operation: operation.type };
      if (lastChange !== undefined) {
        options.changes?.publish({
          kind: 'change',
          model,
          lastChange,
          operations: operationTypes(operation),
          origin: changeOrigin(),
        });
      }
      return {
        dryRun: false,
        changed: latest.change !== undefined,
        valid: true,
        violations: [],
        versions: latest.versions,
        inverse: latest.inverse,
        ...(latest.impact === undefined ? {} : { impact: latest.impact }),
        ...(latest.affectedViews === undefined ? {} : { affectedViews: [...latest.affectedViews] }),
        ...(latest.pasted === undefined ? {} : { pasted: [...latest.pasted] }),
        ...(latest.image === undefined ? {} : { image: latest.image }),
        ...(latest.importLog === undefined ? {} : { importLog: [...latest.importLog] }),
        ...(lastChange === undefined ? {} : { lastChange }),
      };
    },
  };
  return {
    deleteModel: (modelId) => editor.deleteModel(modelId),
    // The reads of an edit share one set of permits, and none starts once the edit has answered.
    async apply(modelId, request, caller) {
      assertNesting(request.operation);
      assertSize(request.operation);
      const calls: EditCalls = { permits: new Permits(), ended: false };
      try {
        return await editCalls.run(calls, () => editor.apply(modelId, request, caller));
      } finally {
        calls.ended = true;
      }
    },
  };
}
