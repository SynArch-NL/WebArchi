// The contract of GET /api/metamodel. The TypeBox schema is the single source for validation,
// OpenAPI, and the TypeScript type.

import { Type, type Static } from 'typebox';

const ValueEntry = Type.Object({
  id: Type.String(),
  iri: Type.String(),
  notation: Type.String({ description: 'The value that Archi stores in .archimate files.' }),
});

export const MetamodelResponse = Type.Object(
  {
    source: Type.Object({
      iri: Type.Union([Type.String(), Type.Null()], {
        description: 'The Archi source the installed metamodel was generated from.',
      }),
      versionInfo: Type.Union([Type.String(), Type.Null()]),
    }),
    elementCategories: Type.Array(
      Type.Object({ id: Type.String(), elementTypes: Type.Array(Type.String()) }),
      { description: "Element types per category, in Archi's order." },
    ),
    conceptTypes: Type.Array(
      Type.Object({
        id: Type.String({ description: 'Type name, for example BusinessActor.' }),
        iri: Type.String(),
        label: Type.String({ description: "Archi's default name of a new concept." }),
        kind: Type.Union([Type.Literal('element'), Type.Literal('relationship')]),
        category: Type.Optional(Type.String()),
        relationshipKey: Type.Optional(
          Type.String({ description: 'Key letter in relationshipRules.' }),
        ),
      }),
      { description: "Element types, then relationship types, in Archi's order." },
    ),
    relationshipRules: Type.Record(Type.String(), Type.Record(Type.String(), Type.String()), {
      description:
        'Key letters of the allowed relationships per source and target type; Relationship stands ' +
        'for every relationship type. A lowercase letter is derived, an uppercase letter direct.',
    }),
    viewpoints: Type.Array(
      Type.Object({
        id: Type.String(),
        iri: Type.String(),
        label: Type.String(),
        allowedConceptTypes: Type.Array(Type.String(), {
          description:
            'Junction and Grouping are always allowed; without element or relationship types, ' +
            'all of that kind are allowed.',
        }),
      }),
      { description: 'Sorted by label.' },
    ),
    accessTypes: Type.Array(ValueEntry),
    junctionTypes: Type.Array(ValueEntry),
  },
  { description: 'The ArchiMate metamodel as installed in OneDB.' },
);

export type MetamodelContract = Static<typeof MetamodelResponse>;
