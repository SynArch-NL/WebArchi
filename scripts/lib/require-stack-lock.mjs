// Imported first by a script that reaches the smoke stack or syncs the HealthyData clone: an import
// runs before the script's body.

import { requireStackLock } from './stack-lock.mjs';

requireStackLock();
