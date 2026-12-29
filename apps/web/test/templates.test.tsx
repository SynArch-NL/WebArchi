// @vitest-environment happy-dom

// Archi's template dialogs (iteration 17): the gallery of New Model From Template with its
// thumbnails, scrubbing, and description; the template manager, whose changes apply on OK; Save As
// Template with its name, description, and key thumbnail; and the numbering of the thumbnails. And
// both dialogs that save while Escape is pressed, and what the template manager does not take as its
// Cancel (#595).

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { TemplateList } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as Thumbnails from '../src/templates/thumbnails.ts';

// The browser draws the thumbnails; the tests have no canvas, so each view's "thumbnail" names it.
vi.mock('../src/templates/thumbnails.ts', async (importOriginal) => {
  const original = await importOriginal<typeof Thumbnails>();
  return {
    ...original,
    viewScene: (_client: unknown, _modelId: string, viewId: string) => Promise.resolve({ viewId }),
    thumbnailPng: (scene: { viewId: string }) =>
      Promise.resolve(new Blob([scene.viewId], { type: 'image/png' })),
  };
});

import { closeExchangeDialog, openSaveAsTemplate } from '../src/exchange/exchangeDialogs.ts';
import { ExchangeDialogs } from '../src/exchange/ExchangeDialogs.tsx';
import { NewModelFromTemplateDialog } from '../src/templates/NewModelFromTemplateDialog.tsx';
import { TemplateManagerDialog } from '../src/templates/TemplateManagerDialog.tsx';
import { thumbnailNumbers, thumbnailScale } from '../src/templates/thumbnails.ts';
import { WorkbenchProvider } from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { gate } from './gate.ts';
import { refused } from './mocks/handlers.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  act(() => {
    closeExchangeDialog();
  });
  cleanup();
  vi.restoreAllMocks();
});

const TEMPLATES: TemplateList = {
  items: [
    {
      id: 't1',
      iri: 'https://synarch.nl/id/model/t1',
      name: 'Alpha',
      description: 'The first\nof two',
      modelName: 'Model A',
      thumbnails: [1, 2, 3],
      keyThumbnail: 1,
      createdAt: '2026-10-18T10:00:00.000Z',
      access: { owner: true, manage: true },
    },
    {
      id: 't2',
      iri: 'https://synarch.nl/id/model/t2',
      name: 'Beta',
      description: '',
      modelName: 'Model B',
      thumbnails: [],
      source: 'beta.architemplate',
      access: { owner: true, manage: true },
    },
  ],
};

/** The element at a place of a list, which a test expects there. */
function at(list: readonly HTMLElement[], index: number): HTMLElement {
  const element = list[index];
  if (element === undefined) {
    throw new Error(`No element ${String(index)}`);
  }
  return element;
}

function withTemplates() {
  server.use(http.get('*/api/templates', () => HttpResponse.json(TEMPLATES)));
}

describe('New Model From Template', () => {
  function renderGallery() {
    const props = {
      busy: false,
      onCreate: vi.fn(),
      onOpenFile: vi.fn(),
      onManage: vi.fn(),
      onCancel: vi.fn(),
    };
    renderWithProviders(<NewModelFromTemplateDialog {...props} />);
    return props;
  }

  it('shows the templates with their key thumbnails, the first chosen, and its description', async () => {
    withTemplates();
    renderGallery();
    const gallery = await screen.findByRole('listbox', { name: 'Templates' });
    const options = within(gallery).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(['Alpha', 'Beta']);
    expect(options[0]?.getAttribute('aria-selected')).toBe('true');
    expect(options[0]?.querySelector('img')?.getAttribute('src')).toBe(
      '/api/templates/t1/thumbnails/1',
    );
    // A template without thumbnails shows none.
    expect(options[1]?.querySelector('img')).toBeNull();
    expect(screen.getByText('Alpha', { selector: 'strong' })).toBeTruthy();
    expect(screen.getByText(/The first/)).toBeTruthy();
    fireEvent.click(at(options, 1));
    expect(screen.getByText('Beta', { selector: 'strong' })).toBeTruthy();
  });

  it('scrubs through the thumbnails as the pointer moves across a template', async () => {
    withTemplates();
    renderGallery();
    const alpha = at(
      within(await screen.findByRole('listbox', { name: 'Templates' })).getAllByRole('option'),
      0,
    );
    const image = () => alpha.querySelector('img')?.getAttribute('src');
    fireEvent.mouseMove(alpha, { clientX: 10 });
    expect(image()).toBe('/api/templates/t1/thumbnails/1');
    fireEvent.mouseMove(alpha, { clientX: 14 });
    expect(image()).toBe('/api/templates/t1/thumbnails/1');
    fireEvent.mouseMove(alpha, { clientX: 20 });
    expect(image()).toBe('/api/templates/t1/thumbnails/2');
    fireEvent.mouseMove(alpha, { clientX: 30 });
    expect(image()).toBe('/api/templates/t1/thumbnails/3');
    fireEvent.mouseMove(alpha, { clientX: 40 });
    expect(image()).toBe('/api/templates/t1/thumbnails/1');
    fireEvent.mouseMove(alpha, { clientX: 30 });
    expect(image()).toBe('/api/templates/t1/thumbnails/3');
    fireEvent.mouseLeave(alpha);
    expect(image()).toBe('/api/templates/t1/thumbnails/1');
  });

  it('creates on a double click or Create, and offers Open..., Manage..., and the size', async () => {
    withTemplates();
    const props = renderGallery();
    const beta = at(
      within(await screen.findByRole('listbox', { name: 'Templates' })).getAllByRole('option'),
      1,
    );
    fireEvent.doubleClick(beta);
    expect(props.onCreate).toHaveBeenLastCalledWith('t2');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(props.onCreate).toHaveBeenLastCalledWith('t2');
    fireEvent.click(screen.getByRole('button', { name: 'Manage...' }));
    expect(props.onManage).toHaveBeenCalled();
    const slider = screen.getByRole('slider', { name: 'Size' });
    expect([
      slider.getAttribute('min'),
      slider.getAttribute('max'),
      slider.getAttribute('step'),
    ]).toEqual(['64', '480', '8']);
    const file = new File(['PK'], 'x.architemplate');
    fireEvent.change(screen.getByLabelText('Open Template'), { target: { files: [file] } });
    expect(props.onOpenFile).toHaveBeenCalledWith(file);
  });

  it('says why the templates could not be read (#562)', async () => {
    server.use(
      http.get('*/api/templates', () => refused(503, 'Unavailable', 'The app-api is starting')),
    );
    renderGallery();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The templates could not be read: The app-api is starting',
    );
  });

  it('says so when there are no templates', async () => {
    server.use(http.get('*/api/templates', () => HttpResponse.json({ items: [] })));
    renderGallery();
    expect(await screen.findByText(/There are no templates yet/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create' }).hasAttribute('disabled')).toBe(true);
  });
});

describe('New Model From Template with the keyboard', () => {
  it('creates from the template that has the focus when Enter is pressed', async () => {
    withTemplates();
    const onCreate = vi.fn();
    renderWithProviders(
      <NewModelFromTemplateDialog
        busy={false}
        onCreate={onCreate}
        onOpenFile={vi.fn()}
        onManage={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const beta = at(
      within(await screen.findByRole('listbox', { name: 'Templates' })).getAllByRole('option'),
      1,
    );
    beta.focus();
    fireEvent.keyDown(beta, { key: 'Enter' });
    expect(onCreate).toHaveBeenCalledWith('t2');
  });
});

describe('Manage Templates', () => {
  it('offers changes and removal to the owner of a template only, and the download to every user', async () => {
    server.use(
      http.get('*/api/templates', () =>
        HttpResponse.json({
          items: TEMPLATES.items.map((item, index) =>
            // A grant administrator who is not the owner: the API refuses the change too.
            index === 1 ? { ...item, access: { owner: false, manage: true } } : item,
          ),
        }),
      ),
    );
    renderWithProviders(<TemplateManagerDialog onClose={vi.fn()} />);
    const list = await screen.findByRole('listbox', { name: 'Templates' });
    fireEvent.click(await within(list).findByRole('option', { name: 'Beta' }));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Remove' }).disabled).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>('Name:').readOnly).toBe(true);
    expect(screen.getByRole('note').textContent).toBe(
      'Only the owner of a template may change or remove it.',
    );
    expect(screen.getByRole('button', { name: 'Download' })).toBeDefined();
    fireEvent.click(within(list).getByRole('option', { name: 'Alpha' }));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Remove' }).disabled).toBe(false);
    expect(screen.getByLabelText<HTMLInputElement>('Name:').readOnly).toBe(false);
    expect(screen.queryByRole('note')).toBeNull();
    expect(screen.getByRole('button', { name: 'Download' })).toBeDefined();
  });

  /** The names of the files that the browser is given to save, from here on in a test. */
  function savedFiles(): string[] {
    const saved: string[] = [];
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    return saved;
  }

  const TEMPLATE_FILE = new Uint8Array([0x50, 0x4b, 3, 4]).buffer;
  const downloadButton = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Download' });

  it('downloads the template of another user as its file (#560)', async () => {
    const asked: string[] = [];
    server.use(
      http.get('*/api/templates', () =>
        HttpResponse.json({
          items: TEMPLATES.items.map((item) => ({
            ...item,
            access: { owner: false, manage: false },
          })),
        }),
      ),
      http.get('*/api/templates/:templateId/export', ({ params }) => {
        asked.push(String(params.templateId));
        return HttpResponse.arrayBuffer(TEMPLATE_FILE);
      }),
    );
    const saved = savedFiles();
    renderWithProviders(<TemplateManagerDialog onClose={vi.fn()} />);
    const list = await screen.findByRole('listbox', { name: 'Templates' });
    // Nothing is chosen yet, so there is nothing to download.
    await within(list).findByRole('option', { name: 'Beta' });
    expect(screen.queryByRole('button', { name: 'Download' })).toBeNull();
    fireEvent.click(within(list).getByRole('option', { name: 'Beta' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => {
      expect(saved).toEqual(['Beta.architemplate']);
    });
    expect(asked).toEqual(['t2']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it("shows the app-api's reason for a refused download, saves nothing, and clears it with the next", async () => {
    withTemplates();
    let refuse = true;
    server.use(
      http.get('*/api/templates/:templateId/export', () =>
        refuse
          ? HttpResponse.json(
              { message: 'No template t2 is stored', code: 'TemplateNotFound' },
              { status: 404 },
            )
          : HttpResponse.arrayBuffer(TEMPLATE_FILE),
      ),
    );
    const saved = savedFiles();
    renderWithProviders(<TemplateManagerDialog onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('option', { name: 'Beta' }));
    fireEvent.click(downloadButton());
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Error downloading Beta: No template t2 is stored',
    );
    expect(saved).toEqual([]);
    expect(screen.queryByRole('status')).toBeNull();
    refuse = false;
    fireEvent.click(downloadButton());
    // The failure goes when the next download starts, not when it ends.
    expect(screen.queryByRole('alert')).toBeNull();
    await waitFor(() => {
      expect(saved).toEqual(['Beta.architemplate']);
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('names the template that is being downloaded, takes no second download meanwhile, and goes on', async () => {
    withTemplates();
    const asked: string[] = [];
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.get('*/api/templates/:templateId/export', async ({ params }) => {
        asked.push(String(params.templateId));
        await held;
        return HttpResponse.arrayBuffer(TEMPLATE_FILE);
      }),
    );
    const saved = savedFiles();
    const onClose = vi.fn();
    renderWithProviders(<TemplateManagerDialog onClose={onClose} />);
    fireEvent.click(await screen.findByRole('option', { name: 'Beta' }));
    expect(screen.queryByRole('status')).toBeNull();
    fireEvent.click(downloadButton());
    // Another template is chosen meanwhile: the status still names the one that is downloaded.
    fireEvent.click(screen.getByRole('option', { name: 'Alpha' }));
    expect(screen.getByRole('status').textContent).toBe('Downloading Beta…');
    expect(downloadButton().disabled).toBe(true);
    fireEvent.click(downloadButton());
    for (const name of ['Add Template...', 'OK', 'Cancel']) {
      expect(screen.getByRole<HTMLButtonElement>('button', { name }).disabled, name).toBe(false);
    }
    answer();
    await waitFor(() => {
      expect(saved).toEqual(['Beta.architemplate']);
    });
    await waitFor(() => {
      expect(screen.queryByRole('status')).toBeNull();
    });
    expect(downloadButton().disabled).toBe(false);
    expect(asked).toEqual(['t2']);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on Escape while a download runs, and the file is saved all the same', async () => {
    withTemplates();
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.get('*/api/templates/:templateId/export', async () => {
        await held;
        return HttpResponse.arrayBuffer(TEMPLATE_FILE);
      }),
    );
    const saved = savedFiles();
    const onClose = vi.fn();
    renderWithProviders(<TemplateManagerDialog onClose={onClose} />);
    fireEvent.click(await screen.findByRole('option', { name: 'Beta' }));
    fireEvent.click(downloadButton());
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    answer();
    await waitFor(() => {
      expect(saved).toEqual(['Beta.architemplate']);
    });
  });

  it('names the downloaded file after the stored name, not after one that is typed and not saved', async () => {
    withTemplates();
    server.use(
      http.get('*/api/templates/:templateId/export', () => HttpResponse.arrayBuffer(TEMPLATE_FILE)),
    );
    const saved = savedFiles();
    renderWithProviders(<TemplateManagerDialog onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('option', { name: 'Alpha' }));
    fireEvent.change(screen.getByLabelText('Name:'), { target: { value: 'Never saved' } });
    fireEvent.click(downloadButton());
    await waitFor(() => {
      expect(saved).toEqual(['Alpha.architemplate']);
    });
  });

  it("names the downloaded file without the characters that a file system refuses, as the app-api's own", async () => {
    server.use(
      http.get('*/api/templates', () =>
        HttpResponse.json({
          items: TEMPLATES.items.map((item) => ({ ...item, name: 'a/b:c' })),
        }),
      ),
      http.get('*/api/templates/:templateId/export', () => HttpResponse.arrayBuffer(TEMPLATE_FILE)),
    );
    const saved = savedFiles();
    renderWithProviders(<TemplateManagerDialog onClose={vi.fn()} />);
    fireEvent.click(at(await screen.findAllByRole('option', { name: 'a/b:c' }), 0));
    fireEvent.click(downloadButton());
    await waitFor(() => {
      expect(saved).toEqual(['a_b_c.architemplate']);
    });
  });

  it('names a refused file as a file that did not open', async () => {
    withTemplates();
    server.use(
      http.post('*/api/templates/import', () =>
        HttpResponse.json(
          { message: 'Template manifest is missing.', code: 'InvalidFile' },
          { status: 400 },
        ),
      ),
    );
    renderWithProviders(<TemplateManagerDialog onClose={vi.fn()} />);
    await screen.findByRole('option', { name: 'Alpha' });
    fireEvent.change(screen.getByLabelText('Add Template...'), {
      target: { files: [new File(['PK'], 'team.architemplate')] },
    });
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Error opening file: Template manifest is missing.',
    );
  });

  it('applies a rename and a removal on OK, and takes no emptied name', async () => {
    withTemplates();
    const asked: string[] = [];
    server.use(
      http.patch('*/api/templates/:templateId', async ({ request, params }) => {
        asked.push(`PATCH ${String(params.templateId)} ${JSON.stringify(await request.json())}`);
        return HttpResponse.json({ ...TEMPLATES.items[0], name: 'Gamma' });
      }),
      http.delete('*/api/templates/:templateId', ({ params }) => {
        asked.push(`DELETE ${String(params.templateId)}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const onClose = vi.fn();
    renderWithProviders(<TemplateManagerDialog onClose={onClose} />);
    const list = await screen.findByRole('listbox', { name: 'Templates' });
    fireEvent.click(await within(list).findByText('Alpha'));
    const name = screen.getByRole<HTMLInputElement>('textbox', { name: 'Name:' });
    fireEvent.change(name, { target: { value: '' } });
    expect(name.value).toBe('Alpha');
    fireEvent.change(name, { target: { value: 'Gamma' } });
    expect(within(list).getByText('Gamma')).toBeTruthy();
    fireEvent.click(within(list).getByText('Beta'));
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'File:' }).value).toBe(
      'beta.architemplate',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(within(list).queryByText('Beta')).toBeNull();
    expect(asked).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    expect(asked).toEqual(['DELETE t2', 'PATCH t1 {"name":"Gamma"}']);
  });

  it("adds a file with its manifest's name, keeps it on OK, and deletes it on Cancel", async () => {
    withTemplates();
    const asked: string[] = [];
    server.use(
      http.post('*/api/templates/import', ({ request }) => {
        asked.push(`POST ${new URL(request.url).searchParams.get('fileName') ?? ''}`);
        return HttpResponse.json(
          {
            id: 't3',
            iri: 'https://synarch.nl/id/model/t3',
            name: 'Enterprise Starter',
            description: 'From the manifest',
            modelName: 'M',
            thumbnails: [],
            source: 'team.architemplate',
            access: { owner: true, manage: true },
          },
          { status: 201 },
        );
      }),
      http.patch('*/api/templates/:templateId', ({ params }) => {
        asked.push(`PATCH ${String(params.templateId)}`);
        return HttpResponse.json(TEMPLATES.items[0]);
      }),
      http.delete('*/api/templates/:templateId', ({ params }) => {
        asked.push(`DELETE ${String(params.templateId)}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const onClose = vi.fn();
    renderWithProviders(<TemplateManagerDialog onClose={onClose} />);
    const list = await screen.findByRole('listbox', { name: 'Templates' });
    await within(list).findByText('Alpha');
    fireEvent.change(screen.getByLabelText('Add Template...'), {
      target: { files: [new File(['PK'], 'team.architemplate')] },
    });
    expect(await within(list).findByText('Enterprise Starter')).toBeTruthy();
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Description:' }).value).toBe(
      'From the manifest',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    // Nothing renames the added template; Cancel takes it out again.
    expect(asked).toEqual(['POST team.architemplate', 'DELETE t3']);
  });

  it('keeps what was typed and added when a file chooser is left, or a composition dropped (#595)', async () => {
    withTemplates();
    const asked: string[] = [];
    server.use(
      http.post('*/api/templates/import', () =>
        HttpResponse.json(
          {
            id: 't3',
            iri: 'https://synarch.nl/id/model/t3',
            name: 'Enterprise Starter',
            description: 'From the manifest',
            modelName: 'M',
            thumbnails: [],
            source: 'team.architemplate',
            access: { owner: true, manage: true },
          },
          { status: 201 },
        ),
      ),
      http.delete('*/api/templates/:templateId', ({ params }) => {
        asked.push(`DELETE ${String(params.templateId)}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const onClose = vi.fn();
    renderWithProviders(<TemplateManagerDialog onClose={onClose} />);
    const list = await screen.findByRole('listbox', { name: 'Templates' });
    await within(list).findByText('Alpha');
    const chooser = screen.getByLabelText('Add Template...', { selector: 'input' });
    fireEvent.change(chooser, { target: { files: [new File(['PK'], 'team.architemplate')] } });
    await within(list).findByText('Enterprise Starter');
    const name = screen.getByRole<HTMLInputElement>('textbox', { name: 'Name:' });
    fireEvent.change(name, { target: { value: 'Typed' } });

    // Add Template... again, and Cancel in the file chooser: the browser's `cancel` bubbles.
    fireEvent(chooser, new Event('cancel', { bubbles: true }));
    // Escape that only drops what an input method composes.
    expect(fireEvent.keyDown(name, { key: 'Escape', keyCode: 229 })).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'OK' }).disabled).toBe(false);
    expect(within(list).getByText('Typed')).toBeTruthy();
    expect(name.value).toBe('Typed');

    // Cancel of the manager itself deletes the template added.
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    expect(asked).toEqual(['DELETE t3']);
  });

  it('cancels once however often Escape comes, and does not wait for the new read (#595)', async () => {
    withTemplates();
    const [deleted, read] = [gate(), gate()];
    const asked: string[] = [];
    server.use(
      http.post('*/api/templates/import', () =>
        HttpResponse.json({ ...TEMPLATES.items[1], id: 't3', name: 'Added' }, { status: 201 }),
      ),
      http.delete('*/api/templates/:templateId', async ({ params }) => {
        asked.push(`DELETE ${String(params.templateId)}`);
        await deleted.passed;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const onClose = vi.fn();
    const { client } = renderWithProviders(<TemplateManagerDialog onClose={onClose} />);
    const list = await screen.findByRole('listbox', { name: 'Templates' });
    await within(list).findByText('Alpha');
    fireEvent.change(screen.getByLabelText('Add Template...', { selector: 'input' }), {
      target: { files: [new File(['PK'], 'team.architemplate')] },
    });
    await within(list).findByText('Added');
    server.use(
      http.get('*/api/templates', async () => {
        asked.push('GET');
        await read.passed;
        return HttpResponse.json(TEMPLATES);
      }),
    );
    const name = screen.getByRole('textbox', { name: 'Name:' });
    const holdEscape = () => {
      for (let repeat = 0; repeat < 5; repeat += 1) {
        expect(fireEvent.keyDown(name, { key: 'Escape' })).toBe(false);
      }
    };
    holdEscape();
    deleted.open();
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(asked).toEqual(['DELETE t3', 'GET']);
    });
    // The read is still held. A key that comes before the manager has gone starts no other Cancel.
    holdEscape();
    read.open();
    await waitFor(() => {
      expect(client.isFetching()).toBe(0);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(asked).toEqual(['DELETE t3', 'GET']);
  });

  it('applies the rest when OK is pressed again after a failure', async () => {
    withTemplates();
    const asked: string[] = [];
    let fail = true;
    server.use(
      http.delete('*/api/templates/:templateId', ({ params }) => {
        asked.push(`DELETE ${String(params.templateId)}`);
        return new HttpResponse(null, { status: 204 });
      }),
      http.patch('*/api/templates/:templateId', ({ params }) => {
        asked.push(`PATCH ${String(params.templateId)}`);
        if (fail) {
          fail = false;
          return HttpResponse.json(
            { message: 'Trilibre is not reachable', code: 'StorageUnavailable' },
            { status: 503 },
          );
        }
        return HttpResponse.json({ ...TEMPLATES.items[0], name: 'Gamma' });
      }),
    );
    const onClose = vi.fn();
    renderWithProviders(<TemplateManagerDialog onClose={onClose} />);
    const list = await screen.findByRole('listbox', { name: 'Templates' });
    fireEvent.click(await within(list).findByText('Beta'));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.click(within(list).getByText('Alpha'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name:' }), {
      target: { value: 'Gamma' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Error saving template: Trilibre is not reachable',
    );
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    // The delete is not sent twice.
    expect(asked).toEqual(['DELETE t2', 'PATCH t1', 'PATCH t1']);
  });

  it('waits on Escape while it saves, keeps the key from the browser, and then cancels on it (#595)', async () => {
    withTemplates();
    const answered = gate();
    server.use(
      http.patch('*/api/templates/:templateId', async () => {
        await answered.passed;
        return HttpResponse.json({ message: 'Trilibre is not reachable' }, { status: 503 });
      }),
    );
    const onClose = vi.fn();
    renderWithProviders(<TemplateManagerDialog onClose={onClose} />);
    fireEvent.click(await screen.findByRole('option', { name: 'Alpha' }));
    const name = screen.getByRole('textbox', { name: 'Name:' });
    fireEvent.change(name, { target: { value: 'Gamma' } });
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(fireEvent.keyDown(name, { key: 'Escape' })).toBe(false);
    answered.open();
    await screen.findByRole('alert');
    expect(onClose).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(name, { key: 'Escape' })).toBe(false);
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('changes nothing on Cancel', async () => {
    withTemplates();
    const asked: string[] = [];
    server.use(
      http.delete('*/api/templates/:templateId', ({ params }) => {
        asked.push(String(params.templateId));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const onClose = vi.fn();
    renderWithProviders(<TemplateManagerDialog onClose={onClose} />);
    fireEvent.click(await screen.findByText('Alpha'));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    expect(asked).toEqual([]);
  });
});

describe('Save As Template', () => {
  function renderSave() {
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <ExchangeDialogs modelId={fixtures.MODEL_ID} />
      </WorkbenchProvider>,
    );
    act(() => {
      openSaveAsTemplate(fixtures.MODEL_ID, fixtures.model.name);
    });
  }

  it("takes the model's name and purpose, lists its views, and asks for a name", async () => {
    renderSave();
    const name = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Name:' });
    await waitFor(() => {
      expect(name.value).toBe(fixtures.model.name);
    });
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Description:' }).value).toBe(
      fixtures.model.purpose,
    );
    const views = await screen.findByRole('listbox', { name: 'Key thumbnail:' });
    await waitFor(() => {
      expect(within(views).getAllByRole('option').length).toBeGreaterThan(0);
    });
    expect(within(views).getAllByRole('option')[0]?.getAttribute('aria-selected')).toBe('true');
    expect(
      screen.getByRole<HTMLInputElement>('checkbox', { name: 'Include thumbnails' }).checked,
    ).toBe(true);
    fireEvent.change(name, { target: { value: ' ' } });
    expect(screen.getByText('Provide a template name')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true);
  });

  it('saves without thumbnails when they are left out', async () => {
    let body: unknown;
    server.use(
      http.post('*/api/templates', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(TEMPLATES.items[1], { status: 201 });
      }),
    );
    renderSave();
    const name = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Name:' });
    await screen.findAllByRole('option');
    fireEvent.change(name, { target: { value: 'Mine' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include thumbnails' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(body).toEqual({
        modelId: fixtures.MODEL_ID,
        name: 'Mine',
        description: fixtures.model.purpose,
        thumbnails: [],
      });
    });
    await waitFor(() => {
      expect(screen.queryByRole('textbox', { name: 'Name:' })).toBeNull();
    });
  });

  it('numbers the chosen key view 1 and the others from 2 in their order', async () => {
    let body: { thumbnails: { number: number; png: string }[] } | undefined;
    server.use(
      http.post('*/api/templates', async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json(TEMPLATES.items[1], { status: 201 });
      }),
    );
    renderSave();
    const views = await screen.findByRole('listbox', { name: 'Key thumbnail:' });
    await waitFor(() => {
      expect(within(views).getAllByRole('option').length).toBeGreaterThan(2);
    });
    const options = within(views).getAllByRole('option');
    fireEvent.click(at(options, 2));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(body).toBeDefined();
    });
    // Each thumbnail's PNG holds the ID of its view here (the mock of thumbnails.ts).
    const viewOf = (number: number) =>
      atob(body?.thumbnails.find((each) => each.number === number)?.png ?? '');
    const ids = options.map((option) => option.dataset.view ?? '');
    expect(body?.thumbnails.map((each) => each.number).sort((a, b) => a - b)).toEqual(
      ids.map((_, index) => index + 1),
    );
    expect(viewOf(1)).toBe(ids[2]);
    expect(viewOf(2)).toBe(ids[0]);
    expect(viewOf(3)).toBe(ids[1]);
  });

  it.each([
    [1, 'Drawing the thumbnail (1 of 1) and saving…'],
    [2, 'Drawing the thumbnails (2 of 2) and saving…'],
  ])(
    'says that it draws and saves, with %i of the views in the model (#367)',
    async (count, said) => {
      const answered = gate();
      server.use(
        http.get('*/api/models/:modelId/tree/:folderId', ({ params }) => {
          const folder = fixtures.folders[String(params.folderId)];
          const views = folder?.items.filter((item) => item.kind === 'view') ?? [];
          return HttpResponse.json({ ...folder, items: views.slice(0, count) });
        }),
        http.post('*/api/templates', async () => {
          await answered.passed;
          return HttpResponse.json(TEMPLATES.items[1], { status: 201 });
        }),
      );
      renderSave();
      expect(await screen.findAllByRole('option')).toHaveLength(count);
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText(said)).toBeTruthy();
      answered.open();
      await waitFor(() => {
        expect(screen.queryByText(said)).toBeNull();
      });
    },
  );

  it("shows a refusal in Archi's dialog", async () => {
    server.use(
      http.post('*/api/templates', () =>
        HttpResponse.json(
          { message: 'Error in model! Please check the error log.', code: 'ModelCheckFailed' },
          { status: 400 },
        ),
      ),
    );
    renderSave();
    await screen.findAllByRole('option');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include thumbnails' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Error in model! Please check the error log.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Save As Template' })).toBeTruthy();
  });

  it('shows a refusal that came while the browser had closed the dialog (#595)', async () => {
    const answered = gate();
    server.use(
      http.post('*/api/templates', async () => {
        await answered.passed;
        return HttpResponse.json({ message: 'Refused' }, { status: 400 });
      }),
    );
    renderSave();
    await screen.findAllByRole('option');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include thumbnails' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const dialog = screen.getByRole<HTMLDialogElement>('dialog');
    // A `cancel` that cannot be prevented, and then the browser's own closing.
    fireEvent(dialog, new Event('cancel', { cancelable: false }));
    dialog.removeAttribute('open');
    answered.open();
    const refusal = await screen.findByText('Refused');
    fireEvent(dialog, new Event('close'));
    expect(dialog.open).toBe(true);
    expect(dialog.contains(refusal)).toBe(true);
  });
});

describe('the thumbnails', () => {
  it('are numbered as Archi numbers them, and scaled down to 512 pixels only', () => {
    const views = Array.from({ length: 55 }, (_, index) => `v${String(index)}`);
    const numbers = thumbnailNumbers(views, 'v54');
    expect(numbers.get('v54')).toBe(1);
    expect(numbers.get('v0')).toBe(2);
    expect(numbers.size).toBe(50);
    expect(thumbnailScale(1024, 256)).toBe(0.5);
    expect(thumbnailScale(100, 50)).toBe(1);
    expect(thumbnailScale(300, 2048)).toBe(0.25);
  });
});
