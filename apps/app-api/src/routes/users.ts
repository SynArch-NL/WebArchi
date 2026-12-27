// The user routes (ADR-0016 and ADR-0017; docs/end-user-authentication-plan.md, sections 2.5 and 9):
// the directory for every signed-in user, and for admins the creation of users with an e-mail
// address and a generated, a given, or no password, one user, the changes of display name, address,
// level, and state, a new password, the end of a user's sessions, and the deletion as a tombstone
// (decision 5.12). Workset 5; the grants of a
// deleted user with the admin's takeover of the models the user owned alone, the models a user
// owns, and the orphan cleanup come with the grants (workset 6a).
// An admin never changes the level or the state of their own account, sets its password (#561), or
// deletes it (400 OwnAccount): another admin does, and the password has a route of its own. A new
// address or a linked identity is another way to sign in, so on the own account the current
// password confirms it, whatever way the session began (ADR-0017). A new address ends every session
// of its user, but the one in which an admin changed their own.

import { ACCESS_ID_PATTERN } from '@webarchi/core';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Type, type Static } from 'typebox';

import type { AttemptStore } from '../access/attempts.ts';
import { SESSION_HEADER, type Authentication } from '../access/authentication.ts';
import type { GrantStore } from '../access/grants.ts';
import {
  PASSWORD_PROBLEM_MESSAGES,
  checkPassword,
  generatePassword,
  hashPassword,
} from '../access/password.ts';
import type { CurrentPassword } from '../access/current-password.ts';
import { SESSIONS_END_LIMIT, limitText } from '../access/rate-limit.ts';
import {
  AccessErrorResponse,
  EmailAddress,
  accessFailure,
  sessionOf,
} from '../access/route-guards.ts';
import {
  AccessError,
  type AccessStore,
  type ExternalIdentity,
  type User,
} from '../access/store.ts';
import type { AppInstance } from '../app-instance.ts';
import { errorBody, sendFailure } from '../errors.ts';
import { DISPLAY_NAME_PROBLEM, oneLineName } from '../access/display-name.ts';
import type { Mailer } from '../mail/mailer.ts';
import type { ModelCatalog } from '../models/catalog.ts';
import type { TemplateService } from '../models/templates.ts';

const UUID = ACCESS_ID_PATTERN;

export const Level = Type.Union(
  [Type.Literal('admin'), Type.Literal('model-admin'), Type.Literal('user')],
  { description: 'The level (ADR-0016, section 2.2): admins and model admins administer grants.' },
);

export const UserRecord = Type.Object(
  {
    id: Type.String(),
    iri: Type.String({ description: 'The actor of the provenance and of x-on-behalf-of.' }),
    username: Type.Optional(
      Type.String({ description: 'The login of before iteration 20c, kept as data.' }),
    ),
    displayName: Type.String(),
    email: Type.Optional(
      Type.String({
        description: 'The address the user signs in with; absent for a user of before 20c.',
      }),
    ),
    emailVerified: Type.Boolean({
      description: 'Whether a code sent to the address has been entered (ADR-0017).',
    }),
    level: Level,
    enabled: Type.Boolean(),
    createdAt: Type.String({ format: 'date-time' }),
    createdBy: Type.String({ description: 'The actor that created the user, as an IRI.' }),
    deletedAt: Type.Optional(
      Type.String({
        format: 'date-time',
        description:
          'Set on a tombstone: the credential and the address are gone, the name stays for the ' +
          'provenance, and the address is free again.',
      }),
    ),
    ownedModels: Type.Optional(
      Type.Array(
        Type.Object({
          id: Type.String(),
          iri: Type.String(),
          name: Type.String(),
          kind: Type.Union([Type.Literal('model'), Type.Literal('template')]),
        }),
        {
          description:
            'The models and the templates the user owns, on GET /api/users/:userId: what a ' +
            'deleting admin takes over where the user is the only owner (decision 5.12b).',
        },
      ),
    ),
  },
  { description: 'A user as an admin sees it.' },
);
export type UserRecord = Static<typeof UserRecord>;

export const DirectoryEntry = Type.Object(
  {
    id: Type.String(),
    iri: Type.String(),
    username: Type.Optional(Type.String()),
    displayName: Type.String(),
    email: Type.Optional(Type.String()),
    emailVerified: Type.Optional(Type.Boolean()),
    level: Type.Optional(Level),
    enabled: Type.Optional(Type.Boolean()),
    createdAt: Type.Optional(Type.String({ format: 'date-time' })),
    deletedAt: Type.Optional(Type.String({ format: 'date-time' })),
  },
  {
    description:
      'A user as the directory shows it (decision 5.8, changed by 9.2): every signed-in user ' +
      'sees the ID, the IRI, the display name, and the address it signs in with; an admin also ' +
      'whether the address is verified, the level, the state, when the user was created, and, ' +
      'on request, the tombstones.',
  },
);

export const DirectoryQuery = Type.Object({
  query: Type.Optional(
    Type.String({
      maxLength: 256,
      description: 'A part of the address or the display name, in any case.',
    }),
  ),
  includeDeleted: Type.Optional(
    Type.Boolean({ description: 'Also the tombstones; for an admin, ignored for anyone else.' }),
  ),
});

export const DirectoryResponse = Type.Object({ items: Type.Array(DirectoryEntry) });

const Password = Type.String({
  minLength: 1,
  maxLength: 1024,
  description: 'Within the policy: 12 to 128 characters, not the address.',
});
const GeneratePassword = Type.Boolean({
  description: 'Generate the password on the server and answer it once, instead of a given one.',
});
const MustChangePassword = Type.Boolean({
  description: 'Whether the user must change the password at the first login; on by default.',
});

/** The current password of the admin who calls, on their own account. */
const CurrentPasswordField = Type.String({
  minLength: 1,
  maxLength: 1024,
  description:
    "The current password of the admin who calls, which confirms this change of the admin's own " +
    'account; ignored where none is needed.',
});

/** How the current password confirms a change, in the description of both routes that ask for it. */
const CONFIRMED_BY_PASSWORD =
  'is confirmed with the current password (currentPassword), however the session began: 401 ' +
  'InvalidCredentials without it or with a wrong one, and 403 PasswordNotSet for an account ' +
  'without a password, which sets one first, in a session begun with a one-time code (POST ' +
  '/api/session/password), or asks another admin. A ' +
  'wrong one counts as at that route, within the same limits (429 with Retry-After), and the one ' +
  `that makes ${limitText(SESSIONS_END_LIMIT)} at the three routes together ends every session of the ` +
  "admin (401 Unauthenticated). Another user's account needs no password, and one given is ignored.";

export const NewIdentity = Type.Object(
  {
    issuer: Type.String({
      minLength: 1,
      maxLength: 512,
      description:
        'The issuer, as its ID tokens name it: an https URL without query or fragment, and the ' +
        'configured one when a provider is configured (400 UnknownIssuer otherwise); http only ' +
        'where WEBARCHI_OIDC_ALLOW_HTTP is set.',
    }),
    subject: Type.String({
      minLength: 1,
      maxLength: 512,
      description: 'The subject at the issuer.',
    }),
  },
  { description: 'An identity to link to the user; unique among the users that are not deleted.' },
);

export const IdentityLinkRequest = Type.Object(
  { ...NewIdentity.properties, currentPassword: Type.Optional(CurrentPasswordField) },
  {
    description:
      'An identity to link to the user, unique among the users that are not deleted; to the ' +
      "caller's own account with the current password.",
  },
);

const DisplayName = Type.String({
  minLength: 1,
  maxLength: 256,
  description:
    'The name the user is shown and addressed by, mandatory as the address is. Stored on one ' +
    'line: every run of white space and control characters becomes one space, and the controls ' +
    'of the direction of text are left out. An empty one is refused by the schema, and one ' +
    'without a visible character with 400 ValidationFailed.',
});

export const NewUserRequest = Type.Object(
  {
    email: EmailAddress,
    displayName: DisplayName,
    level: Level,
    password: Type.Optional(Password),
    generatePassword: Type.Optional(GeneratePassword),
    mustChangePassword: Type.Optional(MustChangePassword),
    identity: Type.Optional(NewIdentity),
  },
  {
    description:
      'A new user with an address and a password given, generated, or none: a user without a ' +
      'password signs in by a one-time code (ADR-0017), or through the provider with an identity ' +
      'linked in the same change (iteration 20b, from a sign-in attempt, whose verified ID token ' +
      'vouches for the address when it is the one the token named).',
  },
);
export type NewUserRequest = Static<typeof NewUserRequest>;

export const UserWithPasswordResponse = Type.Object({
  user: UserRecord,
  password: Type.Optional(
    Type.String({
      description: 'The generated password, shown once; absent when none was generated.',
    }),
  ),
});

export const UserPatch = Type.Object({
  displayName: Type.Optional(DisplayName),
  email: Type.Optional(EmailAddress),
  level: Type.Optional(Level),
  enabled: Type.Optional(Type.Boolean()),
  currentPassword: Type.Optional(CurrentPasswordField),
});
export type UserPatch = Static<typeof UserPatch>;

export const PasswordSetRequest = Type.Object({
  password: Type.Optional(Password),
  mustChangePassword: Type.Optional(MustChangePassword),
});

const UserParams = Type.Object({ userId: Type.String({ pattern: UUID }) });

export const ExternalIdentityRecord = Type.Object(
  {
    index: Type.Integer({
      minimum: 0,
      description: "The number of the identity among the user's.",
    }),
    iri: Type.String(),
    issuer: Type.String({
      description: "The OpenID Connect issuer, as the ID token's iss names it.",
    }),
    subject: Type.String({ description: 'The subject the issuer gives the user (sub).' }),
    linkedAt: Type.String({ format: 'date-time' }),
    linkedBy: Type.Optional(Type.String({ description: 'The actor that linked it, as an IRI.' })),
  },
  {
    description:
      'An identity at an OpenID Connect provider linked to the user (iteration 20b): the user ' +
      'signs in through the provider with it.',
  },
);
export type ExternalIdentityRecord = Static<typeof ExternalIdentityRecord>;

export const ExternalIdentityList = Type.Object({
  items: Type.Array(ExternalIdentityRecord, { description: 'By index.' }),
});

const IdentityParams = Type.Object({
  userId: Type.String({ pattern: UUID }),
  index: Type.Integer({ minimum: 0 }),
});

function toIdentityRecord(identity: ExternalIdentity): ExternalIdentityRecord {
  return {
    index: identity.index,
    iri: identity.iri,
    issuer: identity.issuer,
    subject: identity.subject,
    linkedAt: identity.linkedAt,
    ...(identity.linkedBy === undefined ? {} : { linkedBy: identity.linkedBy }),
  };
}

/** The subject of an identity to link, trimmed: never empty, as no ID token names an empty one. */
function checkedSubject(raw: string): string {
  const subject = raw.trim();
  if (subject === '') {
    throw new AccessError('ValidationFailed', 'The subject is empty');
  }
  return subject;
}

/**
 * The issuer of an identity to link, trimmed: a URL over HTTPS (or HTTP, as the smoke stack's
 * mock) without query or fragment, and the configured issuer when a provider is configured, so
 * that no identity is stored that an ID token can never match.
 */
function checkedIssuer(raw: string, configured: string | undefined, allowHttp: boolean): string {
  const issuer = raw.trim();
  let url: URL | undefined;
  try {
    url = new URL(issuer);
  } catch {
    url = undefined;
  }
  if (
    url === undefined ||
    !(url.protocol === 'https:' || (url.protocol === 'http:' && allowHttp)) ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    throw new AccessError(
      'UnknownIssuer',
      'The issuer must be an https URL without query or fragment (http only where WEBARCHI_OIDC_ALLOW_HTTP is set)',
    );
  }
  if (configured !== undefined && issuer !== configured) {
    throw new AccessError('UnknownIssuer', `The issuer is not the configured provider's`);
  }
  return issuer;
}

export interface UserRouteDependencies {
  /** The templates, for the ones a user owns. */
  readonly templates: Pick<TemplateService, 'list'>;
  readonly store: Pick<
    AccessStore,
    | 'userById'
    | 'credentialOf'
    | 'listUsers'
    | 'createUser'
    | 'updateUser'
    | 'deleteUser'
    | 'setPassword'
    | 'endSessions'
    | 'identitiesOf'
    | 'linkIdentity'
    | 'unlinkIdentity'
  >;
  readonly authentication: Pick<Authentication, 'forget' | 'goOn' | 'revoke'>;
  /** The check of the current password, shared with the route of the own password. */
  readonly currentPassword: CurrentPassword;
  /** The configured provider's issuer (iteration 20b), which a linked identity must name. */
  readonly issuer?: string | undefined;
  /** Whether an issuer over plain HTTP is taken (`WEBARCHI_OIDC_ALLOW_HTTP`, the smoke stack's mock). */
  readonly allowHttp?: boolean;
  /** The sign-ins by unknown identities (iteration 20b): a linked one leaves the list. */
  readonly attempts?: Pick<AttemptStore, 'peek' | 'take'>;
  readonly grants: Pick<GrantStore, 'grantsOfUser'>;
  readonly catalog: Pick<ModelCatalog, 'list'>;
  /**
   * Whether the installation sends mail: without it, a new address can never be verified, so no
   * user is created and no address changed (503 MailUnavailable; ADR-0017).
   */
  readonly mailer: Pick<Mailer, 'available'>;
  /** Seconds since the epoch: the clock that the sign-in attempts are kept by. */
  readonly now?: () => number;
}

const NO_MAIL_FOR_ADDRESSES =
  'This installation sends no mail, so a new address could never be verified';

export function toUserRecord(user: User): UserRecord {
  return {
    id: user.id,
    iri: user.iri,
    ...(user.username === undefined ? {} : { username: user.username }),
    displayName: user.displayName,
    ...(user.email === undefined ? {} : { email: user.email }),
    emailVerified: user.emailVerifiedAt !== undefined,
    level: user.level,
    enabled: user.enabled,
    createdAt: user.createdAt,
    createdBy: user.createdBy,
    ...(user.deletedAt === undefined ? {} : { deletedAt: user.deletedAt }),
  };
}

function toDirectoryEntry(user: User, admin: boolean): Static<typeof DirectoryEntry> {
  const entry: Static<typeof DirectoryEntry> = {
    id: user.id,
    iri: user.iri,
    displayName: user.displayName,
    ...(user.email === undefined ? {} : { email: user.email }),
  };
  if (!admin) {
    return entry;
  }
  return {
    ...entry,
    ...(user.username === undefined ? {} : { username: user.username }),
    emailVerified: user.emailVerifiedAt !== undefined,
    level: user.level,
    enabled: user.enabled,
    createdAt: user.createdAt,
    ...(user.deletedAt === undefined ? {} : { deletedAt: user.deletedAt }),
  };
}

function matches(user: User, query: string | undefined): boolean {
  if (query === undefined || query.trim() === '') {
    return true;
  }
  const needle = query.trim().toLowerCase();
  return (
    (user.email?.includes(needle) ?? false) ||
    (user.username?.includes(needle) ?? false) ||
    user.displayName.toLowerCase().includes(needle)
  );
}

export function registerUserRoutes(app: AppInstance, deps: UserRouteDependencies): void {
  const now = deps.now ?? (() => Math.floor(Date.now() / 1000));

  /** The stored user of the route's parameter, or a 404. */
  async function storedUser(userId: string): Promise<User> {
    const user = await deps.store.userById(userId);
    if (user === undefined) {
      throw new AccessError('UserNotFound', `No user ${userId} is stored`);
    }
    return user;
  }

  /** Whether the address is another one than the user has, by the user as stored now. */
  async function movesAddress(userId: string, address: string): Promise<boolean> {
    const stored = await storedUser(userId);
    // A tombstone is refused as for no user before its missing address counts as a change (#385), as
    // the store refuses it.
    if (stored.deletedAt !== undefined) {
      throw new AccessError('UserNotFound', `User ${userId} is deleted`);
    }
    return stored.email !== address.trim().toLowerCase();
  }

  /**
   * Makes a change that gives the user another way to sign in: any other user's at once, and the
   * caller's own once the current password confirms it, whatever way the session began. `undefined`
   * when it did not: the request is answered then (ADR-0017). The change of the own account gets the
   * credential version of the session, so that nothing is written for one that ended meanwhile.
   */
  async function givingWayIn<T extends object>(
    request: FastifyRequest,
    reply: FastifyReply,
    asked: {
      readonly userId: string;
      /** The current password as the request gives it. */
      readonly given: string | undefined;
      /** Whether the change ends the sessions of the user, by the credential version. */
      readonly raisesVersion: boolean;
      readonly change: (version?: number) => Promise<T>;
    },
  ): Promise<T | undefined> {
    const { user, claims } = sessionOf(request);
    if (asked.userId !== user.id) {
      return asked.change();
    }
    return deps.currentPassword.confirm(request, reply, {
      credential: await deps.store.credentialOf(user),
      given: asked.given,
      raisesVersion: asked.raisesVersion,
      change: () => asked.change(claims.credentialVersion),
    });
  }

  app.get(
    '/api/users',
    {
      schema: {
        'x-access': { signedIn: true },
        summary: 'The directory',
        description:
          'Every signed-in user sees the ID, the IRI, the display name, and the address of every ' +
          'user that is not deleted, to share a model with (decision 9.2); an admin also sees ' +
          'whether the address is verified, the level, the state, and when the user was created, ' +
          'and the tombstones on request.',
        tags: ['users'],
        querystring: DirectoryQuery,
        response: { 200: DirectoryResponse, 401: AccessErrorResponse, 503: AccessErrorResponse },
      },
    },
    async (request, reply) => {
      const admin = sessionOf(request).user.level === 'admin';
      try {
        const users = await deps.store.listUsers({
          includeDeleted: admin && request.query.includeDeleted === true,
        });
        return await reply.code(200).send({
          items: users
            .filter((user) => matches(user, request.query.query))
            .map((user) => toDirectoryEntry(user, admin)),
        });
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
    },
  );

  app.post(
    '/api/users',
    {
      schema: {
        'x-access': { level: 'admin' },
        summary: 'Create a user',
        description:
          'For admins. The address is stored in lower case and must be free among the users that ' +
          'are not deleted (409 EmailTaken); it is unverified until a code sent to it is entered ' +
          '(ADR-0017). The password is given within the policy, generated by the server and ' +
          'answered once (generatePassword), or none: such a user signs in by code. A user with ' +
          'a password must change it at the first login unless mustChangePassword is false. ' +
          "An identity (the configured provider's issuer, 400 UnknownIssuer otherwise; free " +
          'among the users that are not deleted, 409 IdentityTaken otherwise) is linked in the ' +
          'same change, and its sign-in attempt leaves the list; the address is verified at once ' +
          "when that attempt's ID token said email_verified for this very address. Without mail, " +
          'a user is created only with an identity (503 MailUnavailable otherwise): the address ' +
          'could not be verified.',
        tags: ['users'],
        body: NewUserRequest,
        response: {
          201: UserWithPasswordResponse,
          400: AccessErrorResponse,
          401: AccessErrorResponse,
          403: AccessErrorResponse,
          409: AccessErrorResponse,
          503: AccessErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const session = sessionOf(request);
      const { level } = request.body;
      const email = request.body.email.trim().toLowerCase();
      // Refused before anything else: a body that could never be stored needs no mail and no hash.
      const displayName = oneLineName(request.body.displayName);
      if (displayName === undefined) {
        return reply
          .code(400)
          .send(errorBody(request, 400, DISPLAY_NAME_PROBLEM, 'ValidationFailed'));
      }
      // A user with an identity signs in through the provider: only a user who must verify the
      // address by mail needs the mail.
      if (!deps.mailer.available && request.body.identity === undefined) {
        return sendFailure(request, reply, {
          statusCode: 503,
          code: 'MailUnavailable',
          message: NO_MAIL_FOR_ADDRESSES,
        });
      }
      if (request.body.password !== undefined && request.body.generatePassword === true) {
        return reply
          .code(400)
          .send(
            errorBody(
              request,
              400,
              'Give a password or ask for a generated one, not both',
              'PasswordConflict',
            ),
          );
      }
      const generated = request.body.generatePassword === true ? generatePassword() : undefined;
      const password = request.body.password ?? generated;
      const problem = password === undefined ? undefined : checkPassword(password, email);
      if (problem !== undefined) {
        return reply
          .code(400)
          .send(errorBody(request, 400, PASSWORD_PROBLEM_MESSAGES[problem], 'WeakPassword'));
      }
      try {
        const identity =
          request.body.identity === undefined
            ? undefined
            : {
                issuer: checkedIssuer(
                  request.body.identity.issuer,
                  deps.issuer,
                  deps.allowHttp ?? false,
                ),
                subject: checkedSubject(request.body.identity.subject),
              };
        // The address is verified by the attempt's ID token alone, and only for the address that
        // token named (the plan's section 10.3): the admin's choice of another address is a new,
        // unverified one, as any new address is (ADR-0017).
        const attempt =
          identity === undefined
            ? undefined
            : deps.attempts?.peek(identity.issuer, identity.subject, now());
        const emailVerified =
          attempt?.emailVerified === true && attempt.email?.toLowerCase() === email;
        const user = await deps.store.createUser(
          {
            email,
            displayName,
            level,
            ...(password === undefined ? {} : { passwordHash: await hashPassword(password) }),
            mustChangePassword: request.body.mustChangePassword ?? true,
            ...(emailVerified ? { emailVerified: true } : {}),
            ...(identity === undefined ? {} : { identity }),
          },
          session.user.iri,
        );
        if (identity !== undefined) {
          deps.attempts?.take(identity.issuer, identity.subject);
        }
        request.log.info(
          {
            userId: user.id,
            level: user.level,
            password: password !== undefined,
            identity: identity !== undefined,
            emailVerified,
            by: session.user.id,
          },
          'user created',
        );
        return await reply.code(201).send({
          user: toUserRecord(user),
          ...(generated === undefined ? {} : { password: generated }),
        });
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
    },
  );

  app.get(
    '/api/users/:userId',
    {
      schema: {
        'x-access': { level: 'admin' },
        summary: 'One user',
        description: 'For admins; a tombstone included. With the models the user owns.',
        tags: ['users'],
        params: UserParams,
        response: {
          200: UserRecord,
          401: AccessErrorResponse,
          403: AccessErrorResponse,
          404: AccessErrorResponse,
          503: AccessErrorResponse,
        },
      },
    },
    async (request, reply) => {
      try {
        const user = await storedUser(request.params.userId);
        const [grants, models, templates] = await Promise.all([
          deps.grants.grantsOfUser(user.iri),
          deps.catalog.list(),
          deps.templates.list(),
        ]);
        const owned = new Set(
          grants.filter((grant) => grant.role === 'owner').map((grant) => grant.model),
        );
        // The templates too: the catalog lists the models without them, and the takeover of a
        // deleted user's grants covers both.
        return await reply.code(200).send({
          ...toUserRecord(user),
          ownedModels: [
            ...models
              .filter((model) => owned.has(model.iri))
              .map((model) => ({
                id: model.id,
                iri: model.iri,
                name: model.name,
                kind: 'model' as const,
              })),
            ...templates
              .filter((template) => owned.has(template.iri))
              .map((template) => ({
                id: template.id,
                iri: template.iri,
                name: template.name,
                kind: 'template' as const,
              })),
          ],
        });
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
    },
  );

  app.patch(
    '/api/users/:userId',
    {
      schema: {
        'x-access': { level: 'admin' },
        summary: 'Change a user',
        description:
          'For admins: the display name, the address (unverified again when it changes, and ' +
          'free among the users that are not deleted: 409 EmailTaken; without mail, 503 ' +
          'MailUnavailable), the level, or the state. A display name without a visible character ' +
          'is refused (400 ValidationFailed). ' +
          'A new address and disabling end every session of the user; of a new address of the ' +
          "admin's own, every session but the one that changed it, which gets a new token (the " +
          `cookie, or ${SESSION_HEADER} for a bearer client). An admin never changes their own ` +
          'level or disables their own account (400 OwnAccount); the last enabled admin is never demoted ' +
          "or disabled (400 LastAdmin). A new address of the admin's own account " +
          CONFIRMED_BY_PASSWORD,
        tags: ['users'],
        params: UserParams,
        body: UserPatch,
        response: {
          200: UserRecord,
          400: AccessErrorResponse,
          401: AccessErrorResponse,
          403: AccessErrorResponse,
          404: AccessErrorResponse,
          409: AccessErrorResponse,
          429: AccessErrorResponse,
          503: AccessErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const session = sessionOf(request);
      const { userId } = request.params;
      const { currentPassword, email, ...others } = request.body;
      if (others.displayName !== undefined && oneLineName(others.displayName) === undefined) {
        return reply
          .code(400)
          .send(errorBody(request, 400, DISPLAY_NAME_PROBLEM, 'ValidationFailed'));
      }
      if (
        userId === session.user.id &&
        ((others.level !== undefined && others.level !== session.user.level) ||
          others.enabled === false)
      ) {
        return reply
          .code(400)
          .send(
            errorBody(
              request,
              400,
              'An admin changes neither their own level nor the state of their own account',
              'OwnAccount',
            ),
          );
      }
      try {
        // Whether the address changes, by the user as stored where that decides something: the mail
        // that verifies it, and the current password on the own account. An address that the user
        // has already is left out of the write there, which then never brings it back when another
        // admin changes it meanwhile.
        const moved =
          email !== undefined &&
          ((userId !== session.user.id && deps.mailer.available) ||
            (await movesAddress(userId, email)));
        if (moved && !deps.mailer.available) {
          return await sendFailure(request, reply, {
            statusCode: 503,
            code: 'MailUnavailable',
            message: NO_MAIL_FOR_ADDRESSES,
          });
        }
        const changes = { ...others, ...(moved ? { email } : {}) };
        const change = (version?: number) =>
          deps.store.updateUser(userId, changes, session.user.iri, version);
        const user = await (moved
          ? givingWayIn(request, reply, {
              userId,
              given: currentPassword,
              raisesVersion: true,
              change,
            })
          : change());
        if (user === undefined) {
          return await reply;
        }
        deps.authentication.forget(user);
        // The new address ended every session of the user. The one that changed its own, which the
        // password has just confirmed, goes on, as after a change of the password.
        if (moved && userId === session.user.id) {
          const { token } = deps.authentication.goOn(request, reply, user);
          if (session.carrier === 'bearer') {
            void reply.header(SESSION_HEADER, token);
          }
        }
        request.log.info(
          { userId: user.id, changes: Object.keys(changes), by: session.user.id },
          'user changed',
        );
        return await reply.code(200).send(toUserRecord(user));
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
    },
  );

  app.post(
    '/api/users/:userId/password',
    {
      schema: {
        'x-access': { level: 'admin' },
        summary: "Set a user's password",
        description:
          'For admins: a new password, given within the policy or generated and answered once; ' +
          'the user must change it at the next login unless mustChangePassword is false. Every ' +
          'session of the user ends. An admin never sets their own password here (400 ' +
          'OwnAccount): they change it as every user does (POST /api/session/password).',
        tags: ['users'],
        params: UserParams,
        body: PasswordSetRequest,
        response: {
          200: UserWithPasswordResponse,
          400: AccessErrorResponse,
          401: AccessErrorResponse,
          403: AccessErrorResponse,
          404: AccessErrorResponse,
          409: AccessErrorResponse,
          503: AccessErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const session = sessionOf(request);
      const { userId } = request.params;
      // The own route asks for the current password where the session does not prove the address
      // (ADR-0017). An ID has one form (`ACCESS_ID_PATTERN`), and the router has decoded it.
      if (userId === session.user.id) {
        return reply
          .code(400)
          .send(
            errorBody(
              request,
              400,
              'An admin never sets their own password here; they change it as every user does',
              'OwnAccount',
            ),
          );
      }
      try {
        const stored = await storedUser(userId);
        if (stored.deletedAt !== undefined) {
          throw new AccessError('UserNotFound', `User ${stored.id} is deleted`);
        }
        const generated = request.body.password === undefined ? generatePassword() : undefined;
        const password = request.body.password ?? generated;
        if (password === undefined) {
          throw new Error('no password');
        }
        const problem = checkPassword(password, stored.email, stored.username);
        if (problem !== undefined) {
          return await reply
            .code(400)
            .send(errorBody(request, 400, PASSWORD_PROBLEM_MESSAGES[problem], 'WeakPassword'));
        }
        const user = await deps.store.setPassword(
          stored.id,
          await hashPassword(password),
          request.body.mustChangePassword ?? true,
          session.user.iri,
        );
        deps.authentication.forget(user);
        request.log.info({ userId: user.id, by: session.user.id }, 'password set by an admin');
        return await reply.code(200).send({
          user: toUserRecord(user),
          ...(generated === undefined ? {} : { password: generated }),
        });
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
    },
  );

  app.post(
    '/api/users/:userId/sessions/end',
    {
      schema: {
        'x-access': { level: 'admin' },
        summary: "End a user's sessions",
        description:
          "For admins: raises the user's credential version, so every token of the user ends.",
        tags: ['users'],
        params: UserParams,
        response: {
          204: Type.Null(),
          401: AccessErrorResponse,
          403: AccessErrorResponse,
          404: AccessErrorResponse,
          409: AccessErrorResponse,
          503: AccessErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const session = sessionOf(request);
      try {
        const user = await deps.store.endSessions(request.params.userId, session.user.iri);
        deps.authentication.forget(user);
        if (user.id === session.user.id) {
          deps.authentication.revoke(reply);
        }
        request.log.info({ userId: user.id, by: session.user.id }, 'sessions ended by an admin');
        return await reply.code(204).send(null);
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
    },
  );

  app.get(
    '/api/users/:userId/identities',
    {
      schema: {
        'x-access': { level: 'admin' },
        summary: "A user's external identities",
        description:
          'For admins: the identities at the OpenID Connect provider that the user signs in ' +
          'through (iteration 20b), by index; a tombstone has none.',
        tags: ['users'],
        params: UserParams,
        response: {
          200: ExternalIdentityList,
          401: AccessErrorResponse,
          403: AccessErrorResponse,
          404: AccessErrorResponse,
          503: AccessErrorResponse,
        },
      },
    },
    async (request, reply) => {
      try {
        const identities = await deps.store.identitiesOf(request.params.userId);
        return await reply.code(200).send({ items: identities.map(toIdentityRecord) });
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
    },
  );

  app.post(
    '/api/users/:userId/identities',
    {
      schema: {
        'x-access': { level: 'admin' },
        summary: 'Link an external identity to a user',
        description:
          'For admins: the user then signs in through the provider with it. An identity that a ' +
          'user that is not deleted holds already is refused (409 IdentityTaken); a tombstone ' +
          'takes none (404). Nothing links an identity by itself (decision 5.20); an admin may ' +
          'link one to any user, an admin included (decision 10.13). A link to the ' +
          `admin's own account ${CONFIRMED_BY_PASSWORD}`,
        tags: ['users'],
        params: UserParams,
        body: IdentityLinkRequest,
        response: {
          201: ExternalIdentityRecord,
          400: AccessErrorResponse,
          401: AccessErrorResponse,
          403: AccessErrorResponse,
          404: AccessErrorResponse,
          409: AccessErrorResponse,
          429: AccessErrorResponse,
          503: AccessErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const session = sessionOf(request);
      const { userId } = request.params;
      try {
        // An identity that could never be stored is refused before the password is looked at.
        const named = {
          issuer: checkedIssuer(request.body.issuer, deps.issuer, deps.allowHttp === true),
          subject: checkedSubject(request.body.subject),
        };
        const identity = await givingWayIn(request, reply, {
          userId,
          given: request.body.currentPassword,
          raisesVersion: false,
          change: (version) => deps.store.linkIdentity(userId, named, session.user.iri, version),
        });
        if (identity === undefined) {
          return await reply;
        }
        deps.attempts?.take(identity.issuer, identity.subject);
        request.log.info(
          {
            userId,
            index: identity.index,
            issuer: identity.issuer,
            by: session.user.id,
          },
          'an external identity was linked by an admin',
        );
        return await reply.code(201).send(toIdentityRecord(identity));
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
    },
  );

  app.delete(
    '/api/users/:userId/identities/:index',
    {
      schema: {
        'x-access': { level: 'admin' },
        summary: 'Unlink an external identity',
        description:
          'For admins: the user no longer signs in through the provider with it, and every ' +
          "session of the user ends, as the user's credential version is raised in the same " +
          'change: the sessions that began through the identity end with it. No password is asked, ' +
          "also on the admin's own account: it takes a way to sign in away and gives none. The " +
          'index is a non-negative integer (400 otherwise); 409 when every attempt met a competing ' +
          'write.',
        tags: ['users'],
        params: IdentityParams,
        response: {
          204: Type.Null(),
          400: AccessErrorResponse,
          401: AccessErrorResponse,
          403: AccessErrorResponse,
          404: AccessErrorResponse,
          409: AccessErrorResponse,
          503: AccessErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const session = sessionOf(request);
      try {
        const user = await deps.store.unlinkIdentity(
          request.params.userId,
          request.params.index,
          session.user.iri,
        );
        deps.authentication.forget(user);
        if (user.id === session.user.id) {
          deps.authentication.revoke(reply);
        }
        request.log.info(
          { userId: request.params.userId, index: request.params.index, by: session.user.id },
          'an external identity was unlinked by an admin',
        );
        return await reply.code(204).send(null);
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
    },
  );

  app.delete(
    '/api/users/:userId',
    {
      schema: {
        'x-access': { level: 'admin' },
        summary: 'Delete a user',
        description:
          'For admins. A tombstone (decision 5.12): the credential goes, the user stays marked ' +
          'deleted with its name for the provenance, disabled, and without its address, which is ' +
          'free again (ADR-0017); ' +
          'deleting a tombstone again changes nothing. An admin never deletes their own account ' +
          '(400 OwnAccount); the last enabled admin is never deleted (400 LastAdmin).',
        tags: ['users'],
        params: UserParams,
        response: {
          204: Type.Null(),
          400: AccessErrorResponse,
          401: AccessErrorResponse,
          403: AccessErrorResponse,
          404: AccessErrorResponse,
          409: AccessErrorResponse,
          503: AccessErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const session = sessionOf(request);
      const { userId } = request.params;
      if (userId === session.user.id) {
        return reply
          .code(400)
          .send(errorBody(request, 400, 'An admin never deletes their own account', 'OwnAccount'));
      }
      try {
        const user = await deps.store.deleteUser(userId, session.user.iri);
        deps.authentication.forget(user);
        request.log.info({ userId: user.id, by: session.user.id }, 'user deleted (tombstone)');
        return await reply.code(204).send(null);
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
    },
  );
}
