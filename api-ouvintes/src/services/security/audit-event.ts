import { createHmac } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';

export type SecurityEventType =
  | 'auth.login'
  | 'auth.logout'
  | 'access.denied'
  | 'privacy.data.read'
  | 'privacy.data.created'
  | 'privacy.data.updated'
  | 'privacy.data.deleted'
  | 'privacy.data.exported'
  | 'admin.role.changed'
  | 'admin.permission.changed'
  | 'webhook.rejected'
  | 'audit.failure';

export type SecurityEvent = {
  type: SecurityEventType;
  actorId?: string;
  resourceType?: 'listener_profile' | 'listener_directory' | 'listener_account' | 'admin_session' | 'admin_user' | 'role' | 'permission' | 'clerk_webhook';
  resourceId?: string;
  outcome: 'success' | 'denied' | 'failure';
  requestId: string;
  fieldNames?: string[];
};

type SecurityLogger = Pick<FastifyBaseLogger, 'info' | 'warn'>;

const validTypes = new Set<SecurityEventType>([
  'auth.login', 'auth.logout', 'access.denied', 'privacy.data.read', 'privacy.data.created',
  'privacy.data.updated', 'privacy.data.deleted', 'privacy.data.exported', 'admin.role.changed',
  'admin.permission.changed', 'webhook.rejected', 'audit.failure',
]);
const validResourceTypes = new Set<NonNullable<SecurityEvent['resourceType']>>([
  'listener_profile', 'listener_directory', 'listener_account', 'admin_session', 'admin_user', 'role', 'permission', 'clerk_webhook',
]);
const validFieldNames = new Set(['name', 'neighborhood', 'city', 'phone', 'email', 'cpf', 'status', 'roles', 'permissions', 'active']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const actorReference = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|hmac:[0-9a-f]{64})$/i;
const requestReference = /^[a-z0-9._:-]{1,128}$/i;
const windowMs = 5 * 60 * 1000;
const actorThreshold = 20;
const globalThreshold = 100;

type Counter = { startedAt: number; count: number; alerted: boolean };
let globalFailures: Counter = { startedAt: Date.now(), count: 0, alerted: false };
const actorFailures = new Map<string, Counter>();

function increment(current: Counter | undefined, now: number): Counter {
  if (!current || now - current.startedAt >= windowMs || now < current.startedAt) {
    return { startedAt: now, count: 1, alerted: false };
  }
  current.count += 1;
  return current;
}

function report(logger: SecurityLogger, level: 'info' | 'warn', data: Record<string, unknown>, message: string) {
  try { logger[level](data, message); } catch { /* Logging must not interrupt the public radio flow. */ }
}

export function securityActorReference(secret: string, scope: string, value: string): string | undefined {
  const normalized = value.trim().toLowerCase();
  if (!secret || !scope || !normalized || normalized.length > 512) return undefined;
  return 'hmac:' + createHmac('sha256', secret).update('radio88:security-actor:v1:' + scope + ':' + normalized).digest('hex');
}

export function safeErrorMetadata(error: unknown): { errorName: string; errorCode?: string } {
  if (typeof error !== 'object' || error === null) return { errorName: 'Error' };
  const value = error as { name?: unknown; code?: unknown };
  const errorName = typeof value.name === 'string' && /^[a-z0-9_.-]{1,80}$/i.test(value.name) ? value.name : 'Error';
  const errorCode = typeof value.code === 'string' && /^[a-z0-9_-]{1,30}$/i.test(value.code) ? value.code : undefined;
  return { errorName, ...(errorCode ? { errorCode } : {}) };
}

export function recordSecurityEvent(logger: SecurityLogger, event: SecurityEvent): void {
  if (!validTypes.has(event.type) || !['success', 'denied', 'failure'].includes(event.outcome)) return;
  const requestId = requestReference.test(event.requestId) ? event.requestId : undefined;
  const actorId = event.actorId && actorReference.test(event.actorId) ? event.actorId : undefined;
  const resourceId = event.resourceId && uuid.test(event.resourceId) ? event.resourceId : undefined;
  const resourceType = event.resourceType && validResourceTypes.has(event.resourceType) ? event.resourceType : undefined;
  const fieldNames = [...new Set((Array.isArray(event.fieldNames) ? event.fieldNames : []).filter((name) => validFieldNames.has(name)))].slice(0, 10);
  const data = {
    securityEvent: event.type,
    outcome: event.outcome,
    ...(requestId ? { requestId } : {}),
    ...(actorId ? { actorId } : {}),
    ...(resourceType ? { resourceType } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(fieldNames.length ? { fieldNames } : {}),
  };
  report(logger, event.outcome === 'denied' || event.outcome === 'failure' ? 'warn' : 'info', data, 'Evento de seguranca.');

  if (event.outcome !== 'denied' || (event.type !== 'auth.login' && event.type !== 'access.denied')) return;
  const now = Date.now();
  globalFailures = increment(globalFailures, now);
  if (globalFailures.count > globalThreshold && !globalFailures.alerted) {
    globalFailures.alerted = true;
    report(logger, 'warn', { securityAlert: 'denied_requests_global', count: globalFailures.count, windowSeconds: 300 }, 'Alerta de seguranca em observacao.');
  }
  if (!actorId) return;
  if (!actorFailures.has(actorId) && actorFailures.size >= 4096) {
    for (const [key, counter] of actorFailures) if (now - counter.startedAt >= windowMs) actorFailures.delete(key);
    while (actorFailures.size >= 4096) actorFailures.delete(actorFailures.keys().next().value!);
  }
  const counter = increment(actorFailures.get(actorId), now);
  actorFailures.set(actorId, counter);
  if (counter.count > actorThreshold && !counter.alerted) {
    counter.alerted = true;
    report(logger, 'warn', { securityAlert: 'denied_requests_principal', actorId, count: counter.count, windowSeconds: 300 }, 'Alerta de seguranca em observacao.');
  }
}
