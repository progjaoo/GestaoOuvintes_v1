import { isIP } from 'node:net';
import { timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { AppError } from '../../lib/errors.js';

export type Account88ClientIpOptions = { proxySecret?: string; expectedOrigins?: string[] };

function matchesSecret(received: string, expected: string) {
  const left = Buffer.from(received);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function trustedAccount88ClientIp(request: FastifyRequest, options: Account88ClientIpOptions): string {
  if (request.headers['x-listener-client'] !== 'web') return request.ip;

  const forwardedIp = request.headers['x-listener-client-ip'];
  const origin = request.headers.origin;
  if (!options.proxySecret || options.proxySecret.length < 32 ||
      !matchesSecret(String(request.headers['x-listener-proxy-authorization'] ?? ''), options.proxySecret) ||
      typeof forwardedIp !== 'string' || !isIP(forwardedIp) ||
      typeof origin !== 'string' || !options.expectedOrigins?.includes(origin)) {
    throw new AppError(403, 'ACCOUNT88_PROXY_INVALID', 'Origem nao autorizada.');
  }
  return forwardedIp;
}
