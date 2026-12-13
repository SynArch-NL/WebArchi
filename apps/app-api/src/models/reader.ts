/**
 * The read models of a stored model (ADR-0011). Each reads what it shows from HealthyData with a
 * bounded number of targeted subject searches, decodes it with `triplesToObjects` of model-rdf, and
 * labels and orders it as Archi's model tree does (`tree.ts` of core). Nothing here writes.
 *
 * Archi behaviour rebuilt here (archi-analysis.md §10, strategy rebuild):
 *   com.archimatetool.editor/…/views/tree/TreeModelViewer.java     the nodes of the model tree
 *   com.archimatetool.editor/…/views/tree/search/SearchFilter.java the search criteria
 *   com.archimatetool.editor/…/views/tree/search/SearchWidget.java the property keys to filter on
 *   ArchimateModelUtils.getAllRelationshipsForConcept               "Model Relations"
 *   DiagramModelUtils.findReferencedDiagramsForArchimateConcept     "Used in Views"
 * The labels of a view's components with a label expression are rendered with the port of Archi's
 * text renderers in core (`label-expressions.ts`), on what their expressions reach.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

import {
  ACCESS_TYPES,
  ELEMENT_CATEGORIES,
  ELEMENT_TYPES,
  RDF_CLASSES,
  RDF_FEATURES,
  RDF_TERMS,
  RELATIONSHIP_TYPES,
  appearanceDefaultsOf,
  armSettingsOf,
  compareLabels,
  comparePropertyKeys,
  compareToIgnoreCase,
  compareTreeNodes,
  copySnapshot,
  findNext,
  matchesInTree,
  isSubtypeOf,
  javaTrim,
  LABEL_EXPRESSION,
  labelExpressionOf,
  normaliseLineBreaks,
  relationshipEnds,
  relationshipTreeText,
  labelBudget,
  renderLabel,
  renderLabelExpression,
  supportsLabelExpression,
  sortTreeNodes,
  treeLabel,
  type AppearanceDefaults,
  type AnyArchimateConcept,
  type AnyDiagramModel,
  type ArmSettings,
  type LabelContext,
  type ModelObject,
  type Profile as ModelProfile,
} from '@webarchi/core';
import {
  ModelRdfError,
  archiIdOf,
  archiIdOwnerOf,
  fromHex,
  imageIri,
  isIriOfKind,
  isModelId,
  metadataIri,
  modelIri,
  resourceIri,
  storedObject,
  svgBytes,
  triplesToObjects,
  type RdfTriple,
} from '@webarchi/model-rdf';
import { RE2JS } from 're2js';

import {
  HealthyDataError,
  type HealthyDataClient,
  type SearchObject,
  type StoredTriple,
  type SubjectGraph,
  type SubjectPattern,
} from '../healthydata/client.ts';
import { Permits } from '../healthydata/permits.ts';
import { summaryOf } from './catalog.ts';
import { CLASS_BY_IRI, IMAGE_USER_CLASSES, OWNED_CLASSES } from './mapping.ts';
import { markdownText } from './markdown-text.ts';
import { lastChangeFrom } from './last-change.ts';
import type { CopySnapshot } from './operations-contract.ts';
import { storedVersion } from './versions.ts';
import type {
  ArmSettings as ArmSettingsResponse,
  ConceptDetails,
  ConceptRef,
  ConceptViewsResponse,
  FindMatch,
  FindResponse,
  FolderResponse,
  ImagesResponse,
  ProfilesResponse,
  LabelPreviewResponse,
  KeyValue,
  LastChange,
  ModelDetails,
  NodeKind,
  Profile,
  Relation,
  PropertyKeysResponse,
  PropertyKeyUsageResponse,
  PropertyValuesResponse,
  RelationsResponse,
  TreePathResponse,
  SearchResponse,
  Specialization,
  TreeNode,
  TreeResponse,
  ViewConcept,
  ViewContent,
  ViewRef,
  VersionsResponse,
} from './read-contract.ts';
import { DEFAULT_SEARCH_LIMIT } from './read-contract.ts';

export type ModelReadErrorCode =
  | 'ModelNotFound'
  | 'FolderNotFound'
  | 'ConceptNotFound'
  | 'ViewNotFound'
  /** No image with the path in the model. */
  | 'ImageNotFound'
  /** No folder, concept, or view with the ID. */
  | 'ObjectNotFound'
  /** A search without any criterion, or with an unknown concept type. */
  | 'InvalidSearch'
  /** The image of a view: the view is beyond the bound of what is drawn (ADR-0011, #294). */
  | 'ViewTooLarge'
  /** Stored triples that the mapping cannot read. */
  | 'StoredModelInvalid'
  /** HealthyData could not be read. */
  | 'StorageUnavailable';

export class ModelReadError extends Error {
  override readonly name = 'ModelReadError';
  readonly code: ModelReadErrorCode;

  constructor(code: ModelReadErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

/** An image of a model: its path in the archive and its bytes, as the import stored them. */
export interface StoredImage {
  readonly path: string;
  readonly bytes: Uint8Array;
}

/** The criteria of a find: those of the dialog, and where Find Next starts. */
export interface FindCriteria {
  readonly text: string;
  readonly matchCase: boolean;
  readonly wholeWord: boolean;
  readonly folders: boolean;
  readonly relations: boolean;
  /**
   * The object to search on from, the selection's first: the next match after it in the order
   * of the tree, or before it backward; undefined starts at the first or last; null asks for no
   * next match.
   */
  readonly from: string | undefined | null;
  readonly backward: boolean;
  readonly limit?: number;
}

/** The criteria of the search, as Archi's `SearchFilter` has them. */
export interface SearchCriteria {
  readonly text?: string;
  /** Where to find the text; without it, the name. */
  readonly in?: readonly ('name' | 'documentation' | 'properties')[];
  readonly propertyKeys?: readonly string[];
  readonly types?: readonly string[];
  readonly specializations?: readonly string[];
  readonly views?: boolean;
  readonly matchCase?: boolean;
  /** The text is a regular expression, in RE2 syntax. */
  readonly regex?: boolean;
  /** Every folder, also those without matches ("Show All Folders"). */
  readonly allFolders?: boolean;
  /** At most this many matches (default `DEFAULT_SEARCH_LIMIT`). */
  readonly limit?: number;
  /** The matches skipped before those answered, in the order of the answer (default 0). */
  readonly offset?: number;
}

/** What a conditional read asks of its route (performance plan F9, #77). */
export interface ConditionalQuestion {
  /** Whether the caller holds the answer of the state with this fingerprint already. */
  unchanged(fingerprint: string): boolean;
  /** The state the answer is of, or `undefined` when the read settled on none. */
  settled(fingerprint: string | undefined): void;
}

export interface ModelReader {
  /** The model with its purpose, properties, metadata, and specializations. */
  /** The model's details; the route adds the caller's `access` (ADR-0016). */
  model(modelId: string): Promise<Omit<ModelDetails, 'access'>>;
  /**
   * Runs `read` as a conditional read (performance plan F9, #77). Its first read of the model
   * gives `question.unchanged` the fingerprint of the model's own triples that it begins from;
   * when the caller holds the answer of that state already, the read ends with `ReadUnchanged`
   * before any other call. Otherwise `question.settled` is told the state the answer is of, once
   * the read has settled on one, or `undefined` when it did not. A read that is refused before it
   * reads the model, such as a search without criteria, asks nothing.
   */
  conditional<T>(
    modelId: string,
    question: ConditionalQuestion,
    read: () => Promise<T>,
  ): Promise<T>;
  /**
   * The model's last change alone, from the model's own triples in one call: what a client
   * compares with the details it read, to know whether it missed a change (ADR-0019).
   */
  lastChange(modelId: string): Promise<LastChange | undefined>;
  /** The top-level folders. */
  tree(modelId: string): Promise<TreeResponse>;
  /** One folder and its contents, in the order of Archi's model tree. */
  folder(modelId: string, folderId: string): Promise<FolderResponse>;
  concept(modelId: string, conceptId: string): Promise<ConceptDetails>;
  relations(modelId: string, conceptId: string): Promise<RelationsResponse>;
  conceptViews(modelId: string, conceptId: string): Promise<ConceptViewsResponse>;
  view(modelId: string, viewId: string): Promise<ViewContent>;
  /**
   * The label that a component of a view would show with a label expression, rendered as the
   * view renders it; `null` without one, when the figure shows its own text.
   */
  labelPreview(
    modelId: string,
    viewId: string,
    componentId: string,
    expression: string,
  ): Promise<LabelPreviewResponse>;
  /**
   * The label that the first concept or view of a folder, by name, would show in the model tree
   * with a label expression of the folder; `null` without one, or without such an item.
   */
  folderLabelPreview(
    modelId: string,
    folderId: string,
    expression: string,
  ): Promise<LabelPreviewResponse>;
  /** An image of the model, by its path in the archive (ADR-0007). */
  image(modelId: string, path: string): Promise<StoredImage>;
  /** The images of the model with their sizes, the smallest first. */
  images(modelId: string): Promise<ImagesResponse>;
  /** The specializations of the model in its order, with their usage and versions. */
  profiles(modelId: string): Promise<ProfilesResponse>;
  search(modelId: string, criteria: SearchCriteria): Promise<SearchResponse>;
  /**
   * Archi's find in the model tree (TreeModelViewerFindReplaceProvider): the names that hold a
   * text, in the order of the tree from the model down, and the next one after an object.
   */
  find(modelId: string, criteria: FindCriteria): Promise<FindResponse>;
  /** The keys of the user properties in the model, to filter the search on. */
  propertyKeys(modelId: string): Promise<PropertyKeysResponse>;
  /** The keys of the model's user properties with their usage, for the Properties Manager. */
  propertyKeyUsage(modelId: string): Promise<PropertyKeyUsageResponse>;
  /** The values used with a property key in the model, to suggest when a value is edited. */
  propertyValues(modelId: string, key: string): Promise<PropertyValuesResponse>;
  /** The versions of folders, concepts, and views, for an edit of a selection (ADR-0014). */
  versions(modelId: string, ids: readonly string[]): Promise<VersionsResponse>;
  /** Where a folder, concept, or view is in the model tree. */
  treePath(modelId: string, objectId: string): Promise<TreePathResponse>;
  /**
   * The snapshot of a selection in a view, which a copy keeps (Archi: CopySnapshot): the
   * top-level selected objects with everything nested in them, the connections between them, and
   * the concepts and specializations they show, in full.
   */
  snapshot(modelId: string, viewId: string, components: readonly string[]): Promise<CopySnapshot>;
}

export interface ModelReaderOptions {
  readonly client: HealthyDataClient;
  /** The base of instance IRIs (`SEMANTIC_BASE_IRI`). */
  readonly baseIri: string;
}

/** The longest text that the model tree shows from a label expression. */
const MAX_RENDERED_TEXT = 256;
/**
 * How long a label of the model tree may grow while it renders (issue #484's third review): sixteen
 * times what the tree shows, so that a value inside `${if:…}` or `${wordwrap:…}` still renders whole
 * up to this length, while each label takes the work of a few thousand characters, not of the
 * 100,000 that a view's label may hold.
 */
const TREE_RENDER_LENGTH = 4_096;

/** Above this many subfolders, a folder's contents do not say whether each subfolder has any. */
const MAX_CONTENT_PROBES = 100;
/**
 * A large set of objects is searched in chunks of this many, in parallel: HealthyData pages each
 * search one page at a time, so one search over thousands of objects is a long chain of calls.
 */
const CHUNK = 200;
/** The permits of the read that is running; every read gets its own (`guarded`). */
const readPermits = new AsyncLocalStorage<Permits>();

/** The question of a conditional read that runs (performance plan F9): asked once, of its model. */
const conditionalRead = new AsyncLocalStorage<{
  readonly model: string;
  readonly question: ConditionalQuestion;
  asked: boolean;
}>();

/** A conditional read whose caller holds its answer already: it ended before its other calls. */
export class ReadUnchanged extends Error {
  constructor() {
    super('The caller holds the answer of the read already');
    this.name = 'ReadUnchanged';
  }
}

/** Runs one HealthyData call within the permits of the running read. */
function limited<T>(task: () => Promise<T>): Promise<T> {
  const permits = readPermits.getStore();
  return permits === undefined ? task() : permits.run(task);
}

function chunks<T>(items: readonly T[]): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < items.length; start += CHUNK) {
    result.push(items.slice(start, start + CHUNK));
  }
  return result;
}

/**
 * The text of documentation for the labels of one read: each documentation is converted once,
 * however many labels show it (issue #484).
 */
function documentationTexts(): (source: string) => string {
  const texts = new Map<string, string>();
  return (source) => {
    let converted = texts.get(source);
    if (converted === undefined) {
      converted = markdownText(source);
      texts.set(source, converted);
    }
    return converted;
  };
}

// Canvas views belong to a plug-in of Archi outside archimate.ecore, which WebArchi does not store.
const VIEW_CLASSES = ['ArchimateDiagramModel', 'SketchModel'];
/**
 * The classes of the nodes of the model tree. A folder also contains its own properties and
 * features, which are no nodes, so the contents of a folder are read by these classes.
 */
const TREE_CLASSES = ['Folder', ...ELEMENT_TYPES, ...RELATIONSHIP_TYPES, ...VIEW_CLASSES];

/** What label expressions, and the values that they show, reach beyond the object they render. */
function reachesOf(texts: readonly string[]) {
  const all = texts.join('\n');
  return {
    properties: /\{(?:property:|properties)/.test(all),
    model: all.includes('$model{'),
    folders: all.includes('$mfolder{') || all.includes('$vfolder{'),
    relations: /:(?:source|target)\{/.test(all),
  };
}

function predicateOf(feature: string): string {
  const mapping = RDF_FEATURES[feature];
  if (mapping?.kind === 'literal' || mapping?.kind === 'reference' || mapping?.kind === 'value') {
    return mapping.predicate;
  }
  throw new Error(`The RDF mapping stores no predicate for ${feature}`);
}

const PREDICATES = {
  archiId: predicateOf('Identifier.id'),
  source: predicateOf('ArchimateRelationship.source'),
  target: predicateOf('ArchimateRelationship.target'),
  element: predicateOf('DiagramModelArchimateObject.archimateElement'),
  relationship: predicateOf('DiagramModelArchimateConnection.archimateRelationship'),
  key: predicateOf('Property.key'),
  value: predicateOf('Property.value'),
  featureName: predicateOf('Feature.name'),
  featureValue: predicateOf('Feature.value'),
  profile: predicateOf('Profiles.profiles'),
};

function classIri(className: string): string {
  const mapping = (RDF_CLASSES as Readonly<Record<string, { readonly iri: string } | undefined>>)[
    className
  ];
  if (mapping === undefined) {
    throw new Error(`The RDF mapping has no class ${className}`);
  }
  return mapping.iri;
}

const iriObject = (value: string): SearchObject => ({ termType: 'iri', value });
const idObject = (value: string): SearchObject => ({
  termType: 'literal',
  value,
  datatype: 'xsd:string',
});

/** The fields of a decoded object, without its class-specific type. */
function fields(object: ModelObject): Readonly<Record<string, unknown>> {
  return object as unknown as Readonly<Record<string, unknown>>;
}

function text(object: ModelObject, name: string): string {
  const value = fields(object)[name];
  return typeof value === 'string' ? value : '';
}

function ids(object: ModelObject, name: string): string[] {
  const value = fields(object)[name];
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function keyValues(list: unknown): KeyValue[] {
  return Array.isArray(list)
    ? list.map((item) => {
        const property = item as Readonly<Record<string, unknown>>;
        return {
          key: typeof property.key === 'string' ? property.key : '',
          value: typeof property.value === 'string' ? property.value : '',
        };
      })
    : [];
}

/** The ARM settings as the read model answers them, with lists of their own. */
function armSettingsResponse(settings: ArmSettings): ArmSettingsResponse {
  return {
    ...settings,
    newRelationsTypes: [...settings.newRelationsTypes],
    newReverseRelationsTypes: [...settings.newReverseRelationsTypes],
    hiddenRelationsTypes: [...settings.hiddenRelationsTypes],
  };
}

/** The appearance defaults as the read model answers them, with records of their own. */
function appearanceDefaultsResponse(defaults: AppearanceDefaults): AppearanceDefaults {
  return {
    ...defaults,
    fillColours: { ...defaults.fillColours },
    figures: { ...defaults.figures },
  };
}

/** The features (name and value) of an object as read. */
function featureValues(list: unknown): { name: string; value: string }[] {
  return Array.isArray(list)
    ? list.map((item) => {
        const feature = item as Readonly<Record<string, unknown>>;
        return {
          name: typeof feature.name === 'string' ? feature.name : '',
          value: typeof feature.value === 'string' ? feature.value : '',
        };
      })
    : [];
}

function kindOf(className: string): NodeKind {
  if (className === 'Folder') {
    return 'folder';
  }
  if (isSubtypeOf(className, 'DiagramModel')) {
    return 'view';
  }
  if (isSubtypeOf(className, 'ArchimateRelationship')) {
    return 'relationship';
  }
  return 'element';
}

/** The last change of a model from the triples of the model resource, when it has one. */
function lastChangeOf(own: readonly StoredTriple[]): { lastChange?: LastChange } {
  return lastChangeFrom(
    (predicate) => own.find((triple) => triple.predicate === predicate)?.object,
  );
}

function toRdf(triples: Iterable<StoredTriple>): RdfTriple[] {
  const result: RdfTriple[] = [];
  for (const { subject, predicate, object } of triples) {
    const term = storedObject(predicate, object);
    if (term !== undefined) {
      result.push({ subject, predicate, object: term });
    }
  }
  return result;
}

const triplesOf = (graphs: readonly SubjectGraph[]) => graphs.flatMap((graph) => graph.triples);

function valueOf(graph: SubjectGraph, predicate: string): string | undefined {
  return graph.triples.find((triple) => triple.predicate === predicate)?.object;
}

function hasType(graph: SubjectGraph, className: string): boolean {
  const iri = classIri(className);
  return graph.triples.some(
    (triple) => triple.predicate === RDF_TERMS.type && triple.object === iri,
  );
}

function positionOf(graph: SubjectGraph): number {
  const position = Number(valueOf(graph, RDF_TERMS.position));
  return Number.isInteger(position) ? position : 0;
}

/** A relationship end that the stored model does not have: the model cannot be read. */
function missingEnd(id: string): ModelReadError {
  return new ModelReadError(
    'StoredModelInvalid',
    `The stored model cannot be read: a relationship ends at ${id}, which it does not hold`,
  );
}

/**
 * Runs a read with its own permits for HealthyData calls, and turns the failures of HealthyData
 * and of the mapping into read errors.
 */
async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await readPermits.run(new Permits(), run);
  } catch (error: unknown) {
    if (error instanceof HealthyDataError) {
      throw new ModelReadError('StorageUnavailable', error.message);
    }
    if (error instanceof ModelRdfError) {
      throw new ModelReadError(
        'StoredModelInvalid',
        `The stored model cannot be read: ${error.message}`,
      );
    }
    throw error;
  }
}

/** A read of a model that a write interrupted is repeated once (ADR-0014). */
export const READ_ATTEMPTS = 2;

/** The calls of the check of a read: the model's own triples before and after it. */
export const READ_CHECK_CALLS = 2;

export function createModelReader(options: ModelReaderOptions): ModelReader {
  const { client } = options;

  function modelIriOf(modelId: string): string {
    if (!isModelId(modelId)) {
      throw new ModelReadError('ModelNotFound', `No model ${modelId} is stored`);
    }
    return modelIri(options.baseIri, modelId);
  }

  function isModel(triples: readonly StoredTriple[]): boolean {
    return triples.some(
      (triple) => triple.predicate === RDF_TERMS.type && triple.object === RDF_TERMS.modelClass,
    );
  }

  /** After a lookup that found nothing: fails with ModelNotFound when the model is missing. */
  async function assertModel(model: string, modelId: string): Promise<void> {
    if (!isModel(await subjectTriples(model))) {
      throw new ModelReadError('ModelNotFound', `No model ${modelId} is stored`);
    }
  }

  const search = (patterns: readonly SubjectPattern[]) =>
    limited(() => client.subjectGraphsMatching(patterns));
  const subjectTriples = (subject: string) => limited(() => client.triplesOfSubject(subject));

  /** The IDs of a model's own triples, which every write of the model changes (ADR-0011). */
  async function fingerprintOf(model: string): Promise<string> {
    return (await subjectTriples(model))
      .map((triple) => triple.id)
      .sort()
      .join(' ');
  }

  /**
   * Runs a read of several calls between two reads of the model's own triples, and once more when
   * they differ (ADR-0011, ADR-0014). Every edit replaces the model's last change, the semantic
   * installation replaces a demo model, and a delete removes a model: equal triples, by their
   * IDs, before and after mean that no write came in between, so the read saw one state. A
   * conditional read asks its question here, of its first read of the model (F9, #77).
   */
  async function consistent<T>(modelId: string, run: () => Promise<T>): Promise<T> {
    const model = modelIriOf(modelId);
    const fingerprint = () => fingerprintOf(model);
    let before = await fingerprint();
    const store = conditionalRead.getStore();
    const conditional = store?.model === model && !store.asked ? store : undefined;
    if (conditional !== undefined) {
      conditional.asked = true;
      if (conditional.question.unchanged(before)) {
        throw new ReadUnchanged();
      }
    }
    for (let attempt = 1; ; attempt++) {
      // A write may make an intermediate reconstruction fail (for example, it removes a
      // relationship endpoint between two calls). Check the fingerprint even on that failure.
      const result = await run().then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error }),
      );
      const after = await fingerprint();
      if (after === before || attempt === READ_ATTEMPTS) {
        if (!result.ok) {
          throw result.error;
        }
        // The state the answer is of, for its ETag: none when the reads did not settle on one.
        conditional?.question.settled(after === before ? after : undefined);
        return result.value;
      }
      before = after;
    }
  }
  const treeClassPattern: SubjectPattern = {
    predicate: RDF_TERMS.type,
    objects: TREE_CLASSES.map((name) => iriObject(classIri(name))),
  };
  /**
   * The graphs of the subjects that match `fixed` and have one of `objects` for `predicate`:
   * one search per chunk of objects, in parallel. No objects make no call.
   */
  async function searchByObjects(
    fixed: readonly SubjectPattern[],
    predicate: string,
    objects: readonly SearchObject[],
  ): Promise<SubjectGraph[]> {
    const found = await Promise.all(
      chunks(objects).map((chunk) => search([...fixed, { predicate, objects: chunk }])),
    );
    return found.flat();
  }

  const contentsOf = (containers: readonly string[]) =>
    searchByObjects([], RDF_TERMS.container, containers.map(iriObject));

  /** The graphs of the resources of a model with the given Archi IDs. */
  function resourcesById(model: string, archiIds: Iterable<string>): Promise<SubjectGraph[]> {
    return searchByObjects(
      [{ predicate: RDF_TERMS.model, objects: [iriObject(model)] }],
      PREDICATES.archiId,
      [...new Set(archiIds)].map(idObject),
    );
  }

  /** Whether each folder has contents: one search of one result per folder, in parallel. */
  async function contentFlags(folders: readonly string[]): Promise<Map<string, boolean>> {
    if (folders.length > MAX_CONTENT_PROBES) {
      return new Map();
    }
    const flags = await Promise.all(
      folders.map(async (folder) => {
        const first = await limited(() =>
          client.subjectGraphsMatching(
            [{ predicate: RDF_TERMS.container, objects: [iriObject(folder)] }, treeClassPattern],
            { firstPage: 1 },
          ),
        );
        return [folder, first.length > 0] as const;
      }),
    );
    return new Map(flags);
  }

  /** The folder that holds an object of the tree, and the folders above it from the top down. */
  function folderPaths(
    objects: ReadonlyMap<string, ModelObject>,
    graphBySubject: ReadonlyMap<string, SubjectGraph>,
  ) {
    const folderOf = (iri: string): string | undefined => {
      const graph = graphBySubject.get(iri);
      const container = graph === undefined ? undefined : valueOf(graph, RDF_TERMS.container);
      return container !== undefined && objects.get(container)?.eClass === 'Folder'
        ? container
        : undefined;
    };
    const pathOf = (iri: string): string[] => {
      const path: string[] = [];
      for (let folder = folderOf(iri); folder !== undefined; folder = folderOf(folder)) {
        if (path.includes(folder)) {
          break;
        }
        path.unshift(folder);
      }
      return path;
    };
    return { folderOf, pathOf };
  }

  /**
   * The nodes in the order of the model tree: each folder's contents in Archi's order
   * (`compareTreeNodes`, then by ID), depth first, from the top-level folders down.
   */
  function treeOrder(
    nodes: ReadonlyMap<string, ReturnType<typeof treeNode>>,
    folderOf: (iri: string) => string | undefined,
  ): string[] {
    const nodeOf = (iri: string) => {
      const node = nodes.get(iri);
      if (node === undefined) {
        throw new Error(`No tree node for ${iri}`);
      }
      return node;
    };
    const contents = new Map<string | undefined, string[]>();
    for (const iri of nodes.keys()) {
      const parent = folderOf(iri);
      const list = contents.get(parent);
      if (list === undefined) {
        contents.set(parent, [iri]);
      } else {
        list.push(iri);
      }
    }
    const order: string[] = [];
    const visited = new Set<string>();
    const visit = (parent: string | undefined) => {
      const children = (contents.get(parent) ?? [])
        .filter((iri) => !visited.has(iri))
        .sort((a, b) => {
          const [nodeA, nodeB] = [nodeOf(a), nodeOf(b)];
          return (
            compareTreeNodes(nodeA.key, nodeB.key) ||
            (nodeA.node.id < nodeB.node.id ? -1 : nodeA.node.id > nodeB.node.id ? 1 : 0)
          );
        });
      for (const iri of children) {
        visited.add(iri);
        order.push(iri);
        visit(iri);
      }
    };
    visit(undefined);
    return order;
  }

  /** Every object of the model tree but the model: its folders, concepts, and views, by class. */
  function treeGroups(types: ReadonlySet<string> = new Set(), views = true): string[][] {
    const groups: string[][] = [];
    if (types.size > 0) {
      groups.push([...types]);
    } else {
      const categorised = new Set<string>();
      for (const category of ELEMENT_CATEGORIES) {
        groups.push([...category.elementTypes]);
        category.elementTypes.forEach((type) => categorised.add(type));
      }
      const others = ELEMENT_TYPES.filter((type) => !categorised.has(type));
      if (others.length > 0) {
        groups.push([...others]);
      }
      // Most concepts of a large model are relationships: one group per type.
      groups.push(...RELATIONSHIP_TYPES.map((type) => [type]));
    }
    if (types.size === 0 || views) {
      groups.push(VIEW_CLASSES);
    }
    groups.push(['Folder']);
    return groups;
  }

  /** The objects of resources without what they contain, by IRI. */
  function shallow(model: string, graphs: readonly SubjectGraph[]): Map<string, ModelObject> {
    return triplesToObjects(
      toRdf(triplesOf(graphs)),
      model,
      graphs.map((graph) => graph.subject),
      { withContents: false },
    );
  }

  function conceptRef(object: ModelObject, profiles?: ReadonlyMap<string, string>): ConceptRef {
    const kind = kindOf(object.eClass);
    const specialization = specializationOf(object, profiles);
    return {
      id: text(object, 'id'),
      kind: kind === 'relationship' ? 'relationship' : 'element',
      type: object.eClass,
      name: text(object, 'name'),
      label: treeLabel(object.eClass, text(object, 'name')),
      ...(specialization === undefined ? {} : { specialization }),
    };
  }

  /** The attributes that the figure of a concept depends on besides its type. */
  function notationFields(object: ModelObject) {
    const values = fields(object);
    const accessType = ACCESS_TYPES.find((type) => type.value === values.accessType)?.name;
    return {
      ...(object.eClass === 'AccessRelationship' && accessType !== undefined
        ? { accessType: accessType === 'unspecified' ? 'access' : accessType }
        : {}),
      ...(object.eClass === 'AssociationRelationship'
        ? { directed: values.directed === true }
        : {}),
      ...(object.eClass === 'Junction'
        ? { junctionType: text(object, 'type') === 'or' ? 'or' : 'and' }
        : {}),
    };
  }

  function viewRef(object: ModelObject): ViewRef {
    const viewpoint = text(object, 'viewpoint');
    return {
      id: text(object, 'id'),
      type: object.eClass,
      name: text(object, 'name'),
      label: treeLabel(object.eClass, text(object, 'name')),
      ...(object.eClass === 'ArchimateDiagramModel' ? { viewpoint } : {}),
    };
  }

  function specializationOf(
    object: ModelObject,
    profiles: ReadonlyMap<string, string> | undefined,
  ): Specialization | undefined {
    const [primary] = ids(object, 'profiles');
    if (primary === undefined || profiles === undefined) {
      return undefined;
    }
    return { id: primary, name: profiles.get(primary) ?? '' };
  }

  /** A resource that a relationship ends at: its label in the tree, and its class. */
  interface End {
    readonly label: string;
    readonly type: string;
  }

  /** The end of a relationship as a tree node shows it. */
  const endOf = (object: ModelObject): End => ({
    label: treeLabel(object.eClass, text(object, 'name')),
    type: object.eClass,
  });

  interface NodeContext {
    /**
     * The text of concepts and views below a folder with a label expression, rendered, by IRI
     * (`getAncestorFolderRenderText`): it replaces their text and orders them.
     */
    readonly rendered?: ReadonlyMap<string, string>;
    /** The resources that relationships end at, by Archi ID. */
    readonly labels: ReadonlyMap<string, End>;
    readonly profiles?: ReadonlyMap<string, string>;
    /** The IRIs of concepts that a view shows; without it, no flag. */
    readonly used?: ReadonlySet<string>;
    readonly contents?: ReadonlyMap<string, boolean>;
  }

  /** A relationship end; an end that the read did not find is broken data. */
  function endAt(context: NodeContext, id: string): End {
    const end = context.labels.get(id);
    if (end === undefined) {
      throw missingEnd(id);
    }
    return end;
  }

  /** A node of the model tree, with what its order needs. */
  function treeNode(iri: string, object: ModelObject, position: number, context: NodeContext) {
    const kind = kindOf(object.eClass);
    const name = text(object, 'name');
    const label = treeLabel(object.eClass, name);
    const id = text(object, 'id');
    const folderType = kind === 'folder' ? text(object, 'type') : undefined;
    const specialization = specializationOf(object, context.profiles);
    const ends =
      kind === 'relationship'
        ? {
            source: endAt(context, text(object, 'source')),
            target: endAt(context, text(object, 'target')),
          }
        : undefined;
    // The model tree shows a rendered text that is not empty, of at most 256 characters.
    const rendered = context.rendered?.get(iri)?.slice(0, MAX_RENDERED_TEXT);
    const shown = rendered === undefined || rendered === '' ? undefined : rendered;
    const node: TreeNode = {
      id,
      kind,
      type: object.eClass,
      name,
      label,
      text:
        shown ??
        (ends === undefined
          ? label
          : relationshipTreeText(label, ends.source.label, ends.target.label)),
      ...(folderType === undefined ? {} : { folderType }),
      ...(specialization === undefined ? {} : { specialization }),
      ...((kind === 'element' || kind === 'relationship') && context.used !== undefined
        ? { usedInViews: context.used.has(iri) }
        : {}),
      ...(kind === 'folder' && context.contents?.has(iri) === true
        ? { hasChildren: context.contents.get(iri) === true }
        : {}),
      ...(object.eClass === 'ArchimateDiagramModel'
        ? { viewpoint: text(object, 'viewpoint') }
        : {}),
      ...(ends === undefined ? {} : { sourceType: ends.source.type, targetType: ends.target.type }),
    };
    return {
      node,
      key: {
        isFolder: kind === 'folder',
        isUserFolder: folderType === 'user',
        label: shown ?? label,
        position,
      },
    };
  }

  function sorted(items: readonly ReturnType<typeof treeNode>[]): TreeNode[] {
    return sortTreeNodes(items.map((item) => ({ ...item.key, item }))).map(({ item }) => item.node);
  }

  /** The IRIs of the concepts among `concepts` that a diagram component refers to. */
  async function usedInViews(concepts: readonly [string, ModelObject][]): Promise<Set<string>> {
    const elements = concepts.filter(([, object]) => kindOf(object.eClass) === 'element');
    const relationships = concepts.filter(([, object]) => kindOf(object.eClass) === 'relationship');
    const [elementUses, relationshipUses] = await Promise.all([
      searchByObjects(
        [],
        PREDICATES.element,
        elements.map(([iri]) => iriObject(iri)),
      ),
      searchByObjects(
        [],
        PREDICATES.relationship,
        relationships.map(([iri]) => iriObject(iri)),
      ),
    ]);
    const used = new Set<string>();
    for (const graph of elementUses) {
      const target = valueOf(graph, PREDICATES.element);
      if (target !== undefined) {
        used.add(target);
      }
    }
    for (const graph of relationshipUses) {
      const target = valueOf(graph, PREDICATES.relationship);
      if (target !== undefined) {
        used.add(target);
      }
    }
    return used;
  }

  /** The profiles of a model (specializations), in one search. */
  async function profilesOf(model: string): Promise<Map<string, ModelObject>> {
    const graphs = await search([
      { predicate: RDF_TERMS.container, objects: [iriObject(model)] },
      { predicate: RDF_TERMS.type, objects: [iriObject(classIri('Profile'))] },
    ]);
    return shallow(model, graphs);
  }

  /** The properties of the given resources, in one search per chunk. */
  const propertiesOf = (containers: readonly string[]) =>
    searchByObjects(
      [{ predicate: RDF_TERMS.type, objects: [iriObject(classIri('Property'))] }],
      RDF_TERMS.container,
      containers.map(iriObject),
    );

  /** Resources decoded with their properties, by IRI. */
  function withProperties(
    model: string,
    graphs: readonly SubjectGraph[],
    properties: readonly SubjectGraph[],
  ): Map<string, ModelObject> {
    return triplesToObjects(
      toRdf([...triplesOf(graphs), ...triplesOf(properties)]),
      model,
      graphs.map((graph) => graph.subject),
    );
  }

  /**
   * The label expression of each folder that has one, from its features: the first feature named
   * `labelExpression` (`getFormatExpression`), also when it is empty.
   */
  function expressionsAmong(features: readonly SubjectGraph[]): Map<string, string> {
    const expressions = new Map<string, string>();
    for (const graph of [...features].sort((a, b) => positionOf(a) - positionOf(b))) {
      const owner = valueOf(graph, RDF_TERMS.container);
      if (
        owner !== undefined &&
        !expressions.has(owner) &&
        valueOf(graph, PREDICATES.featureName) === LABEL_EXPRESSION
      ) {
        expressions.set(owner, valueOf(graph, PREDICATES.featureValue) ?? '');
      }
    }
    return expressions;
  }

  /** The features of the given resources, in one search per chunk. */
  const featuresOf = (containers: readonly string[]) =>
    searchByObjects(
      [{ predicate: RDF_TERMS.type, objects: [iriObject(classIri('Feature'))] }],
      RDF_TERMS.container,
      containers.map(iriObject),
    );

  /**
   * The label expression of the nearest folder at or above each given folder
   * (`getFormatExpressionFromAncestorFolder` from what the folder contains): up one level at a
   * time, two searches per level, and not above a folder that has one.
   */
  async function ancestorExpressions(
    model: string,
    folders: readonly string[],
  ): Promise<{
    readonly nearest: Map<string, string | undefined>;
    readonly graphs: ReadonlyMap<string, SubjectGraph>;
  }> {
    const read = new Map<string, SubjectGraph>();
    const parents = new Map<string, string | undefined>();
    const expressions = new Map<string, string>();
    const seen = new Set<string>();
    let level = [...new Set(folders)];
    while (level.length > 0) {
      level.forEach((folder) => seen.add(folder));
      const [graphs, features] = await Promise.all([
        resourcesById(
          model,
          level.flatMap((folder) => archiIdOf(model, folder) ?? []),
        ),
        featuresOf(level),
      ]);
      for (const [folder, expression] of expressionsAmong(features)) {
        expressions.set(folder, expression);
      }
      const next = new Set<string>();
      for (const graph of graphs) {
        read.set(graph.subject, graph);
        const parent = valueOf(graph, RDF_TERMS.container);
        parents.set(graph.subject, parent);
        if (
          parent !== undefined &&
          isIriOfKind(model, parent, 'folder') &&
          !seen.has(parent) &&
          !expressions.has(graph.subject)
        ) {
          next.add(parent);
        }
      }
      level = [...next];
    }
    const nearest = (folder: string): string | undefined => {
      const visited = new Set<string>();
      for (let current: string | undefined = folder; current !== undefined;) {
        if (visited.has(current)) {
          return undefined;
        }
        visited.add(current);
        if (expressions.has(current)) {
          return expressions.get(current);
        }
        current = parents.get(current);
      }
      return undefined;
    };
    return {
      nearest: new Map(folders.map((folder) => [folder, nearest(folder)])),
      graphs: read,
    };
  }

  /** Objects with the properties among `propertyGraphs` that they contain, in order. */
  function attachProperties(
    objects: ReadonlyMap<string, ModelObject>,
    propertyGraphs: readonly SubjectGraph[],
  ): Map<string, ModelObject> {
    const byOwner = new Map<string, SubjectGraph[]>();
    for (const graph of propertyGraphs) {
      const owner = valueOf(graph, RDF_TERMS.container);
      if (owner !== undefined) {
        const list = byOwner.get(owner);
        if (list === undefined) {
          byOwner.set(owner, [graph]);
        } else {
          list.push(graph);
        }
      }
    }
    return new Map(
      [...objects].map(([iri, object]) => {
        const graphs = byOwner.get(iri);
        return [
          iri,
          graphs === undefined
            ? object
            : ({
                ...object,
                properties: [...graphs]
                  .sort((a, b) => positionOf(a) - positionOf(b))
                  .map((graph) => ({
                    eClass: 'Property',
                    key: valueOf(graph, PREDICATES.key) ?? '',
                    value: valueOf(graph, PREDICATES.value) ?? '',
                  })),
              } as ModelObject),
        ];
      }),
    );
  }

  /**
   * The text of concepts and views with the label expression of a folder above them, rendered as
   * the model tree renders it (`TreeModelViewer.getAncestorFolderRenderText`), with its line
   * breaks as spaces, by IRI; nothing for those without an expression. Reads what the expressions
   * name: the properties of the objects and their folders, and the model.
   */
  async function folderRenderedTexts(
    model: string,
    targets: ReadonlyMap<string, ModelObject>,
    expressionOf: (iri: string) => string | undefined,
    folders: ReadonlyMap<string, ModelObject>,
    folderOf: (iri: string) => string | undefined,
    others: Iterable<ModelObject>,
    /** The properties of the model, when the caller read them all already. */
    knownProperties?: readonly SubjectGraph[],
  ): Promise<Map<string, string>> {
    const pending = [...targets].flatMap(([iri, object]) => {
      const expression = expressionOf(iri);
      return expression === undefined ? [] : [{ iri, object, expression }];
    });
    if (pending.length === 0) {
      return new Map();
    }
    // Only the folders above the objects with an expression take part.
    const above = new Set<string>();
    for (const { iri } of pending) {
      for (let folder = folderOf(iri); folder !== undefined && !above.has(folder);) {
        above.add(folder);
        folder = folderOf(folder);
      }
    }
    const used = new Map([...folders].filter(([iri]) => above.has(iri)));
    const expressions = pending.map((item) => item.expression);
    const first = reachesOf(expressions);
    const propertyGraphs = !first.properties
      ? []
      : (knownProperties ??
        (await propertiesOf([...pending.map((item) => item.iri), ...used.keys()])));
    const objects = attachProperties(
      new Map(pending.map((item) => [item.iri, item.object])),
      propertyGraphs,
    );
    const folderObjects = attachProperties(used, propertyGraphs);
    const values = [...objects.values(), ...folderObjects.values()].flatMap((object) =>
      keyValues(fields(object).properties).map((property) => property.value),
    );
    const needs = reachesOf([...expressions, ...values]);
    const [modelTriples, modelProperties] = needs.model
      ? await Promise.all([
          subjectTriples(model),
          !needs.properties
            ? Promise.resolve([])
            : knownProperties === undefined
              ? propertiesOf([model])
              : Promise.resolve(knownProperties),
        ])
      : [[], []];
    const modelObject =
      modelTriples.length > 0
        ? attachProperties(
            shallow(model, [{ subject: model, triples: modelTriples }]),
            modelProperties,
          ).get(model)
        : undefined;
    const byId = new Map<string, ModelObject>();
    const iriOf = new Map<string, string>();
    for (const [iri, object] of [...objects, ...folderObjects]) {
      byId.set(text(object, 'id'), object);
      iriOf.set(text(object, 'id'), iri);
    }
    for (const object of others) {
      byId.set(text(object, 'id'), object);
    }
    const context: LabelContext = {
      ...(modelObject === undefined ? {} : { model: modelObject }),
      byId: (id) => byId.get(id),
      parentOf: (object) => {
        const iri = iriOf.get(text(object, 'id'));
        const folder = iri === undefined ? undefined : folderOf(iri);
        return folder === undefined ? undefined : folderObjects.get(folder);
      },
      relationships: () => [],
    };
    const texts = new Map<string, string>();
    // The labels of one read share one budget of work (issue #484's second review), and render
    // only as long as the tree can use (its third review).
    const options = {
      documentationText: documentationTexts(),
      budget: labelBudget(),
      renderLength: TREE_RENDER_LENGTH,
    };
    for (const { iri, object, expression } of pending) {
      const rendered = renderLabelExpression(
        objects.get(iri) ?? object,
        expression,
        context,
        '',
        options,
      );
      texts.set(iri, normaliseLineBreaks(rendered));
    }
    return texts;
  }

  /**
   * The text of every component of a view with a label expression (Archi's `TextRenderer`), by
   * component ID. A view without label expressions costs no further call. Otherwise what the
   * expressions reach is read: the properties of its concepts, the model, the folders of its
   * concepts and of the view, and the relationships of its concepts with their other ends, each
   * only when an expression, or a property value that it shows, names it.
   */
  async function viewLabels(
    model: string,
    viewTriples: readonly StoredTriple[],
    view: ModelObject,
    referenceGraphs: readonly SubjectGraph[],
    profiles: ReadonlyMap<string, ModelObject>,
  ): Promise<Record<string, string>> {
    // The components of the view, and the object that contains each (`eContainer`).
    const components = new Map<string, ModelObject>();
    const parents = new Map<string, ModelObject>();
    const visit = (container: ModelObject) => {
      for (const name of ['children', 'sourceConnections']) {
        const list = fields(container)[name];
        for (const child of Array.isArray(list) ? (list as ModelObject[]) : []) {
          components.set(text(child, 'id'), child);
          parents.set(text(child, 'id'), container);
          visit(child);
        }
      }
    };
    visit(view);
    const expressions = [...components.values()].flatMap((component) => {
      const expression = labelExpressionOf(component);
      return expression === undefined || expression === '' ? [] : [expression];
    });
    if (expressions.length === 0) {
      return {};
    }

    const byId = new Map<string, ModelObject>([[text(view, 'id'), view], ...components]);
    for (const profile of profiles.values()) {
      byId.set(text(profile, 'id'), profile);
    }
    const referencedObjects = shallow(model, referenceGraphs);
    const isView = (graph: SubjectGraph) =>
      kindOf(referencedObjects.get(graph.subject)?.eClass ?? '') === 'view';
    const conceptGraphs = referenceGraphs.filter((graph) => !isView(graph));
    const viewGraphs = referenceGraphs.filter(isView);
    const containerOf = (graph: SubjectGraph) => valueOf(graph, RDF_TERMS.container);

    // What the expressions reach, and what property values that they show reach in turn.
    const first = reachesOf(expressions);
    const conceptProperties = first.properties
      ? await propertiesOf(conceptGraphs.map((graph) => graph.subject))
      : [];
    const concepts = withProperties(model, conceptGraphs, conceptProperties);
    const propertyValues = [...concepts.values(), ...components.values(), view].flatMap((object) =>
      keyValues(fields(object).properties).map((property) => property.value),
    );
    const needs = reachesOf([...expressions, ...propertyValues]);

    // The model, the folders, and the relationships with their other ends, in parallel.
    const viewFolder = viewTriples.find(
      (triple) => triple.predicate === RDF_TERMS.container,
    )?.object;
    const folderIris = needs.folders
      ? [
          ...new Set(
            [...conceptGraphs.map(containerOf), viewFolder].filter(
              (iri): iri is string => iri !== undefined,
            ),
          ),
        ]
      : [];
    const conceptIris = conceptGraphs.map((graph) => graph.subject);
    const [modelTriples, modelProperties, folderGraphs, relationGraphs] = await Promise.all([
      needs.model ? subjectTriples(model) : Promise.resolve([]),
      needs.model && needs.properties ? propertiesOf([model]) : Promise.resolve([]),
      folderIris.length > 0
        ? resourcesById(
            model,
            folderIris.flatMap((iri) => archiIdOf(model, iri) ?? []),
          )
        : Promise.resolve([]),
      needs.relations
        ? Promise.all([
            searchByObjects([], PREDICATES.source, conceptIris.map(iriObject)),
            searchByObjects([], PREDICATES.target, conceptIris.map(iriObject)),
          ]).then((found) => found.flat())
        : Promise.resolve([]),
    ]);
    const relationships = shallow(model, relationGraphs);
    // The other ends of those relationships that the view does not show.
    const missing = [...relationships.values()].flatMap((relationship) =>
      [text(relationship, 'source'), text(relationship, 'target')].filter(
        (id) => !concepts.has(resourceIri(model, 'concept', id)),
      ),
    );
    const endGraphs = missing.length > 0 ? await resourcesById(model, missing) : [];
    const [folderProperties, endProperties] = await Promise.all([
      needs.properties && folderGraphs.length > 0
        ? propertiesOf(folderGraphs.map((graph) => graph.subject))
        : Promise.resolve([]),
      needs.properties && endGraphs.length > 0
        ? propertiesOf(endGraphs.map((graph) => graph.subject))
        : Promise.resolve([]),
    ]);
    const folders = withProperties(model, folderGraphs, folderProperties);
    const ends = withProperties(model, endGraphs, endProperties);
    const modelObject =
      modelTriples.length > 0
        ? triplesToObjects(
            toRdf([...modelTriples, ...triplesOf(modelProperties)]),
            model,
            [model],
            { withContents: true },
          ).get(model)
        : undefined;

    // Objects by Archi ID, and the folder of each concept and of the view.
    const graphOf = new Map(
      [...referenceGraphs, ...endGraphs].map((graph) => [graph.subject, graph] as const),
    );
    const folderOf = new Map<string, ModelObject>();
    for (const [iri, object] of [
      ...concepts,
      ...ends,
      ...shallow(model, viewGraphs),
      ...relationships,
      ...folders,
    ]) {
      byId.set(text(object, 'id'), object);
      const graph = graphOf.get(iri);
      const folder = graph === undefined ? undefined : folders.get(containerOf(graph) ?? '');
      if (folder !== undefined) {
        folderOf.set(text(object, 'id'), folder);
      }
    }
    const viewFolderObject = viewFolder === undefined ? undefined : folders.get(viewFolder);
    if (viewFolderObject !== undefined) {
      folderOf.set(text(view, 'id'), viewFolderObject);
    }
    const ordered = [...relationships.values()].sort((a, b) =>
      text(a, 'id').localeCompare(text(b, 'id')),
    );
    const context: LabelContext = {
      ...(modelObject === undefined ? {} : { model: modelObject }),
      byId: (id) => byId.get(id),
      parentOf: (object) => {
        const id = text(object, 'id');
        return parents.get(id) ?? folderOf.get(id);
      },
      // By the concept at each end, once per read, not a search of every relationship of the
      // read for each prefix of each label (issue #501).
      relationships: relationshipEnds(ordered),
    };
    const labels: Record<string, string> = {};
    // The labels of one read share one budget of work (issue #484's second review).
    const options = { documentationText: documentationTexts(), budget: labelBudget() };
    for (const [id, component] of components) {
      const expression = labelExpressionOf(component);
      if (
        expression !== undefined &&
        expression !== '' &&
        supportsLabelExpression(component, context)
      ) {
        labels[id] = renderLabel(component, context, '', options);
      }
    }
    return labels;
  }

  const profileNames = (profiles: ReadonlyMap<string, ModelObject>) =>
    new Map([...profiles.values()].map((profile) => [text(profile, 'id'), text(profile, 'name')]));

  /**
   * A view with every component, what the components refer to, and the model's specializations,
   * as the view read model and the label preview read them.
   */
  async function loadView(model: string, modelId: string, viewId: string) {
    const view = resourceIri(model, 'view', viewId);
    const [own, first, profiles] = await Promise.all([
      subjectTriples(view),
      contentsOf([view]),
      profilesOf(model),
    ]);
    if (own.length === 0) {
      await assertModel(model, modelId);
      throw new ModelReadError('ViewNotFound', `No view ${viewId} in model ${modelId}`);
    }
    // Down through the contained resources, one search per level. Resources without an Archi
    // ID (bendpoints, properties, features) contain nothing, so they end the descent. What a
    // level references (concepts and views) is read beside the next level's search (performance
    // plan F5, #248), each once.
    const graphs = [...first];
    const referenced = new Set<string>();
    const referenceReads: Promise<SubjectGraph[]>[] = [];
    const readReferences = (level: readonly SubjectGraph[]) => {
      const found: string[] = [];
      for (const graph of level) {
        const targets = [
          valueOf(graph, PREDICATES.element),
          valueOf(graph, PREDICATES.relationship),
          valueOf(graph, predicateOf('DiagramModelReference.referencedModel')),
        ];
        for (const target of targets) {
          const id = target === undefined ? undefined : archiIdOf(model, target);
          if (id !== undefined && !referenced.has(id)) {
            referenced.add(id);
            found.push(id);
          }
        }
      }
      if (found.length > 0) {
        const reading = resourcesById(model, found);
        // Handled here as well, so that a failure of the descent leaves no read unhandled.
        reading.catch(() => undefined);
        referenceReads.push(reading);
      }
    };
    let level = first;
    for (;;) {
      const containers = level
        .map((graph) => graph.subject)
        .filter((subject) => archiIdOf(model, subject) !== undefined);
      // The next level's search first, so that the references do not hold the read's permits
      // before it.
      const next = containers.length === 0 ? undefined : contentsOf(containers);
      readReferences(level);
      if (next === undefined) {
        break;
      }
      level = await next;
      graphs.push(...level);
    }
    const object = triplesToObjects(toRdf([...own, ...triplesOf(graphs)]), model, [view]).get(view);
    if (object === undefined) {
      throw new ModelReadError('ViewNotFound', `No view ${viewId} in model ${modelId}`);
    }
    const referenceGraphs = (await Promise.all(referenceReads)).flat();
    return { view, own, first, graphs, object, referenceGraphs, profiles };
  }

  return {
    conditional: (modelId, question, read) =>
      conditionalRead.run({ model: modelIriOf(modelId), question, asked: false }, read),

    lastChange: (modelId) =>
      guarded(async () => {
        const own = await subjectTriples(modelIriOf(modelId));
        if (!isModel(own)) {
          throw new ModelReadError('ModelNotFound', `No model ${modelId} is stored`);
        }
        return lastChangeOf(own).lastChange;
      }),

    model: (modelId) =>
      guarded(() =>
        consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          const [own, contents] = await Promise.all([
            subjectTriples(model),
            contentsOf([model, metadataIri(model)]),
          ]);
          if (!isModel(own)) {
            throw new ModelReadError('ModelNotFound', `No model ${modelId} is stored`);
          }
          // Everything but the folders: their contents are the tree's.
          const parts = contents.filter((graph) => !hasType(graph, 'Folder'));
          const object = triplesToObjects(toRdf([...own, ...triplesOf(parts)]), model, [model]).get(
            model,
          );
          const values = object === undefined ? {} : fields(object);
          const metadata = values.metadata as Readonly<Record<string, unknown>> | undefined;
          const profiles: Profile[] = Array.isArray(values.profiles)
            ? (values.profiles as Readonly<Record<string, unknown>>[]).map((profile) => ({
                id: String(profile.id),
                name: typeof profile.name === 'string' ? profile.name : '',
                conceptType: typeof profile.conceptType === 'string' ? profile.conceptType : '',
                ...(typeof profile.imagePath === 'string' && profile.imagePath !== ''
                  ? { imagePath: profile.imagePath }
                  : {}),
              }))
            : [];
          const summary = summaryOf(modelId, model, own);
          return {
            id: summary.id,
            iri: summary.iri,
            name: summary.name,
            ...(summary.source === undefined ? {} : { source: summary.source }),
            ...(summary.importedAt === undefined ? {} : { importedAt: summary.importedAt }),
            purpose: typeof values.purpose === 'string' ? values.purpose : '',
            properties: keyValues(values.properties),
            metadata: keyValues(metadata?.entries),
            profiles,
            arm: armSettingsResponse(armSettingsOf(featureValues(values.features))),
            appearance: appearanceDefaultsResponse(
              appearanceDefaultsOf(featureValues(values.features)),
            ),
            version: storedVersion(model, [...own, ...triplesOf(parts)]),
            ...lastChangeOf(own),
          };
        }),
      ),

    tree: (modelId) =>
      guarded(() =>
        consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          const graphs = await search([
            { predicate: RDF_TERMS.container, objects: [iriObject(model)] },
            { predicate: RDF_TERMS.type, objects: [iriObject(classIri('Folder'))] },
          ]);
          if (graphs.length === 0) {
            await assertModel(model, modelId);
            return { items: [] };
          }
          const objects = shallow(model, graphs);
          const contents = await contentFlags(graphs.map((graph) => graph.subject));
          const context: NodeContext = { labels: new Map(), contents };
          return {
            items: sorted(
              graphs.flatMap((graph) => {
                const object = objects.get(graph.subject);
                return object === undefined
                  ? []
                  : [treeNode(graph.subject, object, positionOf(graph), context)];
              }),
            ),
          };
        }),
      ),

    folder: (modelId, folderId) =>
      guarded(() =>
        consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          const folder = resourceIri(model, 'folder', folderId);
          // The contents and the folder's own properties and features, in one search.
          const [own, contained] = await Promise.all([
            subjectTriples(folder),
            search([
              { predicate: RDF_TERMS.container, objects: [iriObject(folder)] },
              {
                predicate: RDF_TERMS.type,
                objects: [
                  ...treeClassPattern.objects,
                  iriObject(classIri('Property')),
                  iriObject(classIri('Feature')),
                ],
              },
            ]),
          ]);
          const isProperty = (graph: SubjectGraph) => hasType(graph, 'Property');
          const isFeature = (graph: SubjectGraph) => hasType(graph, 'Feature');
          const children = contained.filter((graph) => !isProperty(graph) && !isFeature(graph));
          const properties = contained
            .filter(isProperty)
            .map((graph) => ({
              key: valueOf(graph, PREDICATES.key) ?? '',
              value: valueOf(graph, PREDICATES.value) ?? '',
              position: positionOf(graph),
            }))
            .sort((a, b) => a.position - b.position)
            .map(({ key, value }) => ({ key, value }));
          if (own.length === 0) {
            await assertModel(model, modelId);
            throw new ModelReadError('FolderNotFound', `No folder ${folderId} in model ${modelId}`);
          }
          const folderObject = shallow(model, [{ subject: folder, triples: own }]).get(folder);
          const objects = shallow(model, children);
          const childLabels = new Map(
            [...objects.values()].map((object) => [text(object, 'id'), endOf(object)]),
          );
          const concepts = [...objects].filter(([, object]) => {
            const kind = kindOf(object.eClass);
            return kind === 'element' || kind === 'relationship';
          });
          const lookups = new Set<string>();
          for (const [, object] of concepts) {
            ids(object, 'profiles').forEach((id) => lookups.add(id));
            for (const end of [text(object, 'source'), text(object, 'target')]) {
              if (end !== '' && !childLabels.has(end)) {
                lookups.add(end);
              }
            }
          }
          const subfolders = children
            .filter((graph) => objects.get(graph.subject)?.eClass === 'Folder')
            .map((graph) => graph.subject);
          // The label expression of this folder, or of the nearest folder above it, renders the
          // concepts and views in it; the folders above are read beside the rest.
          const parent = valueOf({ subject: folder, triples: own }, RDF_TERMS.container);
          const ownExpression = expressionsAmong(contained.filter(isFeature)).get(folder);
          const [used, references, contents, ancestors] = await Promise.all([
            usedInViews(concepts),
            resourcesById(model, lookups),
            contentFlags(subfolders),
            ownExpression === undefined &&
            parent !== undefined &&
            isIriOfKind(model, parent, 'folder')
              ? ancestorExpressions(model, [parent])
              : Promise.resolve(undefined),
          ]);
          const expression =
            ownExpression ?? (parent === undefined ? undefined : ancestors?.nearest.get(parent));
          const referenced = shallow(model, references);
          const labels = new Map(childLabels);
          const profiles = new Map<string, string>();
          for (const object of referenced.values()) {
            if (object.eClass === 'Profile') {
              profiles.set(text(object, 'id'), text(object, 'name'));
            } else {
              labels.set(text(object, 'id'), endOf(object));
            }
          }
          if (folderObject === undefined) {
            throw new ModelReadError('FolderNotFound', `No folder ${folderId} in model ${modelId}`);
          }
          const targets = new Map(
            [...objects].filter(([, object]) => kindOf(object.eClass) !== 'folder'),
          );
          const rendered =
            expression === undefined
              ? undefined
              : await folderRenderedTexts(
                  model,
                  targets,
                  () => expression,
                  new Map([[folder, folderObject]]),
                  (iri) => (targets.has(iri) ? folder : undefined),
                  [...referenced.values()].filter((object) => object.eClass === 'Profile'),
                );
          const context: NodeContext = {
            labels,
            profiles,
            used,
            contents,
            ...(rendered === undefined ? {} : { rendered }),
          };
          return {
            folder: treeNode(folder, folderObject, 0, {
              labels: new Map(),
              contents: new Map([[folder, children.length > 0]]),
            }).node,
            documentation: text(folderObject, 'documentation'),
            properties,
            ...(ownExpression === undefined || ownExpression === ''
              ? {}
              : { labelExpression: ownExpression }),
            version: storedVersion(folder, [...own, ...triplesOf(contained)]),
            items: sorted(
              children.flatMap((graph) => {
                const object = objects.get(graph.subject);
                return object === undefined
                  ? []
                  : [treeNode(graph.subject, object, positionOf(graph), context)];
              }),
            ),
          };
        }),
      ),

    concept: (modelId, conceptId) =>
      guarded(() =>
        consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          const concept = resourceIri(model, 'concept', conceptId);
          const [own, contents] = await Promise.all([
            subjectTriples(concept),
            contentsOf([concept]),
          ]);
          if (own.length === 0) {
            await assertModel(model, modelId);
            throw new ModelReadError(
              'ConceptNotFound',
              `No concept ${conceptId} in model ${modelId}`,
            );
          }
          const object = triplesToObjects(toRdf([...own, ...triplesOf(contents)]), model, [
            concept,
          ]).get(concept);
          if (object === undefined) {
            throw new ModelReadError(
              'ConceptNotFound',
              `No concept ${conceptId} in model ${modelId}`,
            );
          }
          const source = text(object, 'source');
          const target = text(object, 'target');
          const profileIds = ids(object, 'profiles');
          const referenced = shallow(
            model,
            await resourcesById(
              model,
              [source, target, ...profileIds].filter((id) => id !== ''),
            ),
          );
          const byId = new Map([...referenced.values()].map((item) => [text(item, 'id'), item]));
          const container = own.find((triple) => triple.predicate === RDF_TERMS.container)?.object;
          const values = fields(object);
          const kind = kindOf(object.eClass);
          const ref = (id: string) => {
            const end = byId.get(id);
            if (end === undefined) {
              throw missingEnd(id);
            }
            return conceptRef(end);
          };
          const sourceRef = source === '' ? undefined : ref(source);
          const targetRef = target === '' ? undefined : ref(target);
          return {
            id: conceptId,
            kind: kind === 'relationship' ? 'relationship' : 'element',
            type: object.eClass,
            name: text(object, 'name'),
            label: treeLabel(object.eClass, text(object, 'name')),
            documentation: text(object, 'documentation'),
            folderId: container === undefined ? '' : (archiIdOf(model, container) ?? ''),
            properties: keyValues(values.properties),
            specializations: profileIds.map((id) => {
              const profile = byId.get(id);
              return { id, name: profile === undefined ? '' : text(profile, 'name') };
            }),
            ...(sourceRef === undefined ? {} : { source: sourceRef }),
            ...(targetRef === undefined ? {} : { target: targetRef }),
            ...notationFields(object),
            ...(object.eClass === 'InfluenceRelationship'
              ? { strength: text(object, 'strength') }
              : {}),
            version: storedVersion(concept, [...own, ...triplesOf(contents)]),
          };
        }),
      ),

    relations: (modelId, conceptId) =>
      guarded(() =>
        consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          const concept = resourceIri(model, 'concept', conceptId);
          const [asSource, asTarget] = await Promise.all([
            search([{ predicate: PREDICATES.source, objects: [iriObject(concept)] }]),
            search([{ predicate: PREDICATES.target, objects: [iriObject(concept)] }]),
          ]);
          const graphs = [
            ...new Map([...asSource, ...asTarget].map((graph) => [graph.subject, graph])).values(),
          ];
          if (graphs.length === 0) {
            if ((await subjectTriples(concept)).length === 0) {
              await assertModel(model, modelId);
              throw new ModelReadError(
                'ConceptNotFound',
                `No concept ${conceptId} in model ${modelId}`,
              );
            }
            return { items: [] };
          }
          const relationships = shallow(model, graphs);
          const ends = new Set<string>([conceptId]);
          for (const object of relationships.values()) {
            ends.add(text(object, 'source'));
            ends.add(text(object, 'target'));
          }
          const known = new Map(
            [...relationships.values()].map((object) => [text(object, 'id'), object]),
          );
          const missing = [...ends].filter((id) => id !== '' && !known.has(id));
          const [endGraphs, used] = await Promise.all([
            resourcesById(model, missing),
            usedInViews([...relationships]),
          ]);
          for (const object of shallow(model, endGraphs).values()) {
            known.set(text(object, 'id'), object);
          }
          const ref = (id: string): ConceptRef => {
            const object = known.get(id);
            if (object === undefined) {
              throw missingEnd(id);
            }
            return conceptRef(object);
          };
          const items: Relation[] = [...relationships].map(([iri, object]) => {
            const source = ref(text(object, 'source'));
            const target = ref(text(object, 'target'));
            const relationship = conceptRef(object);
            return {
              relationship: {
                ...relationship,
                text: relationshipTreeText(relationship.label, source.label, target.label),
                usedInViews: used.has(iri),
              },
              source,
              target,
              direction: source.id === conceptId ? 'outgoing' : 'incoming',
            };
          });
          items.sort(
            (a, b) =>
              compareLabels(a.relationship.text, b.relationship.text) ||
              a.relationship.id.localeCompare(b.relationship.id),
          );
          return { items };
        }),
      ),

    conceptViews: (modelId, conceptId) =>
      guarded(() =>
        consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          const concept = resourceIri(model, 'concept', conceptId);
          const [asElement, asRelationship] = await Promise.all([
            search([{ predicate: PREDICATES.element, objects: [iriObject(concept)] }]),
            search([{ predicate: PREDICATES.relationship, objects: [iriObject(concept)] }]),
          ]);
          let pending = [...asElement, ...asRelationship];
          if (pending.length === 0) {
            if ((await subjectTriples(concept)).length === 0) {
              await assertModel(model, modelId);
              throw new ModelReadError(
                'ConceptNotFound',
                `No concept ${conceptId} in model ${modelId}`,
              );
            }
            return { items: [] };
          }
          // Up through the containers of the components, one search per level, to their views.
          const views = new Set<string>();
          const visited = new Set<string>();
          while (pending.length > 0) {
            const containers = new Set<string>();
            for (const graph of pending) {
              visited.add(graph.subject);
              const container = valueOf(graph, RDF_TERMS.container);
              if (container === undefined) {
                continue;
              }
              if (isIriOfKind(model, container, 'view')) {
                views.add(container);
              } else if (!visited.has(container)) {
                containers.add(container);
              }
            }
            const next = [...containers].flatMap((iri) => {
              const id = archiIdOf(model, iri);
              return id === undefined ? [] : [id];
            });
            pending = next.length === 0 ? [] : await resourcesById(model, next);
          }
          const viewIds = [...views].flatMap((iri) => {
            const id = archiIdOf(model, iri);
            return id === undefined ? [] : [id];
          });
          const viewGraphs = await resourcesById(model, viewIds);
          const objects = shallow(model, viewGraphs);
          // A view below a folder with a label expression shows its rendered text, as Archi's
          // table of the views that use a concept does (`UsedInViewsSection`).
          const folderOfView = new Map(
            viewGraphs.flatMap((graph) => {
              const folder = valueOf(graph, RDF_TERMS.container);
              return folder !== undefined && isIriOfKind(model, folder, 'folder')
                ? [[graph.subject, folder] as const]
                : [];
            }),
          );
          const ancestors = await ancestorExpressions(model, [...new Set(folderOfView.values())]);
          const rendered = [...ancestors.nearest.values()].some((value) => value !== undefined)
            ? await folderRenderedTexts(
                model,
                objects,
                (iri) => {
                  const folder = folderOfView.get(iri);
                  return folder === undefined ? undefined : ancestors.nearest.get(folder);
                },
                shallow(model, [...ancestors.graphs.values()]),
                (iri) => folderOfView.get(iri),
                (await profilesOf(model)).values(),
              )
            : new Map<string, string>();
          const items = [...objects].map(([iri, object]) => {
            const ref = viewRef(object);
            const text = rendered.get(iri);
            return text === undefined ? ref : { ...ref, label: text };
          });
          items.sort((a, b) => compareLabels(a.label, b.label) || a.id.localeCompare(b.id));
          return { items };
        }),
      ),

    view: (modelId, viewId) =>
      guarded(() =>
        consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          const { view, own, first, graphs, object, referenceGraphs, profiles } = await loadView(
            model,
            modelId,
            viewId,
          );
          const references = shallow(model, referenceGraphs);
          const labels = await viewLabels(model, own, object, referenceGraphs, profiles);
          const names = profileNames(profiles);
          // The image of each specialization that has one, for the figures that show it.
          const images = new Map(
            [...profiles.values()]
              .filter((profile) => text(profile, 'imagePath') !== '')
              .map((profile) => [text(profile, 'id'), text(profile, 'imagePath')]),
          );
          const concepts: ViewConcept[] = [];
          const views: ViewRef[] = [];
          for (const item of references.values()) {
            if (kindOf(item.eClass) === 'view') {
              views.push(viewRef(item));
            } else {
              const [primary] = ids(item, 'profiles');
              const image = primary === undefined ? undefined : images.get(primary);
              concepts.push({
                ...conceptRef(item, names),
                ...notationFields(item),
                ...(image === undefined ? {} : { specializationImage: image }),
              });
            }
          }
          concepts.sort((a, b) => a.id.localeCompare(b.id));
          views.sort((a, b) => a.id.localeCompare(b.id));
          return {
            view: fields(object),
            concepts,
            views,
            labels,
            version: storedVersion(view, [...own, ...triplesOf(first)]),
            versions: componentVersions(model, graphs),
          };
        }),
      ),

    labelPreview: (modelId, viewId, componentId, expression) =>
      guarded(() =>
        consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          const { own, object, referenceGraphs, profiles } = await loadView(model, modelId, viewId);
          // The view with the component's expression in place of its own, and without the
          // expressions of the other components: only this label is rendered, and only what its
          // expression reaches is read.
          const found = { component: false };
          const withExpression = (container: ModelObject): ModelObject => {
            const values = fields(container);
            const visit = (name: string) =>
              Array.isArray(values[name])
                ? { [name]: (values[name] as ModelObject[]).map(withExpression) }
                : {};
            const features = (
              Array.isArray(values.features)
                ? (values.features as { readonly name: string; readonly value: string }[])
                : []
            ).filter((feature) => feature.name !== LABEL_EXPRESSION);
            const isTarget = text(container, 'id') === componentId;
            found.component ||= isTarget;
            return {
              ...values,
              ...visit('children'),
              ...visit('sourceConnections'),
              features: isTarget
                ? [...features, { eClass: 'Feature', name: LABEL_EXPRESSION, value: expression }]
                : features,
            } as unknown as ModelObject;
          };
          const previewed = withExpression(object);
          if (!found.component) {
            throw new ModelReadError(
              'ObjectNotFound',
              `No component ${componentId} in view ${viewId} of model ${modelId}`,
            );
          }
          const labels =
            expression === ''
              ? {}
              : await viewLabels(model, own, previewed, referenceGraphs, profiles);
          return { text: labels[componentId] ?? null };
        }),
      ),

    folderLabelPreview: (modelId, folderId, expression) =>
      guarded(() =>
        consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          const folder = resourceIri(model, 'folder', folderId);
          const [own, contained, profiles] = await Promise.all([
            subjectTriples(folder),
            search([
              { predicate: RDF_TERMS.container, objects: [iriObject(folder)] },
              treeClassPattern,
            ]),
            profilesOf(model),
          ]);
          if (own.length === 0) {
            await assertModel(model, modelId);
            throw new ModelReadError('FolderNotFound', `No folder ${folderId} in model ${modelId}`);
          }
          const folderObject = shallow(model, [{ subject: folder, triples: own }]).get(folder);
          // The concepts and views of the folder, the first by name as the tree sorts them.
          const [first] = [...shallow(model, contained)]
            .filter(([, object]) => kindOf(object.eClass) !== 'folder')
            .sort(([, a], [, b]) => compareLabels(text(a, 'name'), text(b, 'name')));
          if (first === undefined || folderObject === undefined) {
            return { text: null };
          }
          const [iri, object] = first;
          const item = { id: text(object, 'id'), name: text(object, 'name') };
          if (expression === '') {
            return { text: null, object: item };
          }
          const rendered = await folderRenderedTexts(
            model,
            new Map([first]),
            () => expression,
            new Map([[folder, folderObject]]),
            (each) => (each === iri ? folder : undefined),
            profiles.values(),
          );
          return { text: rendered.get(iri) ?? null, object: item };
        }),
      ),

    images: (modelId) =>
      guarded(() =>
        consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          const graphs = await search([
            { predicate: RDF_TERMS.model, objects: [iriObject(model)] },
            { predicate: RDF_TERMS.type, objects: [iriObject(RDF_TERMS.imageClass)] },
          ]);
          if (graphs.length === 0) {
            await assertModel(model, modelId);
          }
          // Archi's image gallery (ImageManagerDialog) shows the smallest first.
          const found = graphs.flatMap((graph) => {
            const path = valueOf(graph, RDF_TERMS.imagePath);
            const data = valueOf(graph, RDF_TERMS.imageData);
            const source = valueOf(graph, RDF_TERMS.imageSvg);
            const bytes =
              data !== undefined
                ? data.length / 2
                : source !== undefined
                  ? svgBytes(source).length
                  : undefined;
            return path === undefined || bytes === undefined ? [] : [{ path, bytes }];
          });
          // The objects that show an image: diagram objects and specializations with its path
          // (ArchiveManager.getImagePaths), the images themselves aside.
          const users = await searchByObjects(
            [
              { predicate: RDF_TERMS.model, objects: [iriObject(model)] },
              { predicate: RDF_TERMS.type, objects: IMAGE_USER_CLASSES.map(iriObject) },
            ],
            RDF_TERMS.imagePath,
            found.map(({ path }) => idObject(path)),
          );
          const used = new Set(users.map((graph) => valueOf(graph, RDF_TERMS.imagePath)));
          const items = found.map((item) => ({ ...item, used: used.has(item.path) }));
          items.sort(
            (a, b) => a.bytes - b.bytes || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
          );
          return { items };
        }),
      ),

    profiles: (modelId) =>
      guarded(() =>
        consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          const graphs = await search([
            { predicate: RDF_TERMS.model, objects: [iriObject(model)] },
            { predicate: RDF_TERMS.type, objects: [iriObject(classIri('Profile'))] },
          ]);
          if (graphs.length === 0) {
            await assertModel(model, modelId);
            return { items: [] };
          }
          const subjects = graphs.map((graph) => graph.subject);
          // What the specializations own (their features), and the concepts that have them
          // (ArchimateModelUtils.findProfilesUsage).
          const [owned, users] = await Promise.all([
            searchByObjects(
              [{ predicate: RDF_TERMS.type, objects: OWNED_CLASSES.map(iriObject) }],
              RDF_TERMS.container,
              subjects.map(iriObject),
            ),
            searchByObjects(
              [{ predicate: RDF_TERMS.model, objects: [iriObject(model)] }],
              PREDICATES.profile,
              subjects.map(iriObject),
            ),
          ]);
          const usage = new Map<string, number>();
          for (const triple of triplesOf(users)) {
            if (triple.predicate === PREDICATES.profile) {
              usage.set(triple.object, (usage.get(triple.object) ?? 0) + 1);
            }
          }
          const ownedTriples = triplesOf(owned);
          const objects = shallow(model, graphs);
          const positionOf = (graph: SubjectGraph) =>
            Number(valueOf(graph, RDF_TERMS.position) ?? Number.MAX_SAFE_INTEGER);
          const items = [...graphs]
            .sort((a, b) => positionOf(a) - positionOf(b))
            .flatMap((graph) => {
              const object = objects.get(graph.subject);
              if (object === undefined) {
                return [];
              }
              const imagePath = text(object, 'imagePath');
              return [
                {
                  id: text(object, 'id'),
                  name: text(object, 'name'),
                  conceptType: text(object, 'conceptType'),
                  ...(imagePath === '' ? {} : { imagePath }),
                  specialization:
                    (object as unknown as { specialization?: unknown }).specialization !== false,
                  usage: usage.get(graph.subject) ?? 0,
                  version: storedVersion(graph.subject, [...graph.triples, ...ownedTriples]),
                },
              ];
            });
          return { items };
        }),
      ),

    search: (modelId, criteria) =>
      guarded(() => {
        // Criteria that are refused cost no call.
        const filter = filterOf(criteria);
        return consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          const groups = treeGroups(filter.types, filter.views);
          const byType = (classes: readonly string[]) =>
            search([
              { predicate: RDF_TERMS.model, objects: [iriObject(model)] },
              {
                predicate: RDF_TERMS.type,
                objects: classes.map((name) => iriObject(classIri(name))),
              },
            ]);
          const [groupGraphs, profiles, propertyGraphs] = await Promise.all([
            Promise.all(groups.map(byType)),
            profilesOf(model),
            filter.properties ? byType(['Property']) : Promise.resolve([] as SubjectGraph[]),
          ]);
          const graphs = groupGraphs.flat();
          if (graphs.length === 0) {
            await assertModel(model, modelId);
            return { matches: [], total: 0, folders: [] };
          }
          const objects = shallow(model, graphs);
          const graphBySubject = new Map(graphs.map((graph) => [graph.subject, graph]));
          const propertiesOf = new Map<
            string,
            { key: string; value: string; position: number }[]
          >();
          for (const graph of propertyGraphs) {
            const owner = valueOf(graph, RDF_TERMS.container);
            if (owner === undefined || !objects.has(owner)) {
              continue;
            }
            const list = propertiesOf.get(owner) ?? [];
            list.push({
              key: valueOf(graph, PREDICATES.key) ?? '',
              value: valueOf(graph, PREDICATES.value) ?? '',
              position: positionOf(graph),
            });
            propertiesOf.set(owner, list);
          }
          for (const list of propertiesOf.values()) {
            list.sort((a, b) => a.position - b.position);
          }
          const matched = [...objects].filter(([iri, object]) =>
            filter.matches(object, propertiesOf.get(iri) ?? []),
          );

          // The folders above each match, from the top-level folder down.
          const { folderOf, pathOf } = folderPaths(objects, graphBySubject);

          const labels = new Map(
            [...objects.values()].map((object) => [text(object, 'id'), endOf(object)]),
          );
          const missingEnds = new Set<string>();
          for (const [, object] of matched) {
            for (const end of [text(object, 'source'), text(object, 'target')]) {
              if (end !== '' && !labels.has(end)) {
                missingEnds.add(end);
              }
            }
          }
          const concepts = matched.filter(([, object]) => {
            const kind = kindOf(object.eClass);
            return kind === 'element' || kind === 'relationship';
          });
          const [ends, used] = await Promise.all([
            resourcesById(model, missingEnds),
            usedInViews(concepts),
          ]);
          for (const object of shallow(model, ends).values()) {
            labels.set(text(object, 'id'), endOf(object));
          }
          // The label expressions of the folders render the concepts and views below them.
          const folderIris = [...objects]
            .filter(([, object]) => object.eClass === 'Folder')
            .map(([iri]) => iri);
          const expressions = expressionsAmong(await featuresOf(folderIris));
          const nearestExpression = (iri: string): string | undefined => {
            const visited = new Set<string>();
            for (let folder = folderOf(iri); folder !== undefined; folder = folderOf(folder)) {
              if (visited.has(folder)) {
                return undefined;
              }
              visited.add(folder);
              if (expressions.has(folder)) {
                return expressions.get(folder);
              }
            }
            return undefined;
          };
          const rendered =
            expressions.size === 0
              ? undefined
              : await folderRenderedTexts(
                  model,
                  new Map(matched.filter(([, object]) => object.eClass !== 'Folder')),
                  nearestExpression,
                  new Map(
                    folderIris.flatMap((iri) => {
                      const folder = objects.get(iri);
                      return folder === undefined ? [] : [[iri, folder] as const];
                    }),
                  ),
                  folderOf,
                  profiles.values(),
                  filter.properties ? propertyGraphs : undefined,
                );
          const context: NodeContext = {
            labels,
            profiles: profileNames(profiles),
            used,
            ...(rendered === undefined ? {} : { rendered }),
          };

          // The filtered tree: every folder and every match under its folder, each folder's
          // contents in the order of the model tree. The matches and folders are answered in the
          // order of that tree, depth first, as the tree shows them from the top down.
          const matchedIris = new Set(matched.map(([iri]) => iri));
          const nodes = new Map<string, ReturnType<typeof treeNode>>();
          for (const [iri, object] of objects) {
            if (object.eClass === 'Folder' || matchedIris.has(iri)) {
              const graph = graphBySubject.get(iri) ?? { subject: iri, triples: [] };
              nodes.set(iri, treeNode(iri, object, positionOf(graph), context));
            }
          }
          const nodeOf = (iri: string) => {
            const node = nodes.get(iri);
            if (node === undefined) {
              throw new Error(`No tree node for ${iri}`);
            }
            return node;
          };
          const order = treeOrder(nodes, folderOf);

          const ordered = order.filter((iri) => matchedIris.has(iri));
          // At most the limit, the first in this order after the offset. The folders of the tree
          // that shows them: those above the matches answered and those among them, or every
          // folder.
          const offset = criteria.offset ?? 0;
          const answered = ordered.slice(offset, offset + (criteria.limit ?? DEFAULT_SEARCH_LIMIT));
          const shown = new Set([...answered, ...answered.flatMap((iri) => pathOf(iri))]);
          const withPath = (iri: string) => ({
            ...nodeOf(iri).node,
            path: pathOf(iri).map((folder) => archiIdOf(model, folder) ?? ''),
          });
          return {
            matches: answered.map(withPath),
            total: ordered.length,
            folders: order
              .filter(
                (iri) =>
                  objects.get(iri)?.eClass === 'Folder' && (filter.allFolders || shown.has(iri)),
              )
              .map(withPath),
          };
        });
      }),

    find: (modelId, criteria) =>
      guarded(() =>
        consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          const [own, groupGraphs, profiles] = await Promise.all([
            subjectTriples(model),
            Promise.all(
              treeGroups().map((classes) =>
                search([
                  { predicate: RDF_TERMS.model, objects: [iriObject(model)] },
                  {
                    predicate: RDF_TERMS.type,
                    objects: classes.map((name) => iriObject(classIri(name))),
                  },
                ]),
              ),
            ),
            profilesOf(model),
          ]);
          if (!isModel(own)) {
            throw new ModelReadError('ModelNotFound', `No model ${modelId} is stored`);
          }
          const graphs = groupGraphs.flat();
          const objects = shallow(model, graphs);
          const graphBySubject = new Map(graphs.map((graph) => [graph.subject, graph]));
          const { folderOf, pathOf } = folderPaths(objects, graphBySubject);
          // Every node of the tree, with the texts that order it.
          const folderIris = [...objects]
            .filter(([, object]) => object.eClass === 'Folder')
            .map(([iri]) => iri);
          const expressions = expressionsAmong(await featuresOf(folderIris));
          const nearestExpression = (iri: string): string | undefined => {
            const visited = new Set<string>();
            for (let folder = folderOf(iri); folder !== undefined; folder = folderOf(folder)) {
              if (visited.has(folder)) {
                return undefined;
              }
              visited.add(folder);
              if (expressions.has(folder)) {
                return expressions.get(folder);
              }
            }
            return undefined;
          };
          const rendered =
            expressions.size === 0
              ? undefined
              : await folderRenderedTexts(
                  model,
                  new Map([...objects].filter(([, object]) => object.eClass !== 'Folder')),
                  nearestExpression,
                  new Map(
                    folderIris.flatMap((iri) => {
                      const folder = objects.get(iri);
                      return folder === undefined ? [] : [[iri, folder] as const];
                    }),
                  ),
                  folderOf,
                  profiles.values(),
                  undefined,
                );
          const context: NodeContext = {
            labels: new Map(
              [...objects.values()].map((object) => [text(object, 'id'), endOf(object)]),
            ),
            profiles: profileNames(profiles),
            ...(rendered === undefined ? {} : { rendered }),
          };
          const nodes = new Map<string, ReturnType<typeof treeNode>>();
          for (const [iri, object] of objects) {
            const graph = graphBySubject.get(iri) ?? { subject: iri, triples: [] };
            nodes.set(iri, treeNode(iri, object, positionOf(graph), context));
          }
          // The model first, then its tree, as Archi's find walks the tree from the model down.
          const summary = summaryOf(modelId, model, own);
          const candidates: FindMatch[] = [
            {
              id: modelId,
              kind: 'model',
              type: 'ArchimateModel',
              name: summary.name,
              text: summary.name,
              path: [],
            },
            ...treeOrder(nodes, folderOf).flatMap((iri): FindMatch[] => {
              const node = nodes.get(iri)?.node;
              return node === undefined
                ? []
                : [
                    {
                      id: node.id,
                      kind: node.kind,
                      type: node.type,
                      name: node.name,
                      text: node.text,
                      ...(node.folderType === undefined ? {} : { folderType: node.folderType }),
                      path: pathOf(iri).map((folder) => archiIdOf(model, folder) ?? ''),
                    },
                  ];
            }),
          ];
          const options = {
            caseSensitive: criteria.matchCase,
            wholeWord: criteria.wholeWord,
            includeFolders: criteria.folders,
            includeRelations: criteria.relations,
          };
          const matches = (candidate: FindMatch) =>
            matchesInTree(candidate, criteria.text, options);
          const all = candidates.filter(matches);
          const next =
            criteria.from === null
              ? undefined
              : findNext(candidates, matches, criteria.from, {
                  forward: !criteria.backward,
                  wrap: false,
                });
          return {
            matches: all.slice(0, criteria.limit ?? DEFAULT_SEARCH_LIMIT),
            total: all.length,
            ...(next === undefined ? {} : { next }),
          };
        }),
      ),

    treePath: (modelId, objectId) =>
      guarded(() =>
        consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          const graphs = await resourcesById(model, [objectId]);
          const objects = shallow(model, graphs);
          const graph = graphs.find((each) => {
            const object = objects.get(each.subject);
            return object !== undefined && TREE_CLASSES.includes(object.eClass);
          });
          const object = graph === undefined ? undefined : objects.get(graph.subject);
          if (graph === undefined || object === undefined) {
            await assertModel(model, modelId);
            throw new ModelReadError(
              'ObjectNotFound',
              `No folder, concept, or view ${objectId} in model ${modelId}`,
            );
          }
          // Up through the folders above it, one read per level, to the model.
          const path: string[] = [];
          let container = valueOf(graph, RDF_TERMS.container);
          while (container !== undefined && container !== model && !path.includes(container)) {
            path.unshift(container);
            container = (await subjectTriples(container)).find(
              (triple) => triple.predicate === RDF_TERMS.container,
            )?.object;
          }
          return {
            id: objectId,
            kind: kindOf(object.eClass),
            path: path.map((folder) => archiIdOf(model, folder) ?? ''),
          };
        }),
      ),

    image: (modelId, path) =>
      guarded(async () => {
        const model = modelIriOf(modelId);
        const triples = await subjectTriples(imageIri(model, path));
        const isImage = triples.some(
          (triple) => triple.predicate === RDF_TERMS.type && triple.object === RDF_TERMS.imageClass,
        );
        if (!isImage) {
          await assertModel(model, modelId);
          throw new ModelReadError('ImageNotFound', `No image ${path} in model ${modelId}`);
        }
        // Stored as its bytes in hexadecimal, or as its SVG source (to-triples.ts of model-rdf).
        const data = triples.find((triple) => triple.predicate === RDF_TERMS.imageData)?.object;
        const source = triples.find((triple) => triple.predicate === RDF_TERMS.imageSvg)?.object;
        const bytes =
          data !== undefined ? fromHex(data) : source !== undefined ? svgBytes(source) : undefined;
        if (bytes === undefined) {
          throw new ModelReadError(
            'StoredModelInvalid',
            `The stored image ${path} of model ${modelId} has no readable bytes`,
          );
        }
        return { path, bytes };
      }),

    propertyKeys: (modelId) =>
      guarded(() =>
        consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          const graphs = await search([
            { predicate: RDF_TERMS.model, objects: [iriObject(model)] },
            { predicate: RDF_TERMS.type, objects: [iriObject(classIri('Property'))] },
          ]);
          if (graphs.length === 0) {
            await assertModel(model, modelId);
          }
          // As Archi's SearchWidget lists them: each key once, when it is more than white space,
          // sorted ignoring case.
          const keys = new Set<string>();
          for (const graph of graphs) {
            const key = valueOf(graph, PREDICATES.key);
            if (key !== undefined && javaTrim(key) !== '') {
              keys.add(key);
            }
          }
          return { keys: [...keys].sort(compareToIgnoreCase) };
        }),
      ),

    propertyKeyUsage: (modelId) =>
      guarded(() =>
        consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          const graphs = await search([
            { predicate: RDF_TERMS.model, objects: [iriObject(model)] },
            { predicate: RDF_TERMS.type, objects: [iriObject(classIri('Property'))] },
          ]);
          if (graphs.length === 0) {
            await assertModel(model, modelId);
          }
          // Every user property under its exact key (an empty key is not stored), the model's
          // metadata entries aside (core's propertyKeyUsage).
          const metadata = metadataIri(model);
          const counts = new Map<string, number>();
          for (const graph of graphs) {
            if (valueOf(graph, RDF_TERMS.container) !== metadata) {
              const key = valueOf(graph, PREDICATES.key) ?? '';
              counts.set(key, (counts.get(key) ?? 0) + 1);
            }
          }
          return {
            items: [...counts]
              .map(([key, count]) => ({ key, count }))
              .sort((a, b) => comparePropertyKeys(a.key, b.key)),
          };
        }),
      ),

    propertyValues: (modelId, key) =>
      guarded(() =>
        consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          // A key is stored as a literal, which a search finds exactly; an empty key is not
          // stored, so its properties are those without one.
          const graphs = await search([
            { predicate: RDF_TERMS.model, objects: [iriObject(model)] },
            { predicate: RDF_TERMS.type, objects: [iriObject(classIri('Property'))] },
            ...(key === '' ? [] : [{ predicate: PREDICATES.key, objects: [idObject(key)] }]),
          ]);
          if (graphs.length === 0) {
            await assertModel(model, modelId);
          }
          // As Archi's UserPropertiesSection offers them: each value once, when it is more than
          // white space, sorted ignoring case, at most MAX_SUGGESTIONS.
          const values = new Set<string>();
          for (const graph of graphs) {
            if (values.size >= MAX_SUGGESTIONS) {
              break;
            }
            const value = valueOf(graph, PREDICATES.value);
            if ((valueOf(graph, PREDICATES.key) ?? '') === key && value !== undefined) {
              if (javaTrim(value) !== '') {
                values.add(value);
              }
            }
          }
          return { values: [...values].sort(compareToIgnoreCase) };
        }),
      ),

    snapshot: (modelId, viewId, components) =>
      guarded(() =>
        consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          const { object, referenceGraphs, profiles } = await loadView(model, modelId, viewId);
          // The concepts in full: their own triples and what they contain (properties, features).
          const conceptGraphs = referenceGraphs.filter((graph) =>
            graph.triples.some(
              (triple) =>
                triple.predicate === RDF_TERMS.type &&
                CLASS_BY_IRI.get(triple.object)?.[1].iriKind === 'concept',
            ),
          );
          const subjects = conceptGraphs.map((graph) => graph.subject);
          const contained = subjects.length === 0 ? [] : await contentsOf(subjects);
          const concepts = new Map(
            [
              ...triplesToObjects(
                toRdf([...triplesOf(conceptGraphs), ...triplesOf(contained)]),
                model,
                subjects,
              ).values(),
            ].map((concept) => [text(concept, 'id'), concept as unknown as AnyArchimateConcept]),
          );
          const byId = new Map(
            [...profiles.values()].map((profile) => [
              text(profile, 'id'),
              profile as unknown as ModelProfile,
            ]),
          );
          const snapshot = copySnapshot(
            object as unknown as AnyDiagramModel,
            components,
            (id) => concepts.get(id),
            (id) => byId.get(id),
          );
          return {
            model: modelId,
            viewClass: snapshot.viewClass,
            objects: snapshot.objects.map((item) => fields(item as unknown as ModelObject)),
            connections: snapshot.connections.map((item) => fields(item as unknown as ModelObject)),
            concepts: snapshot.concepts.map((item) => fields(item as unknown as ModelObject)),
            profiles: snapshot.profiles.map((item) => fields(item as unknown as ModelObject)),
          };
        }),
      ),

    versions: (modelId, ids) =>
      guarded(() =>
        consistent(modelId, async () => {
          const model = modelIriOf(modelId);
          const kinds = new Map<
            string,
            { readonly kind: VersionKind; readonly graph: SubjectGraph }
          >();
          for (const graph of await resourcesById(model, ids)) {
            const id = valueOf(graph, PREDICATES.archiId);
            const kind = versionKindOf(graph);
            if (id !== undefined && kind !== undefined) {
              kinds.set(id, { kind, graph });
            }
          }
          if (kinds.size === 0) {
            await assertModel(model, modelId);
          }
          // The resources that the objects own without an Archi ID: properties and features.
          const subjects = [...kinds.values()].map(({ graph }) => graph.subject);
          const owned = await searchByObjects(
            [{ predicate: RDF_TERMS.type, objects: OWNED_CLASSES.map(iriObject) }],
            RDF_TERMS.container,
            subjects.map(iriObject),
          );
          const ownedTriples = triplesOf(owned);
          // The names from the same triples as the versions.
          const objects = shallow(
            model,
            [...kinds.values()].map(({ graph }) => graph),
          );
          const items: VersionsResponse['items'] = [];
          const missing: string[] = [];
          for (const id of new Set(ids)) {
            const found = kinds.get(id);
            if (found === undefined) {
              missing.push(id);
            } else {
              const object = objects.get(found.graph.subject);
              items.push({
                target: { kind: found.kind, id },
                version: storedVersion(found.graph.subject, [
                  ...found.graph.triples,
                  ...ownedTriples,
                ]),
                name: object === undefined ? '' : text(object, 'name'),
              });
            }
          }
          return { items, missing };
        }),
      ),
  };
}

/** Archi offers at most this many suggestions for a key or value (MAX_ITEMS_COMBO). */
const MAX_SUGGESTIONS = 20_000;

type VersionKind = VersionsResponse['items'][number]['target']['kind'];

/**
 * Whether a resource is a folder, concept, view, diagram component, or specialization, the objects
 * that an operation versions.
 */
function versionKindOf(graph: SubjectGraph): VersionKind | undefined {
  for (const triple of graph.triples) {
    if (triple.predicate === RDF_TERMS.type) {
      const kind = CLASS_BY_IRI.get(triple.object)?.[1].iriKind;
      if (
        kind === 'folder' ||
        kind === 'concept' ||
        kind === 'view' ||
        kind === 'component' ||
        kind === 'profile'
      ) {
        return kind;
      }
    }
  }
  return undefined;
}

/**
 * The version of every diagram component among the graphs of a view (ADR-0014): a component's own
 * triples with those of what it owns without an Archi ID (its bendpoints, features, and
 * properties), as `GET .../versions` answers them. The owner of an owned resource is the nearest
 * IRI above it with an Archi ID.
 */
function componentVersions(model: string, graphs: readonly SubjectGraph[]): Record<string, string> {
  const owned = new Map<string, StoredTriple[]>();
  const components: SubjectGraph[] = [];
  for (const graph of graphs) {
    if (archiIdOf(model, graph.subject) !== undefined) {
      if (versionKindOf(graph) === 'component') {
        components.push(graph);
      }
      continue;
    }
    const owner = archiIdOwnerOf(model, graph.subject);
    if (owner === undefined) {
      continue;
    }
    const triples = owned.get(owner) ?? [];
    triples.push(...graph.triples);
    owned.set(owner, triples);
  }
  const versions: Record<string, string> = {};
  for (const graph of components) {
    const id = archiIdOf(model, graph.subject);
    if (id !== undefined) {
      versions[id] = storedVersion(graph.subject, [
        ...graph.triples,
        ...(owned.get(graph.subject) ?? []),
      ]);
    }
  }
  return versions;
}

const CONCEPT_TYPES: ReadonlySet<string> = new Set([...ELEMENT_TYPES, ...RELATIONSHIP_TYPES]);

/** The criteria of a search, checked and ready to apply as Archi's `SearchFilter` applies them. */
function filterOf(criteria: SearchCriteria) {
  const searchText = criteria.text ?? '';
  const hasText = searchText.length > 0;
  const where = new Set(criteria.in ?? ['name']);
  const filterName = where.has('name') && hasText;
  const filterDocumentation = where.has('documentation') && hasText;
  const filterPropertyValues = where.has('properties') && hasText;
  const propertyKeys = new Set(criteria.propertyKeys ?? []);
  const types = new Set(criteria.types ?? []);
  const specializations = new Set(criteria.specializations ?? []);
  const views = criteria.views === true;
  for (const type of types) {
    if (!CONCEPT_TYPES.has(type)) {
      throw new ModelReadError('InvalidSearch', `Unknown concept type ${type}`);
    }
  }
  const matchCase = criteria.matchCase === true;
  const regex =
    criteria.regex === true && hasText ? compileRegex(searchText, matchCase) : undefined;
  const filterConcepts = types.size > 0 || specializations.size > 0 || views;
  const filterText =
    filterName || filterDocumentation || propertyKeys.size > 0 || filterPropertyValues;
  if (!filterConcepts && !filterText) {
    throw new ModelReadError(
      'InvalidSearch',
      'A search needs a text, property keys, concept types, specializations, or views',
    );
  }
  const needle = matchCase ? searchText : searchText.toLowerCase();
  const matchesString = (value: string) =>
    value.length > 0 &&
    (regex === undefined
      ? (matchCase ? value : value.toLowerCase()).includes(needle)
      : regex.matcher(value).find());

  return {
    types,
    views,
    allFolders: criteria.allFolders === true,
    /** Whether properties have to be read. */
    properties: propertyKeys.size > 0 || filterPropertyValues,
    matches(object: ModelObject, properties: readonly { key: string; value: string }[]): boolean {
      let show = true;
      if (filterConcepts) {
        show =
          types.has(object.eClass) ||
          (specializations.size > 0 &&
            ids(object, 'profiles').some((id) => specializations.has(id))) ||
          (views && kindOf(object.eClass) === 'view');
      }
      if (filterText) {
        show &&=
          (filterName && matchesString(text(object, 'name'))) ||
          (filterDocumentation && matchesString(text(object, 'documentation'))) ||
          ((propertyKeys.size > 0 || filterPropertyValues) && matchesProperty(properties));
      }
      return show;
    },
  };

  function matchesProperty(properties: readonly { key: string; value: string }[]): boolean {
    for (const property of properties) {
      if (propertyKeys.size > 0) {
        // Archi decides on the first property with a chosen key.
        if (propertyKeys.has(property.key)) {
          return filterPropertyValues ? matchesString(property.value) : true;
        }
      } else if (matchesString(property.value)) {
        return true;
      }
    }
    return false;
  }
}

/**
 * The text of a search as a regular expression, matched anywhere in a value as Archi's `find`
 * does. RE2 matches in linear time, so no expression can hold the app-api up; it has no
 * backreferences and lookaround, which Java's regular expressions have.
 */
function compileRegex(text: string, matchCase: boolean): RE2JS {
  try {
    // Checked without flags first, so that a refusal quotes the expression as it was typed.
    RE2JS.compile(text);
    return RE2JS.compile(text, matchCase ? 0 : RE2JS.CASE_INSENSITIVE);
  } catch (error: unknown) {
    throw new ModelReadError(
      'InvalidSearch',
      `Invalid regular expression: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
