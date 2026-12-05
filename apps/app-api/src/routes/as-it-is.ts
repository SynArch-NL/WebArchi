// The answers that travel as they are: they name the coding `identity`, no coding, so that the web's
// nginx, whose gzip leaves an answer that names one as it is, and a reverse proxy in front of it
// send them uncompressed. Two marks, kept apart so that the answers left uncompressed for BREACH
// stay one list:
// - `asItIs`: the answers that render text of the request beside a model's content (BREACH,
//   #252, the user's choice of 2026-11-28). A compressed answer of that kind lets an attacker who
//   can make the user's browser ask for it, and who sees the sizes of the answers, recover the
//   model's text guess by guess. The route that renders the text marks its answer: it knows what
//   it renders, however the request encoded it.
// - `alreadyCompressed`: an archive, compressed already, of a type that the web gzips on its
//   route, the .archimate export of a model with images (#264).

import type { FastifyReply } from 'fastify';

/** Marks an answer that renders text of the request beside a model's content: not compressed. */
export function asItIs(reply: FastifyReply): FastifyReply {
  return reply.header('content-encoding', 'identity');
}

/** Marks an archive, compressed already, so that the web does not compress it again. */
export function alreadyCompressed(reply: FastifyReply): FastifyReply {
  return reply.header('content-encoding', 'identity');
}
