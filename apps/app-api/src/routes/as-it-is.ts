// The answers that render text of the request beside a model's content (BREACH, #252, the user's
// choice of 2026-11-28): a compressed answer of that kind lets an attacker who can make the user's
// browser ask for it, and who sees the sizes of the answers, recover the model's text guess by
// guess. Such an answer names the coding `identity`, no coding, so that the web's nginx, whose gzip
// leaves an answer that names one as it is, and a reverse proxy in front of it send it as it is.
// The route that renders the text marks its answer: it knows what it renders, however the request
// encoded it.

import type { FastifyReply } from 'fastify';

/** Marks an answer that renders text of the request beside a model's content: not compressed. */
export function asItIs(reply: FastifyReply): FastifyReply {
  return reply.header('content-encoding', 'identity');
}
