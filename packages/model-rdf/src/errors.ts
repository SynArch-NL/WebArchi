// The reasons why a model cannot be mapped to triples, or triples cannot be read as a model.

export const MODEL_RDF_ERROR_CODES = [
  /** The base IRI or the model ID cannot form a model IRI. */
  'InvalidModelIri',
  /** Two objects of the model would get the same IRI (a duplicate Archi ID). */
  'DuplicateIri',
  /** A reference points to an object that the model does not have. */
  'UnresolvedReference',
  /** A value is not one of the values of its value list, such as an access type of 7. */
  'UnknownValue',
  /** A value does not fit its datatype, or a literal cannot be read as one. */
  'InvalidValue',
  /** A text of a model, or the path of an image, holds a character that XML 1.0 cannot hold. */
  'InvalidText',
  /** An image is larger than {@link MAX_IMAGE_BYTES}. */
  'ImageTooLarge',
  /** The triples hold no model with the given IRI. */
  'ModelNotFound',
  /** The triples hold no resource with the given IRI, in a read of part of a model. */
  'ResourceNotFound',
  /** A resource has no known class, or more than one. */
  'UnknownClass',
  /** A resource lacks a value that it must have, such as its Archi ID or its position. */
  'MissingValue',
  /** A resource has more values for a feature than the feature holds. */
  'TooManyValues',
  /** Two resources in one list have the same position. */
  'DuplicatePosition',
  /** A resource of the model is not reachable from the model, or is in no list of its container. */
  'UnexpectedResource',
] as const;

export type ModelRdfErrorCode = (typeof MODEL_RDF_ERROR_CODES)[number];

export class ModelRdfError extends Error {
  override readonly name = 'ModelRdfError';
  readonly code: ModelRdfErrorCode;
  /** The IRI of the resource, or the Archi ID of the object, that the error is about. */
  readonly subject: string | undefined;

  constructor(code: ModelRdfErrorCode, message: string, subject?: string) {
    super(message);
    this.code = code;
    this.subject = subject;
  }
}
