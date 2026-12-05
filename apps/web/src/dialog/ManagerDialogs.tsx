// The manager that is open for a model (managers.ts): the Specializations Manager, the Properties
// Manager, or none; both shells show them.

import { closeManager, useManager } from '../model/managers.ts';
import { PropertiesManager } from './PropertiesManager.tsx';
import { SpecializationsManager } from './SpecializationsManager.tsx';

export function ManagerDialogs({ modelId }: { modelId: string }) {
  const manager = useManager();
  switch (manager.open) {
    case 'specializations':
      return (
        <SpecializationsManager
          modelId={modelId}
          conceptType={manager.conceptType}
          onClose={closeManager}
        />
      );
    case 'properties':
      return <PropertiesManager modelId={modelId} onClose={closeManager} />;
    default:
      return null;
  }
}
