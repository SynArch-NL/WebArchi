// What the user's standing on a model allows, for both shells (ADR-0016, ADR-0020).

import type { ModelSummary } from '@webarchi/app-api-client';

/**
 * Whether the user may change the model: an editor or an owner (the plan's section 2.2). Until
 * the access is read, nobody may: the shells offer an edit only once the app-api has said that the
 * user may make it, and a reader never sees for a moment what an editor has (#328). The app-api
 * decides in the end all the same.
 */
export function canEditWith(access: ModelSummary['access'] | undefined): boolean {
  return access?.role === 'editor' || access?.role === 'owner';
}

/**
 * Whether the user owns the model, which Save As Template asks (decision 5.16); nobody does until
 * the access is read, as for an edit.
 */
export function isOwnerWith(access: ModelSummary['access'] | undefined): boolean {
  return access?.role === 'owner';
}
