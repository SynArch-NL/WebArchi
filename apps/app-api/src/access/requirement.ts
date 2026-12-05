// What a route needs (ADR-0016; docs/end-user-authentication-plan.md, section 2.5), declared in
// its schema as `'x-access'` and shown by the OpenAPI document; read by the authentication (a
// public route takes a request without a session) and enforced by the authorization.

import type { FastifyRequest } from 'fastify';

import type { Role } from '@webarchi/core';

/** What a route needs; declared in its schema as `'x-access'`. */
export type AccessRequirement =
  | { readonly public: true }
  | { readonly signedIn: true }
  /** `admin`: admins only; `model-admin`: the grant administrators, admins included. */
  | { readonly level: 'admin' | 'model-admin' }
  /**
   * A role on the model of `params.modelId` (or of `body.modelId`): `reader`, `editor`, `owner`,
   * or `manage` (the grants: an owner or a grant administrator).
   */
  | { readonly model: Role | 'manage'; readonly from?: 'params.modelId' | 'body.modelId' }
  /** The template of `params.templateId`: `reader` (every signed-in user), `owner`, or `manage`. */
  | { readonly template: 'reader' | 'owner' | 'manage' };

/**
 * The role that a copy needs on the model copied from (the plan's table of section 2.2: the
 * snapshot is an edit). The snapshot route declares it, and a paste from another model asks it
 * again before it reads an image of the model that its snapshot names (#289): a model that a
 * request names outside its path is authorised like the one in its path (ADR-0021).
 */
export const COPY_SOURCE_ROLE = 'editor' satisfies Role;

/** The caller's standing on the model or template of the route, set by the authorization. */
export interface ModelAccess {
  readonly role: Role | undefined;
  /** Whether the caller administers the grants: an owner or a grant administrator. */
  readonly manage: boolean;
}

declare module 'fastify' {
  interface FastifySchema {
    'x-access'?: AccessRequirement;
  }
  interface FastifyRequest {
    /** The caller's standing on the route's model or template, after the authorization. */
    modelAccess: ModelAccess | undefined;
  }
}

export function accessOf(request: FastifyRequest): AccessRequirement | undefined {
  return request.routeOptions.schema?.['x-access'];
}

export function isPublic(request: FastifyRequest): boolean {
  const requirement = accessOf(request);
  return requirement !== undefined && 'public' in requirement;
}
