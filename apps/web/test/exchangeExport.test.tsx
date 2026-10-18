// @vitest-environment happy-dom

// The export of a model as an Open Exchange file (iteration 17): Archi's dialog with its options,
// kept per browser, the request to the app-api, and "Error Exporting".

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ExportExchangeDialog } from '../src/exchange/ExportExchangeDialog.tsx';
import {
  exchangeExportOptions,
  exchangeExportUrl,
  exchangeFileName,
} from '../src/exchange/exportExchange.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();

let saved: { name: string; size: number }[] = [];

beforeEach(() => {
  window.localStorage.clear();
  saved = [];
  // The browser saves a file that a link with download names; the test notes it instead.
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push({ name: this.download, size: this.href.length });
  });
  URL.createObjectURL = () => 'blob:test';
  URL.revokeObjectURL = () => undefined;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderDialog(onClose = () => undefined) {
  renderWithProviders(
    <ExportExchangeDialog modelId="m1" modelName="Archisurance" onClose={onClose} />,
  );
  return screen.getByRole('dialog', { name: 'Export Model' });
}

describe('the export to an Open Exchange file', () => {
  it("offers Archi's options with their defaults and the model's name as the file", () => {
    const dialog = renderDialog();
    expect(within(dialog).getByText('Export model to Open Exchange XML file')).toBeTruthy();
    expect(within(dialog).getByRole('textbox', { name: 'File:' })).toHaveProperty(
      'value',
      'Archisurance.xml',
    );
    expect(
      within(dialog).getByRole('checkbox', { name: 'Include Folder Organization' }),
    ).toHaveProperty('checked', true);
    expect(within(dialog).getByRole('checkbox', { name: 'Validate after export' })).toHaveProperty(
      'checked',
      true,
    );
    expect(within(dialog).getByRole('combobox', { name: 'Language code:' })).toHaveProperty(
      'value',
      'en',
    );
    const terms = within(dialog)
      .getAllByRole('rowheader')
      .map((cell) => cell.textContent);
    expect(terms).toEqual([
      'Title',
      'Creator',
      'Subject',
      'Description',
      'Publisher',
      'Contributor',
      'Date',
      'Type',
      'Format',
      'Identifier',
      'Source',
      'Language',
      'Relation',
      'Coverage',
      'Rights',
    ]);
  });

  it('refuses to save without a file name, as Archi asks for one', () => {
    const dialog = renderDialog();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'File:' }), {
      target: { value: '  ' },
    });
    expect(within(dialog).getByText('Provide a file name')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
  });

  it('asks the app-api with the options, saves the file, and keeps the options', async () => {
    let asked: URL | undefined;
    server.use(
      http.get('*/api/models/m1/export', ({ request }) => {
        asked = new URL(request.url);
        return new HttpResponse('<model/>', { headers: { 'content-type': 'application/xml' } });
      }),
    );
    let closed = false;
    const dialog = renderDialog(() => {
      closed = true;
    });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Include Folder Organization' }));
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Language code:' }), {
      target: { value: 'nl' },
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Title' }), {
      target: { value: 'Insurance' },
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'File:' }), {
      target: { value: 'insurance.xml' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(closed).toBe(true);
    });
    expect(asked?.searchParams.get('format')).toBe('exchange');
    expect(asked?.searchParams.get('organizations')).toBe('false');
    expect(asked?.searchParams.get('validate')).toBe('true');
    expect(asked?.searchParams.get('language')).toBe('nl');
    expect(asked?.searchParams.get('dc.title')).toBe('Insurance');
    expect(asked?.searchParams.has('dc.creator')).toBe(false);
    expect(saved.map((file) => file.name)).toEqual(['insurance.xml']);
    expect(exchangeExportOptions()).toMatchObject({
      organizations: false,
      language: 'nl',
      metadata: { title: 'Insurance', creator: '' },
    });
  });

  it('clears the metadata with Clear All', () => {
    window.localStorage.setItem(
      'webarchi.exchangeExport',
      JSON.stringify({ metadata: { title: 'Kept', rights: 'Mine' } }),
    );
    const dialog = renderDialog();
    expect(within(dialog).getByRole('textbox', { name: 'Title' })).toHaveProperty('value', 'Kept');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Clear All' }));
    expect(within(dialog).getByRole('textbox', { name: 'Title' })).toHaveProperty('value', '');
    expect(within(dialog).getByRole('textbox', { name: 'Rights' })).toHaveProperty('value', '');
  });

  it('shows Error Exporting with the problems when the file fails the XSDs', async () => {
    server.use(
      http.get('*/api/models/m1/export', () =>
        HttpResponse.json(
          {
            statusCode: 422,
            code: 'ExportInvalid',
            message:
              'The exchange file of the model m1 is not valid against the XSDs of the format',
            issues: [{ code: 'SchemaViolation', message: "Element 'node': w is -1", line: 12 }],
          },
          { status: 422 },
        ),
      ),
    );
    const dialog = renderDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    const error = await screen.findByText(
      'Error Exporting The exchange file of the model m1 is not valid against the XSDs of the format',
    );
    expect(error).toBeTruthy();
    expect(screen.getByText("Line 12: Element 'node': w is -1")).toBeTruthy();
    expect(saved).toEqual([]);
  });

  it('names the file after the model, or exported.xml, and builds the query', () => {
    expect(exchangeFileName('A/B: C')).toBe('A_B_ C.xml');
    expect(exchangeFileName(' ')).toBe('exported.xml');
    expect(
      exchangeExportUrl('a b', {
        organizations: true,
        validate: false,
        language: 'en',
        metadata: { ...exchangeExportOptions().metadata, creator: ' Me ' },
      }),
    ).toBe(
      '/api/models/a%20b/export?format=exchange&organizations=true&validate=false&language=en&dc.creator=Me',
    );
  });
});
