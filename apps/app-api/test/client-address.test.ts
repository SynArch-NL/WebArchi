import { describe, expect, it } from 'vitest';

import { IPV6_CLIENT_TEXT, clientOf } from '../src/access/client-address.ts';

describe('the client that the limits count (#296)', () => {
  it('is the IPv4 address, in either form', () => {
    expect(clientOf('192.0.2.1')).toBe('192.0.2.1');
    expect(clientOf('::ffff:192.0.2.1')).toBe('192.0.2.1');
    expect(clientOf('::FFFF:c000:0201')).toBe('192.0.2.1');
  });

  it('is the first 48 bits of an IPv6 address, however it is written', () => {
    const client = '2001:db8:1::/48';
    for (const address of [
      '2001:db8:1:2::1',
      '2001:DB8:1:2:0:0:0:1',
      '2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd',
      '2001:db8:1:2:3:4:192.0.2.1',
      // Another network of the same connection.
      '2001:db8:1:ffff::1',
      '2001:db8:1::',
    ]) {
      expect(clientOf(address), address).toBe(client);
    }
    expect(clientOf('2001:db8:2:2::1')).toBe('2001:db8:2::/48');
    expect(clientOf('2001:db8::1')).toBe('2001:db8:0::/48');
    expect(clientOf('::1')).toBe('0:0:0::/48');
    expect(clientOf('fe80::1%eth0')).toBe('fe80:0:0::/48');
  });

  it('is told in the descriptions of the routes as it is counted', () => {
    expect(IPV6_CLIENT_TEXT).toBe('An IPv6 client counts by the first 48 bits of its address.');
  });

  it('is the text itself when it is no address', () => {
    expect(clientOf('')).toBe('');
    expect(clientOf('unknown')).toBe('unknown');
  });
});
