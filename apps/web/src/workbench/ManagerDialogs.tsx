// The manager that is open in the workbench (managers.ts): the Specializations Manager, or none.

import { closeManager, useManager } from './managers.ts';
import { SpecializationsManager } from './SpecializationsManager.tsx';

export function ManagerDialogs() {
  const manager = useManager();
  switch (manager.open) {
    case 'specializations':
      return <SpecializationsManager conceptType={manager.conceptType} onClose={closeManager} />;
    default:
      return null;
  }
}
