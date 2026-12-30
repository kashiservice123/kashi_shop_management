import { lookup } from 'node:dns/promises';
import * as https from 'node:https';
import * as http from 'node:http';
import { BlockList, isIP } from 'node:net';

// Shops type their own server addresses, so these must never reach our own machine or network.
const internal = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const)
  internal.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const)
  internal.addSubnet(net, bits, 'ipv6');

export const privateAllowed = () =>
  process.env.ALLOW_PRIVATE_NETWORK === 'true';

export function isInternal(address: string) {
  const v4 = address.toLowerCase().startsWith('::ffff:')
    ? address.slice(7)
    : address;
  return internal.check(v4, isIP(v4) === 6 ? 'ipv6' : 'ipv4');
}

/** Resolves a host and returns one address that is safe to connect to. */
export async function publicAddress(host: string) {
  const found = isIP(host)
    ? [{ address: host, family: isIP(host) }]
    : await lookup(host, { all: true });
  if (!found.length) throw new Error(`${host} nahi mila`);
  if (!privateAllowed() && found.some((f) => isInternal(f.address)))
    throw new Error('Andar ke network ka address nahi de sakte');
  return found[0];
}

/** A small request that connects only to the address that was checked, and follows no redirect. */
export async function safeRequest(
  url: string,
  opts: { method?: string; headers?: Record<string, string>; body?: string },
) {
  const u = new URL(url);
  if (u.protocol !== 'https:' && !(privateAllowed() && u.protocol === 'http:'))
    throw new Error('Address https:// se shuru hona chahiye');
  const to = await publicAddress(u.hostname.replace(/^\[|\]$/g, ''));
  const lib = u.protocol === 'https:' ? https : http;
  return new Promise<string>((resolve, reject) => {
    const req = lib.request(
      u,
      {
        method: opts.method ?? 'GET',
        headers: opts.headers,
        timeout: 15_000,
        lookup: (_h, o, cb) =>
          (o as { all?: boolean }).all
            ? (cb as any)(null, [to])
            : cb(null, to.address, to.family),
      },
      (res) => {
        let text = '';
        res.on('data', (c) => (text.length < 4000 ? (text += c) : null));
        res.on('end', () =>
          res.statusCode! >= 200 && res.statusCode! < 300
            ? resolve(text)
            : reject(new Error(`Server ne ${res.statusCode} bheja`)),
        );
      },
    );
    req.on('timeout', () =>
      req.destroy(new Error('Server ne jawab nahi diya')),
    );
    req.on('error', reject);
    req.end(opts.body);
  });
}
