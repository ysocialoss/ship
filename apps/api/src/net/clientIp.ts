import { BlockList, isIP } from 'node:net';
import type { RequestHandler } from 'express';

const privateRanges = new BlockList();
for (const [network, prefix] of [
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
] as const) {
  privateRanges.addSubnet(network, prefix, 'ipv4');
}
privateRanges.addSubnet('fc00::', 7, 'ipv6');
privateRanges.addAddress('::1', 'ipv6');

export function isPrivateAddress(address: string): boolean {
  const plain = address.startsWith('::ffff:') ? address.slice('::ffff:'.length) : address;
  const family = isIP(plain);
  return family !== 0 && privateRanges.check(plain, family === 4 ? 'ipv4' : 'ipv6');
}

/**
 * Takes the client address from a header such as CF-Connecting-IP. Needed when the proxy chain
 * does not produce a trustworthy X-Forwarded-For (Cloudflare Tunnel in front of an ingress that
 * ignores forwarded headers from the tunnel). The header is only believed when the TCP peer is a
 * private address, i.e. our own proxy, so a client that reaches the API directly cannot spoof it.
 * Sets req.ip, which the rate limiters and sessions use.
 */
export function clientIpFromHeader(headerName: string): RequestHandler {
  return (req, _res, next) => {
    const value = req.get(headerName)?.trim();
    const peer = req.socket.remoteAddress;
    if (value && isIP(value) !== 0 && peer && isPrivateAddress(peer)) {
      Object.defineProperty(req, 'ip', { value, configurable: true });
    }
    next();
  };
}
