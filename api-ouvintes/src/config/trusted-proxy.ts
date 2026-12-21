import { isIP } from 'node:net';

export function parseTrustedProxyCidrs(value: string | undefined): string[] {
  const cidrs = (value ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  for (const cidr of cidrs) {
    const [address, prefix, extra] = cidr.split('/');
    const family = address ? isIP(address) : 0;
    const maxPrefix = family === 4 ? 32 : family === 6 ? 128 : 0;
    if (extra !== undefined || family === 0 || (prefix !== undefined &&
        (!/^\d{1,3}$/.test(prefix) || Number(prefix) === 0 || Number(prefix) > maxPrefix))) {
      throw new Error('TRUSTED_PROXY_CIDRS must contain valid IP addresses or CIDR ranges.');
    }
  }
  return cidrs;
}

export function fastifyTrustProxy(cidrs: string[]): string[] | false {
  return cidrs.length ? cidrs : false;
}
