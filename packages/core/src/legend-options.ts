// The options of a legend: a note with the feature `legend`, whose value holds them as
// `display=15,rows=15,offset=0,color=1,sort=1`. Ported from Archi (MIT, THIRD_PARTY_NOTICES.md):
//   com.archimatetool.model/…/ILegendOptions.java        the constants and their bounds
//   com.archimatetool.model/…/impl/LegendOptions.java    the parse, the clamps, toFeatureString
//   com.archimatetool.model/…/impl/FeatureOptions.java   parseInteger, parseBoolean, parseString
//   com.archimatetool.model/…/IDiagramModelNote.java     FEATURE_LEGEND, LEGEND_MODEL_NAME
//
// Deviations from Archi: the options are a plain value instead of a builder; `clampLegendOptions`
// applies the setters' clamps to all of them at once.

/** The feature that makes a note a legend and holds its options (`FEATURE_LEGEND`). */
export const LEGEND_FEATURE = 'legend';

/** The name of a legend in Archi's palette, factory, and colour preferences. */
export const LEGEND_MODEL_NAME = 'DiagramModelLegend';

export const LEGEND_ROWS_PER_COLUMN_DEFAULT = 15;
export const LEGEND_ROWS_PER_COLUMN_MIN = 1;
export const LEGEND_ROWS_PER_COLUMN_MAX = 100;
export const LEGEND_WIDTH_OFFSET_MIN = -200;
export const LEGEND_WIDTH_OFFSET_MAX = 200;

/** The colour schemes of a legend's icons: none, Archi's inbuilt colours, the user's colours. */
export const LEGEND_COLORS_NONE = 0;
export const LEGEND_COLORS_CORE = 1;
export const LEGEND_COLORS_USER = 2;

/** The sort order of a legend's entries: by name, or by category and then name. */
export const LEGEND_SORT_NAME = 0;
export const LEGEND_SORT_CATEGORY = 1;

export interface LegendOptions {
  /** Whether the legend lists the element classes of its view (`DISPLAY_ELEMENTS`). */
  readonly elements: boolean;
  /** Whether it lists the relationship classes (`DISPLAY_RELATIONS`). */
  readonly relations: boolean;
  /** Whether it lists the specializations of elements (`DISPLAY_SPECIALIZATION_ELEMENTS`). */
  readonly specializationElements: boolean;
  /** Whether it lists the specializations of relationships. */
  readonly specializationRelations: boolean;
  /** The entries in a column, 1 to 100. */
  readonly rowsPerColumn: number;
  /** The width added between columns, -200 to 200. */
  readonly widthOffset: number;
  /** `LEGEND_COLORS_NONE`, `LEGEND_COLORS_CORE`, or `LEGEND_COLORS_USER`. */
  readonly colorScheme: number;
  /** `LEGEND_SORT_NAME` or `LEGEND_SORT_CATEGORY`. */
  readonly sortMethod: number;
}

/** The options of a new legend, and of a legend whose feature holds none (`new LegendOptions()`). */
export const DEFAULT_LEGEND_OPTIONS: LegendOptions = {
  elements: true,
  relations: true,
  specializationElements: true,
  specializationRelations: true,
  rowsPerColumn: LEGEND_ROWS_PER_COLUMN_DEFAULT,
  widthOffset: 0,
  colorScheme: LEGEND_COLORS_CORE,
  sortMethod: LEGEND_SORT_CATEGORY,
};

const DISPLAY_ELEMENTS = 1 << 0;
const DISPLAY_RELATIONS = 1 << 1;
const DISPLAY_SPECIALIZATION_ELEMENTS = 1 << 2;
const DISPLAY_SPECIALIZATION_RELATIONS = 1 << 3;
const DISPLAY_DEFAULTS =
  DISPLAY_ELEMENTS |
  DISPLAY_RELATIONS |
  DISPLAY_SPECIALIZATION_ELEMENTS |
  DISPLAY_SPECIALIZATION_RELATIONS;

const quote = (prefix: string) => prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The first integer that follows `prefix=` anywhere in the value (`FeatureOptions.parseInteger`,
 * which finds the pattern rather than matching a whole key), or `defaultValue`.
 */
export function parseFeatureInteger(value: string, prefix: string, defaultValue: number): number {
  const match = new RegExp(`${quote(prefix)}=\\s*(-?\\d+)\\s*`).exec(value);
  const parsed = match?.[1] === undefined ? Number.NaN : Number(match[1]);
  // Integer.parseInt fails beyond a Java int, which gives the default.
  return Number.isInteger(parsed) && parsed >= -2147483648 && parsed <= 2147483647
    ? parsed
    : defaultValue;
}

/** `true` or `false`, in any case, after `prefix=` (`FeatureOptions.parseBoolean`). */
export function parseFeatureBoolean(value: string, prefix: string, defaultValue: boolean): boolean {
  const match = new RegExp(`${quote(prefix)}=\\s*(true|false)\\s*(?:,|$)`, 'i').exec(value);
  return match?.[1] === undefined ? defaultValue : match[1].toLowerCase() === 'true';
}

/** The text after `prefix=` up to the next comma, trimmed (`FeatureOptions.parseString`). */
export function parseFeatureString(value: string, prefix: string, defaultValue: string): string {
  const match = new RegExp(`${quote(prefix)}=\\s*([^,\\s][^,]*?)\\s*(?:,|$)`).exec(value);
  return match?.[1] ?? defaultValue;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** The options with every number within its bounds, as Archi's setters keep them. */
export function clampLegendOptions(options: LegendOptions): LegendOptions {
  return {
    ...options,
    rowsPerColumn: clamp(
      options.rowsPerColumn,
      LEGEND_ROWS_PER_COLUMN_MIN,
      LEGEND_ROWS_PER_COLUMN_MAX,
    ),
    widthOffset: clamp(options.widthOffset, LEGEND_WIDTH_OFFSET_MIN, LEGEND_WIDTH_OFFSET_MAX),
    colorScheme: clamp(options.colorScheme, LEGEND_COLORS_NONE, LEGEND_COLORS_USER),
    sortMethod: clamp(options.sortMethod, LEGEND_SORT_NAME, LEGEND_SORT_CATEGORY),
  };
}

/**
 * The options that a legend's feature value holds (`new LegendOptions(note)`): a missing key, or
 * a value that is not an integer, gives the default, and every number is clamped. Without a value
 * (a note that is not a legend), the defaults.
 */
export function parseLegendOptions(value: string | undefined): LegendOptions {
  if (value === undefined) {
    return DEFAULT_LEGEND_OPTIONS;
  }
  const display = parseFeatureInteger(value, 'display', DISPLAY_DEFAULTS);
  return clampLegendOptions({
    elements: (display & DISPLAY_ELEMENTS) !== 0,
    relations: (display & DISPLAY_RELATIONS) !== 0,
    specializationElements: (display & DISPLAY_SPECIALIZATION_ELEMENTS) !== 0,
    specializationRelations: (display & DISPLAY_SPECIALIZATION_RELATIONS) !== 0,
    rowsPerColumn: parseFeatureInteger(value, 'rows', LEGEND_ROWS_PER_COLUMN_DEFAULT),
    widthOffset: parseFeatureInteger(value, 'offset', 0),
    colorScheme: parseFeatureInteger(value, 'color', LEGEND_COLORS_CORE),
    sortMethod: parseFeatureInteger(value, 'sort', LEGEND_SORT_CATEGORY),
  });
}

/** The feature value of the options, in Archi's order of keys (`toFeatureString`). */
export function legendOptionsString(options: LegendOptions): string {
  const clamped = clampLegendOptions(options);
  const display =
    (clamped.elements ? DISPLAY_ELEMENTS : 0) |
    (clamped.relations ? DISPLAY_RELATIONS : 0) |
    (clamped.specializationElements ? DISPLAY_SPECIALIZATION_ELEMENTS : 0) |
    (clamped.specializationRelations ? DISPLAY_SPECIALIZATION_RELATIONS : 0);
  return [
    `display=${String(display)}`,
    `rows=${String(clamped.rowsPerColumn)}`,
    `offset=${String(clamped.widthOffset)}`,
    `color=${String(clamped.colorScheme)}`,
    `sort=${String(clamped.sortMethod)}`,
  ].join(',');
}

/** Whether every number of the options is an integer within its bounds. */
export function isValidLegendOptions(options: LegendOptions): boolean {
  const numbers = [
    options.rowsPerColumn,
    options.widthOffset,
    options.colorScheme,
    options.sortMethod,
  ];
  if (!numbers.every((value) => Number.isInteger(value))) {
    return false;
  }
  const clamped = clampLegendOptions(options);
  return (
    clamped.rowsPerColumn === options.rowsPerColumn &&
    clamped.widthOffset === options.widthOffset &&
    clamped.colorScheme === options.colorScheme &&
    clamped.sortMethod === options.sortMethod
  );
}
