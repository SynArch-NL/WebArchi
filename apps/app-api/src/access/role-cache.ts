// A user's role on a model, kept for a few seconds per instance (performance plan F1, #245;
// decision 4): requests that arrive together, such as a write and the reads after it, share one
// lookup in HealthyData, and the answer is kept for `ROLE_KEPT_MS`. The instance's own writes of
// users and grants forget every kept role (`forget`, after each write of the access data's queue,
// registry.ts), and a lookup under way at that moment is set aside: its answer is not kept, and a
// request after it asks again, so a withdrawn grant never comes back. A grant withdrawn through
// another instance of the app-api holds for at most the kept time (ADR-0016); one instance runs.

import type { Role } from '@webarchi/core';

/** How long a role is kept: 5 s, within the 5 to 10 s of decision 4, the shortest wait. */
export const ROLE_KEPT_MS = 5_000;

/** How many roles are kept before the oldest go: users times models seen within the kept time. */
export const ROLES_KEPT = 10_000;

export interface RoleCache {
  /** The user's role on the model, kept or shared with the lookup under way. */
  roleOf(userIri: string, modelIri: string): Promise<Role | undefined>;
  /** Forgets every kept role and sets the lookups under way aside, after a write of grants. */
  forget(): void;
}

export function createRoleCache(options: {
  readonly lookup: (userIri: string, modelIri: string) => Promise<Role | undefined>;
  /** Milliseconds; the clock of the kept time. */
  readonly now?: () => number;
  readonly keptMs?: number;
}): RoleCache {
  const now = options.now ?? (() => performance.now());
  const keptMs = options.keptMs ?? ROLE_KEPT_MS;
  const kept = new Map<string, { readonly role: Role | undefined; readonly until: number }>();
  const underWay = new Map<string, Promise<Role | undefined>>();
  /** Raised by every `forget`: a lookup that began before it keeps nothing. */
  let generation = 0;

  return {
    roleOf(userIri, modelIri) {
      const key = `${userIri}\n${modelIri}`;
      const found = kept.get(key);
      if (found !== undefined) {
        if (found.until > now()) {
          return Promise.resolve(found.role);
        }
        kept.delete(key);
      }
      const pending = underWay.get(key);
      if (pending !== undefined) {
        return pending;
      }
      const began = generation;
      const lookup = options.lookup(userIri, modelIri).then((role) => {
        if (generation === began) {
          // The oldest go first: a Map keeps the order in which its keys came.
          while (kept.size >= ROLES_KEPT) {
            const oldest = kept.keys().next();
            if (oldest.done === true) {
              break;
            }
            kept.delete(oldest.value);
          }
          kept.set(key, { role, until: now() + keptMs });
        }
        return role;
      });
      underWay.set(key, lookup);
      const settled = () => {
        if (underWay.get(key) === lookup) {
          underWay.delete(key);
        }
      };
      lookup.then(settled, settled);
      return lookup;
    },
    forget() {
      generation += 1;
      kept.clear();
      underWay.clear();
    },
  };
}
