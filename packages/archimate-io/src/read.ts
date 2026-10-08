// Reads a .archimate file from its bytes: a zip archive with `model.xml` and the images in
// `images/`, or the plain XML of the model, as Archi opens both.
//
// Based on Archi (MIT, see THIRD_PARTY_NOTICES.md): IArchiveManager.FACTORY.isArchiveFile and
// ArchiveManager.loadImagesFromModelFile (archi-master/com.archimatetool.editor/src/com/
// archimatetool/editor/model/IArchiveManager.java and model/impl/ArchiveManager.java).

import type { ArchimateModel } from '@webarchi/core';
import { unzipSync, type UnzipFileInfo } from 'fflate';

import { decodeXml } from './decode.ts';
import { IMAGES_FOLDER, imagePathsOf } from './images.ts';
import {
  ArchimateParseError,
  issueSeverity,
  type ArchimateIssue,
  type ArchimateIssueCode,
} from './issues.ts';
import { parseArchimateXml, type ParseOptions } from './parse.ts';

/** The entry of the model in an archive. */
export const ARCHIVE_MODEL_ENTRY = 'model.xml';

/** The default limit on the unpacked size of the entries read from an archive. */
export const DEFAULT_MAX_UNPACKED_BYTES = 512 * 1024 * 1024;

export interface ReadOptions extends ParseOptions {
  /**
   * The largest total size, in bytes, of the model and the images unpacked from an archive, as
   * their entries declare it; a larger archive is rejected before it is unpacked.
   */
  readonly maxUnpackedBytes?: number;
}

export interface ArchimateFile {
  readonly model: ArchimateModel;
  /** Problems that did not reject the file (see {@link parseArchimateXml}), then missing images. */
  readonly warnings: readonly ArchimateIssue[];
  /** The images in the archive by path (`images/…`), referenced or not, in archive order. */
  readonly images: ReadonlyMap<string, Uint8Array>;
  /** Whether the file was a zip archive. */
  readonly archive: boolean;
}

function issue(code: ArchimateIssueCode, message: string): ArchimateIssue {
  return { code, severity: issueSeverity(code), message };
}

/**
 * Whether the bytes start like a zip archive: a local file header, an empty archive, or the marker
 * of a split archive in one part (PK 3 4, PK 5 6, PK 7 8).
 */
export function isZip(bytes: Uint8Array): boolean {
  return (
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 3 && bytes[3] === 4) ||
      (bytes[2] === 5 && bytes[3] === 6) ||
      (bytes[2] === 7 && bytes[3] === 8))
  );
}

/** The model and the images of an archive; throws {@link ArchimateParseError} if it cannot. */
function unpackArchive(
  bytes: Uint8Array,
  maxUnpackedBytes: number,
): { modelXml: Uint8Array; images: Map<string, Uint8Array> } {
  let unpackedBytes = 0;
  const wanted = (file: UnzipFileInfo) => {
    const keep =
      file.name === ARCHIVE_MODEL_ENTRY ||
      (file.name.startsWith(IMAGES_FOLDER) && !file.name.endsWith('/'));
    if (keep) {
      unpackedBytes += file.originalSize;
      if (unpackedBytes > maxUnpackedBytes) {
        throw new ArchimateParseError([
          issue(
            'ArchiveError',
            `The archive is larger than ${maxUnpackedBytes} bytes when unpacked.`,
          ),
        ]);
      }
    }
    return keep;
  };
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, { filter: wanted });
  } catch (error) {
    if (error instanceof ArchimateParseError) {
      throw error;
    }
    throw new ArchimateParseError([
      issue(
        'ArchiveError',
        `The zip archive cannot be read: ${error instanceof Error ? error.message : String(error)}`,
      ),
    ]);
  }
  const modelXml = entries[ARCHIVE_MODEL_ENTRY];
  if (modelXml === undefined) {
    throw new ArchimateParseError([
      issue('ArchiveError', `The zip archive has no ${ARCHIVE_MODEL_ENTRY}.`),
    ]);
  }
  const images = new Map(Object.entries(entries).filter(([name]) => name !== ARCHIVE_MODEL_ENTRY));
  return { modelXml, images };
}

/** A warning for every image path of the model that has no image in the file. */
function missingImages(
  model: ArchimateModel,
  images: ReadonlyMap<string, Uint8Array>,
): ArchimateIssue[] {
  return imagePathsOf(model)
    .filter((path) => !images.has(path))
    .map((path) => issue('MissingImage', `The image '${path}' is not in the file.`));
}

/**
 * Reads a .archimate file from its bytes. Throws {@link ArchimateParseError} when the file cannot
 * be read or Archi would reject it.
 */
export function readArchimateFile(bytes: Uint8Array, options: ReadOptions = {}): ArchimateFile {
  const archive = isZip(bytes);
  const { modelXml, images } = archive
    ? unpackArchive(bytes, options.maxUnpackedBytes ?? DEFAULT_MAX_UNPACKED_BYTES)
    : { modelXml: bytes, images: new Map<string, Uint8Array>() };
  let xml: string;
  try {
    xml = decodeXml(modelXml);
  } catch (error) {
    throw new ArchimateParseError([
      issue('XmlError', error instanceof Error ? error.message : String(error)),
    ]);
  }
  const { model, warnings } = parseArchimateXml(xml, options);
  return {
    model,
    warnings: [...warnings, ...missingImages(model, images)],
    images,
    archive,
  };
}
