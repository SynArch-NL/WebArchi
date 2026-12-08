// The contract of POST /api/models/import. The TypeBox schema is the single source for validation,
// OpenAPI, and the TypeScript type.

import { Type, type Static } from 'typebox';

import { ErrorResponse } from '../errors.ts';

export const ImportIssue = Type.Object({
  code: Type.String({ description: 'For example UnknownFeature, MissingImage, or WrongFolder.' }),
  message: Type.String(),
  objectId: Type.Optional(Type.String({ description: 'The Archi ID of the object concerned.' })),
  line: Type.Optional(Type.Integer({ description: 'The line in the XML, from 1.' })),
  column: Type.Optional(Type.Integer()),
});

export const ModelImportQuery = Type.Object({
  fileName: Type.Optional(
    Type.String({
      maxLength: 255,
      description: 'The name of the imported file, stored with the model as its source.',
    }),
  ),
  format: Type.Optional(
    Type.Union([Type.Literal('archimate'), Type.Literal('exchange'), Type.Literal('template')], {
      description:
        'The format of the file: an .archimate file (XML or an archive with images), an Open ' +
        'Group Exchange Format 3.1 file, or an .architemplate file, whose model is stored as ' +
        'a new model with new IDs and the name "(new) <name>". Recognised by the content when ' +
        'not given.',
    }),
  ),
});

/** The Dublin Core terms of an exchange export, in the order Archi writes them. */
const DUBLIN_CORE_QUERY = Object.fromEntries(
  [
    'title',
    'creator',
    'subject',
    'description',
    'publisher',
    'contributor',
    'date',
    'type',
    'format',
    'identifier',
    'source',
    'language',
    'relation',
    'coverage',
    'rights',
  ].map((term) => [
    `dc.${term}`,
    Type.Optional(
      Type.String({
        maxLength: 10_000,
        description: `The Dublin Core ${term} of an exchange export's metadata.`,
      }),
    ),
  ]),
);

export const ModelExportQuery = Type.Object({
  format: Type.Optional(
    Type.Union([Type.Literal('archimate'), Type.Literal('exchange'), Type.Literal('csv')], {
      default: 'archimate',
      description:
        'The format: the .archimate file that Archi saves, the Open Group Exchange Format 3.1 ' +
        "as Archi's Export Model To Open Exchange File writes it, or Archi's three CSV files " +
        '(Export Model to CSV) in one zip.',
    }),
  ),
  delimiter: Type.Optional(
    Type.Union([Type.Literal('comma'), Type.Literal('semicolon'), Type.Literal('tab')], {
      default: 'comma',
      description: 'CSV: the delimiter.',
    }),
  ),
  prefix: Type.Optional(
    Type.String({
      maxLength: 200,
      // The names are entries of the zip: a path separator would put them in other folders.
      pattern: '^[^/\\\\\\u0000-\\u001f]*$',
      description:
        'CSV: the prefix of the three file names, without a path separator or control characters.',
    }),
  ),
  encoding: Type.Optional(
    Type.Union([Type.Literal('UTF-8'), Type.Literal('UTF-8 BOM'), Type.Literal('ANSI')], {
      default: 'UTF-8',
      description:
        "CSV: the encoding; ANSI is Java's default charset, which is UTF-8 in Archi, without a " +
        'byte order mark.',
    }),
  ),
  stripNewlines: Type.Optional(
    Type.Boolean({ default: false, description: 'CSV: "Strip newline characters".' }),
  ),
  excel: Type.Optional(Type.Boolean({ default: false, description: 'CSV: "Excel compatible".' })),
  organizations: Type.Optional(
    Type.Boolean({
      default: true,
      description: 'Exchange: write the folders as organizations ("Include Folder Organization").',
    }),
  ),
  language: Type.Optional(
    Type.String({
      pattern: '^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$',
      description: 'Exchange: the language code of xml:lang on every text, such as en.',
    }),
  ),
  validate: Type.Optional(
    Type.Boolean({
      default: true,
      description:
        'Exchange: validate the file against the XSDs of the format before answering it ' +
        '("Validate after export").',
    }),
  ),
  ...DUBLIN_CORE_QUERY,
});

export type ModelExportQuery = Static<typeof ModelExportQuery>;

export const ModelCreateRequest = Type.Object({
  name: Type.Optional(
    Type.String({
      maxLength: 10_000,
      description:
        'The name of the new model; Archi\'s "(new model)" without it, or "(new) <name>" of ' +
        "the template's model.",
    }),
  ),
  templateId: Type.Optional(
    Type.String({
      pattern: '^[A-Za-z0-9._~-]+$',
      maxLength: 200,
      description:
        "Archi's New Model From Template: the stored template whose model is copied with new " +
        'IDs.',
    }),
  ),
});
export type ModelCreateRequest = Static<typeof ModelCreateRequest>;

export const ModelImportResponse = Type.Object({
  id: Type.String({ description: 'The ID of the stored model.' }),
  iri: Type.String({ description: 'The IRI of the stored model.' }),
  name: Type.String(),
  source: Type.Optional(Type.String({ description: 'The name of the imported file.' })),
  importedAt: Type.String({ format: 'date-time' }),
  counts: Type.Object({
    elements: Type.Integer(),
    relationships: Type.Integer(),
    views: Type.Integer(),
    images: Type.Integer({ description: 'The images that the model uses and that were stored.' }),
    triples: Type.Integer({ description: 'The triples written to HealthyData.' }),
  }),
  warnings: Type.Array(ImportIssue, {
    description:
      'Problems that did not stop the import, such as a missing image: the first 100, and then ' +
      'one, IssuesNotListed, that says how many more there are.',
  }),
  compatibilityHandlers: Type.Array(Type.String(), {
    description: 'The conversions of an older model, in the order they ran.',
  }),
});

export type ModelImportResponse = Static<typeof ModelImportResponse>;

/** A SHACL violation of a refused write, as HealthyData reports it. */
export const Violation = Type.Object({
  code: Type.Optional(Type.String()),
  message: Type.Optional(Type.String()),
  focusNode: Type.Optional(Type.String()),
  path: Type.Optional(Type.String()),
  sourceShape: Type.Optional(Type.String()),
});
export type Violation = Static<typeof Violation>;

export const ModelImportErrorResponse = Type.Object(
  {
    ...ErrorResponse.properties,
    issues: Type.Optional(
      Type.Array(ImportIssue, {
        description:
          'The problems of an invalid file (InvalidFile) or model (ModelCheckFailed). Of an ' +
          'uploaded file at most 100, errors first when it has more, and then one, ' +
          'IssuesNotListed, that says how many more there are.',
      }),
    ),
    violations: Type.Optional(
      Type.Array(Violation, { description: "HealthyData's SHACL violations (ValidationFailed)." }),
    ),
    model: Type.Optional(
      Type.String({
        description:
          "The name of the model with the problems (ModelCheckFailed), as Archi's error names it.",
      }),
    ),
  },
  { description: 'The error shape of the app-api, with the details of a refused import.' },
);

export type ModelImportErrorResponse = Static<typeof ModelImportErrorResponse>;

/** The caller's standing on a model (ADR-0016, section 2.2). */
export const ModelAccess = Type.Object(
  {
    role: Type.Union(
      [Type.Literal('reader'), Type.Literal('editor'), Type.Literal('owner'), Type.Null()],
      {
        description:
          "The caller's role by its grant, or null without one: a grant administrator sees the " +
          'model without reaching its content.',
      },
    ),
    manage: Type.Boolean({
      description: 'Whether the caller administers the grants: an owner or a grant administrator.',
    }),
  },
  { description: "The caller's standing on the model." },
);
export type ModelAccess = Static<typeof ModelAccess>;

/** A stored model with its provenance, as the list and `GET /api/models/:id` give it. */
export const ModelSummary = Type.Object({
  id: Type.String(),
  iri: Type.String(),
  name: Type.String(),
  source: Type.Optional(Type.String({ description: 'The name of the imported file.' })),
  importedAt: Type.Optional(Type.String({ format: 'date-time' })),
  access: ModelAccess,
});

export type ModelSummary = Static<typeof ModelSummary>;

export const ModelListResponse = Type.Object({
  items: Type.Array(ModelSummary, {
    description: 'The stored models, by name and then by import time.',
  }),
});

export type ModelListResponse = Static<typeof ModelListResponse>;

/** The file of an export: `.archimate`, an exchange file, or a zip of CSV files. */
export const ModelFileResponse = Type.Unsafe<Uint8Array>({
  type: 'string',
  format: 'binary',
  description:
    'The file of the format asked: the .archimate file as Archi saves it (plain XML, or an ' +
    'archive with model.xml and the images that the model uses), the exchange file, or a zip ' +
    "of Archi's three CSV files.",
});

export const ModelExportErrorResponse = Type.Object({
  ...ErrorResponse.properties,
  issues: Type.Optional(
    Type.Array(ImportIssue, {
      description: 'Why the exchange file is not valid against the XSDs of the format.',
    }),
  ),
});

export type ModelExportErrorResponse = Static<typeof ModelExportErrorResponse>;
