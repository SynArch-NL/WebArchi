// The app-api's mail (ADR-0017): without a transport every send is refused with MailUnavailable;
// with one, a message goes through SMTP to a small SMTP server of the test's own, which keeps what
// it receives; with credentials, a server that offers no STARTTLS is refused, so that a password
// never crosses the network in the clear.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { AccessError } from '../src/access/access-error.ts';
import { NO_MAILER, createSmtpMailer, recordingMailer } from '../src/mail/mailer.ts';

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
});
