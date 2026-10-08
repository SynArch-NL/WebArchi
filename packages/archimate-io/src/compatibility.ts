// The compatibility handlers that Archi runs on every model it opens, in the order of its
// plugin.xml, to bring models of older versions up to date. Each applies to a range of model
// versions and changes the model as Archi's handler does.
//
// Ported from Archi (MIT, see THIRD_PARTY_NOTICES.md): FixDefaultSizesHandler,
// Archimate2To3Handler, DefaultTextAlignmentHandler, OutlineOpacityHandler, and Archimate32Handler
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/model/compatibility/
// handlers/), in the order of archi-master/com.archimatetool.editor/plugin.xml. The default sizes
// come from the UI providers in archi-master/com.archimatetool.editor/src/com/archimatetool/
// editor/ui/factory/: IGraphicalObjectUIProvider, diagram/GroupUIProvider, NoteUIProvider,
// DiagramImageUIProvider, DiagramModelReferenceUIProvider, elements/JunctionUIProvider,
// sketch/SketchStickyUIProvider, and SketchActorUIProvider.

import {
  addDefaultFolders,
  createObject,
  getFeature,
  indexModel,
  isSubtypeOf,
  mapModel,
  putFeature,
  type AnyDiagramModelObject,
  type ArchimateModel,
  type Bounds,
  type CreateOptions,
  type Folder,
  type FolderTypeName,
  type ModelObject,
} from '@webarchi/core';

import { compareVersionNumbers } from './version.ts';

interface Size {
  readonly width: number;
  readonly height: number;
}

interface HandlerContext {
  /** The class of every identifiable object of the model by ID, as it was read. */
  readonly classById: ReadonlyMap<string, string>;
  readonly createOptions: CreateOptions;
}

export interface CompatibilityHandler {
  /** The name of Archi's handler class. */
  readonly name: string;
  /** Whether the handler changes a model of this version. */
  readonly appliesTo: (version: string) => boolean;
  readonly fix: (model: ArchimateModel, context: HandlerContext) => ArchimateModel;
}

const isBefore = (version: string, limit: string) => compareVersionNumbers(version, limit) < 0;

function isDiagramObject(object: ModelObject): object is AnyDiagramModelObject {
  return isSubtypeOf(object.eClass, 'DiagramModelObject');
}

/** The class of the element that a diagram object shows, if it is an ArchiMate object. */
function elementClass(object: ModelObject, context: HandlerContext): string | undefined {
  return object.eClass === 'DiagramModelArchimateObject' && object.archimateElement !== undefined
    ? context.classById.get(object.archimateElement)
    : undefined;
}

// ---------------------------------------------------------------------------------------------
// FixDefaultSizesHandler: models before 3.0.0 could leave the width and height of a diagram
// object at -1 for "default"; they get the size that the object then had.

/** The size of a new ArchiMate figure before Archi 3 (`IGraphicalObjectUIProvider.defaultSize`). */
const LEGACY_SIZE: Size = { width: 120, height: 55 };
const JUNCTION_SIZE: Size = { width: 15, height: 15 };
const LEGEND_SIZE: Size = { width: 210, height: 320 };
/** The default size of the other diagram objects (`getDefaultSize` of their UI provider). */
const DEFAULT_SIZES: ReadonlyMap<string, Size> = new Map([
  ['DiagramModelGroup', { width: 400, height: 140 }],
  ['DiagramModelNote', { width: 185, height: 80 }],
  ['DiagramModelImage', { width: 200, height: 150 }],
  ['DiagramModelReference', LEGACY_SIZE],
  ['SketchModelSticky', { width: 135, height: 70 }],
  ['SketchModelActor', { width: 75, height: 100 }],
]);
const NO_SIZE: Size = { width: -1, height: -1 };

function boundsOf(object: AnyDiagramModelObject): Bounds {
  return object.bounds ?? createObject('Bounds');
}

function hasSize(bounds: Bounds): boolean {
  return bounds.width !== -1 && bounds.height !== -1;
}

function defaultSize(object: AnyDiagramModelObject, context: HandlerContext): Size {
  const bounds = boundsOf(object);
  if (hasSize(bounds)) {
    return bounds;
  }
  if (object.eClass === 'DiagramModelArchimateObject') {
    return elementClass(object, context) === 'Junction' ? JUNCTION_SIZE : LEGACY_SIZE;
  }
  if (object.eClass === 'DiagramModelNote' && getFeature(object.features, 'legend') !== undefined) {
    return LEGEND_SIZE;
  }
  return DEFAULT_SIZES.get(object.eClass) ?? NO_SIZE;
}

/** The size of a diagram object: its own, or one that holds its children and its default size. */
function legacyObjectSize(object: AnyDiagramModelObject, context: HandlerContext): Size {
  const bounds = boundsOf(object);
  if (hasSize(bounds)) {
    return bounds;
  }
  const children = 'children' in object ? object.children : [];
  if (children.length === 0) {
    return defaultSize(object, context);
  }
  let width = 0;
  let height = 0;
  for (const child of children) {
    const childBounds = boundsOf(child);
    const size = legacyObjectSize(child, context);
    width = Math.max(childBounds.x + size.width + 10, width);
    height = Math.max(childBounds.y + size.height + 10, height);
  }
  const fallback = defaultSize(object, context);
  return { width: Math.max(width, fallback.width), height: Math.max(height, fallback.height) };
}

const fixDefaultSizes: CompatibilityHandler = {
  name: 'FixDefaultSizesHandler',
  appliesTo: (version) => isBefore(version, '3.0.0'),
  // Children are fixed before their container; a fixed child has the size it is given here.
  fix: (model, context) =>
    mapModel(model, (object) => {
      // An image of -1 by -1 means the size of the image itself.
      if (!isDiagramObject(object) || object.eClass === 'DiagramModelImage' || !object.bounds) {
        return object;
      }
      const { width, height } = legacyObjectSize(object, context);
      return width === object.bounds.width && height === object.bounds.height
        ? object
        : { ...object, bounds: { ...object.bounds, width, height } };
    }) as ArchimateModel,
};

// ---------------------------------------------------------------------------------------------
// Archimate2To3Handler: models before 4.0.0 (ArchiMate 2) get the default folders of ArchiMate 3;
// the Connectors and Derived Relations folders are merged into Other and Relations, the
// Technology folder is renamed, and locations, meanings, and values move out of Business.

/** The folders with a top folder of the given type changed by `change`; the first one counts. */
function changeTopFolder(
  folders: readonly Folder[],
  type: FolderTypeName,
  change: (folder: Folder) => Folder,
): Folder[] {
  const index = folders.findIndex((folder) => folder.type === type);
  return folders.map((folder, position) => (position === index ? change(folder) : folder));
}

function appendContents(
  folders: readonly Folder[],
  type: FolderTypeName,
  contents: Pick<Folder, 'folders' | 'elements'>,
): Folder[] {
  return changeTopFolder(folders, type, (folder) => ({
    ...folder,
    folders: [...folder.folders, ...contents.folders],
    elements: [...folder.elements, ...contents.elements],
  }));
}

/** Takes the locations, meanings, and values out of a folder and its subfolders, in Archi's order. */
function takeMovedElements(folder: Folder): {
  readonly folder: Folder;
  readonly other: Folder['elements'];
  readonly motivation: Folder['elements'];
} {
  const other: Folder['elements'][number][] = [];
  const motivation: Folder['elements'][number][] = [];
  // EMF lists the subfolders before the elements of a folder.
  const folders = folder.folders.map((subfolder) => {
    const taken = takeMovedElements(subfolder);
    // One push per element: a folder can hold more elements than a spread allows.
    for (const element of taken.other) {
      other.push(element);
    }
    for (const element of taken.motivation) {
      motivation.push(element);
    }
    return taken.folder;
  });
  const elements = folder.elements.filter((element) => {
    if (element.eClass === 'Location') {
      other.push(element);
      return false;
    }
    if (element.eClass === 'Meaning' || element.eClass === 'Value') {
      motivation.push(element);
      return false;
    }
    return true;
  });
  return { folder: { ...folder, folders, elements }, other, motivation };
}

const archimate2To3: CompatibilityHandler = {
  name: 'Archimate2To3Handler',
  appliesTo: (version) => isBefore(version, '4.0.0'),
  fix: (model, context) => {
    let folders: Folder[] = [...addDefaultFolders(model, context.createOptions).folders];
    for (const folder of [...folders]) {
      const target =
        folder.name === 'Connectors'
          ? 'other'
          : folder.name === 'Derived Relations'
            ? 'relations'
            : undefined;
      if (target !== undefined && folders.find((item) => item.type === target) !== folder) {
        folders = appendContents(
          folders.filter((item) => item !== folder),
          target,
          folder,
        );
      } else if (folder.name === 'Technology') {
        folders = folders.map((item) =>
          item === folder ? { ...item, name: 'Technology & Physical' } : item,
        );
      }
    }
    const business = folders.find((folder) => folder.type === 'business');
    if (business !== undefined) {
      const taken = takeMovedElements(business);
      folders = folders.map((folder) => (folder === business ? taken.folder : folder));
      folders = appendContents(folders, 'other', { folders: [], elements: taken.other });
      folders = appendContents(folders, 'motivation', { folders: [], elements: taken.motivation });
    }
    return { ...model, folders };
  },
};

// ---------------------------------------------------------------------------------------------
// DefaultTextAlignmentHandler: before 4.4.0 groups and groupings centred their label by default;
// a centred one becomes left aligned.

const TEXT_ALIGNMENT_LEFT = 1;
const TEXT_ALIGNMENT_CENTER = 2;

const defaultTextAlignment: CompatibilityHandler = {
  name: 'DefaultTextAlignmentHandler',
  appliesTo: (version) => isBefore(version, '4.4.0'),
  fix: (model, context) =>
    mapModel(model, (object) =>
      (object.eClass === 'DiagramModelGroup' || elementClass(object, context) === 'Grouping') &&
      'textAlignment' in object &&
      object.textAlignment === TEXT_ALIGNMENT_CENTER
        ? { ...object, textAlignment: TEXT_ALIGNMENT_LEFT }
        : object,
    ) as ArchimateModel,
};

// ---------------------------------------------------------------------------------------------
// OutlineOpacityHandler: models of 4.0.1 and 4.4.0 used the fill opacity for the outline too; the
// outline gets that opacity as its own (the feature `lineAlpha`).

const outlineOpacity: CompatibilityHandler = {
  name: 'OutlineOpacityHandler',
  appliesTo: (version) =>
    compareVersionNumbers(version, '4.0.1') === 0 || compareVersionNumbers(version, '4.4.0') === 0,
  fix: (model) =>
    mapModel(model, (object) => {
      if (!isDiagramObject(object)) {
        return object;
      }
      const features = putFeature(object.features, 'lineAlpha', String(object.alpha), '255');
      return features === object.features ? object : { ...object, features };
    }) as ArchimateModel,
};

// ---------------------------------------------------------------------------------------------
// Archimate32Handler: before 5.0.0 these elements had their alternative figure as figure 0; the
// figure type of their diagram objects in the views folder swaps between 0 and 1.

const SWAPPED_FIGURE_CLASSES: ReadonlySet<string> = new Set([
  'Grouping',
  'BusinessObject',
  'Contract',
  'Representation',
  'Product',
  'DataObject',
  'Meaning',
  'Value',
  'Deliverable',
  'ApplicationComponent',
  'Artifact',
  'Device',
  'Node',
]);

const archimate32: CompatibilityHandler = {
  name: 'Archimate32Handler',
  appliesTo: (version) => isBefore(version, '5.0.0'),
  fix: (model, context) => ({
    ...model,
    folders: changeTopFolder(
      model.folders,
      'diagrams',
      (views) =>
        mapModel(views, (object) => {
          const eClass = elementClass(object, context);
          return object.eClass === 'DiagramModelArchimateObject' &&
            eClass !== undefined &&
            SWAPPED_FIGURE_CLASSES.has(eClass)
            ? { ...object, type: object.type ^ 1 }
            : object;
        }) as Folder,
    ),
  }),
};

/** Archi's compatibility handlers in the order in which Archi runs them. */
export const COMPATIBILITY_HANDLERS: readonly CompatibilityHandler[] = [
  fixDefaultSizes,
  archimate2To3,
  defaultTextAlignment,
  outlineOpacity,
  archimate32,
];

export interface CompatibilityResult {
  readonly model: ArchimateModel;
  /** The names of the handlers that applied to the model's version, in the order they ran. */
  readonly applied: readonly string[];
}

/**
 * Runs Archi's compatibility handlers on a model that was just read. Each handler decides on the
 * model version as it was read; the version itself is not changed.
 */
export function fixCompatibility(
  model: ArchimateModel,
  createOptions: CreateOptions = {},
): CompatibilityResult {
  const handlers = COMPATIBILITY_HANDLERS.filter((handler) => handler.appliesTo(model.version));
  if (handlers.length === 0) {
    // Every current model: nothing to do, so no index either.
    return { model, applied: [] };
  }
  const context: HandlerContext = {
    classById: new Map([...indexModel(model).byId].map(([id, object]) => [id, object.eClass])),
    createOptions,
  };
  return {
    model: handlers.reduce((current, handler) => handler.fix(current, context), model),
    applied: handlers.map((handler) => handler.name),
  };
}
