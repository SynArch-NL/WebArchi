/**
 * The images of a model, as operations of the editor (ADR-0014): the bytes of an image are kept
 * once (ADR-0007), and an image goes only when nothing shows it.
 *
 * Archi source (Archi's own code, MIT): `ArchiveManager` (`addImageFromFile`,
 * `addByteContentEntry`).
 */

import { imageFormat, MAX_IMAGE_BYTES, RDF_TERMS } from '@webarchi/core';
import { imageIri, imageToTriples, refOf } from '@webarchi/model-rdf';

import { base64Bytes, base64Text } from '../../base64.ts';
import { IMAGE_USER_CLASSES } from '../../mapping.ts';
import { inModel, ofClasses, textObject } from '../../model-queries.ts';
import { toTripleInput } from '../../model-store.ts';
import type { AddImageOperation, DeleteImageOperation } from '../../operations-contract.ts';
import { assertModel, type Built, type EditorContext } from '../context.ts';
import { OperationError } from '../errors.ts';
import { assertXmlText } from '../request-checks.ts';
import { imageBytes, isImageResource, pathOfBytes } from '../stored-images.ts';

/**
 * Adds an image (Archi: ArchiveManager.addImageFromFile and addByteContentEntry): bytes that the
 * model holds keep their path and change nothing; others take the path of the operation. A
 * restore, the inverse of a delete, puts the image back under its path as it was.
 */
async function buildAddImage(
  context: EditorContext,
  model: string,
  modelId: string,
  operation: AddImageOperation,
  at: string,
): Promise<Built> {
  const { client, lastChange } = context;
  const bytes = base64Bytes(operation.data);
  if (bytes === undefined) {
    throw new OperationError('UnsupportedImage', 'The image data is not base64');
  }
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw new OperationError(
      'ImageTooLarge',
      `The image has ${String(bytes.length)} bytes; at most ${String(MAX_IMAGE_BYTES)} can be stored`,
    );
  }
  const restore = operation.restore === true;
  if (!restore && imageFormat(bytes) === undefined) {
    throw new OperationError(
      'UnsupportedImage',
      'Not a supported image file: a PNG, JPEG, GIF, BMP, TIFF, ICO, or SVG file is',
    );
  }
  assertXmlText(operation.path, 'image path');
  const modelOwn = await client.triplesOfSubject(model);
  assertModel(modelOwn, modelId);
  const existing = restore ? undefined : await pathOfBytes(client, model, bytes);
  if (existing !== undefined) {
    return { change: undefined, versions: [], inverse: operation, image: existing };
  }
  if (isImageResource(await client.triplesOfSubject(imageIri(model, operation.path)))) {
    throw new OperationError(
      'ObjectExists',
      `The model holds another image under ${operation.path}`,
    );
  }
  const last = lastChange(model, modelOwn, { by: context.actor(), at, operation: operation.type });
  return {
    change: {
      deleteTripleIds: last.deleteIds,
      insert: [...imageToTriples(model, operation.path, bytes), ...last.insert].map(toTripleInput),
    },
    versions: [],
    inverse: { type: 'deleteImage', path: operation.path },
    image: operation.path,
  };
}

/**
 * Deletes an image that no diagram object or specialization of the model shows, as the image
 * gallery deletes one; Archi drops such images when it saves the model.
 */
async function buildDeleteImage(
  context: EditorContext,
  model: string,
  modelId: string,
  operation: DeleteImageOperation,
  at: string,
): Promise<Built> {
  const { client, lastChange } = context;
  const subject = imageIri(model, operation.path);
  const [modelOwn, own, users] = await Promise.all([
    client.triplesOfSubject(model),
    client.triplesOfSubject(subject),
    client.subjectGraphsMatching([
      inModel(model),
      { predicate: RDF_TERMS.imagePath, objects: [textObject(operation.path)] },
      ofClasses(IMAGE_USER_CLASSES),
    ]),
  ]);
  assertModel(modelOwn, modelId);
  if (!isImageResource(own)) {
    throw new OperationError('ObjectNotFound', `The model has no image ${operation.path}`);
  }
  const user = users.find((graph) => graph.subject !== subject);
  if (user !== undefined) {
    const id = refOf(model, user.subject)?.id;
    throw new OperationError(
      'ImageInUse',
      `The image ${operation.path} is shown by ${id === undefined ? 'an object' : `the object ${id}`}`,
    );
  }
  const bytes = imageBytes(own);
  if (bytes === undefined) {
    throw new OperationError(
      'StoredModelInvalid',
      `The stored image ${operation.path} has no readable bytes`,
    );
  }
  const last = lastChange(model, modelOwn, { by: context.actor(), at, operation: operation.type });
  return {
    change: {
      deleteTripleIds: [...own.map((triple) => triple.id), ...last.deleteIds],
      insert: last.insert.map(toTripleInput),
    },
    versions: [],
    // The image as it was: an imported model may hold a format that an upload is not, or the
    // same bytes under two paths.
    inverse: { type: 'addImage', path: operation.path, data: base64Text(bytes), restore: true },
  };
}

export function imageEdits(context: EditorContext) {
  /** Adds an image to the model, or deletes one. */
  function buildImage(
    model: string,
    modelId: string,
    operation: AddImageOperation | DeleteImageOperation,
    at: string,
  ): Promise<Built> {
    switch (operation.type) {
      case 'addImage':
        return buildAddImage(context, model, modelId, operation, at);
      case 'deleteImage':
        return buildDeleteImage(context, model, modelId, operation, at);
    }
  }

  return { buildImage };
}
