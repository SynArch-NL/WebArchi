// Writes a model as a .archimate file in the exact form that Archi saves (EMF's XML with Archi's
// extended metadata), so that a model saved by Archi and written again gives the same bytes:
// - the features in the order of xmlFeatureOrder, values equal to their default left out;
// - `xsi:type` where an object's class differs from the type of its feature, and the xsi
//   namespace only when it is used;
// - two spaces of indentation per level, empty elements closed with `/>`;
// - escaping in attributes of & < " and of line feed, carriage return, and tab as character
//   references; in text of & < " and carriage return, with `>` only after `]]`.
// The model version is set to the one Archi writes, and the model checker must find no problem,
// as Archi's save requires.
//
// Based on Archi (MIT, see THIRD_PARTY_NOTICES.md): ArchiveManager.saveModel and
// saveModelToArchiveFile (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/
// model/impl/ArchiveManager.java) and the version and check of EditorModelManager.saveModel. The
// XML form was established from files saved by Archi 5.5 (test/fixtures/archi-5.5); no EMF (EPL)
// code is used.

import {
  ARCHIMATE_FILE_NAMESPACE,
  ARCHI_MODEL_VERSION,
  checkModel,
  getMetamodelClass,
  visitModel,
  type ArchimateModel,
  type ModelCheckIssue,
  type ModelObject,
} from '@webarchi/core';
import { strToU8, zipSync, type Zippable } from 'fflate';

import { IMAGES_FOLDER } from './images.ts';
import { ARCHIVE_MODEL_ENTRY } from './read.ts';
import { xmlFeatureOrder, xmlFormOf, xmlNameOf } from './xml-mapping.ts';

const XSI_NAMESPACE = 'http://www.w3.org/2001/XMLSchema-instance';
const ARCHIMATE_PREFIX = 'archimate';

/** A fixed time for the entries of an archive, so the same model gives the same bytes. */
const ARCHIVE_ENTRY_TIME = new Date(1980, 0, 1);

export interface WriteOptions {
  /**
   * The line separator. Archi writes the one of its platform (CRLF on Windows, LF elsewhere);
   * WebArchi writes LF unless asked otherwise.
   */
  readonly lineSeparator?: '\n' | '\r\n';
}

/** Thrown when a model has problems for which Archi refuses to save it. */
export class ArchimateWriteError extends Error {
  readonly issues: readonly ModelCheckIssue[];

  constructor(issues: readonly ModelCheckIssue[]) {
    super(
      `The model has problems for which Archi refuses to save it:\n${issues.map((issue) => issue.message).join('\n')}`,
    );
    this.name = 'ArchimateWriteError';
    this.issues = issues;
  }
}

/** Characters that XML 1.0 does not allow, including unpaired surrogates. */
/* eslint-disable no-control-regex -- control characters are what it removes */
const NOT_XML =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
/* eslint-enable no-control-regex */

const ATTRIBUTE_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '"': '&quot;',
  '\n': '&#xA;',
  '\r': '&#xD;',
  '\t': '&#x9;',
};

function escapeAttribute(value: string): string {
  return value
    .replace(NOT_XML, '')
    .replace(/[&<"\n\r\t]/g, (character) => ATTRIBUTE_ESCAPES[character] ?? character);
}

function escapeText(value: string, lineSeparator: string): string {
  return value.replace(NOT_XML, '').replace(/[&<"\r\n]|(?<=\]\])>/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '"':
        return '&quot;';
      case '\r':
        return '&#xD;';
      case '\n':
        return lineSeparator;
      default:
        return '&gt;';
    }
  });
}

/** The text of an attribute value as Java writes it. */
function attributeText(value: string | number | boolean): string {
  return typeof value === 'string' ? value : String(value);
}

class XmlWriter {
  readonly #lineSeparator: string;
  #usesXsi = false;

  constructor(lineSeparator: string) {
    this.#lineSeparator = lineSeparator;
  }

  write(model: ArchimateModel): string {
    // All lines go into one list: a model can hold far more objects than a spread or a call
    // with one argument per line allows.
    const lines = ['<?xml version="1.0" encoding="UTF-8"?>'];
    this.#object(
      lines,
      model,
      `${ARCHIMATE_PREFIX}:${xmlNameOf(getClass('ArchimateModel'))}`,
      undefined,
      0,
    );
    const namespaces = [
      ...(this.#usesXsi ? [`xmlns:xsi="${XSI_NAMESPACE}"`] : []),
      `xmlns:${ARCHIMATE_PREFIX}="${ARCHIMATE_FILE_NAMESPACE}"`,
    ].join(' ');
    // The namespaces go first in the start tag of the model; whether xsi is used is only known
    // at the end.
    lines[1] = (lines[1] ?? '').replace(/^<([\w:]+)/, (start) => `${start} ${namespaces}`);
    return lines.join(this.#lineSeparator) + this.#lineSeparator;
  }

  /** Adds the lines of an object's element, with its contents, at the given depth. */
  #object(
    lines: string[],
    object: ModelObject,
    tag: string,
    xsiType: string | undefined,
    depth: number,
  ): void {
    const indent = '  '.repeat(depth);
    const values = object as unknown as Readonly<Record<string, unknown>>;
    const features = xmlFeatureOrder(object.eClass);
    const attributes: string[] = xsiType === undefined ? [] : [`xsi:type="${xsiType}"`];
    let hasContent = false;
    for (const feature of features) {
      const value = values[feature.name];
      if (feature.kind === 'attribute') {
        if (value === undefined || value === feature.defaultValue) {
          continue;
        }
        if (xmlFormOf(feature) === 'attribute') {
          attributes.push(
            `${xmlNameOf(feature)}="${escapeAttribute(attributeText(value as string | number | boolean))}"`,
          );
        } else {
          hasContent = true;
        }
      } else if (feature.containment !== true) {
        const ids = Array.isArray(value)
          ? (value as string[])
          : value === undefined
            ? []
            : [value as string];
        if (ids.length > 0) {
          attributes.push(`${xmlNameOf(feature)}="${escapeAttribute(ids.join(' '))}"`);
        }
      } else if (Array.isArray(value) ? value.length > 0 : value !== undefined) {
        hasContent = true;
      }
    }
    const start = `${indent}<${[tag, ...attributes].join(' ')}`;
    if (!hasContent) {
      lines.push(`${start}/>`);
      return;
    }
    lines.push(`${start}>`);
    for (const feature of features) {
      if (xmlFormOf(feature) !== 'element') {
        continue;
      }
      const value = values[feature.name];
      const name = xmlNameOf(feature);
      if (feature.kind === 'attribute') {
        if (value !== undefined && value !== feature.defaultValue) {
          lines.push(
            `${indent}  <${name}>${escapeText(attributeText(value as string), this.#lineSeparator)}</${name}>`,
          );
        }
        continue;
      }
      const contained = Array.isArray(value)
        ? (value as ModelObject[])
        : value === undefined
          ? []
          : [value as ModelObject];
      for (const child of contained) {
        this.#object(lines, child, name, this.#xsiType(child, feature.type), depth + 1);
      }
    }
    lines.push(`${indent}</${tag}>`);
  }

  /** The `xsi:type` of a contained object, if its class is not the type of its feature. */
  #xsiType(object: ModelObject, featureType: string): string | undefined {
    if (object.eClass === featureType) {
      return undefined;
    }
    this.#usesXsi = true;
    return `${ARCHIMATE_PREFIX}:${xmlNameOf(getClass(object.eClass))}`;
  }
}

function getClass(name: string) {
  const metamodelClass = getMetamodelClass(name);
  if (metamodelClass === undefined) {
    throw new Error(`Unknown model class ${name}`);
  }
  return metamodelClass;
}

/**
 * The XML of a model as Archi saves it, with the model version that Archi writes. It does not
 * check the model; {@link writeArchimateFile} does.
 */
export function serializeArchimateXml(model: ArchimateModel, options: WriteOptions = {}): string {
  return new XmlWriter(options.lineSeparator ?? '\n').write({
    ...model,
    version: ARCHI_MODEL_VERSION,
  });
}

/** The image paths of a model in the order in which they are first used. */
export function imagePathsOf(model: ArchimateModel): string[] {
  const paths = new Set<string>();
  visitModel(model, (object) => {
    const { imagePath } = object as { readonly imagePath?: unknown };
    if (typeof imagePath === 'string' && imagePath !== '') {
      paths.add(imagePath);
    }
  });
  return [...paths];
}

/**
 * A .archimate file of a model, as Archi saves it: a zip archive with `model.xml` and the images
 * in `images/` that the model uses, or plain XML when it uses none of the given images. Throws
 * {@link ArchimateWriteError} when the model checker finds a problem.
 */
export function writeArchimateFile(
  model: ArchimateModel,
  images: ReadonlyMap<string, Uint8Array> = new Map(),
  options: WriteOptions = {},
): Uint8Array {
  const issues = checkModel(model);
  if (issues.length > 0) {
    throw new ArchimateWriteError(issues);
  }
  const xml = strToU8(serializeArchimateXml(model, options));
  // Only paths in the images folder: Archi reads no others from an archive, and another path could
  // clash with model.xml.
  const used = imagePathsOf(model).filter(
    (path) => path.startsWith(IMAGES_FOLDER) && !path.endsWith('/') && images.has(path),
  );
  if (used.length === 0) {
    return xml;
  }
  const entries: Zippable = { [ARCHIVE_MODEL_ENTRY]: xml };
  for (const path of used) {
    const bytes = images.get(path);
    if (bytes !== undefined) {
      entries[path] = bytes;
    }
  }
  return zipSync(entries, { mtime: ARCHIVE_ENTRY_TIME });
}
