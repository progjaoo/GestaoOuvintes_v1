import { describe, expect, it } from 'vitest';
import { fastifyTrustProxy, parseTrustedProxyCidrs } from '../../src/config/trusted-proxy.js';

describe('trusted proxy configuration', () => {
  it('trusts no forwarded network by default', () => {
    const cidrs = parseTrustedProxyCidrs(undefined);
    expect(cidrs).toEqual([]);
    expect(fastifyTrustProxy(cidrs)).toBe(false);
  });

  it('accepts only explicit valid IP and CIDR entries', () => {
    expect(parseTrustedProxyCidrs('10.0.0.0/8, 2001:db8::/32')).toEqual(['10.0.0.0/8', '2001:db8::/32']);
    for (const value of ['0.0.0.0/33', '0.0.0.0/0', '2001:db8::/129', 'attacker.example', '10.1.0.1/24/7']) {
      expect(() => parseTrustedProxyCidrs(value)).toThrow();
    }
  });
});
