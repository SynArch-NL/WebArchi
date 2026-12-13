// Label expressions: the text of a diagram component, or of a concept or view in the model tree,
// from an expression such as `${name} (${type})`. Ported from Archi (MIT, THIRD_PARTY_NOTICES.md),
// in com.archimatetool.editor/…/ui/textrender/:
//   TextRenderer           render, renderWithExpression, getFormatExpression,
//                          getFormatExpressionFromAncestorFolder, isSupportedObject, the escapes,
//                          and the limit on recursion
//   AbstractTextRenderer   getActualObject, getObjectFromPrefix
//   ITextRenderer          the prefixes
//   NameRenderer, DocumentationRenderer, TypeRenderer, SpecializationRenderer, PropertiesRenderer,
//   TextContentRenderer, RelationshipRenderer, ViewpointRenderer, IfRenderer, WordWrapRenderer
//
// Java's behaviour is kept where it shows: each renderer finds its expressions in the text that it
// was given and replaces every occurrence of each found expression in the text so far; the
// renderers run in Archi's order until the text no longer changes; `isBlank` and `trim` are Java's.
// Documentation is Markdown in Archi; its conversion to text is the caller's
// (`LabelOptions.documentationText`), so that this module needs no Markdown parser.

import { javaTrim } from './java-strings.ts';
import {
  CONTENT,
  DOCUMENTATION,
  FILTERED_PROPERTIES,
  IF_THEN,
  IF_THEN_ELSE,
  NAME,
  NVL,
  PROPERTIES,
  PROPERTIES_VALUES,
  PROPERTY_VALUE,
  SPECIALIZATION,
  TYPE,
  WORD_WRAP,
} from './label-patterns.ts';
import { defaultName } from './tree.ts';
import { isRelationshipType, isSubtypeOf } from './metamodel.ts';
import type { ModelIndex } from './model.ts';
import type { ModelObject } from './generated/model-types.ts';
import { getViewpoint } from './viewpoints.ts';

/** The feature that holds an object's label expression (`TextRenderer.FEATURE_NAME`). */
export const LABEL_EXPRESSION = 'labelExpression';

/**
 * What label expressions reach around the object they render: the model, objects by ID, the
 * container of an object, and the relationships of a concept.
 */
export interface LabelContext {
  /** The model that the objects belong to; without one, `$model` renders nothing. */
  readonly model?: ModelObject;
  /** An object with an ID: a concept, folder, view, diagram component, or profile. */
  byId(id: string): ModelObject | undefined;
  /** The object that contains an object (its `eContainer`), if it is known. */
  parentOf(object: ModelObject): ModelObject | undefined;
  /**
   * The relationships with the concept as their source or target, in model order. A read asks for
   * each concept and end at most once, and its renderers keep what they found through the context
   * (issue #501), so a context stands for one state of the model and should answer from an index
   * (`relationshipEnds`), not by a search of every relationship.
   */
  relationships(concept: ModelObject, end: 'source' | 'target'): readonly ModelObject[];
}

export interface LabelOptions {
  /**
   * The plain text of documentation in Markdown, as Archi's `MarkdownConverter.toText` gives it.
   * Without it, documentation is used as it is.
   */
  readonly documentationText?: (markdown: string) => string;
  /** Counts the work of the rendering, for tests and measurements (issue #484). */
  readonly work?: LabelWork;
  /**
   * The work that the labels of one read share (`labelBudget`): a label rendered after the read
   * has spent it gives `LABEL_ERROR` (issue #484's second review).
   */
  readonly budget?: LabelBudget;
  /**
   * How long the text may grow while it renders, below `LABEL_RENDER_LENGTH` (issue #484's third
   * review): for a label of which only its start is shown, such as one in the app-api's model
   * tree. Its work is bounded in proportion (`LABEL_WORK_PER_CHARACTER`).
   */
  readonly renderLength?: number;
}

type Fields = Readonly<Record<string, unknown>>;

const fields = (object: ModelObject): Fields => object as unknown as Fields;

function text(object: ModelObject, name: string): string {
  const value = fields(object)[name];
  return typeof value === 'string' ? value : '';
}

function ids(object: ModelObject, name: string): string[] {
  const value = fields(object)[name];
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
}

/** Whether an object is of a class or one of its subclasses. */
const isA = (object: ModelObject, type: string): boolean => isSubtypeOf(object.eClass, type);

/** Whether there is an object, of a class or one of its subclasses. */
const is = (object: ModelObject | undefined, type: string): object is ModelObject =>
  object !== undefined && isA(object, type);

/** An object's label expression (`getFormatExpression`), if it has one. */
export function labelExpressionOf(object: ModelObject): string | undefined {
  const features = fields(object).features;
  if (!Array.isArray(features)) {
    return undefined;
  }
  for (const feature of features as readonly { name?: unknown; value?: unknown }[]) {
    if (feature.name === LABEL_EXPRESSION && typeof feature.value === 'string') {
      return feature.value;
    }
  }
  return undefined;
}

/**
 * The label expression of the nearest folder above an object that has one
 * (`getFormatExpressionFromAncestorFolder`): the expression that the model tree renders a concept
 * or view with.
 */
export function ancestorFolderExpression(
  object: ModelObject,
  context: LabelContext,
): string | undefined {
  let parent = context.parentOf(object);
  while (is(parent, 'Folder')) {
    const expression = labelExpressionOf(parent);
    if (expression !== undefined) {
      return expression;
    }
    parent = context.parentOf(parent);
  }
  return undefined;
}

/** Whether an object can have a label expression (`isSupportedObject`). */
export function supportsLabelExpression(object: ModelObject, context: LabelContext): boolean {
  if (object.eClass === 'DiagramModelArchimateObject') {
    return actualObject(object, context)?.eClass !== 'Junction';
  }
  return (
    object.eClass === 'DiagramModelArchimateConnection' ||
    object.eClass === 'DiagramModelNote' ||
    object.eClass === 'DiagramModelGroup' ||
    object.eClass === 'DiagramModelReference' ||
    isA(object, 'DiagramModelConnection') ||
    object.eClass === 'Folder'
  );
}

/** The concept of a diagram component, or the view of a view reference (`getActualObject`). */
function actualObject(
  object: ModelObject | undefined,
  context: LabelContext,
): ModelObject | undefined {
  if (object === undefined) {
    return undefined;
  }
  if (object.eClass === 'DiagramModelArchimateObject') {
    const id = text(object, 'archimateElement');
    return id === '' ? undefined : context.byId(id);
  }
  if (object.eClass === 'DiagramModelArchimateConnection') {
    const id = text(object, 'archimateRelationship');
    return id === '' ? undefined : context.byId(id);
  }
  if (object.eClass === 'DiagramModelReference') {
    const id = text(object, 'referencedModel');
    return id === '' ? undefined : context.byId(id);
  }
  return object;
}

/** The view of a diagram component; a view is its own (`getDiagramModel`). */
function diagramModelOf(object: ModelObject, context: LabelContext): ModelObject | undefined {
  let current: ModelObject | undefined = object;
  while (current !== undefined && !isA(current, 'DiagramModel')) {
    current = context.parentOf(current);
  }
  return current;
}

const byIdOf = (context: LabelContext, id: string) => (id === '' ? undefined : context.byId(id));

/** A failure that Java meets as a null pointer, which renders as Archi's error text. */
function missing(what: string): never {
  throw new Error(`The label expression reaches a missing ${what}`);
}

/** The object that a prefix refers to from an object (`getObjectFromPrefix`). */
function objectFromPrefix(
  object: ModelObject,
  prefix: string | undefined,
  context: LabelContext,
  rendering: Rendering,
): ModelObject | undefined {
  const actual = actualObject(object, context);
  if (prefix === undefined) {
    return actual;
  }
  if (prefix === 'model') {
    return context.model;
  }
  if (prefix === 'view' && isA(object, 'DiagramModelComponent')) {
    return diagramModelOf(object, context);
  }
  if (prefix === 'mfolder') {
    if (actual === undefined) {
      return missing('concept');
    }
    const folder = context.parentOf(actual);
    if (is(folder, 'Folder')) {
      return folder;
    }
  }
  if (prefix === 'vfolder' && isA(object, 'DiagramModelComponent')) {
    const view = diagramModelOf(object, context);
    return view === undefined ? undefined : context.parentOf(view);
  }
  if (prefix === 'parent') {
    return actualObject(context.parentOf(object), context);
  }
  if (prefix === 'source' && isA(object, 'DiagramModelConnection')) {
    return actualObject(byIdOf(context, text(object, 'source')), context);
  }
  if (prefix === 'target' && isA(object, 'DiagramModelConnection')) {
    return actualObject(byIdOf(context, text(object, 'target')), context);
  }
  if (prefix.endsWith(':source') && isA(object, 'Connectable')) {
    const kind = prefix.replaceAll(':source', '');
    // A connection in the view first, then a relationship in the model.
    for (const id of ids(object, 'targetConnections')) {
      lookedAt(rendering, 1);
      const connection = byIdOf(context, id);
      if (connection === undefined) {
        continue;
      }
      if (classOf(actualObject(connection, context)).includes(kind)) {
        return actualObject(byIdOf(context, text(connection, 'source')), context);
      }
    }
    if (actual !== undefined && isConcept(actual)) {
      const relationship = relationshipOfKind(actual, 'target', kind, context, rendering);
      return relationship === undefined ? undefined : byIdOf(context, text(relationship, 'source'));
    }
  } else if (prefix.endsWith(':target') && isA(object, 'Connectable')) {
    const kind = prefix.replaceAll(':target', '');
    for (const connection of connectionsFrom(object)) {
      lookedAt(rendering, 1);
      if (classOf(actualObject(connection, context)).includes(kind)) {
        return actualObject(byIdOf(context, text(connection, 'target')), context);
      }
    }
    if (actual !== undefined && isConcept(actual)) {
      const relationship = relationshipOfKind(actual, 'source', kind, context, rendering);
      return relationship === undefined ? undefined : byIdOf(context, text(relationship, 'target'));
    }
  }
  return undefined;
}

/**
 * The relationships of a concept at one end, by their lower-case class: the first of each class,
 * in model order (issue #501). Map order is the order in which each class first comes, so the
 * first class that holds a kind gives the first relationship of that kind.
 */
type RelationshipClasses = ReadonlyMap<string, ModelObject>;

/**
 * The classes of the relationships of each concept and end that the renderers looked at, per
 * context: a read renders its labels with one context, so each concept's relationships are looked
 * at once per read and end, whatever its labels and their prefixes (issue #501).
 */
const relationshipClasses = new WeakMap<
  LabelContext,
  Record<'source' | 'target', Map<string, RelationshipClasses>>
>();

/**
 * The first relationship in model order with the concept at the end, whose class holds the kind of
 * a connection prefix (`getObjectFromPrefix`), found through the classes of the concept's
 * relationships, which are made once per context and counted as work (issue #501).
 */
function relationshipOfKind(
  concept: ModelObject,
  end: 'source' | 'target',
  kind: string,
  context: LabelContext,
  rendering: Rendering,
): ModelObject | undefined {
  let byEnd = relationshipClasses.get(context);
  if (byEnd === undefined) {
    byEnd = { source: new Map(), target: new Map() };
    relationshipClasses.set(context, byEnd);
  }
  const id = text(concept, 'id');
  let classes = byEnd[end].get(id);
  if (classes === undefined) {
    const relationships = context.relationships(concept, end);
    lookedAt(rendering, relationships.length);
    const made = new Map<string, ModelObject>();
    for (const relationship of relationships) {
      const name = relationship.eClass.toLowerCase();
      if (!made.has(name)) {
        made.set(name, relationship);
      }
    }
    classes = made;
    byEnd[end].set(id, classes);
  }
  lookedAt(rendering, classes.size);
  for (const [name, relationship] of classes) {
    if (name.includes(kind)) {
      return relationship;
    }
  }
  return undefined;
}

/**
 * The relationships of a model or a read by the ID of the concept at each end, in the order given,
 * for `LabelContext.relationships` (issue #501): made once, on the first question, so that each
 * question takes the time of its answer, not of every relationship.
 */
export function relationshipEnds(
  relationships: Iterable<ModelObject>,
): (concept: ModelObject, end: 'source' | 'target') => readonly ModelObject[] {
  let ends: Record<'source' | 'target', Map<string, ModelObject[]>> | undefined;
  return (concept, end) => {
    if (ends === undefined) {
      const made = {
        source: new Map<string, ModelObject[]>(),
        target: new Map<string, ModelObject[]>(),
      };
      for (const relationship of relationships) {
        for (const at of ['source', 'target'] as const) {
          const id = text(relationship, at);
          const list = made[at].get(id);
          if (list === undefined) {
            made[at].set(id, [relationship]);
          } else {
            list.push(relationship);
          }
        }
      }
      ends = made;
    }
    return ends[end].get(text(concept, 'id')) ?? [];
  };
}

/**
 * The object that a prefix refers to from the object of a rendering, found once per label: the
 * renderers ask for it with every distinct match (issue #484).
 */
function targetOf(
  object: ModelObject,
  prefix: string | undefined,
  context: LabelContext,
  rendering: Rendering,
): ModelObject | undefined {
  const key = prefix ?? '';
  if (rendering.targets.has(key)) {
    return rendering.targets.get(key);
  }
  if (rendering.counted !== undefined) {
    rendering.counted.prefixes = (rendering.counted.prefixes ?? 0) + 1;
  }
  spendRead(rendering, PREFIX_WORK);
  const target = objectFromPrefix(object, prefix, context, rendering);
  rendering.targets.set(key, target);
  return target;
}

function connectionsFrom(object: ModelObject): ModelObject[] {
  const value = fields(object).sourceConnections;
  return Array.isArray(value) ? (value as ModelObject[]) : [];
}

/** The lower-case class of a connection's concept, or of the connection itself. */
function classOf(object: ModelObject | undefined): string {
  return object === undefined ? missing('relationship') : object.eClass.toLowerCase();
}

const isConcept = (object: ModelObject) => isA(object, 'ArchimateConcept');

/**
 * How long the text of a label may grow while it renders, in UTF-16 code units (issue #484,
 * ADR-0022): beyond it the text is cut, so that an expression that repeats a long value, or a value
 * that holds the expression again, cannot make a text of megabytes. Above `LABEL_LENGTH`, so that a
 * long value inside `${if:…}` or `${wordwrap:…}` still renders whole up to this length.
 */
export const LABEL_RENDER_LENGTH = 100_000;
/** How much of a label's text is shown, in UTF-16 code units with the cut's mark (issue #484). */
export const LABEL_LENGTH = 10_000;
/** The mark at the end of a label whose text was cut. */
export const LABEL_CUT = '\u2026';
/**
 * The work that one label may take, per character of its render length (issue #484): a label beyond
 * it gives `LABEL_ERROR`. Work is counted in characters that the renderers scan and build over all
 * the passes, and each match that a scan finds counts as more (`MATCH_WORK`); the properties that a
 * label reads count against the read's budget only (`PROPERTY_WORK`). Each scan of a text, and each
 * value that a scan expands, reads at most the render length and a little more, and each build
 * stops there, so a label that ends, in the few passes that it takes, stays well within it, also at
 * the bound. A text whose values make it longer than the bound again and again can reach it, and so
 * can a single pass whose steps each expand to the bound: in Java's sequence the steps of a value
 * that holds itself twice double every pass, and at the fourth pass some 2,000 steps of about 12,000
 * characters spend the whole of it in a few milliseconds (issue #484's fifth review).
 */
export const LABEL_WORK_PER_CHARACTER = 320;
/**
 * The work of a label at `LABEL_RENDER_LENGTH`: 32 million characters. The review's chain of 6,000
 * distinct matches through nine passes counts some 29 million and took about 50 ms.
 */
export const LABEL_WORK = LABEL_WORK_PER_CHARACTER * LABEL_RENDER_LENGTH;
/**
 * The work of a match that a scan finds, in characters (issue #484's third review): a match costs
 * more than a character, as it is looked up, replaced, and expanded, so that a read of labels full
 * of matches counts about the time that a read of plain text takes.
 */
export const MATCH_WORK = 128;
/**
 * The work of a property that a label reads, in characters (issue #484's third review), counted
 * against the read's budget only and not against the label's own bound (its fourth review).
 */
export const PROPERTY_WORK = 128;
/**
 * The work of a relationship or a connection that a connection prefix looks at, in characters
 * (issue #501), counted against the read's budget only, as the properties are: a concept's
 * relationships are looked at once per read, whichever label asks first.
 */
export const RELATIONSHIP_WORK = 128;
/**
 * The work of a pass of the renderers over a label, in characters, besides the characters that
 * they scan (issue #501's review): each pass runs a dozen scans and the setup of a label, which
 * take some microseconds whatever the text, so that a short label took 12 to 60 times the time of
 * its characters. Counted against the read's budget only, as the properties are.
 */
export const PASS_WORK = 1_024;
/**
 * The work of finding the object that a prefix refers to, in characters, once per prefix and label
 * (issue #501's review): the lookup of `$model`, `$view`, a folder, or a connection prefix takes
 * about a microsecond besides the relationships that it looks at (`RELATIONSHIP_WORK`). Counted
 * against the read's budget only.
 */
export const PREFIX_WORK = 512;
/**
 * The work that the labels of one read may take together (issue #484's second and third reviews),
 * in the characters of `LABEL_WORK`. The labels of a view, each within its own bound, would
 * otherwise take that bound once per label, on the thread that answers every other request: 200
 * labels of the review's chain took 14 s, and within this budget take about 2.5 s. The
 * relationships that the connection prefixes look at count too (`RELATIONSHIP_WORK`, issue #501),
 * each once per read, and so do the passes of a label and the lookups of its prefixes
 * (`PASS_WORK`, `PREFIX_WORK`, issue #501's review), and the patterns of the renderers match in
 * time linear in the text that they scan (`label-patterns.ts`, issue #500), so that the count
 * follows the time of every kind of label measured: plain text, `${wordwrap:…}`, many matches,
 * properties, `$model` and `$view`, each connection prefix, and a concept without relationships
 * take 0.5 to 1.8 ns per character counted. Before that review, short labels took 3 to 90 ns per
 * character counted, and 200,000 figures with every connection prefix spent a billion in 4.2 s.
 * So the budget is 1.5 billion (issue #501's second review), where it was a billion: a read that
 * spends it takes 1.5 to 2.6 s, and a legitimate large read keeps a margin. 10,000 labels of a
 * name and a documentation of 2,000 characters take some 450 million (0.3 s, a margin of three),
 * 20,000 labels of the model tree with a documentation of 300 characters some 190 million (0.2 s,
 * a margin of seven), and 10,000 labels of the model tree that show a documentation of 2,000
 * characters three times some 980 million (0.6 s, a margin of 1.5), which took all but 2% of a
 * billion. The labels of a read meet it in the order in which they render; a label rendered after
 * the read has spent it gives `LABEL_ERROR`.
 */
export const LABEL_READ_WORK = 1_500_000_000;

/** The work that is left for the labels of one read. */
export interface LabelBudget {
  remaining: number;
}

/** A new budget of `LABEL_READ_WORK` for the labels of one read. */
export function labelBudget(): LabelBudget {
  return { remaining: LABEL_READ_WORK };
}

/** What the rendering of labels did, counted for tests and measurements (issue #484). */
export interface LabelWork {
  /** The characters that the renderers scanned and built. */
  characters: number;
  /** The properties that the renderers read, each once per object and label. */
  properties: number;
  /**
   * The relationships and connections that the connection prefixes looked at (issue #501): each
   * relationship of a concept once per read and end, and the classes of a concept's relationships
   * and a figure's connections in the view at each lookup. Counted when it is given.
   */
  relationships?: number;
  /** The passes of the renderers over the labels (`PASS_WORK`, issue #501's review). */
  passes?: number;
  /** The prefixes whose object the labels looked up, each once per label (`PREFIX_WORK`). */
  prefixes?: number;
}

/** Splits text into the characters that a reader sees, its extended grapheme clusters. */
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
/** How far around a cut its grapheme clusters are looked for, in code units. */
const CLUSTER_WINDOW = 64;

/** The render length of a label, within 1 and `LABEL_RENDER_LENGTH` (issue #484's third review). */
function renderLengthOf(options: LabelOptions): number {
  const length = options.renderLength;
  return length === undefined || !(length < LABEL_RENDER_LENGTH)
    ? LABEL_RENDER_LENGTH
    : Math.max(1, Math.floor(length));
}

const isHighSurrogate = (unit: number) => unit >= 0xd800 && unit <= 0xdbff;
const isLowSurrogate = (unit: number) => unit >= 0xdc00 && unit <= 0xdfff;
/** Whether the code point that ends at `at` in a text is a regional indicator, half of a flag. */
const regionalIndicatorBefore = (value: string, at: number) =>
  at >= 2 && value.charCodeAt(at - 2) === 0xd83c && (value.charCodeAt(at - 1) & 0xffe0) === 0xdde0;

/**
 * Where the clusters around a cut are looked for from: `CLUSTER_WINDOW` before it, moved back off
 * the second half of a surrogate pair, and off the second indicator of a flag, as regional
 * indicators pair from the start of their run (issue #484's second review).
 */
function windowStart(value: string, length: number): number {
  let from = Math.max(0, length - CLUSTER_WINDOW);
  if (
    from > 0 &&
    isLowSurrogate(value.charCodeAt(from)) &&
    isHighSurrogate(value.charCodeAt(from - 1))
  ) {
    from -= 1;
  }
  let indicators = 0;
  for (let at = from; regionalIndicatorBefore(value, at); at -= 2) {
    indicators += 1;
  }
  return indicators % 2 === 1 ? from - 2 : from;
}

/**
 * The start of a text, at most `length` code units, ending between two grapheme clusters, so that
 * a combining mark stays with its letter and an emoji sequence or a flag stays whole (issue #484's
 * review, as the wrapping of a view's text does). A cluster longer than the window around the cut
 * is cut between code points.
 */
function startOf(value: string, length: number): string {
  if (value.length <= length) {
    return value;
  }
  const from = windowStart(value, length);
  let end = from;
  for (const { index, segment } of GRAPHEMES.segment(value.slice(from, length + CLUSTER_WINDOW))) {
    const clusterEnd = from + index + segment.length;
    if (clusterEnd > length) {
      break;
    }
    end = clusterEnd;
  }
  if (end > from || from === 0) {
    return value.slice(0, end);
  }
  return value.slice(0, isHighSurrogate(value.charCodeAt(length - 1)) ? length - 1 : length);
}

/** The work of a label went beyond `LABEL_WORK`. */
class LabelWorkExceeded extends Error {}

/** The properties of one object, by key, in their order (issue #484). */
interface PropertyIndex {
  readonly all: readonly KeyValue[];
  readonly byKey: ReadonlyMap<string, readonly string[]>;
}

/**
 * The rendering of one label (issue #484): the bound on its text, whether it was cut and whether
 * the current pass cut it, the work that it took, the documentation that it converted to text, by
 * its Markdown, the properties of each object that it read, and the object that each prefix refers
 * to, so that each is found once.
 */
interface Rendering {
  /** How long the text may grow (`LabelOptions.renderLength`). */
  readonly renderLength: number;
  /** How long a text is built before the bound cuts it: the bound and the window after it. */
  readonly buildLength: number;
  /** The work that the label may take (`LABEL_WORK_PER_CHARACTER` times its render length). */
  readonly labelWork: number;
  cut: boolean;
  passCut: boolean;
  work: number;
  readonly counted: LabelWork | undefined;
  readonly budget: LabelBudget | undefined;
  readonly documentation: Map<string, string>;
  readonly properties: Map<ModelObject, PropertyIndex>;
  readonly targets: Map<string, ModelObject | undefined>;
}

/** Starts a pass of the renderers, which has not cut the text yet. */
function startPass(rendering: Rendering): void {
  rendering.passCut = false;
  if (rendering.counted !== undefined) {
    rendering.counted.passes = (rendering.counted.passes ?? 0) + 1;
  }
  spendRead(rendering, PASS_WORK);
}

/** Counts work of a rendering, and ends a label that goes beyond `LABEL_WORK`. */
function spend(rendering: Rendering, characters: number): void {
  rendering.work += characters;
  if (rendering.work > rendering.labelWork) {
    if (rendering.counted !== undefined) {
      rendering.counted.characters += characters;
    }
    throw new LabelWorkExceeded('The label expression takes more work than its bound');
  }
  spendRead(rendering, characters);
}

/**
 * Counts work against the read's budget only, not against the label's own bound: the properties
 * that a label reads (issue #484's fourth review). An object's properties are read once per label,
 * whatever the label shows of them, so their count is the model's and not the label's: charged
 * against the bound of a tree label, which follows its render length, an object with more than
 * some 10,000 properties gave the error text in the tree where a view renders the label.
 */
function spendRead(rendering: Rendering, characters: number): void {
  if (rendering.counted !== undefined) {
    rendering.counted.characters += characters;
  }
  if (rendering.budget !== undefined) {
    rendering.budget.remaining -= characters;
    if (rendering.budget.remaining < 0) {
      throw new LabelWorkExceeded('The labels of the read take more work than their bound');
    }
  }
}

/** Counts the relationships or connections that a connection prefix looked at (issue #501). */
function lookedAt(rendering: Rendering, count: number): void {
  if (rendering.counted !== undefined) {
    rendering.counted.relationships = (rendering.counted.relationships ?? 0) + count;
  }
  spendRead(rendering, count * RELATIONSHIP_WORK);
}

/** A cut text that renders shorter than the bound still ends with the mark. */
function markCut(rendering: Rendering): void {
  rendering.cut = true;
  rendering.passCut = true;
}

/**
 * A text built so far with a part added, but no further than its build length, which the bound
 * cuts anyway: a long value costs what the label can show of it (issue #484's second review).
 */
function append(result: string, head: string, value: string, rendering: Rendering): string {
  const room = rendering.buildLength - result.length - head.length;
  const part = head + (value.length > room ? value.slice(0, Math.max(0, room)) : value);
  spend(rendering, part.length);
  return result + part;
}

/** The text within the bound of a rendering, which notes a cut. */
function bounded(value: string, rendering: Rendering): string {
  if (value.length <= rendering.renderLength) {
    return value;
  }
  markCut(rendering);
  return startOf(value, rendering.renderLength);
}

/**
 * Every occurrence of `search` in `given` replaced by `value`, as `split` and `join` do, but
 * stopping once the result passes the bound of the rendering, which is then cut.
 */
function replaceAllBounded(
  given: string,
  search: string,
  value: string,
  rendering: Rendering,
): string {
  spend(rendering, given.length);
  let at = given.indexOf(search);
  if (at < 0) {
    return given;
  }
  let result = '';
  let from = 0;
  while (at >= 0) {
    result = append(result, given.slice(from, at), value, rendering);
    from = at + search.length;
    if (result.length > rendering.renderLength) {
      return bounded(result, rendering);
    }
    at = given.indexOf(search, from);
  }
  return bounded(append(result, '', given.slice(from), rendering), rendering);
}

/**
 * A text with the matches of a renderer that it holds replaced, built once from left to right and
 * stopping once it passes the bound while rendering. `replacementOf` gives the replacement of a
 * match; a match without one (`undefined`) stays.
 */
function buildReplaced(
  given: string,
  matches: Iterable<RegExpExecArray>,
  replacementOf: (match: string) => string | undefined,
  rendering: Rendering,
): { readonly text: string; readonly replaced: boolean } {
  let result = '';
  let from = 0;
  for (const match of matches) {
    const value = replacementOf(match[0]);
    if (value === undefined) {
      continue;
    }
    result = append(result, given.slice(from, match.index), value, rendering);
    from = match.index + match[0].length;
    if (result.length > rendering.renderLength) {
      return { text: result, replaced: true };
    }
  }
  if (from === 0 && result === '') {
    return { text: given, replaced: false };
  }
  return { text: append(result, '', given.slice(from), rendering), replaced: true };
}

/** The replacement of a match with the later matches that it holds replaced in it. */
interface Expansion {
  readonly text: string;
  /** Whether it was expanded from its start only, so that the text it goes into is cut. */
  readonly partial: boolean;
}

/** An expansion that is being built, with the match that waits for a later expansion. */
interface Building {
  readonly at: number;
  readonly source: string;
  /** Where the scan for its next match starts. */
  next: number;
  waiting: RegExpExecArray | undefined;
  result: string;
  from: number;
  partial: boolean;
}

/**
 * The steps of Java's sequence of replacements in one renderer: each match of the text that has a
 * replacement, in the order of the text, with the index of its value, and the steps of each match.
 */
interface Steps {
  readonly values: readonly string[];
  /** The index in `values` of the value of each step. */
  readonly valueOf: readonly number[];
  /** The steps of each match, in their order. */
  readonly of: ReadonlyMap<string, readonly number[]>;
}

/** The first step of a match after `step`, which replaces it where step `step` brought it in. */
function stepAfter(steps: Steps, match: string, step: number): number | undefined {
  const list = steps.of.get(match);
  if (list === undefined) {
    return undefined;
  }
  let low = 0;
  let high = list.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((list[middle] ?? Infinity) <= step) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return list[low];
}

/**
 * The expansions of the replacements of one renderer's steps, each made when a build first
 * reaches it and kept (issue #484's second review): a replacement that the build of the text never
 * reaches, as it stopped at the bound before it, costs nothing. The expansion of a step holds the
 * value of its match with each match in it replaced by the expansion of the first later step of
 * that match, as Java's replacement at that step does, and a match without a later step stays; so
 * a match that the text holds again expands, where an earlier replacement brings it in, with the
 * steps after its next occurrence (issue #484's fifth review). A replacement is expanded from its
 * start only, as far as its build length (the bound and the window that the cut looks at), as the
 * bound cuts the text there anyway, and one that is longer marks the text as cut when it goes in,
 * also when its matches render short. An expansion waits for the later ones that it holds on a
 * stack of its own, not on the call stack, so that a long chain of them cannot overflow it.
 */
class Expansions {
  private readonly made = new Map<number, Expansion>();

  private readonly steps: Steps;
  private readonly rendering: Rendering;
  private readonly scanner: RegExp;

  constructor(steps: Steps, regex: RegExp, rendering: Rendering) {
    this.steps = steps;
    this.rendering = rendering;
    this.scanner = new RegExp(regex.source, regex.flags);
  }

  /**
   * The next match in the source of an expansion, or none at its end. One regular expression scans
   * every source from where its expansion stopped, as a scan of its own for each (`matchAll`) costs
   * a copy of the expression, which took most of the time of the review's chain (issue #484's third
   * review).
   */
  private nextMatch(building: Building): RegExpExecArray | undefined {
    this.scanner.lastIndex = building.next;
    const match = this.scanner.exec(building.source);
    if (match === null) {
      building.next = building.source.length;
      return undefined;
    }
    building.next = this.scanner.lastIndex;
    spend(this.rendering, MATCH_WORK);
    return match;
  }

  /** The expansion of the step `first`, made with those that it waits for. */
  of(first: number): Expansion {
    const known = this.made.get(first) ?? this.start(first);
    if (!('source' in known)) {
      return known;
    }
    const stack: Building[] = [known];
    for (let building = stack.at(-1); building !== undefined; building = stack.at(-1)) {
      const later = this.advance(building);
      if (later === undefined) {
        stack.pop();
        continue;
      }
      const next = this.start(later);
      if ('source' in next) {
        stack.push(next);
      }
    }
    return this.made.get(first) ?? missing('expansion');
  }

  /** Starts the expansion of the step `at`, or makes it at once when its start holds no match. */
  private start(at: number): Expansion | Building {
    const value = this.steps.values[this.steps.valueOf[at] ?? -1] ?? '';
    const { buildLength } = this.rendering;
    const source = value.length > buildLength ? value.slice(0, buildLength) : value;
    if (!source.includes('$')) {
      // Text beyond the start stays beyond the bound, as no match before it renders short.
      const made = { text: value, partial: false };
      this.made.set(at, made);
      return made;
    }
    spend(this.rendering, source.length);
    return {
      at,
      source,
      next: 0,
      waiting: undefined,
      result: '',
      from: 0,
      partial: source.length < value.length,
    };
  }

  /**
   * Builds an expansion on, as `buildReplaced` does, up to the first later expansion that is not
   * made yet, whose index it gives; or to its end, when it is kept.
   */
  private advance(building: Building): number | undefined {
    for (;;) {
      const match = building.waiting ?? this.nextMatch(building);
      building.waiting = undefined;
      if (match === undefined) {
        break;
      }
      const later = stepAfter(this.steps, match[0], building.at);
      if (later === undefined) {
        continue;
      }
      const inner = this.made.get(later);
      if (inner === undefined) {
        building.waiting = match;
        return later;
      }
      building.partial ||= inner.partial;
      const head = building.source.slice(building.from, match.index);
      building.result = append(building.result, head, inner.text, this.rendering);
      building.from = match.index + match[0].length;
      if (building.result.length > this.rendering.renderLength) {
        this.made.set(building.at, { text: building.result, partial: building.partial });
        return undefined;
      }
    }
    const tail = building.source.slice(building.from);
    const text = append(building.result, '', tail, this.rendering);
    this.made.set(building.at, { text, partial: building.partial });
    return undefined;
  }
}

/**
 * Java's `while(matcher.find()) text = text.replace(matcher.group(), …)`: the matches are those
 * of the given text, in their order, and each replaces every occurrence of itself in the text so
 * far, so also one that the replacement of an earlier match brought in, but not one that its own
 * or a later replacement brings in. A match without a replacement (`undefined`) stays.
 *
 * The work is linear in the steps and their expansions, each bounded by the build length (issue
 * #484), where Java copies the whole text for each match; a pass with many steps can therefore take
 * up to the number of steps times the build length, which the count stops at `LABEL_WORK`:
 * the value of each match is found once, as it depends on the match alone; the expansion of each
 * step, its value with the later steps that it holds replaced (`Expansions`), is made when a build
 * first reaches it, so once and only if it is used; and the text is then built once from left to
 * right, each occurrence of a match with the expansion of its first step. A match that the text
 * holds again is a step again, as in Java: an occurrence of it that an earlier step brings in is
 * replaced at its next step, with the steps after that one (issue #484's fifth review). An
 * occurrence that a replacement makes together with the text beside it, such as `n` + `am` + `e`
 * inside `$model{…}`, is replaced in the next pass instead of this one.
 */
function replaceMatches(
  given: string,
  regex: RegExp,
  rendering: Rendering,
  replacement: (match: RegExpExecArray) => string | undefined,
): string {
  spend(rendering, given.length);
  // The renderer's own expression finds the matches, from the start: `matchAll` makes a copy of
  // it for each scan, which took most of the time of a short label (issue #501's review). Nothing
  // else scans with it until the matches are found, and a scan that ends leaves it at the start.
  const matches: RegExpExecArray[] = [];
  regex.lastIndex = 0;
  for (let match = regex.exec(given); match !== null; match = regex.exec(given)) {
    matches.push(match);
  }
  spend(rendering, matches.length * MATCH_WORK);
  const valueIndex = new Map<string, number | undefined>();
  const values: string[] = [];
  const valueOf: number[] = [];
  const stepsOf = new Map<string, number[]>();
  for (const match of matches) {
    let at = valueIndex.get(match[0]);
    if (!valueIndex.has(match[0])) {
      const value = replacement(match);
      at = value === undefined ? undefined : values.push(value) - 1;
      valueIndex.set(match[0], at);
    }
    if (at === undefined) {
      continue;
    }
    const step = valueOf.push(at) - 1;
    const list = stepsOf.get(match[0]);
    if (list === undefined) {
      stepsOf.set(match[0], [step]);
    } else {
      list.push(step);
    }
  }
  if (values.length === 0) {
    return given;
  }
  const expansions = new Expansions({ values, valueOf, of: stepsOf }, regex, rendering);
  const built = buildReplaced(
    given,
    matches,
    (match) => {
      const first = stepsOf.get(match)?.[0];
      if (first === undefined) {
        return undefined;
      }
      const { text, partial } = expansions.of(first);
      if (partial) {
        markCut(rendering);
      }
      return text;
    },
    rendering,
  );
  return built.replaced ? bounded(built.text, rendering) : given;
}

type Renderer = (
  object: ModelObject,
  text: string,
  context: LabelContext,
  options: LabelOptions,
  rendering: Rendering,
) => string;

const renderName: Renderer = (object, given, context, _options, rendering) =>
  replaceMatches(given, NAME, rendering, (match) => {
    const target = targetOf(object, match[1], context, rendering);
    return target === undefined ? '' : text(target, 'name');
  });

const renderDocumentation: Renderer = (object, given, context, options, rendering) =>
  replaceMatches(given, DOCUMENTATION, rendering, (match) => {
    const target = targetOf(object, match[1], context, rendering);
    const markdown =
      target !== undefined && isA(target, 'Documentable')
        ? text(target, 'documentation')
        : target?.eClass === 'ArchimateModel'
          ? text(target, 'purpose')
          : '';
    const convert = options.documentationText;
    if (convert === undefined) {
      return markdown;
    }
    // Each documentation is converted once per label, however often the label reaches it.
    let converted = rendering.documentation.get(markdown);
    if (converted === undefined) {
      converted = convert(markdown);
      rendering.documentation.set(markdown, converted);
    }
    return converted;
  });

const renderType: Renderer = (object, given, context, _options, rendering) =>
  replaceMatches(given, TYPE, rendering, (match) => {
    const target = targetOf(object, match[1], context, rendering);
    return target === undefined ? '' : defaultName(target.eClass);
  });

const renderSpecialization: Renderer = (object, given, context, _options, rendering) =>
  replaceMatches(given, SPECIALIZATION, rendering, (match) => {
    const target = targetOf(object, match[1], context, rendering);
    if (!is(target, 'Profiles')) {
      return '';
    }
    const [primary] = ids(target, 'profiles');
    const profile = primary === undefined ? undefined : context.byId(primary);
    return profile === undefined ? '' : text(profile, 'name');
  });

interface KeyValue {
  readonly key: string;
  readonly value: string;
}

function propertiesOf(object: ModelObject): KeyValue[] {
  const value = fields(object).properties;
  return Array.isArray(value)
    ? (value as readonly Fields[]).map((property) => ({
        key: typeof property.key === 'string' ? property.key : '',
        value: typeof property.value === 'string' ? property.value : '',
      }))
    : [];
}

/** The properties of an object, read once per label and indexed by key (issue #484). */
function propertyIndex(object: ModelObject, rendering: Rendering): PropertyIndex {
  let index = rendering.properties.get(object);
  if (index === undefined) {
    const all = propertiesOf(object);
    spendRead(rendering, all.length * PROPERTY_WORK);
    const byKey = new Map<string, string[]>();
    for (const { key, value } of all) {
      const values = byKey.get(key);
      if (values === undefined) {
        byKey.set(key, [value]);
      } else {
        values.push(value);
      }
    }
    if (rendering.counted !== undefined) {
      rendering.counted.properties += all.length;
    }
    index = { all, byKey };
    rendering.properties.set(object, index);
  }
  return index;
}

/**
 * The texts of items joined with a separator, as `map` and `join` do, but stopping once the result
 * passes the bound while rendering: the text that it goes into is cut there anyway (issue #484).
 * With `afterText`, the separator comes only after a text that is not empty, as Archi joins the
 * values of one key (`PropertiesRenderer.renderPropertiesValuesCustomList`, issue #499); without,
 * it comes between every two items, as Archi joins all properties (`getAllProperties`).
 */
function joinBounded<T>(
  items: readonly T[],
  textOf: (item: T) => string,
  separator: string,
  rendering: Rendering,
  afterText = false,
): string {
  let result = '';
  for (const [at, item] of items.entries()) {
    const head = (afterText ? result === '' : at === 0) ? '' : separator;
    const before = result.length;
    result = append(result, head, textOf(item), rendering);
    if (result.length === before) {
      // An item that adds nothing still costs its step, so that many empty values under many
      // distinct separators stay within the label's work (#499's review).
      spend(rendering, 1);
    }
    if (result.length > rendering.renderLength) {
      break;
    }
  }
  return result;
}

const renderProperties: Renderer = (object, given, context, _options, rendering) => {
  const target = (match: RegExpExecArray) => {
    const found = targetOf(object, match[1], context, rendering);
    return is(found, 'Properties') ? propertyIndex(found, rendering) : undefined;
  };
  // The value of the first property with the key.
  let result = replaceMatches(given, PROPERTY_VALUE, rendering, (match) => {
    const found = target(match);
    return found === undefined ? '' : (found.byKey.get(match[2] ?? '')?.[0] ?? '');
  });
  // Every property as "key: value", or only the values, one per line.
  result = replaceMatches(result, PROPERTIES, rendering, (match) => {
    const found = target(match);
    return found === undefined
      ? undefined
      : joinBounded(found.all, (property) => `${property.key}: ${property.value}`, '\n', rendering);
  });
  result = replaceMatches(result, PROPERTIES_VALUES, rendering, (match) => {
    const found = target(match);
    return found === undefined
      ? undefined
      : joinBounded(found.all, (property) => property.value, '\n', rendering);
  });
  // The values of every property with the key, with a separator after each non-empty text.
  return replaceMatches(result, FILTERED_PROPERTIES, rendering, (match) => {
    const found = target(match);
    const separator = match[2] ?? '';
    const key = match[3] ?? '';
    return found === undefined
      ? undefined
      : joinBounded(found.byKey.get(key) ?? [], (value) => value, separator, rendering, true);
  });
};

const renderContent: Renderer = (object, given, context, _options, rendering) =>
  replaceMatches(given, CONTENT, rendering, (match) => {
    const target = targetOf(object, match[1], context, rendering);
    return is(target, 'TextContent') ? text(target, 'content') : '';
  });

/** The names of the access types, by their value (`RelationshipRenderer`). */
const ACCESS_TYPE_NAMES = ['Write', 'Read', 'Access', 'Read/Write'];

const renderRelationship: Renderer = (object, given, context, _options, rendering) => {
  const actual = actualObject(object, context);
  if (actual?.eClass === 'InfluenceRelationship') {
    return replaceAllBounded(given, '${strength}', text(actual, 'strength'), rendering);
  }
  if (actual?.eClass === 'AccessRelationship') {
    const value = fields(actual).accessType;
    const name = ACCESS_TYPE_NAMES[typeof value === 'number' ? value : 0];
    return replaceAllBounded(given, '${accessType}', name ?? missing('access type'), rendering);
  }
  return given;
};

const renderViewpoint: Renderer = (object, given, context, _options, rendering) => {
  let replacement = '';
  if (isA(object, 'DiagramModelComponent')) {
    const view = diagramModelOf(object, context);
    if (view?.eClass === 'ArchimateDiagramModel') {
      replacement = getViewpoint(text(view, 'viewpoint')).name;
    }
  }
  return replaceAllBounded(given, '${viewpoint}', replacement, rendering);
};

/**
 * Java's `Character.isWhitespace`: the space, line, and paragraph separators but the non-breaking
 * ones, and the control characters from tab to carriage return and from U+001C to U+001F.
 */
const JAVA_WHITESPACE: ReadonlySet<number> = new Set([
  0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x1680, 0x2000, 0x2001, 0x2002,
  0x2003, 0x2004, 0x2005, 0x2006, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x205f, 0x3000,
]);

/** Java's `String.isBlank`: empty, or only whitespace. */
export function isJavaBlank(value: string): boolean {
  for (const character of value) {
    if (!JAVA_WHITESPACE.has(character.codePointAt(0) ?? 0)) {
      return false;
    }
  }
  return true;
}

const renderIf: Renderer = (_object, given, _context, _options, rendering) => {
  let result = given;
  if (result.includes('{if:')) {
    result = replaceMatches(result, IF_THEN_ELSE, rendering, (match) =>
      isJavaBlank(match.groups?.IF ?? '') ? (match.groups?.ELSE ?? '') : (match.groups?.THEN ?? ''),
    );
    result = replaceMatches(result, IF_THEN, rendering, (match) =>
      isJavaBlank(match.groups?.IF ?? '') ? '' : (match.groups?.THEN ?? ''),
    );
  }
  if (result.includes('{nvl:')) {
    result = replaceMatches(result, NVL, rendering, (match) =>
      isJavaBlank(match.groups?.COND ?? '')
        ? (match.groups?.ALT ?? '')
        : (match.groups?.COND ?? ''),
    );
  }
  return result;
};

function wrapLine(line: string, lineLength: number): string {
  if (line.length === 0) {
    return '';
  }
  if (line.length <= lineLength) {
    return line;
  }
  let allLines = '';
  let trimmedLine = '';
  for (const word of line.split(/(?<= )/)) {
    if (trimmedLine.length + word.length <= lineLength) {
      trimmedLine += word;
    } else if (trimmedLine.length + javaTrim(word).length <= lineLength) {
      // Only the trimmed word fits on the line.
      trimmedLine += javaTrim(word);
    } else {
      if (trimmedLine.length > 0) {
        allLines += `${trimmedLine}\n`;
        trimmedLine = '';
      }
      trimmedLine += word;
    }
  }
  return allLines + trimmedLine;
}

/**
 * Text wrapped at spaces to lines of at most `lineLength` characters, keeping its own line breaks
 * and its spaces (`WordWrapRenderer.wrap`); a word longer than a line stays whole.
 */
export function wordWrap(value: string, lineLength: number): string {
  return value
    .split(/(?<=\n)/)
    .map((line) => wrapLine(line, lineLength))
    .join('');
}

const renderWordWrap: Renderer = (_object, given, _context, _options, rendering) =>
  replaceMatches(given, WORD_WRAP, rendering, (match) => {
    // Java's Integer.parseInt fails above its range; Archi then wraps at 999999.
    const limit = Number(match[1]);
    return wordWrap(match[2] ?? '', limit > 2147483647 ? 999999 : limit);
  });

/** The renderers in Archi's order of registration. */
const RENDERERS: readonly Renderer[] = [
  renderName,
  renderDocumentation,
  renderType,
  renderSpecialization,
  renderProperties,
  renderContent,
  renderRelationship,
  renderViewpoint,
  renderIf,
  renderWordWrap,
];

const MAX_RECURSION = 10;
export const LABEL_RECURSION_ERROR = '*** Recursion Error in Label Expression ***';
export const LABEL_ERROR = '*** Error in Label Expression ***';

/**
 * The text of an object rendered with an expression (`renderWithExpression`), or `defaultText`
 * without an expression. The renderers run until the text no longer changes; a text that keeps
 * changing gives Archi's recursion error, and an expression that reaches a missing object its
 * error text.
 */
export function renderLabelExpression(
  object: ModelObject,
  expression: string | undefined,
  context: LabelContext,
  defaultText = '',
  options: LabelOptions = {},
): string {
  if (expression === undefined || expression === '') {
    return defaultText;
  }
  const renderLength = renderLengthOf(options);
  const rendering: Rendering = {
    renderLength,
    buildLength: renderLength + CLUSTER_WINDOW,
    labelWork: LABEL_WORK_PER_CHARACTER * renderLength,
    cut: false,
    passCut: false,
    work: 0,
    counted: options.work,
    budget: options.budget,
    documentation: new Map(),
    properties: new Map(),
    targets: new Map(),
  };
  let result = bounded(expression.replaceAll('\\n', '\n'), rendering);
  const results = new Set<string>();
  try {
    do {
      results.add(result);
      if (results.size === MAX_RECURSION) {
        return LABEL_RECURSION_ERROR;
      }
      startPass(rendering);
      for (const render of RENDERERS) {
        result = render(object, result, context, options, rendering);
      }
    } while (!results.has(result));
  } catch {
    return LABEL_ERROR;
  }
  // A pass that had to cut the text changed it, as its text grew beyond the bound; when the cut
  // text is one that the label had before, Archi's text goes on growing, up to its recursion error
  // (issue #484's review).
  if (rendering.passCut) {
    return LABEL_RECURSION_ERROR;
  }
  result = result.replaceAll('\\:', ':').replaceAll('\\\\', '\\');
  // A label shows at most `LABEL_LENGTH` code units; one that was cut ends with the mark.
  return rendering.cut || result.length > LABEL_LENGTH
    ? startOf(result, LABEL_LENGTH - LABEL_CUT.length) + LABEL_CUT
    : result;
}

/** The text of an object with its own label expression, or `defaultText` without one (`render`). */
export function renderLabel(
  object: ModelObject,
  context: LabelContext,
  defaultText = '',
  options: LabelOptions = {},
): string {
  return renderLabelExpression(object, labelExpressionOf(object), context, defaultText, options);
}

/** The context of the objects of a whole model in memory. */
export function labelContext(index: ModelIndex): LabelContext {
  const relationships = relationshipEnds(
    (function* () {
      for (const object of index.byId.values()) {
        if (isRelationshipType(object.eClass)) {
          yield object;
        }
      }
    })(),
  );
  return {
    model: index.model,
    byId: (id) => index.byId.get(id),
    parentOf: (object) => {
      const id = text(object, 'id');
      const parent = id === '' ? undefined : index.parentId.get(id);
      return parent === undefined ? undefined : index.byId.get(parent);
    },
    relationships,
  };
}
