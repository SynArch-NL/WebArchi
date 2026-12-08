// Reads a .archimate file from its bytes: a zip archive with `model.xml` and the images in
// `images/`, or the plain XML of the model, as Archi opens both.
//
// Based on Archi (MIT, see THIRD_PARTY_NOTICES.md): IArchiveManager.FACTORY.isArchiveFile and
// ArchiveManager.loadImagesFromModelFile (archi-master/com.archimatetool.editor/src/com/
// archimatetool/editor/model/IArchiveManager.java and model/impl/ArchiveManager.java).

import type { ArchimateModel } from '@webarchi/core';

import { decodeXml } from './decode.ts';
import { IMAGES_FOLDER, imagePathsOf } from './images.ts';
import {
  ArchimateParseError,
  issueSeverity,
  type ArchimateIssue,
  type ArchimateIssueCode,
} from './issues.ts';
import { parseArchimateXml, type ParseOptions } from './parse.ts';
import {
  ArchiveReadError,
  MAX_ARCHIVE_ENTRIES,
  unzipEntries,
  type ArchiveEntryInfo,
} from './zip.ts';

/** The entry of the model in an archive. */
export const ARCHIVE_MODEL_ENTRY = 'model.xml';

/**
 * The default limit on the unpacked size of the entries read from an archive, for a caller that
 * reads its own files. A server that reads uploads passes its own limit (issue #294).
 */
export const DEFAULT_MAX_UNPACKED_BYTES = 512 * 1024 * 1024;

export interface ReadOptions extends ParseOptions {
  /**
   * The largest total size, in bytes, of the model and the images unpacked from an archive
   * ({@link unpackedSizeOf}); a larger archive is rejected before the entry that passes the limit
   * is unpacked, so that never more than the limit is kept. The limit is on those bytes, not on
   * the time that the reading takes.
   */
  readonly maxUnpackedBytes?: number;
}

/**
 * The bytes that an entry of a zip archive takes once it is unpacked, known before it is. A
 * compressed entry is inflated into as many bytes as it declares and no further: one whose stream
 * holds more is refused as a broken archive (issue #358), so its declaration bounds both the
 * bytes that are kept and the work of inflating them. A stored entry is copied as it lies in the
 * archive, whatever it declares, so the bytes it holds count too: an archive whose entries all
 * name the same stored bytes while each declares none would otherwise unpack to any size.
 */
export function unpackedSizeOf(file: ArchiveEntryInfo): number {
  return file.compression === 0 ? Math.max(file.size, file.originalSize) : file.originalSize;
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
  const wanted = (file: ArchiveEntryInfo) => {
    const keep =
      file.name === ARCHIVE_MODEL_ENTRY ||
      (file.name.startsWith(IMAGES_FOLDER) && !file.name.endsWith('/'));
    if (keep) {
      unpackedBytes += unpackedSizeOf(file);
      if (unpackedBytes > maxUnpackedBytes) {
        throw new ArchimateParseError([
          issue(
            'ArchiveTooLarge',
            `The archive is larger than ${maxUnpackedBytes} bytes when unpacked.`,
          ),
        ]);
      }
    }
    return keep;
  };
  let entries: Map<string, Uint8Array>;
  try {
    entries = unzipEntries(bytes, wanted);
  } catch (error) {
    if (error instanceof ArchimateParseError) {
      throw error;
    }
    if (error instanceof ArchiveReadError && error.failure === 'TooManyEntries') {
      throw new ArchimateParseError([
        issue('ArchiveTooLarge', `The archive has more than ${MAX_ARCHIVE_ENTRIES} entries.`),
      ]);
    }
    throw new ArchimateParseError([
      issue(
        'ArchiveError',
        `The zip archive cannot be read: ${error instanceof Error ? error.message : String(error)}`,
      ),
    ]);
  }
  const modelXml = entries.get(ARCHIVE_MODEL_ENTRY);
  if (modelXml === undefined) {
    throw new ArchimateParseError([
      issue('ArchiveError', `The zip archive has no ${ARCHIVE_MODEL_ENTRY}.`),
    ]);
  }
  entries.delete(ARCHIVE_MODEL_ENTRY);
  return { modelXml, images: entries };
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
