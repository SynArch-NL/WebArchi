// The layer of back (#220, `shells/backLayers.tsx`) of a react-aria overlay of the touch shell.

import { useContext } from 'react';
import { OverlayTriggerStateContext } from 'react-aria-components';

import { useBackLayer } from '../shells/backLayers.tsx';

/**
 * The layer of a react-aria overlay, placed within it: back closes the overlay by its own state, as
 * Escape and a tap outside it do, or by `onBack`.
 */
export function BackLayer({ onBack }: { onBack?: () => void }) {
  const state = useContext(OverlayTriggerStateContext);
  useBackLayer(true, () => {
    if (onBack === undefined) {
      state?.close();
    } else {
      onBack();
    }
  });
  return null;
}
