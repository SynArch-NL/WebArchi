// Canonical comparison of two models: equal when they hold the same objects with the same values,
// whatever the XML text they came from (attribute order, escaping, defaults written or left out).
// The differences come with a path, such as `folders[business].elements[a1].name`.
//
// By default every list counts in order, because the file and the storage keep it. Archi does not
// show the order of some lists, so a comparison can leave it out: its model tree sorts the
// subfolders and elements of a folder by name (TreeModelViewer, archi-master/
// com.archimatetool.editor/src/com/archimatetool/editor/views/tree/TreeModelViewer.java), target
// connections follow from source connections, features are found by name, and a concept refers
// to its profile by ID.

import type { ArchimateModel, ModelObject } from './generated/model-types.ts';
import { allFeatures, isDelegatedFeature, type ModelFeature } from './model.ts';

export interface ModelDifference {
  /** The path of features and IDs (or positions) to the difference. */
  readonly path: string;
  /** The value on the left; an object as `{ eClass, id }`; `undefined` when it is missing. */
  readonly left: unknown;
  readonly right: unknown;
}

export interface CompareOptions {
  /** Leave out the order of the lists in {@link UNSHOWN_ORDER_FEATURES}. */
  readonly ignoreUnshownOrder?: boolean;
}

/** The lists, as `Class.feature`, whose order Archi does not show. */
export const UNSHOWN_ORDER_FEATURES: ReadonlySet<string> = new Set([
  'Folder.folders',
  'Folder.elements',
  'Connectable.targetConnections',
  'Features.features',
  'Profiles.profiles',
  'ArchimateModel.profiles',
]);

type Values = Readonly<Record<string, unknown>>;

function idOf(object: ModelObject): string | undefined {
  const { id } = object as { readonly id?: unknown };
  return typeof id === 'string' ? id : undefined;
}

/** A short form of a value for a difference. */
function summary(value: unknown): unknown {
  if (typeof value === 'object' && value !== null && 'eClass' in value) {
    const object = value as ModelObject;
    const id = idOf(object);
    return id === undefined ? { eClass: object.eClass } : { eClass: object.eClass, id };
  }
  return value;
}

/** A canonical text of an object without an ID, to compare lists without order. */
function canonicalText(value: unknown): string {
  return JSON.stringify(value, (_, item: unknown) =>
    typeof item === 'object' && item !== null && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  );
}

class Comparison {
  readonly differences: ModelDifference[] = [];
  readonly #options: CompareOptions;

  constructor(options: CompareOptions) {
    this.#options = options;
  }

  #add(path: string, left: unknown, right: unknown) {
    this.differences.push({ path, left: summary(left), right: summary(right) });
  }

  #ordered(feature: ModelFeature, className: string): boolean {
    return (
      this.#options.ignoreUnshownOrder !== true ||
      (!UNSHOWN_ORDER_FEATURES.has(`${feature.owner}.${feature.name}`) &&
        !UNSHOWN_ORDER_FEATURES.has(`${className}.${feature.name}`))
    );
  }

  objects(left: ModelObject, right: ModelObject, path: string) {
    if (left.eClass !== right.eClass) {
      this.#add(path, left, right);
      return;
    }
    const leftValues = left as unknown as Values;
    const rightValues = right as unknown as Values;
    for (const feature of allFeatures(left.eClass)) {
      // Delegated features hold no data of their own.
      if (feature.transient === true || isDelegatedFeature(left.eClass, feature.name)) {
        continue;
      }
      const featurePath = path === '' ? feature.name : `${path}.${feature.name}`;
      const leftValue = leftValues[feature.name];
      const rightValue = rightValues[feature.name];
      const ordered = this.#ordered(feature, left.eClass);
      if (feature.kind === 'reference' && feature.containment === true) {
        if (feature.many) {
          this.#lists(
            (leftValue ?? []) as readonly ModelObject[],
            (rightValue ?? []) as readonly ModelObject[],
            featurePath,
            ordered,
          );
        } else if (leftValue === undefined || rightValue === undefined) {
          if (leftValue !== rightValue) {
            this.#add(featurePath, leftValue, rightValue);
          }
        } else {
          this.objects(leftValue as ModelObject, rightValue as ModelObject, featurePath);
        }
      } else if (Array.isArray(leftValue) || Array.isArray(rightValue)) {
        const leftIds = [...((leftValue ?? []) as readonly string[])];
        const rightIds = [...((rightValue ?? []) as readonly string[])];
        if (!ordered) {
          leftIds.sort();
          rightIds.sort();
        }
        if (JSON.stringify(leftIds) !== JSON.stringify(rightIds)) {
          this.#add(featurePath, leftValue, rightValue);
        }
      } else if (!Object.is(leftValue, rightValue)) {
        this.#add(featurePath, leftValue, rightValue);
      }
    }
  }

  #lists(
    left: readonly ModelObject[],
    right: readonly ModelObject[],
    path: string,
    ordered: boolean,
  ) {
    const leftIds = left.map(idOf);
    const rightIds = right.map(idOf);
    const identified = (ids: (string | undefined)[]) =>
      ids.every((id) => id !== undefined) && new Set(ids).size === ids.length;
    if (identified(leftIds) && identified(rightIds)) {
      const rightById = new Map(right.map((object) => [idOf(object) ?? '', object]));
      const leftById = new Map(left.map((object) => [idOf(object) ?? '', object]));
      for (const object of left) {
        const id = idOf(object) ?? '';
        const other = rightById.get(id);
        if (other === undefined) {
          this.#add(`${path}[${id}]`, object, undefined);
        } else {
          this.objects(object, other, `${path}[${id}]`);
        }
      }
      for (const object of right) {
        const id = idOf(object) ?? '';
        if (!leftById.has(id)) {
          this.#add(`${path}[${id}]`, undefined, object);
        }
      }
      if (ordered) {
        const common = (ids: (string | undefined)[], others: Map<string, ModelObject>) =>
          ids.filter((id) => id !== undefined && others.has(id));
        const leftOrder = common(leftIds, rightById);
        const rightOrder = common(rightIds, leftById);
        if (JSON.stringify(leftOrder) !== JSON.stringify(rightOrder)) {
          this.#add(`${path} (order)`, leftOrder, rightOrder);
        }
      }
      return;
    }
    if (!ordered) {
      const leftTexts = left.map(canonicalText).sort();
      const rightTexts = right.map(canonicalText).sort();
      if (JSON.stringify(leftTexts) !== JSON.stringify(rightTexts)) {
        this.#add(path, left.map(summary), right.map(summary));
      }
      return;
    }
    const length = Math.max(left.length, right.length);
    for (let index = 0; index < length; index++) {
      const leftObject = left[index];
      const rightObject = right[index];
      if (leftObject === undefined || rightObject === undefined) {
        this.#add(`${path}[${String(index)}]`, leftObject, rightObject);
      } else {
        this.objects(leftObject, rightObject, `${path}[${String(index)}]`);
      }
    }
  }
}

/** The differences between two models; none when they are canonically equal. */
export function compareModels(
  left: ArchimateModel,
  right: ArchimateModel,
  options: CompareOptions = {},
): readonly ModelDifference[] {
  const comparison = new Comparison(options);
  comparison.objects(left, right, '');
  return comparison.differences;
}

/** Whether two models are canonically equal. */
export function modelsEqual(
  left: ArchimateModel,
  right: ArchimateModel,
  options: CompareOptions = {},
): boolean {
  return compareModels(left, right, options).length === 0;
}
