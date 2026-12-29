// The layer of back (#220, `shells/backLayers.tsx`) of a react-aria overlay of the touch shell.

import { useContext, useLayoutEffect } from 'react';
import { OverlayTriggerStateContext } from 'react-aria-components';

import { sheetOpened } from '../model/wentOn.ts';
import { useBackLayer } from '../shells/backLayers.tsx';

/**
 * The layer of a react-aria overlay, placed within it: back closes the overlay by its own state, as
 * Escape and a tap outside it do, or by `onBack`. What opens is something that the user went to
 * (`model/wentOn.ts`, #602), but not the sheet `ofObject`, which their selection opens, or the app itself.
 */
export function BackLayer({
  onBack,
  ofObject = false,
}: {
  onBack?: () => void;
  ofObject?: boolean;
}) {
  const state = useContext(OverlayTriggerStateContext);
  useBackLayer(true, () => {
    if (onBack === undefined) {
      state?.close();
    } else {
      onBack();
    }
  });
  useLayoutEffect(() => (ofObject ? undefined : sheetOpened()), [ofObject]);
  return null;
}
