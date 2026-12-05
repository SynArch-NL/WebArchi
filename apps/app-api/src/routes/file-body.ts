// The body of a request that carries a file (#308): the routes that take one, a model to import,
// a template to add, and a model to import into another, refuse a body that is no file the same
// way, here.

import type { FastifyReply, FastifyRequest } from 'fastify';

import { sendFailure } from '../errors.ts';

/**
 * The file in the body of a request, or `undefined` once the request is refused: with 415
 * `UnsupportedMediaType` for a body that is not sent as `application/octet-stream` (Fastify
 * parses JSON and text itself; a file is accepted only as a file), and with 400 `InvalidFile` for
 * a body without bytes.
 */
export async function fileBody(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<Uint8Array | undefined> {
  if (!request.headers['content-type']?.startsWith('application/octet-stream')) {
    await sendFailure(request, reply, {
      statusCode: 415,
      code: 'UnsupportedMediaType',
      message: 'Send the file as application/octet-stream',
    });
    return undefined;
  }
  const body: unknown = request.body;
  if (!(body instanceof Uint8Array) || body.length === 0) {
    await sendFailure(request, reply, {
      statusCode: 400,
      code: 'InvalidFile',
      message: 'The request holds no file',
    });
    return undefined;
  }
  return body;
}
