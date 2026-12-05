import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { RDF_TERMS } from '@webarchi/core';
import { PROVENANCE, modelIri, modelToTriples } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import {
  DEMO_MODEL_FILE_NAME,
  DEMO_MODEL_ID,
  MODEL_OBJECT_KIND,
  demoModelTriples,
  installationActorIri,
} from '../src/index.ts';
import { toQuads, validateQuads } from '../testing/shacl.ts';

const BASE = 'https://synarch.nl/id/';
const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);

describe('demoModelTriples', () => {
  const triples = demoModelTriples(BASE);
  const model = modelIri(BASE, DEMO_MODEL_ID);

  it('maps Archisurance as an import does, under the fixed model ID', () => {
    const file = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE)));
    const mapped = modelToTriples(file.model, { baseIri: BASE, modelId: DEMO_MODEL_ID });
    expect(triples.slice(0, mapped.length)).toEqual(mapped);
    expect(triples.every((triple) => triple.subject.startsWith(model))).toBe(true);
  });

  it('records the installation and the file as provenance, without a time', () => {
    const provenance = triples.slice(-2);
    expect(provenance).toEqual([
      {
        subject: model,
        predicate: PROVENANCE.attributedTo,
        object: { termType: 'iri', value: installationActorIri(BASE) },
      },
      {
        subject: model,
        predicate: PROVENANCE.source,
        object: {
          termType: 'literal',
          value: DEMO_MODEL_FILE_NAME,
          datatype: 'http://www.w3.org/2001/XMLSchema#string',
        },
      },
    ]);
    expect(triples.some((triple) => triple.predicate === PROVENANCE.generatedAt)).toBe(false);
  });

  it('gives the same triples at every installation, under the configured base IRI', () => {
    expect(demoModelTriples(BASE)).toEqual(triples);
    const other = demoModelTriples('https://example.org/data/');
    expect(other).toHaveLength(triples.length);
    expect(
      other.every((triple) =>
        triple.subject.startsWith(`https://example.org/data/model/${DEMO_MODEL_ID}`),
      ),
    ).toBe(true);
  });

  it('conforms to the shapes', { timeout: 60_000 }, async () => {
    expect(await validateQuads(toQuads(triples))).toEqual([]);
  });
});

describe('MODEL_OBJECT_KIND', () => {
  it('knows the object of every predicate of the demo model', () => {
    for (const triple of demoModelTriples(BASE)) {
      const kind = MODEL_OBJECT_KIND(triple.predicate);
      if (triple.object.termType === 'iri') {
        expect(kind, triple.predicate).toEqual({ termType: 'iri' });
      } else {
        expect(kind, triple.predicate).toEqual({
          termType: 'literal',
          datatype: triple.object.datatype.replace('http://www.w3.org/2001/XMLSchema#', 'xsd:'),
        });
      }
    }
  });

  it('reads predicates outside the mapping as text', () => {
    expect(MODEL_OBJECT_KIND('http://example.org/unknown')).toEqual({
      termType: 'literal',
      datatype: 'xsd:string',
    });
    expect(MODEL_OBJECT_KIND(RDF_TERMS.model)).toEqual({ termType: 'iri' });
  });

  it('reads the provenance as the app-api does', () => {
    expect(MODEL_OBJECT_KIND(PROVENANCE.attributedTo)).toEqual({ termType: 'iri' });
    expect(MODEL_OBJECT_KIND(PROVENANCE.generatedAt)).toEqual({
      termType: 'literal',
      datatype: 'xsd:dateTime',
    });
    expect(MODEL_OBJECT_KIND(PROVENANCE.source)).toEqual({
      termType: 'literal',
      datatype: 'xsd:string',
    });
  });
});
