// The manager that is open in the workbench (managers.ts): the Specializations Manager, the
// Properties Manager, or none.

import { closeManager, useManager } from '../model/managers.ts';
import { PropertiesManager } from './PropertiesManager.tsx';
import { SpecializationsManager } from './SpecializationsManager.tsx';

export function ManagerDialogs() {
  const manager = useManager();
  switch (manager.open) {
    case 'specializations':
      return <SpecializationsManager conceptType={manager.conceptType} onClose={closeManager} />;
    case 'properties':
      return <PropertiesManager onClose={closeManager} />;
    default:
      return null;
  }
}
