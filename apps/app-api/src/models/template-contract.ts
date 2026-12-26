// The contract of the template routes (iteration 17). The TypeBox schema is the single source for
// validation, OpenAPI, and the TypeScript type.

import { MAX_IMAGE_BYTES } from '@webarchi/core';
import { Type, type Static } from 'typebox';

import { ErrorResponse } from '../errors.ts';
import { ImportIssue, Violation } from './contract.ts';

export const TemplateParams = Type.Object({
  templateId: Type.String({
    pattern: '^[A-Za-z0-9._~-]+$',
    maxLength: 200,
    description: 'The ID of a stored template.',
  }),
});
export type TemplateParams = Static<typeof TemplateParams>;

export const ThumbnailParams = Type.Object({
  ...TemplateParams.properties,
  number: Type.Integer({ minimum: 1, maximum: 50, description: 'The number of the thumbnail.' }),
});
export type ThumbnailParams = Static<typeof ThumbnailParams>;

/** The caller's standing on a template (ADR-0016, decision 5.16). */
export const TemplateAccess = Type.Object(
  {
    owner: Type.Boolean({ description: 'Whether the caller owns the template.' }),
    manage: Type.Boolean({
      description: 'Whether the caller administers its grants: the owner or a grant administrator.',
    }),
  },
  { description: "The caller's standing on the template." },
);
export type TemplateAccess = Static<typeof TemplateAccess>;

export const TemplateSummary = Type.Object({
  id: Type.String(),
  iri: Type.String(),
  name: Type.String({ description: 'The name of the template.' }),
  description: Type.String(),
  modelName: Type.String({
    description: 'The name of its model, which a new model takes after "(new) ".',
  }),
  thumbnails: Type.Array(Type.Integer({ minimum: 1 }), {
    description: 'The numbers of its thumbnails, in their order; 1 is the key view.',
  }),
  keyThumbnail: Type.Optional(
    Type.Integer({ description: 'The number of the key thumbnail, when it names one.' }),
  ),
  source: Type.Optional(Type.String({ description: 'The name of the file it came from.' })),
  createdAt: Type.Optional(Type.String({ format: 'date-time' })),
  access: TemplateAccess,
});
export type TemplateSummary = Static<typeof TemplateSummary>;

export const TemplateListResponse = Type.Object({
  items: Type.Array(TemplateSummary, {
    description: 'The stored templates, by name and then by the time they were stored.',
  }),
});
export type TemplateListResponse = Static<typeof TemplateListResponse>;

/** The largest PNG of a thumbnail in base64: the limit of an image (ADR-0007). */
const MAX_THUMBNAIL_BASE64 = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;

export const SaveAsTemplateRequest = Type.Object({
  modelId: Type.String({
    pattern: '^[A-Za-z0-9._~-]+$',
    maxLength: 200,
    description: 'The stored model to save as a template.',
  }),
  name: Type.String({ minLength: 1, maxLength: 10_000, description: 'The name of the template.' }),
  description: Type.Optional(Type.String({ maxLength: 100_000 })),
  thumbnails: Type.Optional(
    Type.Array(
      Type.Object({
        number: Type.Integer({ minimum: 1, maximum: 50 }),
        png: Type.String({
          maxLength: MAX_THUMBNAIL_BASE64,
          pattern: '^[A-Za-z0-9+/]*={0,2}$',
          description:
            'The PNG file in base64 with its padding: a length that is no multiple of four is ' +
            'refused (400 InvalidThumbnail).',
        }),
      }),
      {
        maxItems: 50,
        description:
          'The thumbnails of the views, which the web renders: 1 for the key view, 2 to 50 for ' +
          'the others in their order. Without them the template has none.',
      },
    ),
  ),
});
export type SaveAsTemplateRequest = Static<typeof SaveAsTemplateRequest>;

export const TemplateUpdateRequest = Type.Object(
  {
    name: Type.Optional(Type.String({ minLength: 1, maxLength: 10_000 })),
    description: Type.Optional(Type.String({ maxLength: 100_000 })),
  },
  { minProperties: 1 },
);
export type TemplateUpdateRequest = Static<typeof TemplateUpdateRequest>;

export const TemplateImportQuery = Type.Object({
  fileName: Type.Optional(
    Type.String({ maxLength: 255, description: 'The name of the file, stored as its source.' }),
  ),
});
export type TemplateImportQuery = Static<typeof TemplateImportQuery>;

export const TemplateErrorResponse = Type.Object(
  {
    ...ErrorResponse.properties,
    issues: Type.Optional(
      Type.Array(ImportIssue, {
        description:
          'The problems of a refused file (InvalidFile) or model (ModelCheckFailed). Of an ' +
          'uploaded file at most 100, errors first when it has more, and then one, ' +
          'IssuesNotListed, that says how many more there are.',
      }),
    ),
    violations: Type.Optional(
      Type.Array(Violation, { description: "Trilibre's SHACL violations (ValidationFailed)." }),
    ),
  },
  { description: 'The error shape of the app-api, with the details of a refused template.' },
);
export type TemplateErrorResponse = Static<typeof TemplateErrorResponse>;

/** A thumbnail, as PNG, or the `.architemplate` file of a template. */
export const TemplateFileResponse = Type.Unsafe<Uint8Array>({
  type: 'string',
  format: 'binary',
  description: 'The PNG of a thumbnail, or the .architemplate file of a template.',
});
