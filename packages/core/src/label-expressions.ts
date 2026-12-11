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
  /** The relationships with the concept as their source or target, in model order. */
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
      const connection = byIdOf(context, id);
      if (connection === undefined) {
        continue;
      }
      if (classOf(actualObject(connection, context)).includes(kind)) {
        return actualObject(byIdOf(context, text(connection, 'source')), context);
      }
    }
    if (actual !== undefined && isConcept(actual)) {
      for (const relationship of context.relationships(actual, 'target')) {
        if (relationship.eClass.toLowerCase().includes(kind)) {
          return byIdOf(context, text(relationship, 'source'));
        }
      }
    }
  } else if (prefix.endsWith(':target') && isA(object, 'Connectable')) {
    const kind = prefix.replaceAll(':target', '');
    for (const connection of connectionsFrom(object)) {
      if (classOf(actualObject(connection, context)).includes(kind)) {
        return actualObject(byIdOf(context, text(connection, 'target')), context);
      }
    }
    if (actual !== undefined && isConcept(actual)) {
      for (const relationship of context.relationships(actual, 'source')) {
        if (relationship.eClass.toLowerCase().includes(kind)) {
          return byIdOf(context, text(relationship, 'target'));
        }
      }
    }
  }
  return undefined;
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
  const target = objectFromPrefix(object, prefix, context);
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

// The prefixes (ITextRenderer): one optional group, of a core prefix or a connection prefix.
const CORE_PREFIXES = 'mfolder|vfolder|model|view|source|target|parent';
const CONNECTION_PREFIXES =
  '(?:connection:|triggering:|access:|specialization:|composition:|assignment:|aggregation:|' +
  'realization:|serving:|influence:|flow:|association:)(?:source|target)';
const ALL_PREFIXES_GROUP = `(${CORE_PREFIXES}|${CONNECTION_PREFIXES})?`;
const START = String.raw`\$` + ALL_PREFIXES_GROUP + String.raw`\{`;
const NOT_START = `(?!${START})`;
const KEY = `(${NOT_START}[^}])+`;

const pattern = (source: string) => new RegExp(source, 'g');
const NAME = pattern(String.raw`\$${ALL_PREFIXES_GROUP}\{name\}`);
const DOCUMENTATION = pattern(String.raw`\$${ALL_PREFIXES_GROUP}\{(documentation|doc)\}`);
const TYPE = pattern(String.raw`\$${ALL_PREFIXES_GROUP}\{type\}`);
const SPECIALIZATION = pattern(String.raw`\$${ALL_PREFIXES_GROUP}\{specialization\}`);
const PROPERTY_VALUE = pattern(String.raw`${START}property:(${KEY})\}`);
const PROPERTIES = pattern(String.raw`${START}properties\}`);
const PROPERTIES_VALUES = pattern(String.raw`${START}propertiesvalues\}`);
const FILTERED_PROPERTIES = pattern(String.raw`${START}properties:([^:]*):(${KEY})\}`);
const CONTENT = pattern(String.raw`\$(connection:(?:source|target))?\{content\}`);
const ACCEPTED_CHAR = String.raw`(?:[^:}\\]|\\:|\\\\)`;
const TEXT_WITHOUT_EXPRESSIONS = String.raw`(?:\\:|${NOT_START}${ACCEPTED_CHAR})*`;
const T = TEXT_WITHOUT_EXPRESSIONS;
const IF_THEN_ELSE = pattern(String.raw`\$\{if:(?<IF>${T}):(?<THEN>${T}):(?<ELSE>${T})\}`);
const IF_THEN = pattern(String.raw`\$\{if:(?<IF>${T}):(?<THEN>${T})\}`);
const NVL = pattern(String.raw`\$\{nvl:(?<COND>${T}):(?<ALT>${T})\}`);
const WORD_WRAP = pattern(String.raw`\$\{wordwrap:([0-9]+):(${KEY})\}`);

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
 * The work that one label may take, in characters that its renderers scan and build over all its
 * passes (issue #484): a label beyond it gives `LABEL_ERROR`. In each pass the sixteen scans of the
 * text each read and build at most `LABEL_RENDER_LENGTH`, so a text at that bound through every
 * pass up to the recursion error stays within it; a text that its values make longer than the
 * bound again and again, in every renderer and every pass, can reach it. A label within the bound
 * takes some tens of milliseconds at most.
 */
export const LABEL_WORK = 32_000_000;

/** What the rendering of labels did, counted for tests and measurements (issue #484). */
export interface LabelWork {
  /** The characters that the renderers scanned and built. */
  characters: number;
  /** The properties that the renderers read, each once per object and label. */
  properties: number;
}

/** Splits text into the characters that a reader sees, its extended grapheme clusters. */
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
/** How far around a cut its grapheme clusters are looked for, in code units. */
const CLUSTER_WINDOW = 64;

/**
 * The start of a text, at most `length` code units, ending between two grapheme clusters, so that
 * a combining mark stays with its letter and an emoji sequence stays whole (issue #484's review, as
 * the wrapping of a view's text does). A cluster longer than the window around the cut is cut
 * between code points.
 */
function startOf(value: string, length: number): string {
  if (value.length <= length) {
    return value;
  }
  const from = Math.max(0, length - CLUSTER_WINDOW);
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
  const last = value.charCodeAt(length - 1);
  return value.slice(0, last >= 0xd800 && last <= 0xdbff ? length - 1 : length);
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
  cut: boolean;
  passCut: boolean;
  work: number;
  readonly counted: LabelWork | undefined;
  readonly documentation: Map<string, string>;
  readonly properties: Map<ModelObject, PropertyIndex>;
  readonly targets: Map<string, ModelObject | undefined>;
}

/** Starts a pass of the renderers, which has not cut the text yet. */
function startPass(rendering: Rendering): void {
  rendering.passCut = false;
}

/** Counts work of a rendering, and ends a label that goes beyond `LABEL_WORK`. */
function spend(rendering: Rendering, characters: number): void {
  rendering.work += characters;
  if (rendering.counted !== undefined) {
    rendering.counted.characters += characters;
  }
  if (rendering.work > LABEL_WORK) {
    throw new LabelWorkExceeded('The label expression takes more work than its bound');
  }
}

/** The text within the bound of a rendering, which notes a cut. */
function bounded(value: string, rendering: Rendering): string {
  if (value.length <= LABEL_RENDER_LENGTH) {
    return value;
  }
  rendering.cut = true;
  rendering.passCut = true;
  return startOf(value, LABEL_RENDER_LENGTH);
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
    const part = given.slice(from, at) + value;
    spend(rendering, part.length);
    result += part;
    from = at + search.length;
    if (result.length > LABEL_RENDER_LENGTH) {
      return bounded(result, rendering);
    }
    at = given.indexOf(search, from);
  }
  spend(rendering, given.length - from);
  return bounded(result + given.slice(from), rendering);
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
    const part = given.slice(from, match.index) + value;
    spend(rendering, part.length);
    result += part;
    from = match.index + match[0].length;
    if (result.length > LABEL_RENDER_LENGTH) {
      return { text: result, replaced: true };
    }
  }
  if (from === 0 && result === '') {
    return { text: given, replaced: false };
  }
  spend(rendering, given.length - from);
  return { text: result + given.slice(from), replaced: true };
}

/**
 * Java's `while(matcher.find()) text = text.replace(matcher.group(), …)`: the matches are those
 * of the given text, in their order, and each replaces every occurrence of itself in the text so
 * far, so also one that the replacement of an earlier match brought in, but not one that its own
 * or a later replacement brings in. A match without a replacement (`undefined`) stays.
 *
 * The work is linear in the text (issue #484), where Java copies the whole text for each match:
 * the replacement of each match is found once, with the matches after it that it holds replaced
 * (from the last match to the first, so each is made once), and the text is then built once from
 * left to right. A match that the text holds again is replaced once, with its first occurrence:
 * its replacement depends on the match alone, and Java's second replacement of it differs only
 * when a replacement brings in the match again, which goes on to the recursion error. An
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
  const matches = [...given.matchAll(regex)];
  const order = new Map<string, number>();
  const values: string[] = [];
  const seen = new Set<string>();
  for (const match of matches) {
    if (seen.has(match[0])) {
      continue;
    }
    seen.add(match[0]);
    const value = replacement(match);
    if (value !== undefined) {
      order.set(match[0], values.length);
      values.push(value);
    }
  }
  if (values.length === 0) {
    return given;
  }
  // The replacement of each match, with the later matches that it holds replaced in turn.
  const expanded: string[] = [];
  for (let at = values.length - 1; at >= 0; at -= 1) {
    const value = values[at] ?? '';
    if (!value.includes('$')) {
      expanded[at] = value;
      continue;
    }
    spend(rendering, value.length);
    expanded[at] = buildReplaced(
      value,
      value.matchAll(regex),
      (inner) => {
        const later = order.get(inner) ?? -1;
        return later > at ? expanded[later] : undefined;
      },
      rendering,
    ).text;
  }
  const built = buildReplaced(
    given,
    matches,
    (match) => {
      const at = order.get(match);
      return at === undefined ? undefined : expanded[at];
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
 */
function joinBounded<T>(
  items: readonly T[],
  textOf: (item: T) => string,
  separator: string,
  rendering: Rendering,
): string {
  let result = '';
  for (const [at, item] of items.entries()) {
    const part = at === 0 ? textOf(item) : separator + textOf(item);
    spend(rendering, part.length);
    result += part;
    if (result.length > LABEL_RENDER_LENGTH) {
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
  // The values of every property with the key, with a separator between them.
  return replaceMatches(result, FILTERED_PROPERTIES, rendering, (match) => {
    const found = target(match);
    const separator = match[2] ?? '';
    const key = match[3] ?? '';
    return found === undefined
      ? undefined
      : joinBounded(found.byKey.get(key) ?? [], (value) => value, separator, rendering);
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
  const rendering: Rendering = {
    cut: false,
    passCut: false,
    work: 0,
    counted: options.work,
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
  let ends: Map<string, Map<'source' | 'target', ModelObject[]>> | undefined;
  const endsOf = () => {
    if (ends === undefined) {
      ends = new Map();
      for (const object of index.byId.values()) {
        if (!isRelationshipType(object.eClass)) {
          continue;
        }
        for (const end of ['source', 'target'] as const) {
          const id = text(object, end);
          let byEnd = ends.get(id);
          if (byEnd === undefined) {
            byEnd = new Map();
            ends.set(id, byEnd);
          }
          let list = byEnd.get(end);
          if (list === undefined) {
            list = [];
            byEnd.set(end, list);
          }
          list.push(object);
        }
      }
    }
    return ends;
  };
  return {
    model: index.model,
    byId: (id) => index.byId.get(id),
    parentOf: (object) => {
      const id = text(object, 'id');
      const parent = id === '' ? undefined : index.parentId.get(id);
      return parent === undefined ? undefined : index.byId.get(parent);
    },
    relationships: (concept, end) => endsOf().get(text(concept, 'id'))?.get(end) ?? [],
  };
}
