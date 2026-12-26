// The client as the limits count it (ADR-0017; #296): the address that the app-api sees the request
// come from, which is the one that nginx hands on behind the trusted proxies (ADR-0016). An IPv4
// address stands for itself, also when a socket of both families writes it as an IPv6 one. Of an
// IPv6 address the first 48 bits stand for the client: a network of that size is the most that a
// provider commonly gives one connection, and whoever has it may use any of its addresses. The
// neighbours of a provider that gives less, a /56 or a /64, are one client together, as those
// behind one IPv4 address are. Where every client reaches the app-api with one address, as behind a
// proxy that is not among the trusted ones, all of them are one client. The web's nginx counts the
// calls of the session routes by the same client (`$client_network` of apps/web/nginx.conf), and
// scripts/lib/web-config.test.mjs holds the two to each other.

import { isIPv6 } from 'node:net';

/** The bits of an IPv6 address that stand for its client. */
export const IPV6_CLIENT_BITS = 48;

/** How an IPv6 client counts, for the descriptions of the routes with a limit per client address. */
export const IPV6_CLIENT_TEXT = `An IPv6 client counts by the first ${String(IPV6_CLIENT_BITS)} bits of its address.`;

/** The eight groups of an IPv6 address, as numbers. */
function groupsOf(address: string): number[] {
  // The URL parser writes every form of an address in one: lower case, an IPv4 part as two groups.
  const written = new URL(`http://[${address}]/`).hostname.slice(1, -1);
  const [head = '', tail] = written.split('::');
  const groups = (part: string) =>
    part === '' ? [] : part.split(':').map((group) => Number.parseInt(group, 16));
  const first = groups(head);
  const last = groups(tail ?? '');
  return [...first, ...Array<number>(8 - first.length - last.length).fill(0), ...last];
}

/** What the limits count a request's client by, from its `request.ip`. */
export function clientOf(address: string): string {
  // A link-local address may name an interface of this machine (`fe80::1%eth0`), not the client's.
  const bare = address.replace(/%.*$/, '');
  if (!isIPv6(bare)) {
    return address;
  }
  const groups = groupsOf(bare);
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    const [high = 0, low = 0] = groups.slice(6);
    return [high >> 8, high & 0xff, low >> 8, low & 0xff].join('.');
  }
  return `${groups
    .slice(0, IPV6_CLIENT_BITS / 16)
    .map((group) => group.toString(16))
    .join(':')}::/${String(IPV6_CLIENT_BITS)}`;
}
