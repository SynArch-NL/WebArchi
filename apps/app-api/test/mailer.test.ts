// The app-api's mail (ADR-0017): without a transport every send is refused with MailUnavailable;
// with one, a message goes through SMTP to a small SMTP server of the test's own, which keeps what
// it receives; with credentials, a server that offers no STARTTLS is refused, so that a password
// never crosses the network in the clear. A send that fails throws an error built without the
// transport's or the server's text, so that the log holds no form of the address and no code.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fastify } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { AccessError } from '../src/access/access-error.ts';
import {
  MailTransportError,
  NO_MAILER,
  createSmtpMailer,
  recordingMailer,
  reducedMailError,
} from '../src/mail/mailer.ts';

interface Received {
  readonly from: string;
  readonly to: string[];
  readonly data: string;
  readonly commands: string[];
}

/** A minimal SMTP server: EHLO without extensions, one message per connection. */
async function smtpServer(): Promise<{ server: Server; port: number; received: Received[] }> {
  const received: Received[] = [];
  const server = createServer((socket: Socket) => {
    let buffer = '';
    let inData = false;
    let data = '';
    let from = '';
    const to: string[] = [];
    const commands: string[] = [];
    socket.write('220 test.local ESMTP\r\n');
    socket.on('data', (chunk) => {
      buffer += String(chunk);
      let index;
      while ((index = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        if (inData) {
          if (line === '.') {
            inData = false;
            received.push({ from, to: [...to], data, commands });
            socket.write('250 OK queued\r\n');
          } else {
            data += `${line}\n`;
          }
          continue;
        }
        commands.push(line.split(' ')[0]?.toUpperCase() ?? '');
        const verb = line.slice(0, 4).toUpperCase();
        if (verb === 'EHLO' || verb === 'HELO') {
          socket.write('250 test.local\r\n');
        } else if (verb === 'MAIL') {
          from = line;
          socket.write('250 OK\r\n');
        } else if (verb === 'RCPT') {
          to.push(line);
          socket.write('250 OK\r\n');
        } else if (verb === 'DATA') {
          inData = true;
          socket.write('354 go ahead\r\n');
        } else if (verb === 'QUIT') {
          socket.end('221 bye\r\n');
        } else {
          socket.write('502 not implemented\r\n');
        }
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('no port');
  }
  return { server, port: address.port, received };
}

let servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  servers = [];
});

const message = {
  to: 'jip@example.org',
  subject: 'Uw aangevraagde WebArchi inlogcode.',
  text: 'Uw code is 123456.\nDeze is 10 minuten geldig.',
};

describe("the app-api's mail", () => {
  it('refuses every send without a transport', async () => {
    expect(NO_MAILER.available).toBe(false);
    await expect(NO_MAILER.send(message)).rejects.toMatchObject({ code: 'MailUnavailable' });
    await expect(NO_MAILER.send(message)).rejects.toBeInstanceOf(AccessError);
  });

  it('sends a plain-text message through SMTP with its sender and recipient', async () => {
    const { server, port, received } = await smtpServer();
    servers.push(server);
    const mailer = createSmtpMailer({
      transport: 'smtp',
      smtpUrl: new URL(`smtp://127.0.0.1:${String(port)}`),
      allowPlaintext: true,
      user: undefined,
      passwordFile: undefined,
      from: 'WebArchi <webarchi@example.org>',
      publicWebUrl: new URL('https://web.example:5274'),
    });
    expect(mailer.available).toBe(true);
    expect(mailer.publicWebUrl?.href).toBe('https://web.example:5274/');
    await mailer.send(message);
    expect(received).toHaveLength(1);
    const [mail] = received;
    expect(mail?.from).toContain('<webarchi@example.org>');
    expect(mail?.to).toEqual([expect.stringContaining('<jip@example.org>')]);
    expect(mail?.data).toContain('Subject: Uw aangevraagde WebArchi inlogcode.');
    expect(mail?.data).toContain('Uw code is 123456.');
    expect(mail?.data).toMatch(/Content-Type: text\/plain/);
    expect(mail?.commands).not.toContain('AUTH');
  });

  it('refuses to send credentials to a server that offers no STARTTLS', async () => {
    const { server, port, received } = await smtpServer();
    servers.push(server);
    const dir = mkdtempSync(join(tmpdir(), 'webarchi-mail-'));
    try {
      writeFileSync(join(dir, 'password'), 'the relay password\n');
      const mailer = createSmtpMailer({
        transport: 'smtp',
        smtpUrl: new URL(`smtp://127.0.0.1:${String(port)}`),
        allowPlaintext: false,
        user: 'relay',
        passwordFile: join(dir, 'password'),
        from: 'webarchi@example.org',
        publicWebUrl: new URL('https://web.example'),
      });
      await expect(mailer.send(message)).rejects.toThrow();
      expect(received).toHaveLength(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses to send a code in the clear to a server without STARTTLS, also without credentials', async () => {
    const { server, port, received } = await smtpServer();
    servers.push(server);
    const mailer = createSmtpMailer({
      transport: 'smtp',
      smtpUrl: new URL(`smtp://127.0.0.1:${String(port)}`),
      allowPlaintext: false,
      user: undefined,
      passwordFile: undefined,
      from: 'webarchi@example.org',
      publicWebUrl: new URL('https://web.example'),
    });
    await expect(mailer.send(message)).rejects.toThrow();
    expect(received).toHaveLength(0);
  });

  it('keeps what it sends in the recording mailer of the tests', async () => {
    const mailer = recordingMailer();
    await mailer.send(message);
    expect(mailer.sent).toEqual([message]);
  });

  describe('a send that fails (#308)', () => {
    /**
     * An SMTP server that refuses at one step and says everything it got in its refusal: the
     * recipient as it was sent, the mailbox alone, and the text of the message.
     */
    async function refusingServer(
      at: 'MAIL' | 'RCPT' | 'DATA' | 'the message',
    ): Promise<{ port: number; said: string[] }> {
      const said: string[] = [];
      const server = createServer((socket: Socket) => {
        let buffer = '';
        let inData = false;
        let recipient = '';
        let data = '';
        const refuse = (status: string): void => {
          const text = `${status} <${recipient}> mailbox ${recipient.split('@')[0] ?? ''} refused by mx7.internal: ${data.replaceAll(/\s+/g, ' ')}`;
          said.push(text);
          socket.write(`${text}\r\n`);
        };
        socket.write('220 test.local ESMTP\r\n');
        socket.on('data', (chunk) => {
          buffer += String(chunk);
          let index;
          while ((index = buffer.indexOf('\r\n')) >= 0) {
            const line = buffer.slice(0, index);
            buffer = buffer.slice(index + 2);
            if (inData) {
              if (line === '.') {
                inData = false;
                refuse('554 5.7.1');
              } else {
                data += `${line}\n`;
              }
              continue;
            }
            const verb = line.slice(0, 4).toUpperCase();
            if (verb === 'RCPT') {
              recipient = /<([^>]*)>/.exec(line)?.[1] ?? '';
            }
            if (verb === 'QUIT') {
              socket.end('221 bye\r\n');
            } else if (verb === at) {
              refuse(at === 'MAIL' ? '451 4.7.1' : at === 'RCPT' ? '550 5.1.1' : '554 5.5.1');
            } else if (verb === 'DATA') {
              inData = true;
              socket.write('354 go ahead\r\n');
            } else {
              socket.write('250 OK\r\n');
            }
          }
        });
      });
      servers.push(server);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      return { port: (server.address() as { port: number }).port, said };
    }

    /** What the real logger writes of an error, as the routes log it. */
    function logged(error: unknown): string {
      const lines: string[] = [];
      const app = fastify({
        logger: { level: 'info', stream: { write: (raw: string) => lines.push(raw) } },
      });
      app.log.error({ err: error }, 'the code could not be mailed');
      return lines.join('');
    }

    const mailerOf = (port: number) =>
      createSmtpMailer({
        transport: 'smtp',
        smtpUrl: new URL(`smtp://127.0.0.1:${String(port)}`),
        allowPlaintext: true,
        user: undefined,
        passwordFile: undefined,
        from: 'WebArchi <webarchi@example.org>',
        publicWebUrl: new URL('https://web.example:5274'),
      });

    // The forms in which a server may quote the recipient: as it is stored, and as the transport
    // sends it when that differs (the ASCII form of a domain, a local part without its quotes).
    const FORMS: readonly (readonly [string, readonly string[]])[] = [
      ['Jip.Typed@example.org', ['jip.typed']],
      ['jip.typed@bücher.example', ['jip.typed', 'bücher', 'xn--bcher']],
      ['"jip.quoted"@example.org', ['jip.quoted']],
    ];
    const STEPS = [
      ['MAIL', 'EENVELOPE', 'MAIL FROM', 451, '4.7.1'],
      ['RCPT', 'EENVELOPE', 'RCPT TO', 550, '5.1.1'],
      ['DATA', 'EENVELOPE', 'DATA', 554, '5.5.1'],
      ['the message', 'EMESSAGE', 'DATA', 554, '5.7.1'],
    ] as const;

    it.each(STEPS.flatMap((step) => FORMS.map((form) => [...step, ...form] as const)))(
      'refused at %s: the error and its log line hold the step and the status, nothing the server said (%s %s %i %s, %s)',
      async (at, code, command, responseCode, enhancedStatus, to, parts) => {
        const { port, said } = await refusingServer(at);

        const failed = await mailerOf(port)
          .send({ ...message, to })
          .then(
            () => undefined,
            (error: unknown) => error,
          );

        expect(failed).toBeInstanceOf(MailTransportError);
        expect(failed).toMatchObject({ code, command, responseCode, enhancedStatus });
        expect((failed as Error).message).toMatch(
          new RegExp(
            `^The mail server refused [a-z ]+ \\(Error ${code}, at ${command}, answer ${String(responseCode)} ${enhancedStatus}\\)$`,
          ),
        );
        // The server did say the address or the message, so the test would see it in the log.
        expect(said.join('\n')).toMatch(at === 'MAIL' ? /mx7\.internal/ : /@/);
        if (at === 'the message') {
          expect(said.join('\n')).toContain('123456');
        }
        const line = logged(failed).toLowerCase();
        expect(JSON.parse(line)).toMatchObject({ err: { type: 'mailtransporterror' } });
        for (const part of [...parts, '123456', 'mx7.internal', 'refused by', 'uw code']) {
          expect(line).not.toContain(part.toLowerCase());
        }
      },
    );

    it('names a server that cannot be reached by the codes of the transport and the system', async () => {
      const { server, port } = await smtpServer();
      await new Promise((resolve) => server.close(resolve));

      const failed = await mailerOf(port)
        .send(message)
        .then(
          () => undefined,
          (error: unknown) => error,
        );

      expect(failed).toBeInstanceOf(MailTransportError);
      expect(failed).toMatchObject({
        message: 'The connection to the mail server failed (Error ESOCKET ECONNREFUSED, at CONN)',
        code: 'ESOCKET',
        systemCode: 'ECONNREFUSED',
        command: 'CONN',
      });
      expect(logged(failed)).not.toContain('127.0.0.1');
    });

    it('keeps no field of an error that is not in the form of its kind', () => {
      // An error whose every field holds an address, a code of a mail, or a token: none is kept.
      const secret = 'jip@example.org 123456 eyJ0eXAi';
      const hostile = Object.assign(new Error(`failed for ${secret}`, { cause: secret }), {
        name: secret,
        code: 'jip@example.org',
        originalCode: 'EYJ0EXAI.TOKEN',
        command: `RCPT TO:<${secret}>`,
        responseCode: 550.5,
        response: `550 5.1.1 <${secret}>`,
        recipients: [secret],
        rejected: [secret],
      });

      const reduced = reducedMailError(hostile);

      expect(reduced.message).toBe('The mail could not be sent (Error)');
      expect(reduced.cause).toMatchObject({
        message: 'The mail could not be sent (no error was given)',
      });
      expect(Object.keys(reduced)).toEqual(['name']);
      const line = logged(reduced).toLowerCase();
      for (const part of ['jip@', '123456', 'eyj0', '550', 'failed for']) {
        expect(line).not.toContain(part);
      }
      // A cause is built the same way, to a depth of three.
      const deep = reducedMailError(
        new TypeError('fetch failed', {
          cause: Object.assign(new Error(`connect ECONNREFUSED for ${secret}`), {
            code: 'ECONNREFUSED',
            cause: new Error('1', { cause: new Error('2', { cause: new Error('3') }) }),
          }),
        }),
      );
      expect(deep.message).toBe('The mail could not be sent (TypeError)');
      expect(deep.cause).toMatchObject({
        message: 'The connection to the mail server failed (Error ECONNREFUSED)',
        code: 'ECONNREFUSED',
      });
      const third = ((deep.cause as Error).cause as Error).cause as Error;
      expect(third).toBeInstanceOf(MailTransportError);
      expect(third.cause).toBeUndefined();
    });
  });
});
