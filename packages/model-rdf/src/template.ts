// A model kept as a template (iteration 17): its model resource has the class mdl:Template next to
// mdl:Model, the template's name and description as dcterms:title and dcterms:abstract (they may
// differ from the name and purpose of its model, which are rdfs:label and dcterms:description),
// and the path of its key thumbnail as mdl:keyThumbnail. Its thumbnails are images of the model
// under Thumbnails/, which the .archimate export leaves out, as it writes only the images in use.
//
// Based on the manifest of Archi's templates (MIT, see THIRD_PARTY_NOTICES.md):
// archi-master/com.archimatetool.templates/src/com/archimatetool/templates/model/AbstractTemplate.java.

import { RDF_TERMS, type ArchimateModel } from '@webarchi/core';

import { modelIri } from './iris.ts';
import { modelToTriples, type ModelToTriplesOptions } from './to-triples.ts';
import { XSD_STRING, iri, literal, type RdfObject, type RdfTriple } from './triples.ts';

const DCTERMS = 'http://purl.org/dc/terms/';

export const TEMPLATE_TERMS = {
  /** The second class of the model resource of a template. */
  templateClass: RDF_TERMS.templateClass,
  /** The name of the template (`xsd:string`). */
  name: `${DCTERMS}title`,
  /** The description of the template (`xsd:string`). */
  description: `${DCTERMS}abstract`,
  /** The path of the key thumbnail among the model's images (`xsd:string`). */
  keyThumbnail: RDF_TERMS.keyThumbnail,
} as const;

/** What marks a stored model as a template. */
export interface TemplateMark {
  readonly name: string;
  readonly description: string;
  /** The path of the key thumbnail, for example `Thumbnails/1.png`. */
  readonly keyThumbnail?: string;
}

const TEMPLATE_LITERALS: ReadonlySet<string> = new Set([
  TEMPLATE_TERMS.name,
  TEMPLATE_TERMS.description,
  TEMPLATE_TERMS.keyThumbnail,
]);

/** The object of a template triple from its raw stored value; `undefined` for other predicates. */
export function templateObject(predicate: string, raw: string): RdfObject | undefined {
  return TEMPLATE_LITERALS.has(predicate) ? literal(raw, XSD_STRING) : undefined;
}

/**
 * The triples that mark a model as a template. An empty name or description is left out, as the
 * mapping leaves out a value at its default; it reads back as empty.
 */
export function templateTriples(modelIri: string, mark: TemplateMark): RdfTriple[] {
  const triples: RdfTriple[] = [
    { subject: modelIri, predicate: RDF_TERMS.type, object: iri(TEMPLATE_TERMS.templateClass) },
  ];
  const add = (predicate: string, value: string | undefined) => {
    if (value !== undefined && value !== '') {
      triples.push({ subject: modelIri, predicate, object: literal(value, XSD_STRING) });
    }
  };
  add(TEMPLATE_TERMS.name, mark.name);
  add(TEMPLATE_TERMS.description, mark.description);
  add(TEMPLATE_TERMS.keyThumbnail, mark.keyThumbnail);
  return triples;
}

/** A triple of the model resource, as RDF or as HealthyData returns it (the raw value). */
interface AnyTriple {
  readonly predicate: string;
  readonly object: RdfObject | string | number | boolean;
}

function valueOf(object: AnyTriple['object']): string {
  return typeof object === 'object' ? object.value : String(object);
}

/** Whether the triples of a model resource mark it as a template. */
export function isTemplate(triples: readonly AnyTriple[]): boolean {
  return triples.some(
    (triple) =>
      triple.predicate === RDF_TERMS.type &&
      valueOf(triple.object) === TEMPLATE_TERMS.templateClass,
  );
}

/** The mark of a template from the triples of its model resource; `undefined` for a model. */
export function templateMarkOf(triples: readonly AnyTriple[]): TemplateMark | undefined {
  if (!isTemplate(triples)) {
    return undefined;
  }
  const value = (predicate: string) => {
    const found = triples.find((triple) => triple.predicate === predicate);
    return found === undefined ? undefined : valueOf(found.object);
  };
  const keyThumbnail = value(TEMPLATE_TERMS.keyThumbnail);
  return {
    name: value(TEMPLATE_TERMS.name) ?? '',
    description: value(TEMPLATE_TERMS.description) ?? '',
    ...(keyThumbnail === undefined ? {} : { keyThumbnail }),
  };
}

/**
 * The triples of a template: those of its model with its images and thumbnails (the thumbnails
 * among `options.images` by their path, `Thumbnails/<n>.png`), and the mark of the template.
 * Throws a ModelRdfError as {@link modelToTriples} does.
 */
export function templateToTriples(
  model: ArchimateModel,
  options: ModelToTriplesOptions,
  mark: TemplateMark,
): RdfTriple[] {
  return [
    ...modelToTriples(model, options),
    ...templateTriples(modelIri(options.baseIri, options.modelId), mark),
  ];
}
