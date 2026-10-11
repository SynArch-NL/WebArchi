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
 * Java's `while(matcher.find()) text = text.replace(matcher.group(), …)`: the matches are those
 * of the given text, and each replaces every occurrence of itself in the text so far. A match
 * without a replacement (`undefined`) stays.
 */
function replaceMatches(
  given: string,
  regex: RegExp,
  replacement: (match: RegExpExecArray) => string | undefined,
): string {
  let result = given;
  for (const match of given.matchAll(regex)) {
    const value = replacement(match);
    if (value !== undefined) {
      result = result.split(match[0]).join(value);
    }
  }
  return result;
}

type Renderer = (
  object: ModelObject,
  text: string,
  context: LabelContext,
  options: LabelOptions,
) => string;

const renderName: Renderer = (object, given, context) =>
  replaceMatches(given, NAME, (match) => {
    const target = objectFromPrefix(object, match[1], context);
    return target === undefined ? '' : text(target, 'name');
  });

const renderDocumentation: Renderer = (object, given, context, options) =>
  replaceMatches(given, DOCUMENTATION, (match) => {
    const target = objectFromPrefix(object, match[1], context);
    const markdown =
      target !== undefined && isA(target, 'Documentable')
        ? text(target, 'documentation')
        : target?.eClass === 'ArchimateModel'
          ? text(target, 'purpose')
          : '';
    return options.documentationText === undefined ? markdown : options.documentationText(markdown);
  });

const renderType: Renderer = (object, given, context) =>
  replaceMatches(given, TYPE, (match) => {
    const target = objectFromPrefix(object, match[1], context);
    return target === undefined ? '' : defaultName(target.eClass);
  });

const renderSpecialization: Renderer = (object, given, context) =>
  replaceMatches(given, SPECIALIZATION, (match) => {
    const target = objectFromPrefix(object, match[1], context);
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

const renderProperties: Renderer = (object, given, context) => {
  const target = (match: RegExpExecArray) => {
    const found = objectFromPrefix(object, match[1], context);
    return is(found, 'Properties') ? found : undefined;
  };
  // The value of the first property with the key.
  let result = replaceMatches(given, PROPERTY_VALUE, (match) => {
    const found = target(match);
    const key = match[2] ?? '';
    return found === undefined
      ? ''
      : (propertiesOf(found).find((property) => property.key === key)?.value ?? '');
  });
  // Every property as "key: value", or only the values, one per line.
  result = replaceMatches(result, PROPERTIES, (match) => {
    const found = target(match);
    return found === undefined
      ? undefined
      : propertiesOf(found)
          .map((property) => `${property.key}: ${property.value}`)
          .join('\n');
  });
  result = replaceMatches(result, PROPERTIES_VALUES, (match) => {
    const found = target(match);
    return found === undefined
      ? undefined
      : propertiesOf(found)
          .map((property) => property.value)
          .join('\n');
  });
  // The values of every property with the key, with a separator between them.
  return replaceMatches(result, FILTERED_PROPERTIES, (match) => {
    const found = target(match);
    const separator = match[2] ?? '';
    const key = match[3] ?? '';
    return found === undefined
      ? undefined
      : propertiesOf(found)
          .filter((property) => property.key === key)
          .map((property) => property.value)
          .join(separator);
  });
};

const renderContent: Renderer = (object, given, context) =>
  replaceMatches(given, CONTENT, (match) => {
    const target = objectFromPrefix(object, match[1], context);
    return is(target, 'TextContent') ? text(target, 'content') : '';
  });

/** The names of the access types, by their value (`RelationshipRenderer`). */
const ACCESS_TYPE_NAMES = ['Write', 'Read', 'Access', 'Read/Write'];

const renderRelationship: Renderer = (object, given, context) => {
  const actual = actualObject(object, context);
  if (actual?.eClass === 'InfluenceRelationship') {
    return given.split('${strength}').join(text(actual, 'strength'));
  }
  if (actual?.eClass === 'AccessRelationship') {
    const value = fields(actual).accessType;
    const name = ACCESS_TYPE_NAMES[typeof value === 'number' ? value : 0];
    return given.split('${accessType}').join(name ?? missing('access type'));
  }
  return given;
};

const renderViewpoint: Renderer = (object, given, context) => {
  let replacement = '';
  if (isA(object, 'DiagramModelComponent')) {
    const view = diagramModelOf(object, context);
    if (view?.eClass === 'ArchimateDiagramModel') {
      replacement = getViewpoint(text(view, 'viewpoint')).name;
    }
  }
  return given.split('${viewpoint}').join(replacement);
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

const renderIf: Renderer = (_object, given) => {
  let result = given;
  if (result.includes('{if:')) {
    result = replaceMatches(result, IF_THEN_ELSE, (match) =>
      isJavaBlank(match.groups?.IF ?? '') ? (match.groups?.ELSE ?? '') : (match.groups?.THEN ?? ''),
    );
    result = replaceMatches(result, IF_THEN, (match) =>
      isJavaBlank(match.groups?.IF ?? '') ? '' : (match.groups?.THEN ?? ''),
    );
  }
  if (result.includes('{nvl:')) {
    result = replaceMatches(result, NVL, (match) =>
      isJavaBlank(match.groups?.COND ?? '')
        ? (match.groups?.ALT ?? '')
        : (match.groups?.COND ?? ''),
    );
  }
  return result;
};

/** Java's `String.trim`: without the characters up to the space at either end. */
function javaTrim(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && value.charCodeAt(start) <= 0x20) {
    start += 1;
  }
  while (end > start && value.charCodeAt(end - 1) <= 0x20) {
    end -= 1;
  }
  return value.slice(start, end);
}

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

const renderWordWrap: Renderer = (_object, given) =>
  replaceMatches(given, WORD_WRAP, (match) => {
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
  let result = expression.replaceAll('\\n', '\n');
  const results = new Set<string>();
  try {
    do {
      results.add(result);
      if (results.size === MAX_RECURSION) {
        return LABEL_RECURSION_ERROR;
      }
      for (const render of RENDERERS) {
        result = render(object, result, context, options);
      }
    } while (!results.has(result));
  } catch {
    return LABEL_ERROR;
  }
  return result.replaceAll('\\:', ':').replaceAll('\\\\', '\\');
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
