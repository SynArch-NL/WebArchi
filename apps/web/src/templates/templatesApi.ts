// The templates of the app-api (iteration 17) as TanStack queries and mutations: the list with
// the numbers of the thumbnails, a new model from a template, Save As Template, and the edits of
// the template manager. The web holds no truth of its own about them.

import {
  AppApiError,
  expectData,
  type TemplateSummary,
  getApiTemplates,
  pathSegment,
} from '@webarchi/app-api-client';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { changing } from '../api/changesUnderWay.ts';
import { api, queryKeys, readAgain } from '../api/queries.ts';

export const templateKeys = {
  templates: ['templates'] as const,
};

export const templatesQuery = () =>
  queryOptions({
    queryKey: templateKeys.templates,
    queryFn: ({ signal }) => expectData(getApiTemplates({ client: api, signal })),
  });

export function useTemplates() {
  return useQuery(templatesQuery());
}

/** Where the browser finds a thumbnail of a template. */
export function thumbnailUrl(templateId: string, number: number): string {
  return `/api/templates/${pathSegment(templateId, 'templateId')}/thumbnails/${String(number)}`;
}

/** The URL that downloads a template as an .architemplate file. */
export function templateExportUrl(templateId: string): string {
  return `/api/templates/${pathSegment(templateId, 'templateId')}/export`;
}

/** A refused request of the app-api, with the problems it names. */
export class TemplateFailure extends AppApiError {
  readonly issues: readonly { readonly code: string; readonly message: string }[];

  constructor(status: number, body: unknown) {
    const { message, code, issues } =
      typeof body === 'object' && body !== null
        ? (body as { message?: unknown; code?: unknown; issues?: unknown })
        : {};
    super(
      status,
      typeof message === 'string' ? message : `The app-api answered ${String(status)}`,
      typeof code === 'string' ? code : undefined,
    );
    this.issues = Array.isArray(issues) ? (issues as { code: string; message: string }[]) : [];
  }
}

async function send(
  url: string,
  init: Omit<RequestInit, 'headers'> & { readonly headers?: Record<string, string> },
): Promise<unknown> {
  const response = await fetch(url, {
    ...init,
    headers: { accept: 'application/json', ...init.headers },
  });
  const body: unknown =
    response.status === 204 ? undefined : await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new TemplateFailure(response.status, body);
  }
  return body;
}

/** Save As Template: the model with the web's thumbnails. */
export async function saveAsTemplate(request: {
  readonly modelId: string;
  readonly name: string;
  readonly description: string;
  readonly thumbnails: readonly { readonly number: number; readonly png: string }[];
}): Promise<TemplateSummary> {
  return (await change('/api/templates', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(request),
  })) as TemplateSummary;
}

/** Sends what changes something, which a sign-out waits for (`api/changesUnderWay.ts`). */
function change(...call: Parameters<typeof send>): Promise<unknown> {
  return changing(send(...call));
}

/** Adds a template from an .architemplate file. */
export async function addTemplateFile(file: File): Promise<TemplateSummary> {
  return (await change(`/api/templates/import?fileName=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: file,
  })) as TemplateSummary;
}

export async function updateTemplate(
  templateId: string,
  changes: { readonly name?: string; readonly description?: string },
): Promise<TemplateSummary> {
  return (await change(`/api/templates/${pathSegment(templateId, 'templateId')}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(changes),
  })) as TemplateSummary;
}

export async function deleteTemplate(templateId: string): Promise<void> {
  await change(`/api/templates/${pathSegment(templateId, 'templateId')}`, { method: 'DELETE' });
}

/** New Model From Template: the template's model with new IDs, as a new model. */
export function useCreateFromTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (templateId: string) =>
      (await change('/api/models', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ templateId }),
      })) as { id: string; name: string },
    onSettled: () => readAgain(client, { queryKey: queryKeys.models, exact: true }),
  });
}
