import { describe, expect, it } from 'vitest';
import { trustedAccount88ClientIp } from '../../src/services/security/account88-client-ip.js';

function request(headers: Record<string, string | undefined>, ip = '192.0.2.7') {
  return { headers, ip } as never;
}

describe('Account88 client IP', () => {
  const options = {
    proxySecret: 'synthetic-proxy-secret-longer-than-32-characters',
    expectedOrigins: ['http://127.0.0.1:8086'],
  };

  it('uses the forwarded address only for a valid server proxy proof', () => {
    const result = trustedAccount88ClientIp(request({
      'x-listener-client': 'web',
      'x-listener-proxy-authorization': options.proxySecret,
      'x-listener-client-ip': '198.51.100.22',
      origin: options.expectedOrigins[0],
      'x-forwarded-for': '203.0.113.99',
    }), options);

    expect(result).toBe('198.51.100.22');
  });

  it('does not trust a forged forwarding header from a direct client', () => {
    expect(trustedAccount88ClientIp(request({
      'x-forwarded-for': '203.0.113.99',
      'x-listener-client-ip': '198.51.100.22',
    }), options)).toBe('192.0.2.7');
  });

  it('rejects an invalid or missing proxy proof instead of using its supplied IP', () => {
    for (const headers of [
      { 'x-listener-client': 'web', 'x-listener-client-ip': '198.51.100.22', origin: options.expectedOrigins[0] },
      { 'x-listener-client': 'web', 'x-listener-proxy-authorization': 'wrong', 'x-listener-client-ip': '198.51.100.22', origin: options.expectedOrigins[0] },
      { 'x-listener-client': 'web', 'x-listener-proxy-authorization': options.proxySecret, 'x-listener-client-ip': 'not-an-ip', origin: options.expectedOrigins[0] },
      { 'x-listener-client': 'web', 'x-listener-proxy-authorization': options.proxySecret, 'x-listener-client-ip': '198.51.100.22', origin: 'https://evil.test' },
    ]) {
      expect(() => trustedAccount88ClientIp(request(headers), options)).toThrow();
    }
  });
});
