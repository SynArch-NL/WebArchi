// The exchange dialog that is open, over the library or the workbench (exchangeDialogs.ts). The
// dialogs that edit the open model show in its workbench only, where its command stack is.

import { ExportCsvDialog } from './ExportCsvDialog.tsx';
import { ExportExchangeDialog } from './ExportExchangeDialog.tsx';
import { ImportCsvDialog } from './ImportCsvDialog.tsx';
import { ImportModelDialog } from './ImportModelDialog.tsx';
import { SaveAsTemplateDialog } from '../templates/SaveAsTemplateDialog.tsx';
import { closeExchangeDialog, useExchangeDialog } from './exchangeDialogs.ts';

export function ExchangeDialogs({ modelId }: { readonly modelId?: string }) {
  const state = useExchangeDialog();
  switch (state.open) {
    case 'exportExchange':
      return (
        <ExportExchangeDialog
          key={state.modelId}
          modelId={state.modelId}
          modelName={state.modelName}
          onClose={closeExchangeDialog}
        />
      );
    case 'exportCsv':
      return (
        <ExportCsvDialog
          key={state.modelId}
          modelId={state.modelId}
          modelName={state.modelName}
          onClose={closeExchangeDialog}
        />
      );
    case 'importCsv':
      return state.modelId === modelId ? (
        <ImportCsvDialog key={state.modelId} onClose={closeExchangeDialog} />
      ) : null;
    case 'importModel':
      return state.modelId === modelId ? (
        <ImportModelDialog
          key={state.modelId}
          modelName={state.modelName}
          onClose={closeExchangeDialog}
        />
      ) : null;
    case 'saveAsTemplate':
      return state.modelId === modelId ? (
        <SaveAsTemplateDialog
          key={state.modelId}
          modelId={state.modelId}
          onClose={closeExchangeDialog}
        />
      ) : null;
    case 'none':
      return null;
  }
}
