// The Legend tab (iteration 13), rebuilt after Archi's LegendSection (archi-master/
// com.archimatetool.editor/src/com/archimatetool/editor/propertysections/LegendSection.java): the
// concepts and specializations that a legend lists, each as elements and relationships, its sort
// method and colour scheme, its rows per column, and its width offset. As Archi's section, an edit
// takes every option from the controls, which show the first legend's, and sets them on every
// selected legend under the command's label ("Legend Elements" to "Legend Offset"): one
// `setFormat` of the format `legend`. The controls are both shells' (`views/styleControls.ts`).

import type { FormatSelection } from '../../views/componentEdits.ts';
import { useLegendStyle } from '../../views/styleControls.ts';
import { FormatControlView } from './formatControls.tsx';

/** The Legend tab of the selected legends. */
export function LegendTab({ selection }: { selection: FormatSelection }) {
  const controls = useLegendStyle(selection);
  return (
    <>
      {controls.map((control) => (
        <FormatControlView key={control.id} control={control} />
      ))}
    </>
  );
}
