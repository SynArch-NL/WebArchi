// What the user's standing on a model allows, for both shells (ADR-0016, ADR-0020).

import type { ModelSummary } from '@webarchi/app-api-client';

/**
 * Whether the user may change the model: an editor or an owner (the plan's section 2.2);
 * everything until the access is read, as the app-api decides in the end.
 */
export function canEditWith(access: ModelSummary['access'] | undefined): boolean {
  return access === undefined || access.role === 'editor' || access.role === 'owner';
}

/**
 * Whether the user owns the model, which Save As Template asks (decision 5.16); also until the
 * access is read, as the app-api decides in the end.
 */
export function isOwnerWith(access: ModelSummary['access'] | undefined): boolean {
  return access === undefined || access.role === 'owner';
}
