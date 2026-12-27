// A new ID for an object of the open model, as the Validator gives one (`useIdRepair`, #459), from a
// button beside the screens: the shells follow it wherever it was made.

import { fireEvent, screen } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';

import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { useIdRepair, type IdRepair } from '../src/model/idRepair.ts';
import { MODEL_ID } from './fixtures/archisurance.ts';
import { renameResult } from './fixtures/operations.ts';
import { server } from './render.tsx';

type Entry = Parameters<IdRepair['repair']>[0];

/** The button that gives an object its new ID, with an editing of its own. */
export function Repair({ kind, id }: Pick<Entry, 'kind' | 'id'>) {
  return (
    <EditingProvider modelId={MODEL_ID} canEdit>
      <RepairButton kind={kind} id={id} />
    </EditingProvider>
  );
}

function RepairButton({ kind, id }: Pick<Entry, 'kind' | 'id'>) {
  const { repair } = useIdRepair(MODEL_ID);
  const entry: Entry = { kind, id, type: '', name: '', problem: 'WhiteSpace', version: 'v-id' };
  return (
    <button
      type="button"
      onClick={() => {
        void repair(entry);
      }}
    >
      New ID
    </button>
  );
}

/** Answers the change of an ID alone, any other operation by the test's own handler. */
export function answerNewId(): { readonly id: () => string } {
  let made = '';
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const { operation } = (await request.clone().json()) as OperationRequest;
      if (operation.type !== 'changeId') {
        return undefined;
      }
      made = operation.id;
      return HttpResponse.json({ ...renameResult, versions: [], inverse: operation });
    }),
  );
  return { id: () => made };
}

export const giveNewId = () => {
  fireEvent.click(screen.getByRole('button', { name: 'New ID' }));
};
