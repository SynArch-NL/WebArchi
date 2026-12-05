// Reads which icon Archi shows for each class, as its model tree and properties show them
// (`ArchiLabelProvider.getImage`): every UI provider names its class in `providerFor` and its image
// constant in `getImage`, and the image interface gives the file of that constant.
//
// Archi sources, relative to archi-master/:
// - com.archimatetool.editor/src/com/archimatetool/editor/ui/IArchiImages.java
// - com.archimatetool.editor/src/com/archimatetool/editor/ui/factory/**/*UIProvider.java
// - com.archimatetool.canvas/src/com/archimatetool/canvas/ICanvasImages.java
// - com.archimatetool.canvas/src/com/archimatetool/canvas/factory/*UIProvider.java
// - com.archimatetool.hammer/src/com/archimatetool/hammer/IHammerImages.java, the Validator's images
// - the images in com.archimatetool.editor/img/, com.archimatetool.canvas/img/, and
//   com.archimatetool.hammer/img/ (MIT)

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The icons of palette tools that are no class (ArchimateDiagramEditorPalette): their name in the
 * icons module and their constant in Archi's image interface.
 */
export const TOOL_ICONS = [
  { name: 'MagicConnector', imageInterface: 'IArchiImages', constant: 'ICON_MAGIC_CONNECTION' },
  // The Legend of the View group, and of a note that is a legend (NoteUIProvider.getImage).
  { name: 'DiagramModelLegend', imageInterface: 'IArchiImages', constant: 'ICON_LEGEND' },
  // The Format Painter, primed and empty, and its cursors (FormatPainterToolEntry, FormatPainterInfo).
  { name: 'FormatPainter', imageInterface: 'IArchiImages', constant: 'ICON_FORMAT_PAINTER' },
  {
    name: 'FormatPainterEmpty',
    imageInterface: 'IArchiImages',
    constant: 'ICON_FORMAT_PAINTER_GREY',
  },
  {
    name: 'FormatPainterCursor',
    imageInterface: 'IArchiImages',
    constant: 'CURSOR_FORMAT_PAINTER',
  },
  {
    name: 'FormatPainterEmptyCursor',
    imageInterface: 'IArchiImages',
    constant: 'CURSOR_FORMAT_PAINTER_GREY',
  },
  // The Validator (iteration 16): its own icon, and those of its levels and of its OK.
  { name: 'Validator', imageInterface: 'IHammerImages', constant: 'ICON_APP' },
  { name: 'ValidatorError', imageInterface: 'IHammerImages', constant: 'ICON_ERROR' },
  { name: 'ValidatorWarning', imageInterface: 'IHammerImages', constant: 'ICON_WARNING' },
  { name: 'ValidatorAdvice', imageInterface: 'IHammerImages', constant: 'ICON_ADVICE' },
  { name: 'ValidatorOk', imageInterface: 'IHammerImages', constant: 'ICON_OK' },
];

/** The plugins with UI providers: their image interface, providers, and where their icons go. */
export const ICON_PLUGINS = [
  {
    plugin: 'com.archimatetool.editor',
    imageInterface: 'IArchiImages',
    imagesSource: 'src/com/archimatetool/editor/ui/IArchiImages.java',
    providersDir: 'src/com/archimatetool/editor/ui/factory',
    target: '',
  },
  {
    plugin: 'com.archimatetool.canvas',
    imageInterface: 'ICanvasImages',
    imagesSource: 'src/com/archimatetool/canvas/ICanvasImages.java',
    providersDir: 'src/com/archimatetool/canvas/factory',
    target: 'canvas/',
  },
  // The Validator has no UI providers, only the images of TOOL_ICONS.
  {
    plugin: 'com.archimatetool.hammer',
    imageInterface: 'IHammerImages',
    imagesSource: 'src/com/archimatetool/hammer/IHammerImages.java',
    providersDir: undefined,
    target: 'hammer/',
  },
];

/**
 * The string constants of an image interface, with their concatenations resolved:
 * `String ICON_X = ARCHIMATE_IMGPATH + "x.png";` gives `ICON_X: 'img/archimate/x.png'`.
 *
 * @param {string} source the Java source of the interface
 * @returns {Map<string, string>}
 */
export function parseImageConstants(source) {
  /** @type {Map<string, string>} */
  const expressions = new Map();
  for (const match of source.matchAll(/\bString\s+(\w+)\s*=\s*([^;]+);/g)) {
    expressions.set(match[1] ?? '', (match[2] ?? '').trim());
  }
  /** @type {Map<string, string>} */
  const values = new Map();
  /** @type {(name: string, seen: Set<string>) => string} */
  const resolve = (name, seen) => {
    const known = values.get(name);
    if (known !== undefined) {
      return known;
    }
    const expression = expressions.get(name);
    if (expression === undefined || seen.has(name)) {
      throw new Error(`Cannot resolve the image constant ${name}`);
    }
    seen.add(name);
    const value = expression
      .split('+')
      .map((part) => part.trim())
      .map((part) => {
        const literal = /^"([^"]*)"$/.exec(part);
        return literal === null ? resolve(part, seen) : (literal[1] ?? '');
      })
      .join('');
    values.set(name, value);
    return value;
  };
  for (const name of expressions.keys()) {
    resolve(name, new Set());
  }
  return values;
}

/**
 * The class and image constant of a UI provider. The constant is that of the last image in its
 * `getImage()`, the default when it chooses (a note's icon, unless it is a legend).
 *
 * @param {string} source the Java source of the provider
 * @returns {{ className: string, imageInterface: string, constant: string } | undefined}
 *   undefined for an abstract provider or one without an image
 */
export function parseProvider(source) {
  const provided = /EClass\s+providerFor\(\)\s*\{\s*return\s+\w+\.eINSTANCE\.get(\w+)\(\)/.exec(
    source,
  );
  const body = /public\s+Image\s+getImage\(\)\s*\{([\s\S]*?)\n {4}\}/.exec(source);
  if (provided === null || body === null) {
    return undefined;
  }
  const images = [...(body[1] ?? '').matchAll(/\.getImage\(\s*(\w+)\.(\w+)\s*\)/g)];
  const last = images.at(-1);
  if (last === undefined) {
    return undefined;
  }
  return { className: provided[1] ?? '', imageInterface: last[1] ?? '', constant: last[2] ?? '' };
}

function javaFiles(/** @type {string} */ dir) {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('UIProvider.java'))
    .sort();
}

/**
 * @typedef {object} ClassIcon
 * @property {string} className the metamodel class, such as BusinessActor
 * @property {string} file the icon's path under the web app's icons, such as archimate/business-actor.png
 * @property {string} source the image in archi-master/
 * @property {string | undefined} hidpiSource its `@2x` variant in archi-master/, if Archi has one
 */

/**
 * The icon of every class with a UI provider, sorted by class name.
 *
 * @param {string} archiDir the path of archi-master/
 * @returns {ClassIcon[]}
 */
export function readClassIcons(archiDir) {
  const interfaces = new Map(
    ICON_PLUGINS.map((plugin) => [
      plugin.imageInterface,
      {
        plugin,
        constants: parseImageConstants(
          readFileSync(join(archiDir, plugin.plugin, plugin.imagesSource), 'utf8'),
        ),
      },
    ]),
  );
  /** @type {Map<string, ClassIcon>} */
  const icons = new Map();
  for (const plugin of ICON_PLUGINS) {
    if (plugin.providersDir === undefined) {
      continue;
    }
    const dir = join(archiDir, plugin.plugin, plugin.providersDir);
    for (const file of javaFiles(dir)) {
      const provider = parseProvider(readFileSync(join(dir, file), 'utf8'));
      if (provider === undefined) {
        continue;
      }
      // Eclipse's own images are under the EPL; Archi's providers do not use them for classes.
      if (provider.constant.startsWith('ECLIPSE_')) {
        throw new Error(`${file} uses the Eclipse image ${provider.constant}`);
      }
      const images = interfaces.get(provider.imageInterface);
      const path = images?.constants.get(provider.constant);
      if (images === undefined || path === undefined) {
        throw new Error(`${file}: unknown image ${provider.imageInterface}.${provider.constant}`);
      }
      if (!path.startsWith('img/') || !path.endsWith('.png')) {
        throw new Error(`${file}: ${path} is not a PNG image in img/`);
      }
      const source = `${images.plugin.plugin}/${path}`;
      if (!existsSync(join(archiDir, source))) {
        throw new Error(`${file}: ${source} does not exist`);
      }
      const hidpi = source.replace(/\.png$/, '@2x.png');
      if (icons.has(provider.className)) {
        throw new Error(`Two UI providers for ${provider.className}`);
      }
      icons.set(provider.className, {
        className: provider.className,
        file: `${images.plugin.target}${path.slice('img/'.length)}`,
        source,
        hidpiSource: existsSync(join(archiDir, hidpi)) ? hidpi : undefined,
      });
    }
  }
  for (const tool of TOOL_ICONS) {
    const images = interfaces.get(tool.imageInterface);
    const path = images?.constants.get(tool.constant);
    if (images === undefined || path === undefined || !path.startsWith('img/')) {
      throw new Error(`The tool ${tool.name} has no image ${tool.constant}`);
    }
    const source = `${images.plugin.plugin}/${path}`;
    const hidpi = source.replace(/.png$/, '@2x.png');
    icons.set(tool.name, {
      className: tool.name,
      file: `${images.plugin.target}${path.slice('img/'.length)}`,
      source,
      hidpiSource: existsSync(join(archiDir, hidpi)) ? hidpi : undefined,
    });
  }
  return [...icons.values()].sort((a, b) => (a.className < b.className ? -1 : 1));
}

/**
 * The TypeScript module with the icon of every class.
 *
 * @param {ClassIcon[]} icons
 * @returns {string}
 */
export function renderIconsModule(icons) {
  const entries = icons.map(
    (icon) =>
      `  ${icon.className}: { file: ${JSON.stringify(icon.file)}, hidpi: ${String(icon.hidpiSource !== undefined)} },`,
  );
  return [
    '// Generated by scripts/generate-icons.mjs from the UI providers and images of Archi',
    '// (archi-master/, MIT; see THIRD_PARTY_NOTICES.md). Do not edit.',
    '',
    '/** An icon of Archi, as a path under the icons of the web app, with or without a @2x image. */',
    'export interface ClassIcon {',
    '  readonly file: string;',
    '  readonly hidpi: boolean;',
    '}',
    '',
    '/** The icon of every class, as Archi shows it in its model tree. */',
    'export const CLASS_ICONS: Readonly<Record<string, ClassIcon>> = {',
    ...entries,
    '};',
    '',
  ].join('\n');
}
