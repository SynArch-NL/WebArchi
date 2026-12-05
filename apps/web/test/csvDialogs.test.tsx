// @vitest-environment happy-dom

// Archi's CSV dialogs (iteration 17): the export with its options, kept per browser, and the
// import of one to three files, known by Archi's rule of their names.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { csvExportOptions, csvFileKind } from '../src/exchange/csv.ts';
import { ExchangeDialogs } from '../src/exchange/ExchangeDialogs.tsx';
import {
  closeExchangeDialog,
  openCsvExport,
  openCsvImport,
} from '../src/exchange/exchangeDialogs.ts';
import { WorkbenchProvider } from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
let saved: string[] = [];
beforeEach(() => {
  window.localStorage.clear();
  saved = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push(this.download);
  });
  URL.createObjectURL = () => 'blob:test';
  URL.revokeObjectURL = () => undefined;
});
afterEach(() => {
  act(() => {
    closeExchangeDialog();
  });
  cleanup();
  vi.restoreAllMocks();
});

function render() {
  renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
      <ExchangeDialogs modelId={fixtures.MODEL_ID} />
    </WorkbenchProvider>,
  );
}

describe("Archi's CSV export", () => {
  it('offers its options, shows the file names, asks for the zip, and keeps the options', async () => {
    let asked: URL | undefined;
    server.use(
      http.get('*/api/models/:modelId/export', ({ request }) => {
        asked = new URL(request.url);
        return new HttpResponse(new Uint8Array([0x50, 0x4b]), {
          headers: { 'content-type': 'application/zip' },
        });
      }),
    );
    render();
    act(() => {
      openCsvExport(fixtures.MODEL_ID, 'Archisurance');
    });
    const dialog = screen.getByRole('dialog', { name: 'Export Model to CSV files' });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Delimiter:' }), {
      target: { value: 'tab' },
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'File prefix:' }), {
      target: { value: 'my-' },
    });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Excel compatible' }));
    expect(
      within(within(dialog).getByRole('list', { name: 'Output Files' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['my-elements.csv', 'my-relations.csv', 'my-properties.csv']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(saved).toEqual(['Archisurance.zip']);
    });
    expect(asked?.searchParams.get('format')).toBe('csv');
    expect(asked?.searchParams.get('delimiter')).toBe('tab');
    expect(asked?.searchParams.get('prefix')).toBe('my-');
    expect(asked?.searchParams.get('excel')).toBe('true');
    expect(csvExportOptions()).toMatchObject({
      delimiter: 'tab',
      prefix: 'my-',
      excelCompatible: true,
    });
  });
});

describe("Archi's CSV import", () => {
  it("knows the files by Archi's rule", () => {
    expect(csvFileKind('my-elements.csv')).toBe('elements');
    expect(csvFileKind('relations.txt')).toBe('relations');
    expect(csvFileKind('x-properties')).toBe('properties');
    expect(csvFileKind('elements-suffix.csv')).toBeUndefined();
  });

  it('sends the texts of the files as one importCsv, and refuses a file of another name', async () => {
    const sent: OperationRequest[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        return HttpResponse.json({ ...recorded.renameResult, importLog: [] });
      }),
    );
    render();
    act(() => {
      openCsvImport(fixtures.MODEL_ID, 'Archisurance');
    });
    const dialog = screen.getByRole('dialog', { name: 'Import CSV' });
    const input = dialog.querySelector('input[type="file"]');
    if (input === null) {
      throw new Error('no file input');
    }
    fireEvent.change(input, { target: { files: [new File(['x'], 'other.csv')] } });
    expect(
      within(dialog).getByText('File should contain element, relations, or properties information'),
    ).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Import' })).toHaveProperty('disabled', true);

    fireEvent.change(input, {
      target: {
        files: [new File(['E'], 't-elements.csv'), new File(['P'], 't-properties.csv')],
      },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(sent).toEqual([{ operation: { type: 'importCsv', elements: 'E', properties: 'P' } }]);
  });

  it("shows Import CSV with Archi's message for a refused file", async () => {
    server.use(
      http.post('*/api/models/:modelId/operations', () =>
        HttpResponse.json(
          {
            statusCode: 400,
            code: 'InvalidFile',
            message: 'Type should be of ArchiMate element type',
          },
          { status: 400 },
        ),
      ),
    );
    render();
    act(() => {
      openCsvImport(fixtures.MODEL_ID, 'Archisurance');
    });
    const dialog = screen.getByRole('dialog', { name: 'Import CSV' });
    const input = dialog.querySelector('input[type="file"]');
    if (input === null) {
      throw new Error('no file input');
    }
    fireEvent.change(input, { target: { files: [new File(['E'], 'elements.csv')] } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    expect(await screen.findByText('Type should be of ArchiMate element type')).toBeTruthy();
  });
});
