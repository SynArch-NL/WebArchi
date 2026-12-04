// Reads and writes Archi's model templates (`.architemplate`): a zip with `manifest.xml`, the
// thumbnails of the views as `Thumbnails/<n>.png`, and the model as `model.archimate`, which is the
// plain XML of the model or, when it has images, an archive of its own.
//
// Based on Archi (MIT, see THIRD_PARTY_NOTICES.md), in archi-master/com.archimatetool.templates/
// src/com/archimatetool/templates/:
//   model/AbstractTemplate.java (createManifestDocument, loadManifest, getThumbnailCount,
//     getKeyThumbnail), model/ITemplate.java and model/TemplateManager.java (the entry names and
//     limits), model/ITemplateXMLTags.java (the manifest's tags), model/messages.properties,
//   impl/wizard/SaveArchimateModelAsTemplateWizard.java (createZipFile: the order of the entries
//     and the numbers of the thumbnails; createManifest),
//   impl/wizard/NewArchimateModelFromTemplateWizard.java (createNewModel: the name and new IDs).
//
// Deviations from Archi:
// - a manifest with a name but no description reads as an empty description, where Archi fails
//   with a NullPointerException, and a description is read without a name too, where Archi drops
//   it (it tests the name element before it reads the description);
// - the zip's entries carry a fixed time, so that the same template gives the same bytes;
// - the model entry stays bytes here: whoever reads a template loads it as a `.archimate` file.

import { unzipSync, zipSync, type UnzipFileInfo, type Zippable } from 'fflate';

import { ARCHIVE_MODEL_ENTRY, isZip, unpackedSizeOf } from '@webarchi/archimate-io';
import { withNewIds, type ArchimateModel } from '@webarchi/core';

import { XmlReadError, attributeOf, childOf, readXml } from '../xml/read.ts';
import { element, writeXml } from '../xml/write.ts';

/** The TextDecoder and TextEncoder of browsers and Node (no DOM or Node types in this package). */
declare class TextDecoder {
  constructor(label?: string, options?: { fatal?: boolean; ignoreBOM?: boolean });
  decode(input?: Uint8Array): string;
}
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}

/** The file extension of a template. */
export const TEMPLATE_FILE_EXTENSION = '.architemplate';
/** The entries of a template (TemplateManager.ZIP_ENTRY_*). */
export const TEMPLATE_MANIFEST_ENTRY = 'manifest.xml';
export const TEMPLATE_MODEL_ENTRY = 'model.archimate';
export const TEMPLATE_THUMBNAILS_FOLDER = 'Thumbnails/';
/** The type of a model template in its manifest (ArchimateModelTemplate.getType). */
export const MODEL_TEMPLATE_TYPE = 'model';
/** At most this many thumbnails besides the key thumbnail (ITemplate.MAX_THUMBNAILS). */
export const MAX_TEMPLATE_THUMBNAILS = 50;
/** The largest width and height of a thumbnail (TemplateManager.THUMBNAIL_WIDTH and _HEIGHT). */
export const TEMPLATE_THUMBNAIL_SIZE = 512;
/** The number of the key thumbnail, which Archi gives the view chosen for it. */
export const KEY_THUMBNAIL_NUMBER = 1;
/** The name of a model from a template starts with this (NewArchimateModelFromTemplateWizard_1). */
export const NEW_MODEL_NAME_PREFIX = '(new)';
/** The default limit on the unpacked size of a template's entries. */
export const DEFAULT_MAX_TEMPLATE_BYTES = 512 * 1024 * 1024;

/** Archi's messages of a template it cannot read (model/messages.properties). */
export const TEMPLATE_MESSAGES = {
  manifestMissing: 'Template manifest is missing.',
  wrongFormat: 'Wrong template format.',
} as const;

export type TemplateReadErrorCode =
  /** The file is not a zip archive, or the archive cannot be read. */
  | 'NotATemplate'
  /** The archive is larger than the limit when unpacked. */
  | 'TemplateTooLarge'
  /** The archive has no `manifest.xml` (Archi's "Template manifest is missing."). */
  | 'ManifestMissing'
  /** The manifest is not well-formed XML. */
  | 'ManifestInvalid'
  /** The manifest names another type than `model` (Archi's "Wrong template format."). */
  | 'WrongFormat'
  /** The archive has no `model.archimate`. */
  | 'ModelMissing';

export class TemplateReadError extends Error {
  override readonly name = 'TemplateReadError';
  readonly code: TemplateReadErrorCode;

  constructor(code: TemplateReadErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

/** What the manifest of a template says about it. */
export interface TemplateManifest {
  /** The name of the template, which may differ from the name of its model. */
  readonly name: string;
  readonly description: string;
  /** The path of the key thumbnail in the archive, for example `Thumbnails/1.png`. */
  readonly keyThumbnail?: string;
}

export interface ArchimateTemplate {
  readonly manifest: TemplateManifest;
  /** The `model.archimate` entry, as a `.archimate` file. */
  readonly modelFile: Uint8Array;
  /** The thumbnails `Thumbnails/<n>.png` by their number n, from 1, in the order of the archive. */
  readonly thumbnails: ReadonlyMap<number, Uint8Array>;
}

/** The path of a thumbnail in a template (AbstractTemplate.getThumbnailEntryName). */
export function thumbnailPath(number: number): string {
  return `${TEMPLATE_THUMBNAILS_FOLDER}${String(number)}.png`;
}

/** The number of a thumbnail from its path, or `undefined` for another path. */
export function thumbnailNumberOf(path: string): number | undefined {
  const match = /^Thumbnails\/([1-9][0-9]*)\.png$/.exec(path);
  if (match === null) {
    return undefined;
  }
  const number = Number(match[1]);
  return Number.isSafeInteger(number) ? number : undefined;
}

/**
 * The number of the thumbnail that the key thumbnail path names, as Archi takes it: the digits of
 * the path (AbstractTemplate.getKeyThumbnail); `undefined` when it names none.
 */
export function keyThumbnailNumber(manifest: TemplateManifest): number | undefined {
  const digits = manifest.keyThumbnail?.replace(/[^0-9]+/g, '') ?? '';
  if (digits === '') {
    return undefined;
  }
  const number = Number.parseInt(digits, 10);
  return Number.isSafeInteger(number) && number <= 2_147_483_647 ? number : undefined;
}

/**
 * The manifest of a template, as Archi writes it (createManifestDocument): the type and the time
 * in milliseconds as attributes, then the name, the description, and the key thumbnail when it
 * has one, in JDOM's pretty format.
 */
export function writeManifest(manifest: TemplateManifest, timestamp: number): string {
  const root = element('manifest', [
    ['type', MODEL_TEMPLATE_TYPE],
    ['timestamp', String(Math.trunc(timestamp))],
  ]);
  const name = element('name');
  name.text = manifest.name;
  const description = element('description');
  description.text = manifest.description;
  root.children.push(name, description);
  if (manifest.keyThumbnail !== undefined) {
    const key = element('key-thumbnail');
    key.text = manifest.keyThumbnail;
    root.children.push(key);
  }
  return writeXml(root);
}

/** The manifest from its text (loadManifest). Throws {@link TemplateReadError}. */
export function readManifest(text: string): TemplateManifest {
  let root;
  try {
    root = readXml(text);
  } catch (error: unknown) {
    if (error instanceof XmlReadError) {
      throw new TemplateReadError('ManifestInvalid', error.message);
    }
    throw error;
  }
  // A manifest without a type comes from Archi before 2.1, or was edited by its template manager
  // before that kept the type.
  const type = attributeOf(root, 'type');
  if (type !== undefined && type !== MODEL_TEMPLATE_TYPE) {
    throw new TemplateReadError('WrongFormat', TEMPLATE_MESSAGES.wrongFormat);
  }
  const keyThumbnail = childOf(root, '', 'key-thumbnail')?.text;
  return {
    name: childOf(root, '', 'name')?.text ?? '',
    description: childOf(root, '', 'description')?.text ?? '',
    ...(keyThumbnail === undefined ? {} : { keyThumbnail }),
  };
}

export interface ReadTemplateOptions {
  /**
   * The largest total size in bytes of the entries read (`unpackedSizeOf` of
   * `@webarchi/archimate-io`); a larger template is refused before the entry that passes the
   * limit is unpacked. The limit is on the bytes kept, not on the time of the reading. The model
   * of a template may be an archive itself, which its own reader bounds.
   */
  readonly maxUnpackedBytes?: number;
}

/** A template from the bytes of its file. Throws {@link TemplateReadError}. */
export function readTemplate(
  bytes: Uint8Array,
  options: ReadTemplateOptions = {},
): ArchimateTemplate {
  if (!isZip(bytes)) {
    throw new TemplateReadError('NotATemplate', 'The template is not a zip archive.');
  }
  const limit = options.maxUnpackedBytes ?? DEFAULT_MAX_TEMPLATE_BYTES;
  let unpacked = 0;
  const wanted = (file: UnzipFileInfo) => {
    const keep =
      file.name === TEMPLATE_MANIFEST_ENTRY ||
      file.name === TEMPLATE_MODEL_ENTRY ||
      thumbnailNumberOf(file.name) !== undefined;
    if (keep) {
      unpacked += unpackedSizeOf(file);
      if (unpacked > limit) {
        throw new TemplateReadError(
          'TemplateTooLarge',
          `The template is larger than ${String(limit)} bytes when unpacked.`,
        );
      }
    }
    return keep;
  };
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, { filter: wanted });
  } catch (error: unknown) {
    if (error instanceof TemplateReadError) {
      throw error;
    }
    throw new TemplateReadError(
      'NotATemplate',
      `The template cannot be read: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const manifestBytes = entries[TEMPLATE_MANIFEST_ENTRY];
  if (manifestBytes === undefined) {
    throw new TemplateReadError('ManifestMissing', TEMPLATE_MESSAGES.manifestMissing);
  }
  let manifestText: string;
  try {
    manifestText = new TextDecoder('utf-8', { fatal: true }).decode(manifestBytes);
  } catch {
    throw new TemplateReadError('ManifestInvalid', 'The manifest is not UTF-8.');
  }
  const manifest = readManifest(manifestText);
  const modelFile = entries[TEMPLATE_MODEL_ENTRY];
  if (modelFile === undefined) {
    throw new TemplateReadError('ModelMissing', `The template has no ${TEMPLATE_MODEL_ENTRY}.`);
  }
  const thumbnails = new Map<number, Uint8Array>();
  for (const [name, entry] of Object.entries(entries)) {
    const number = thumbnailNumberOf(name);
    if (number !== undefined) {
      thumbnails.set(number, entry);
    }
  }
  return { manifest, modelFile, thumbnails };
}

/** A fixed time for the entries of a template, so that the same template gives the same bytes. */
const ZIP_ENTRY_TIME = new Date(1980, 0, 1);

export interface WriteTemplateOptions {
  /** The time of the manifest in milliseconds since 1970; now by default. */
  readonly timestamp?: number;
}

/**
 * The file of a template, as Archi's Save As Template writes it (createZipFile): the manifest, the
 * thumbnails in the given order, then the model.
 */
export function writeTemplate(
  template: ArchimateTemplate,
  options: WriteTemplateOptions = {},
): Uint8Array {
  const entries: Zippable = {
    [TEMPLATE_MANIFEST_ENTRY]: [
      new TextEncoder().encode(writeManifest(template.manifest, options.timestamp ?? Date.now())),
      { mtime: ZIP_ENTRY_TIME },
    ],
  };
  for (const [number, bytes] of template.thumbnails) {
    // A PNG is compressed already.
    entries[thumbnailPath(number)] = [bytes, { mtime: ZIP_ENTRY_TIME, level: 0 }];
  }
  entries[TEMPLATE_MODEL_ENTRY] = [template.modelFile, { mtime: ZIP_ENTRY_TIME }];
  return zipSync(entries);
}

/**
 * The numbers of the thumbnails of the views, as Save As Template gives them: the key view 1, the
 * other views 2, 3, … in their order, up to {@link MAX_TEMPLATE_THUMBNAILS}; a view past the
 * limit gets none.
 */
export function thumbnailNumbers(
  viewIds: readonly string[],
  keyViewId: string | undefined,
): Map<string, number> {
  const numbers = new Map<string, number>();
  let next = 2;
  for (const id of viewIds) {
    if (id === keyViewId) {
      numbers.set(id, KEY_THUMBNAIL_NUMBER);
    } else if (next <= MAX_TEMPLATE_THUMBNAILS) {
      numbers.set(id, next++);
    }
  }
  return numbers;
}

/**
 * The model that New Model From Template creates from a template's model: new IDs for every
 * object, and the name "(new) <name>".
 */
export function modelFromTemplate(model: ArchimateModel, newId?: () => string): ArchimateModel {
  const renewed = withNewIds(model, newId);
  return { ...renewed, name: `${NEW_MODEL_NAME_PREFIX} ${model.name}` };
}

/** Whether bytes look like a template: a zip with a manifest and no `model.xml` of its own. */
export function isTemplateFile(bytes: Uint8Array): boolean {
  if (!isZip(bytes)) {
    return false;
  }
  try {
    const names: string[] = [];
    unzipSync(bytes, {
      filter: (file) => {
        names.push(file.name);
        return false;
      },
    });
    return names.includes(TEMPLATE_MANIFEST_ENTRY) && !names.includes(ARCHIVE_MODEL_ENTRY);
  } catch {
    return false;
  }
}
