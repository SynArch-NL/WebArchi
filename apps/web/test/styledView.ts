// The Layered View of Archisurance as the app-api answers it to the tests of its components' style, in
// both shells (#305): with the formats that the test stores, which its reads bring, and with its reads
// held back while the test wants them to wait.

import type { ViewContent } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';

import * as fixtures from './fixtures/archisurance.ts';
import { server } from './render.tsx';

const LAYERED = '4056';

export interface StyledView {
  /** The formats stored, by component, over those of the fixture. */
  formats: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  /** What the reads to come wait for. */
  after: Promise<void> | undefined;
  /** The reads so far. */
  reads: number;
}

export function styledView(): StyledView {
  const view: StyledView = { formats: {}, after: undefined, reads: 0 };
  server.use(
    http.get(`*/api/models/${fixtures.MODEL_ID}/views/${LAYERED}`, async () => {
      view.reads += 1;
      await view.after;
      return HttpResponse.json(withFormats(view.formats));
    }),
  );
  return view;
}

function withFormats(formats: StyledView['formats']): ViewContent {
  return JSON.parse(JSON.stringify(fixtures.views[LAYERED]), (_key, value: unknown) =>
    typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string'
      ? { ...value, ...formats[value.id] }
      : value,
  ) as ViewContent;
}
