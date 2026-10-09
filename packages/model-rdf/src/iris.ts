// The IRIs of a stored model (ADR-0007): the model is `<base>model/<modelId>`, an object with an
// Archi ID `<model IRI>/<kind>/<archiId>`, an object without one `<owner IRI>/<list>/<index>`, and
// an image `<model IRI>/image/<path>`. The app-api translates between IRIs and route IDs here only.

import type { RdfIriKind } from '@webarchi/core';

import { ModelRdfError } from './errors.ts';

/** A model ID: unreserved characters only, so that it needs no encoding in an IRI. */
const MODEL_ID = /^[A-Za-z0-9._~-]+$/;

/**
 * Percent-encodes everything but the unreserved characters of RFC 3986, so that any Archi ID or
 * image path is one segment of an IRI.
 */
export function encodeIriSegment(text: string): string {
  return encodeURIComponent(text).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** The inverse of {@link encodeIriSegment}. */
export function decodeIriSegment(segment: string): string {
  return decodeURIComponent(segment);
}

/** The IRI of a model: `<baseIri>model/<modelId>`. */
export function modelIri(baseIri: string, modelId: string): string {
  if (!/^[a-z][a-z0-9+.-]*:/i.test(baseIri) || !baseIri.endsWith('/')) {
    throw new ModelRdfError(
      'InvalidModelIri',
      `The base IRI must be an absolute IRI that ends with a slash: ${baseIri}`,
    );
  }
  if (!MODEL_ID.test(modelId)) {
    throw new ModelRdfError(
      'InvalidModelIri',
      `A model ID may hold only letters, digits, and "-._~": ${modelId}`,
    );
  }
  return `${baseIri}model/${modelId}`;
}

/** The model ID of a model IRI under the base, or `undefined` for any other IRI. */
export function modelIdOf(baseIri: string, iri: string): string | undefined {
  const prefix = `${baseIri}model/`;
  if (!iri.startsWith(prefix)) {
    return undefined;
  }
  const id = iri.slice(prefix.length);
  return MODEL_ID.test(id) ? id : undefined;
}

/** Whether a text can be a model ID: unreserved characters only. */
export function isModelId(text: string): boolean {
  return MODEL_ID.test(text);
}

/** The IRI of an object with an Archi ID. */
export function resourceIri(model: string, kind: Exclude<RdfIriKind, 'model'>, archiId: string) {
  return `${model}/${kind}/${encodeIriSegment(archiId)}`;
}

/** The IRI of an image, by its path in the archive. */
export function imageIri(model: string, path: string): string {
  return `${model}/image/${encodeIriSegment(path)}`;
}
