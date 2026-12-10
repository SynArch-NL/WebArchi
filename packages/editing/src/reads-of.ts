// What an edit can have changed of what a shell reads (performance plan, phase C, decision 2): a
// table from each operation type to the read models it can change, so that a shell reads again
// only those, once the edits handed over are done. An operation without a decision reads
// everything but the images, whose bytes an ordinary edit never changes; the operations that can
// put other bytes under a path (an import and its inverse, the images, the profiles) read them
// too. A compound reads the union of its operations. The table starts with the operations that
// change one view only and keeps every other at everything; a narrower decision for one of them
// comes with a test that shows what it changed on the screen. The model's last change, which every
// operation rewrites, comes with the answer: a shell takes it from there, not from a read.

import type { Operation } from '@webarchi/app-api-client';

/**
 * The read models of a model as a shell reads them (the web's `queryKeys`), the list of models,
 * the model's grants (`access`), and `other`: any read under the model's key that the kinds do not
 * name, read again whenever everything is, so that a key added beside them is never left stale.
 */
export const READ_KINDS = [
  'models',
  'model',
  'tree',
  'folder',
  'search',
  'propertyKeys',
  'propertyKeyUsage',
  'propertyValues',
  'concept',
  'relations',
  'conceptViews',
  'view',
  'images',
  'imageList',
  'profiles',
  'treePath',
  'componentLabelPreview',
  'folderLabelPreview',
  'access',
  'other',
] as const;
export type ReadKind = (typeof READ_KINDS)[number];

/** What an operation can have changed. */
export interface ReadsChanged {
  /** The kinds of reads that may answer differently after it. */
  readonly kinds: ReadonlySet<ReadKind>;
  /**
   * Whether, among the views, only the view the edit was made in can have changed: a shell then
   * reads that view alone, and every view when it does not know which one the edit was made in.
   */
  readonly ownViewOnly: boolean;
  /**
   * Whether the operation only confirms what a gesture put on the screen (a move, a resize, a
   * bendpoint drag): the read after it may wait for a quiet moment, as the screen shows the
   * result already.
   */
  readonly confirmsGesture: boolean;
}

type SingleOperation = Exclude<Operation, { type: 'compound' }>;
type SingleType = SingleOperation['type'];

/** A decision of the table: the kinds, or everything with or without the images. */
export type ReadsDecision =
  | 'everything'
  | 'everything but images'
  | {
      readonly kinds: readonly ReadKind[];
      readonly ownViewOnly?: boolean;
      readonly confirmsGesture?: boolean;
    };

/**
 * The view the edit was made in, with the label previews of its components, whose expressions can
 * name the container, the view, and its viewpoint.
 */
const OWN_VIEW: ReadsDecision = { kinds: ['view', 'componentLabelPreview'], ownViewOnly: true };
const GESTURE: ReadsDecision = { ...OWN_VIEW, confirmsGesture: true };
const MODEL: ReadsDecision = { kinds: ['model'] };

/**
 * The decision per operation type; one that depends on the operation's target is a function of
 * the operation. A type that the table does not know fails the typecheck here and the test over
 * the OpenAPI document in the app-api.
 */
export const READS_OF: {
  readonly [T in SingleType]:
    ReadsDecision | ((operation: Extract<SingleOperation, { type: T }>) => ReadsDecision);
} = {
  rename: 'everything but images',
  setDocumentation: 'everything but images',
  setContent: (operation) =>
    operation.target.kind === 'component' ? OWN_VIEW : 'everything but images',
  // A label expression can show the model's purpose ($model{documentation}): the labels too.
  setPurpose: 'everything but images',
  addProperty: 'everything but images',
  setProperty: 'everything but images',
  removeProperty: 'everything but images',
  moveProperty: 'everything but images',
  sortProperties: 'everything but images',
  setProperties: 'everything but images',
  move: 'everything but images',
  delete: 'everything but images',
  restore: 'everything but images',
  createElement: 'everything but images',
  createFolder: 'everything but images',
  createView: 'everything but images',
  duplicate: 'everything but images',
  createRelationship: 'everything but images',
  setAccessType: 'everything but images',
  setDirected: 'everything but images',
  setStrength: 'everything but images',
  setSpecialization: 'everything but images',
  setJunctionType: 'everything but images',
  // A folder's label expression can show the viewpoint of its views (${viewpoint}): the tree too.
  setViewpoint: 'everything but images',
  // An added component makes its concept used in views, which the tree and the relations show.
  addComponents: 'everything but images',
  setBounds: GESTURE,
  reparentComponents: GESTURE,
  reorderComponents: OWN_VIEW,
  setBendpoints: GESTURE,
  setConnectionRouter: OWN_VIEW,
  reconnect: 'everything but images',
  invertRelationships: 'everything but images',
  setConnectionEnds: 'everything but images',
  setArmSettings: MODEL,
  // An image set or taken away changes whether the image is used, which the gallery shows.
  setFormat: (operation) =>
    'imagePath' in operation.formats
      ? { kinds: [...OWN_VIEW.kinds, 'imageList'], ownViewOnly: true }
      : OWN_VIEW,
  setLabelExpression: (operation) =>
    operation.target.kind === 'component' ? OWN_VIEW : 'everything but images',
  setAppearanceDefaults: MODEL,
  paste: 'everything but images',
  generateView: 'everything but images',
  addImage: 'everything',
  deleteImage: 'everything',
  createProfile: 'everything',
  setProfile: 'everything',
  deleteProfile: 'everything',
  changePropertyKeys: 'everything but images',
  setPropertyLists: 'everything but images',
  importModel: 'everything',
  importCsv: 'everything',
  replaceModel: 'everything',
  // A new ID changes the object and what refers to it, wherever that is; no image.
  changeId: 'everything but images',
};

const EVERYTHING: ReadonlySet<ReadKind> = new Set(READ_KINDS);
const EVERYTHING_BUT_IMAGES: ReadonlySet<ReadKind> = new Set(
  READ_KINDS.filter((kind) => kind !== 'images'),
);

/** Everything a shell reads of a model, as a refusal that asks for a re-read takes it. */
export const EVERYTHING_READ: ReadsChanged = {
  kinds: EVERYTHING,
  ownViewOnly: false,
  confirmsGesture: false,
};

function decided(decision: ReadsDecision): ReadsChanged {
  if (decision === 'everything') {
    return EVERYTHING_READ;
  }
  if (decision === 'everything but images') {
    return { kinds: EVERYTHING_BUT_IMAGES, ownViewOnly: false, confirmsGesture: false };
  }
  return {
    kinds: new Set(decision.kinds),
    ownViewOnly: decision.ownViewOnly === true,
    confirmsGesture: decision.confirmsGesture === true,
  };
}

function ofSingle(operation: SingleOperation): ReadsChanged {
  // A type that this table does not know yet, as from a newer app-api, reads everything.
  const entry = (READS_OF as Record<string, (typeof READS_OF)[SingleType] | undefined>)[
    operation.type
  ];
  if (entry === undefined) {
    return EVERYTHING_READ;
  }
  const decision =
    typeof entry === 'function'
      ? (entry as (operation: SingleOperation) => ReadsDecision)(operation)
      : entry;
  return decided(decision);
}

/** The union of what several operations can have changed. */
export function readsChangedByAll(parts: readonly ReadsChanged[]): ReadsChanged {
  const kinds = new Set<ReadKind>();
  let ownViewOnly = true;
  let confirmsGesture = parts.length > 0;
  for (const part of parts) {
    for (const kind of part.kinds) {
      kinds.add(kind);
    }
    if (part.kinds.has('view') && !part.ownViewOnly) {
      ownViewOnly = false;
    }
    if (!part.confirmsGesture) {
      confirmsGesture = false;
    }
  }
  return { kinds, ownViewOnly, confirmsGesture };
}

/**
 * What another tab's operation can have changed, from the types of its parts alone, as a model's
 * event stream names them (ADR-0019): a decision that depends on the operation's target takes
 * everything but the images, which covers each of its outcomes, and an unknown type everything.
 * The view the edit was made in is not known, so a view's read is every view's; and the user's own
 * gesture is not what it confirms.
 */
export function readsChangedByTypes(types: readonly string[]): ReadsChanged {
  if (types.length === 0) {
    return EVERYTHING_READ;
  }
  const parts = types.map((type) => {
    const entry = (READS_OF as Record<string, (typeof READS_OF)[SingleType] | undefined>)[type];
    if (entry === undefined) {
      return EVERYTHING_READ;
    }
    return decided(typeof entry === 'function' ? 'everything but images' : entry);
  });
  const union = readsChangedByAll(parts);
  return { kinds: union.kinds, ownViewOnly: false, confirmsGesture: false };
}

/** What an operation can have changed, by the table; a compound takes the union of its parts. */
export function readsChangedBy(operation: Operation): ReadsChanged {
  if (operation.type === 'compound') {
    return readsChangedByAll(operation.operations.map(ofSingle));
  }
  return ofSingle(operation);
}
