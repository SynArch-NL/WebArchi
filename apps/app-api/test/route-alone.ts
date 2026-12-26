// A route module on a Fastify of its own, for the mechanics of the route itself over stand-ins that
// the test controls. The app and its hooks are not there, so the session that they would have set
// is given; a test of the app goes through `operationsApp`.

import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify from 'fastify';

import type { Session } from '../src/access/authentication.ts';
import type { AppInstance } from '../src/app-instance.ts';

/** A Fastify without routes, whose requests a user of the level `user` with the IRI signed in. */
export function fastifySignedInAs(userIri: string): AppInstance {
  const app = Fastify().withTypeProvider<TypeBoxTypeProvider>();
  app.decorateRequest('session', undefined);
  app.addHook('onRequest', (request, _reply, done) => {
    request.session = { user: { iri: userIri, level: 'user' } } as unknown as Session;
    done();
  });
  return app;
}
