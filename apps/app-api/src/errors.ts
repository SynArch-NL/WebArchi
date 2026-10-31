import type { FastifyRequest } from 'fastify';
import { Type, type Static } from 'typebox';

/** The error shape of the app-api, the same as HealthyData's (development agreements §7). */
export const ErrorResponse = Type.Object({
  statusCode: Type.Integer(),
  code: Type.Optional(
    Type.String({ description: 'Machine-readable reason, for example MetamodelNotInstalled.' }),
  ),
  message: Type.String(),
  method: Type.String(),
  path: Type.String(),
  timestamp: Type.String({ format: 'date-time' }),
  required: Type.Optional(
    Type.Object(
      { level: Type.Optional(Type.String()), role: Type.Optional(Type.String()) },
      { description: 'With 403 Forbidden: the level or the role the route needs (ADR-0016).' },
    ),
  ),
});

export type ErrorResponse = Static<typeof ErrorResponse>;

export function errorBody(
  request: FastifyRequest,
  statusCode: number,
  message: string,
  code?: string,
): ErrorResponse {
  return {
    statusCode,
    ...(code === undefined ? {} : { code }),
    message,
    method: request.method,
    path: request.url,
    timestamp: new Date().toISOString(),
  };
}
