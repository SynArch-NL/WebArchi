// The app-api's mail through Microsoft Graph (ADR-0017, decision 9.8): for a Microsoft 365 tenant,
// whose Exchange Online no longer takes SMTP with a password. The app registration's client
// credentials buy an access token from Entra (the client credentials grant, scope
// `https://graph.microsoft.com/.default`), kept in memory until shortly before it expires, and
// `POST /users/{sender}/sendMail` sends the plain-text message as the sender's mailbox, without a
// copy in its Sent Items. Exchange Online's RBAC for Applications scopes the application's
// `Mail.Send` to that one mailbox (docs/testing.md, "Preview stack"). The secret is read from its
// file at every token request, so that a rotated secret takes effect without a restart; it and the
// token are never logged. Concurrent sends share one token request; a token that Graph refuses is
// bought again once.

import { readFileSync } from 'node:fs';

import type { GraphMailConfig } from '../config.ts';
import { reducedMailError, type Mailer } from './mailer.ts';

/** Entra's token endpoint and Microsoft Graph, the public cloud's; the tests pass their own. */
export const ENTRA_AUTHORITY = new URL('https://login.microsoftonline.com/');
export const GRAPH_API = new URL('https://graph.microsoft.com/v1.0/');

/** The time a token request or a send may take, in milliseconds. */
const GRAPH_TIMEOUT_MS = 15_000;
/** A token is bought again this long before Entra's expiry, in seconds. */
const TOKEN_MARGIN_SECONDS = 120;

export interface GraphMailerOptions {
  readonly fetch?: typeof fetch;
  /** Seconds since the epoch. */
  readonly now?: () => number;
  readonly authority?: URL;
  readonly graph?: URL;
}

/** Microsoft Graph's or Entra's refusal, with its code and status but never a token or secret. */
export class GraphMailError extends Error {
  readonly status: number;
  readonly code: string | undefined;

  constructor(message: string, status: number, code: string | undefined) {
    super(message);
    this.name = 'GraphMailError';
    this.status = status;
    this.code = code;
  }
}

interface Token {
  readonly value: string;
  readonly expiresAt: number;
}

/** An error code as Entra (`invalid_client`) and Graph (`ErrorAccessDenied`) write them. */
const ERROR_CODE = /^[A-Za-z][A-Za-z0-9_.]{0,63}$/;

/**
 * The code of an error body of Entra (`error`) or Graph (`error.code`), when there is one. Only a
 * code is kept, and only in the form of one: the body's message, which may quote the recipient's
 * address, is not read (#308).
 */
async function errorCode(response: Response): Promise<string | undefined> {
  try {
    const body = (await response.json()) as { error?: unknown };
    const code =
      typeof body.error === 'object' && body.error !== null
        ? (body.error as { code?: unknown }).code
        : body.error;
    return typeof code === 'string' && ERROR_CODE.test(code) ? code : undefined;
  } catch {
    // Not JSON: the status says enough.
  }
  return undefined;
}

export function createGraphMailer(
  config: GraphMailConfig,
  options: GraphMailerOptions = {},
): Mailer {
  const doFetch = options.fetch ?? globalThis.fetch;
  const now = options.now ?? (() => Math.floor(Date.now() / 1000));
  const authority = options.authority ?? ENTRA_AUTHORITY;
  const graph = options.graph ?? GRAPH_API;
  const tokenUrl = new URL(`${encodeURIComponent(config.tenantId)}/oauth2/v2.0/token`, authority);
  const sendUrl = new URL(`users/${encodeURIComponent(config.from)}/sendMail`, graph);
  let token: Token | undefined;
  /** The token request under way, which concurrent sends share instead of each buying one. */
  let buying: Promise<Token> | undefined;

  async function buyToken(): Promise<Token> {
    const secret = readFileSync(config.clientSecretFile, 'utf8').replace(/\r?\n$/, '');
    const response = await doFetch(tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: secret,
        scope: new URL('/.default', graph).href,
        grant_type: 'client_credentials',
      }),
      signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
    });
    if (!response.ok) {
      const code = await errorCode(response);
      throw new GraphMailError(
        `Entra refused the application's token: HTTP ${String(response.status)}${code === undefined ? '' : ` ${code}`}`,
        response.status,
        code,
      );
    }
    const body = (await response.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof body.access_token !== 'string' || typeof body.expires_in !== 'number') {
      throw new GraphMailError(
        'Entra answered a token without its value or expiry',
        502,
        undefined,
      );
    }
    return { value: body.access_token, expiresAt: now() + body.expires_in - TOKEN_MARGIN_SECONDS };
  }

  function currentToken(): Promise<Token> {
    if (token !== undefined && token.expiresAt > now()) {
      return Promise.resolve(token);
    }
    buying ??= buyToken()
      .then((bought) => {
        token = bought;
        return bought;
      })
      .finally(() => {
        buying = undefined;
      });
    return buying;
  }

  return {
    available: true,
    publicWebUrl: config.publicWebUrl,
    async send(message) {
      const body = JSON.stringify({
        message: {
          subject: message.subject,
          body: { contentType: 'Text', content: message.text },
          toRecipients: [{ emailAddress: { address: message.to } }],
        },
        saveToSentItems: false,
      });
      // A refusal of Graph or Entra names its status and code alone. Any other failure (the
      // network, an answer that cannot be read) is reduced to its class and code, so that no
      // error of a send can carry the recipient's address or a token into a log (#308).
      try {
        for (let attempt = 1; ; attempt++) {
          const { value } = await currentToken();
          const response = await doFetch(sendUrl, {
            method: 'POST',
            headers: { authorization: `Bearer ${value}`, 'content-type': 'application/json' },
            body,
            signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
          });
          if (response.ok) {
            return;
          }
          const code = await errorCode(response);
          // A token revoked or ended early: buy another once, then give up. Only the token this send
          // used is dropped, not a newer one that a concurrent send has bought meanwhile.
          if (response.status === 401 && attempt === 1) {
            if (token?.value === value) {
              token = undefined;
            }
            continue;
          }
          throw new GraphMailError(
            `Microsoft Graph refused the mail: HTTP ${String(response.status)}${code === undefined ? '' : ` ${code}`}`,
            response.status,
            code,
          );
        }
      } catch (error: unknown) {
        throw error instanceof GraphMailError ? error : reducedMailError(error);
      }
    },
  };
}
