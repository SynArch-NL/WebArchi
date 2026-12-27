/**
 * What several objects of a stored model own, found for each of them (ADR-0014): more than one part
 * writes many objects in one change, with what each owns.
 */

import { RDF_TERMS } from '@webarchi/core';
import { metadataIri } from '@webarchi/model-rdf';

import type { SubjectGraph } from '../../healthydata/client.ts';
import { valueOf } from '../../healthydata/stored-triples.ts';

/**
 * The resources that objects own without an Archi ID (properties, features, bendpoints), by the
 * object that contains them; the entries of the model's metadata go to the model. A lookup per
 * object, where a filter over all of them for every object grows with the square of their number.
 */
export function ownedByContainer(
  model: string,
  graphs: readonly SubjectGraph[],
): Map<string, SubjectGraph[]> {
  const result = new Map<string, SubjectGraph[]>();
  for (const graph of graphs) {
    const container = valueOf(graph.triples, RDF_TERMS.container);
    const owner = container === metadataIri(model) ? model : container;
    if (owner !== undefined) {
      const list = result.get(owner);
      if (list === undefined) {
        result.set(owner, [graph]);
      } else {
        list.push(graph);
      }
    }
  }
  return result;
}
