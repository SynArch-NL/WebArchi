/**
 * The stored images of a model as the editor asks for them (ADR-0007): whether a resource is one,
 * its bytes, and the path of the image with the same bytes. More than one operation asks it.
 *
 * Archi source (Archi's own code, MIT): `ArchiveManager.addByteContentEntry` (bytes are kept once).
 */

import { RDF_TERMS } from '@webarchi/core';
import { fromHex, svgBytes, svgSource, toHex } from '@webarchi/model-rdf';

import type { HealthyDataClient, StoredTriple, SubjectGraph } from '../../healthydata/client.ts';
import { valueOf } from '../../healthydata/stored-triples.ts';
import { inModel, textObject } from '../model-queries.ts';

/** Whether the triples at an IRI are those of a stored image. */
export function isImageResource(triples: readonly StoredTriple[]): boolean {
  return triples.some(
    (triple) => triple.predicate === RDF_TERMS.type && triple.object === RDF_TERMS.imageClass,
  );
}

/** The bytes of a stored image, from its hexadecimal or its SVG source (decision K). */
export function imageBytes(triples: readonly StoredTriple[]): Uint8Array | undefined {
  const data = valueOf(triples, RDF_TERMS.imageData);
  if (data !== undefined) {
    return fromHex(data);
  }
  const source = valueOf(triples, RDF_TERMS.imageSvg);
  return source === undefined ? undefined : svgBytes(source);
}

/**
 * The path of the image of the model with the same bytes, if it holds one: Archi keeps bytes
 * once (ArchiveManager.addByteContentEntry). The bytes are stored as hexadecimal, or as SVG
 * source when they are the text of an SVG file, so both forms are searched; a stored value is
 * found by its exact literal. Of several, the first path.
 */
export async function pathOfBytes(
  client: HealthyDataClient,
  model: string,
  bytes: Uint8Array,
): Promise<string | undefined> {
  const source = svgSource('image.svg', bytes);
  const found = await Promise.all([
    client.subjectGraphsMatching([
      inModel(model),
      {
        predicate: RDF_TERMS.imageData,
        objects: [{ termType: 'literal', value: toHex(bytes), datatype: 'xsd:hexBinary' }],
      },
    ]),
    source === undefined
      ? Promise.resolve([] as SubjectGraph[])
      : client.subjectGraphsMatching([
          inModel(model),
          { predicate: RDF_TERMS.imageSvg, objects: [textObject(source)] },
        ]),
  ]);
  const paths = found
    .flat()
    .filter((graph) => isImageResource(graph.triples))
    .flatMap((graph) =>
      graph.triples
        .filter((triple) => triple.predicate === RDF_TERMS.imagePath)
        .map((triple) => triple.object),
    )
    .sort();
  return paths[0];
}
