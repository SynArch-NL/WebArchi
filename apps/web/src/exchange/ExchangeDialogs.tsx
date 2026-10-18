// The exchange dialog that is open, over the library or the workbench (exchangeDialogs.ts).

import { ExportExchangeDialog } from './ExportExchangeDialog.tsx';
import { closeExchangeDialog, useExchangeDialog } from './exchangeDialogs.ts';

export function ExchangeDialogs() {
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
    case 'none':
      return null;
  }
}
