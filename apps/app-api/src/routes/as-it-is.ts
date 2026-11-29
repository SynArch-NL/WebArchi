// The answers that travel as they are: they name the coding `identity`, no coding, so that the web's
// nginx, whose gzip leaves an answer that names one as it is, and a reverse proxy in front of it
// send them uncompressed. Two kinds are marked:
// - the answers that render text of the request beside a model's content (BREACH, #252, the
//   user's choice of 2026-11-28): a compressed answer of that kind lets an attacker who can make
//   the user's browser ask for it, and who sees the sizes of the answers, recover the model's text
//   guess by guess. The route that renders the text marks its answer: it knows what it renders,
//   however the request encoded it;
// - the export's archives, compressed already (#264): nginx gzips the streams of bytes of the
//   export, which an .archimate file with images shares with one without.

import type { FastifyReply } from 'fastify';

/** Marks an answer that travels as it is, not compressed. */
export function asItIs(reply: FastifyReply): FastifyReply {
  return reply.header('content-encoding', 'identity');
}
