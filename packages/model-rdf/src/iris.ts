// The IRIs of a stored model (ADR-0007): the model is `<base>model/<modelId>`, an object with an
// Archi ID `<model IRI>/<kind>/<archiId>`, an object without one `<owner IRI>/<list>/<index>`, and
// an image `<model IRI>/image/<path>`. The app-api translates between IRIs and route IDs here only.

import { RDF_FEATURES, isSemanticBaseIri, type RdfIriKind } from '@webarchi/core';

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
  if (!isSemanticBaseIri(baseIri)) {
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

/** The kinds of resource with an Archi ID in their IRI, other than the model. */
const ARCHI_ID_KINDS: ReadonlySet<string> = new Set([
  'profile',
  'folder',
  'concept',
  'component',
  'view',
]);

/**
 * The Archi ID in the IRI of a resource of the given model (`<model IRI>/<kind>/<archiId>`), or
 * `undefined` for any other IRI, such as one of another model or of an object without an Archi ID.
 */
export function archiIdOf(model: string, iri: string): string | undefined {
  if (!iri.startsWith(`${model}/`)) {
    return undefined;
  }
  const [kind, segment, ...rest] = iri.slice(model.length + 1).split('/');
  if (kind === undefined || segment === undefined || segment === '' || rest.length > 0) {
    return undefined;
  }
  if (!ARCHI_ID_KINDS.has(kind)) {
    return undefined;
  }
  try {
    return decodeIriSegment(segment);
  } catch {
    return undefined;
  }
}

/** The list segments in the IRIs of objects without an Archi ID: `<owner IRI>/<segment>/<index>`. */
const OWNED_SEGMENTS: ReadonlySet<string> = new Set(
  Object.values(RDF_FEATURES).flatMap((mapping) =>
    mapping.kind === 'contained' && mapping.segment !== undefined ? [mapping.segment] : [],
  ),
);

/**
 * Whether a resource is an object without an Archi ID within the owner, at any depth: one of its
 * properties, features, or bendpoints, or the metadata of a model with its entries. A contained
 * object with its own Archi ID, such as a concept in a folder, is not owned in this sense.
 */
export function isOwnedBy(subject: string, owner: string): boolean {
  if (!subject.startsWith(`${owner}/`)) {
    return false;
  }
  const [segment] = subject.slice(owner.length + 1).split('/', 1);
  return segment !== undefined && OWNED_SEGMENTS.has(segment);
}
