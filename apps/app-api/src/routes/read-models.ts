// The read routes of a stored model (ADR-0011), on the read layer of models/reader.ts. Every route
// only reads; each reports its HealthyData calls through `Server-Timing` (app.ts).

import { createHash } from 'node:crypto';

import { safeFileName } from '@webarchi/core';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { accessResponse } from '../access/authorization.ts';
import { modelAccessOf } from '../access/route-guards.ts';
import { COPY_SOURCE_ROLE } from '../access/requirement.ts';
import type { AppInstance } from '../app-instance.ts';
import { ErrorResponse, sendDomainError } from '../errors.ts';
import { imageContentType } from '../models/image-types.ts';
import { CopySnapshot, SnapshotRequest } from '../models/operations-contract.ts';
import {
  ConceptDetails,
  ConceptParams,
  ConceptViewsResponse,
  FindQuery,
  FindResponse,
  FolderParams,
  FolderResponse,
  ImageQuery,
  ImageNotModified,
  ReadNotModified,
  ImageResponse,
  FolderLabelPreviewQuery,
  ImagesResponse,
  ProfilesResponse,
  LabelPreviewQuery,
  LabelPreviewResponse,
  type LastChange,
  ModelDetails,
  ModelParams,
  RelationsResponse,
  ObjectParams,
  PropertyKeysResponse,
  PropertyKeyUsageResponse,
  PropertyValuesQuery,
  PropertyValuesResponse,
  SearchQuery,
  SearchResponse,
  TreePathResponse,
  TreeResponse,
  ViewContent,
  ViewImageQuery,
  ViewImageResponse,
  ViewParams,
  VersionsQuery,
  VersionsResponse,
} from '../models/read-contract.ts';
import { LAST_CHANGE_HEADER, lastChangeHeader } from '../models/last-change.ts';
import {
  ModelReadError,
  type ModelReadErrorCode,
  ReadUnchanged,
  type ModelReader,
  type SearchCriteria,
} from '../models/reader.ts';
import { viewSvg } from '../models/view-image.ts';
import { asItIs } from './as-it-is.ts';
import { attachment } from './attachment.ts';
import { namesAny, namesToken, readToken } from './read-token.ts';

export interface ReadModelRouteDependencies {
  readonly reader: ModelReader;
  /**
   * The app-api that answers, for the token of a conditional read: its revision and its start
   * (performance plan F9, #77).
   */
  readonly release: string;
}

/** The answer of a conditional read whose token the request named (performance plan F9). */
const NOT_MODIFIED = { 304: ReadNotModified } as const;

/**
 * The policy of an image that a model holds. An SVG image is the model's content, not the app's:
 * opened on its own it runs nothing.
 */
const MODEL_IMAGE_POLICY = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

/** The HTTP status per reason of a read. */
export const READ_ERROR_STATUS: Readonly<Record<ModelReadErrorCode, 400 | 404 | 422 | 500 | 503>> =
  {
    ModelNotFound: 404,
    FolderNotFound: 404,
    ConceptNotFound: 404,
    ViewNotFound: 404,
    ImageNotFound: 404,
    ObjectNotFound: 404,
    InvalidSearch: 400,
    ViewTooLarge: 422,
    StoredModelInvalid: 500,
    StorageUnavailable: 503,
  };

const ERRORS = { 404: ErrorResponse, 500: ErrorResponse, 503: ErrorResponse } as const;
const SEARCH_FIELDS = new Set(['name', 'documentation', 'properties']);

/** The items of a comma-separated list, without empty ones. */
function listOf(value: string | undefined): string[] {
  return value === undefined
    ? []
    : value
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item !== '');
}

/** The criteria of a search query, as the read layer takes them. */
export function searchCriteria(query: SearchQuery): SearchCriteria {
  const where = listOf(query.in);
  for (const field of where) {
    if (!SEARCH_FIELDS.has(field)) {
      throw new ModelReadError(
        'InvalidSearch',
        `Unknown search field ${field}; use name, documentation, or properties`,
      );
    }
  }
  return {
    ...(query.text === undefined ? {} : { text: query.text }),
    ...(where.length === 0 ? {} : { in: where as NonNullable<SearchCriteria['in']> }),
    propertyKeys: listOf(query.propertyKeys),
    types: listOf(query.types),
    specializations: listOf(query.specializations),
    views: query.views === 'true',
    matchCase: query.matchCase === 'true',
    regex: query.regex === 'true',
    allFolders: query.allFolders === 'true',
    ...(query.limit === undefined ? {} : { limit: query.limit }),
    ...(query.offset === undefined ? {} : { offset: query.offset }),
  };
}

export function registerReadModelRoutes(app: AppInstance, deps: ReadModelRouteDependencies): void {
  const { reader } = deps;

  /**
   * Answers a read conditionally (performance plan F9, #77). Its ETag follows from the app-api's
   * release, the model's own triples that the read begins from, and the caller's access
   * (`read-token.ts`). When the request names it in `If-None-Match`, the read ends after that one
   * call and the answer is `304`; otherwise the read goes on, and costs no call more. Either answer names
   * the last change that it holds, from the same triples (ADR-0019, #656), and so does one that says that
   * an object of the model is not there, as someone else may be adding it.
   */
  async function answerConditionally<T>(
    request: FastifyRequest,
    reply: FastifyReply,
    read: () => Promise<T>,
  ): Promise<T | undefined> {
    const { modelId } = request.params as { readonly modelId: string };
    const access = accessResponse(modelAccessOf(request));
    const tokenOf = (fingerprint: string) =>
      readToken({ release: deps.release, url: request.url, fingerprint, access });
    let token: string | undefined;
    const question = {
      unchanged: (fingerprint: string) => {
        token = tokenOf(fingerprint);
        return namesToken(request.headers['if-none-match'], token);
      },
      settled: (fingerprint: string | undefined) => {
        token = fingerprint === undefined ? undefined : tokenOf(fingerprint);
      },
      holds: (lastChange: LastChange | undefined) => {
        void reply.header(LAST_CHANGE_HEADER, lastChangeHeader(lastChange));
      },
    };
    const kept = (to: FastifyReply) =>
      token === undefined
        ? to
        : to.header('etag', token).header('cache-control', 'private, no-cache');
    try {
      const value = await answer(request, reply, () => reader.conditional(modelId, question, read));
      if (value === undefined) {
        return value;
      }
      // `*` names any answer, which the read has now found (RFC 9110, 13.2.2).
      if (namesAny(request.headers['if-none-match'])) {
        await kept(reply).code(304).send(undefined);
        return undefined;
      }
      kept(reply);
      return value;
    } catch (error: unknown) {
      if (!(error instanceof ReadUnchanged)) {
        throw error;
      }
      await kept(reply).code(304).send(undefined);
      return undefined;
    }
  }

  /** Answers a read, or sends its failure in the error shape of the app-api. */
  async function answer<T>(
    request: FastifyRequest,
    reply: FastifyReply,
    read: () => Promise<T>,
  ): Promise<T | undefined> {
    try {
      return await read();
    } catch (error: unknown) {
      if (!(error instanceof ModelReadError)) {
        throw error;
      }
      await sendDomainError(request, reply, error, READ_ERROR_STATUS);
      return undefined;
    }
  }

  app.get(
    '/api/models/:modelId',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: 'A stored model',
        description:
          'The model with its provenance, purpose, properties, metadata, and specializations. ' +
          'The import answers this route as the location of a new model.',
        tags: ['models'],
        params: ModelParams,
        response: { 200: ModelDetails, ...NOT_MODIFIED, ...ERRORS },
      },
    },
    (request, reply) =>
      answerConditionally(request, reply, async () => ({
        ...(await reader.model(request.params.modelId)),
        access: accessResponse(modelAccessOf(request)),
      })),
  );

  app.get(
    '/api/models/:modelId/tree',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: 'The top-level folders of the model tree',
        description:
          'The folders of the model in model order. The contents of a folder follow from ' +
          '/api/models/{modelId}/tree/{folderId}.',
        tags: ['model tree'],
        params: ModelParams,
        response: { 200: TreeResponse, ...NOT_MODIFIED, ...ERRORS },
      },
    },
    (request, reply) =>
      answerConditionally(request, reply, () => reader.tree(request.params.modelId)),
  );

  app.get(
    '/api/models/:modelId/tree/:folderId',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: 'One folder of the model tree with its contents',
        description:
          "The contents in the order of Archi's model tree: folders first, then the rest by " +
          'label; a relationship as "label (source - target)".',
        tags: ['model tree'],
        params: FolderParams,
        response: { 200: FolderResponse, ...NOT_MODIFIED, ...ERRORS },
      },
    },
    (request, reply) =>
      answerConditionally(request, reply, () =>
        reader.folder(request.params.modelId, request.params.folderId),
      ),
  );

  app.get(
    '/api/models/:modelId/concepts/:conceptId',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: 'A concept',
        description:
          'The properties, specializations, and, for a relationship, its ends and attributes.',
        tags: ['concepts'],
        params: ConceptParams,
        response: { 200: ConceptDetails, ...NOT_MODIFIED, ...ERRORS },
      },
    },
    (request, reply) =>
      answerConditionally(request, reply, () =>
        reader.concept(request.params.modelId, request.params.conceptId),
      ),
  );

  app.get(
    '/api/models/:modelId/concepts/:conceptId/relations',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: 'The relations of a concept ("Model Relations")',
        description: 'The relationships with the concept as source or target, by text.',
        tags: ['concepts'],
        params: ConceptParams,
        response: { 200: RelationsResponse, ...NOT_MODIFIED, ...ERRORS },
      },
    },
    (request, reply) =>
      answerConditionally(request, reply, () =>
        reader.relations(request.params.modelId, request.params.conceptId),
      ),
  );

  app.get(
    '/api/models/:modelId/concepts/:conceptId/views',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: 'The views that use a concept ("Used in Views")',
        description: 'The views with a component that refers to the concept, by label.',
        tags: ['concepts'],
        params: ConceptParams,
        response: { 200: ConceptViewsResponse, ...NOT_MODIFIED, ...ERRORS },
      },
    },
    (request, reply) =>
      answerConditionally(request, reply, () =>
        reader.conceptViews(request.params.modelId, request.params.conceptId),
      ),
  );

  app.get(
    '/api/models/:modelId/views/:viewId',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: 'The whole content of a view',
        description:
          'The view with its diagram components in one response, ready to render, with the ' +
          'concepts and views it refers to, and the version of every component for the view ' +
          'operations (ADR-0014).',
        tags: ['views'],
        params: ViewParams,
        response: { 200: ViewContent, ...NOT_MODIFIED, ...ERRORS },
      },
    },
    (request, reply) =>
      answerConditionally(request, reply, () =>
        reader.view(request.params.modelId, request.params.viewId),
      ),
  );

  app.get(
    '/api/models/:modelId/views/:viewId/image',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: 'A view as an image',
        description:
          'The view drawn as Archi\'s "Export View As Image…" draws it, as a standalone SVG ' +
          'document: the whole view with a margin, without a background, with the images it ' +
          "shows as data URLs at their natural size, and the model's ARM settings and " +
          'appearance defaults applied. The app-api has no canvas: its text is measured ' +
          'approximately, so a label may break into lines differently from the browser. For a ' +
          'download, as a file named after the view. The only format is SVG. A view of more than ' +
          '10,000 objects and connections, or one that shows more than 1,000 images or more than ' +
          '16 MiB of them, is not drawn: 422 ViewTooLarge.',
        tags: ['views'],
        params: ViewParams,
        querystring: ViewImageQuery,
        // The document as SVG; the errors in the app-api's JSON shape, as every route answers them.
        response: {
          200: { content: { 'image/svg+xml': { schema: ViewImageResponse } } },
          400: ErrorResponse,
          422: ErrorResponse,
          ...ERRORS,
        },
      },
    },
    async (request, reply) => {
      const image = await answer(request, reply, () =>
        viewSvg(reader, request.params.modelId, request.params.viewId),
      );
      if (image === undefined) {
        return reply;
      }
      return (
        reply
          .code(200)
          .header('content-type', 'image/svg+xml; charset=utf-8')
          .header('content-disposition', attachment(`${safeFileName(image.name, 'view')}.svg`))
          // The document is the model's content, not the app's: opened on its own it runs nothing,
          // and shows the images that it holds as data URLs.
          .header(
            'content-security-policy',
            "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
          )
          .header('x-content-type-options', 'nosniff')
          .send(image.markup)
      );
    },
  );

  app.post(
    '/api/models/:modelId/views/:viewId/snapshot',
    {
      schema: {
        'x-access': { model: COPY_SOURCE_ROLE },
        summary: 'The snapshot of a selection, for a copy',
        description:
          'What a copy of components of the view keeps (Archi: CopySnapshot): the selected ' +
          'objects without a selected ancestor, each with everything nested in it and its ' +
          'absolute place, every connection between the copied objects, and the concepts and ' +
          'specializations they show, in full. The web keeps it and pastes it with the paste ' +
          'operation. It is a POST because a selection can be longer than a URL holds; it reads ' +
          'what the view read reads and changes nothing.',
        tags: ['views'],
        params: ViewParams,
        body: SnapshotRequest,
        response: { 200: CopySnapshot, 400: ErrorResponse, ...ERRORS },
      },
    },
    (request, reply) =>
      answer(request, reply, () =>
        reader.snapshot(request.params.modelId, request.params.viewId, request.body.components),
      ),
  );

  app.get(
    '/api/models/:modelId/views/:viewId/label-preview',
    {
      schema: {
        'x-access': { model: 'editor' },
        summary: 'The label of a component with a label expression',
        description:
          'The label that a component of the view would show with the expression, rendered as ' +
          'the view renders its labels (Archi: TextRenderer), for the preview of the Label tab. ' +
          'It reads what the view read reads, and what the expression reaches; it changes nothing.',
        tags: ['views'],
        params: ViewParams,
        querystring: LabelPreviewQuery,
        response: { 200: LabelPreviewResponse, 400: ErrorResponse, ...NOT_MODIFIED, ...ERRORS },
      },
    },
    async (request, reply) => {
      const preview = await answerConditionally(request, reply, () =>
        reader.labelPreview(
          request.params.modelId,
          request.params.viewId,
          request.query.component,
          request.query.expression,
        ),
      );
      // It renders the query's expression beside the model's text (BREACH, #252).
      if (preview !== undefined) {
        asItIs(reply);
      }
      return preview;
    },
  );

  app.get(
    '/api/models/:modelId/tree/:folderId/label-preview',
    {
      schema: {
        'x-access': { model: 'editor' },
        summary: 'The label of a folder’s first item with a label expression',
        description:
          "The label that the folder's first concept or view, by name, would show in the model " +
          'tree with the expression as the label expression of the folder (Archi: ' +
          'TextRenderer), for the preview of the Label tab; it changes nothing.',
        tags: ['model tree'],
        params: FolderParams,
        querystring: FolderLabelPreviewQuery,
        response: { 200: LabelPreviewResponse, 400: ErrorResponse, ...NOT_MODIFIED, ...ERRORS },
      },
    },
    async (request, reply) => {
      const preview = await answerConditionally(request, reply, () =>
        reader.folderLabelPreview(
          request.params.modelId,
          request.params.folderId,
          request.query.expression,
        ),
      );
      // It renders the query's expression beside the model's text (BREACH, #252).
      if (preview !== undefined) {
        asItIs(reply);
      }
      return preview;
    },
  );

  app.get(
    '/api/models/:modelId/images',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: 'The images of a model',
        description:
          'The path and size of every image that the model holds (ADR-0007), the smallest first, ' +
          "as Archi's image gallery shows them (ImageManagerDialog). The bytes are the image route's.",
        tags: ['views'],
        params: ModelParams,
        response: { 200: ImagesResponse, ...NOT_MODIFIED, ...ERRORS },
      },
    },
    (request, reply) =>
      answerConditionally(request, reply, () => reader.images(request.params.modelId)),
  );

  app.get(
    '/api/models/:modelId/profiles',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: 'The specializations of a model',
        description:
          'Every specialization (profile) of the model in its order, with its image, how many ' +
          "concepts have it, and its version, for Archi's Specializations Manager " +
          '(ProfilesManagerDialog).',
        tags: ['models'],
        params: ModelParams,
        response: { 200: ProfilesResponse, ...NOT_MODIFIED, ...ERRORS },
      },
    },
    (request, reply) =>
      answerConditionally(request, reply, () => reader.profiles(request.params.modelId)),
  );

  app.get(
    '/api/models/:modelId/image',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: 'An image of a model',
        description:
          'The bytes of an image that the model holds (ADR-0007), by its path, for the figures ' +
          'and specializations that show it, with an ETag of its bytes: the browser asks again ' +
          'with it and gets 304 when the bytes are the same. A path rarely gets other bytes, as ' +
          'Archi and WebArchi give every new image a path of its own, but a deleted image frees ' +
          'its path.',
        tags: ['views'],
        params: ModelParams,
        querystring: ImageQuery,
        produces: ['image/*', 'application/octet-stream'],
        response: { 200: ImageResponse, 304: ImageNotModified, ...ERRORS },
      },
    },
    async (request, reply) => {
      const image = await answer(request, reply, () =>
        reader.image(request.params.modelId, request.query.path),
      );
      if (image === undefined) {
        return reply;
      }
      const etag = `"${createHash('sha256').update(image.bytes).digest('base64url')}"`;
      // On the 304 as on the 200: a browser puts the headers of a 304 in the place of those that it
      // stored with the image (RFC 9111, 4.3.4), and the web's nginx gives an answer that names no
      // policy the one of a page (ADR-0016, #303).
      reply
        .header('etag', etag)
        .header('cache-control', 'private, no-cache')
        .header('content-security-policy', MODEL_IMAGE_POLICY)
        .header('x-content-type-options', 'nosniff');
      if (namesToken(request.headers['if-none-match'], etag)) {
        return reply.code(304).send(undefined);
      }
      return reply
        .code(200)
        .header('content-type', imageContentType(image.path, image.bytes))
        .send(Buffer.from(image.bytes.buffer, image.bytes.byteOffset, image.bytes.byteLength));
    },
  );

  app.get(
    '/api/models/:modelId/search',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: 'Search the model tree',
        description:
          "The criteria of Archi's search filter: text in the name, documentation, or " +
          'property values (optionally for chosen property keys), concept types, ' +
          'specializations, views, match case, and regular expressions (RE2 syntax). Every ' +
          'match has the folders above it, in the order of the filtered model tree.',
        tags: ['model tree'],
        params: ModelParams,
        querystring: SearchQuery,
        response: { 200: SearchResponse, 400: ErrorResponse, ...NOT_MODIFIED, ...ERRORS },
      },
    },
    (request, reply) =>
      answerConditionally(request, reply, () =>
        reader.search(request.params.modelId, searchCriteria(request.query)),
      ),
  );

  app.get(
    '/api/models/:modelId/find',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: "Find in the model tree (Archi's Find/Replace)",
        description:
          "The nodes of the model tree whose name holds the text, as Archi's find in the tree " +
          'matches them (TreeModelViewerFindReplaceProvider): a literal text, with Case ' +
          'Sensitive and Whole Word; the model, elements, and views; user folders with folders ' +
          'and relationships with relations. They come in the order of the tree from the model ' +
          'down, collapsed folders too, with the next one after an object, which does not wrap ' +
          'around. It only reads.',
        tags: ['model tree'],
        params: ModelParams,
        querystring: FindQuery,
        response: { 200: FindResponse, 400: ErrorResponse, ...NOT_MODIFIED, ...ERRORS },
      },
    },
    (request, reply) => {
      const { query } = request;
      return answerConditionally(request, reply, () =>
        reader.find(request.params.modelId, {
          text: query.text,
          matchCase: query.matchCase === 'true',
          wholeWord: query.wholeWord === 'true',
          folders: query.folders === 'true',
          relations: query.relations === 'true',
          from: query.from === undefined ? undefined : query.from === '' ? null : query.from,
          backward: query.backward === 'true',
          ...(query.limit === undefined ? {} : { limit: query.limit }),
        }),
      );
    },
  );

  app.get(
    '/api/models/:modelId/tree-path/:objectId',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: 'Where an object is in the model tree',
        description:
          'The folders above a folder, concept, or view, to open them and show the object in ' +
          'the model tree.',
        tags: ['model tree'],
        params: ObjectParams,
        response: { 200: TreePathResponse, ...NOT_MODIFIED, ...ERRORS },
      },
    },
    (request, reply) =>
      answerConditionally(request, reply, () =>
        reader.treePath(request.params.modelId, request.params.objectId),
      ),
  );

  app.get(
    '/api/models/:modelId/property-keys',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: 'The property keys of a model',
        description:
          'The keys of the user properties in the model, to choose the keys that the search ' +
          'filters on.',
        tags: ['model tree'],
        params: ModelParams,
        response: { 200: PropertyKeysResponse, ...NOT_MODIFIED, ...ERRORS },
      },
    },
    (request, reply) =>
      answerConditionally(request, reply, () => reader.propertyKeys(request.params.modelId)),
  );

  app.get(
    '/api/models/:modelId/property-key-usage',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: 'The property keys of a model with their usage',
        description:
          "Every key of the model's user properties, with how many properties have it, for " +
          "Archi's Properties Manager (UserPropertiesManagerDialog).",
        tags: ['properties'],
        params: ModelParams,
        response: { 200: PropertyKeyUsageResponse, ...NOT_MODIFIED, ...ERRORS },
      },
    },
    (request, reply) =>
      answerConditionally(request, reply, () => reader.propertyKeyUsage(request.params.modelId)),
  );

  app.get(
    '/api/models/:modelId/property-values',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: 'The values used with a property key',
        description:
          "The values of the user properties with the key in the model, which Archi's " +
          'properties table offers when a value is edited.',
        tags: ['properties'],
        params: ModelParams,
        querystring: PropertyValuesQuery,
        response: { 200: PropertyValuesResponse, ...NOT_MODIFIED, ...ERRORS },
      },
    },
    (request, reply) =>
      answerConditionally(request, reply, () =>
        reader.propertyValues(request.params.modelId, request.query.key),
      ),
  );

  app.get(
    '/api/models/:modelId/versions',
    {
      schema: {
        'x-access': { model: 'reader' },
        summary: 'The versions of a selection of objects',
        description:
          'The versions of folders, concepts, views, diagram components, and specializations by ' +
          'their Archi IDs, ' +
          'for an edit of a selection that names them as expected (ADR-0014), such as a move or ' +
          'a delete from the model tree, whose nodes carry no version. IDs that name no such ' +
          'object are missing.',
        tags: ['operations'],
        params: ModelParams,
        querystring: VersionsQuery,
        response: { 200: VersionsResponse, ...NOT_MODIFIED, ...ERRORS },
      },
    },
    (request, reply) =>
      answerConditionally(request, reply, () =>
        reader.versions(request.params.modelId, request.query.ids),
      ),
  );
}
