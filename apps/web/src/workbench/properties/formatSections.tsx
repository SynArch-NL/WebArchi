// The Appearance tab of diagram components, editable (iteration 13), with Archi's sections in their
// order: the controls that both shells share (`views/styleControls.ts`, with the sections of
// archi-master/com.archimatetool.editor/src/com/archimatetool/editor/propertysections/ that they
// follow), drawn with the panel's own (`formatControls.tsx`), and the font dialog.

import { FontDialog } from '../../dialog/FontDialog.tsx';
import type { FormatSelection } from '../../views/componentEdits.ts';
import { useAppearanceStyle } from '../../views/styleControls.ts';
import { FormatControlView } from './formatControls.tsx';

/**
 * The Appearance tab of the selected components: the sections of Archi's Appearance tab, in the
 * order of objects or of connections, as the shown component is one or the other.
 */
export function Appearance({ selection }: { selection: FormatSelection }) {
  const { controls, fontDialog } = useAppearanceStyle(selection);
  return (
    <>
      {controls.map((control) => (
        <FormatControlView key={control.id} control={control} />
      ))}
      {fontDialog === undefined ? null : (
        <FontDialog
          font={fontDialog.font}
          onCancel={fontDialog.cancel}
          onChoose={fontDialog.choose}
        />
      )}
    </>
  );
}
