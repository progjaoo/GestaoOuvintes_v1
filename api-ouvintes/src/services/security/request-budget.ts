import { AppError } from '../../lib/errors.js';

export type RequestBudgetPolicy = { limit: number; windowSeconds: number };
export type RequestBudgetStore = (identifier: string, limit: number, windowSeconds: number) => Promise<{
  allowed: boolean;
  retryAfterSeconds: number;
}>;
export type RequestBudgetInput = {
  bucket: string;
  ipKey?: string;
  ip?: RequestBudgetPolicy;
  principal?: { key: string } & RequestBudgetPolicy;
};

export class RequestBudgetExceeded extends AppError {
  constructor(public readonly retryAfterSeconds: number) {
    super(429, 'REQUEST_RATE_LIMITED', 'Muitas tentativas. Aguarde antes de tentar novamente.');
  }
}

export class RequestBudgetUnavailable extends AppError {
  constructor() { super(503, 'REQUEST_BUDGET_UNAVAILABLE', 'Servico temporariamente indisponivel.'); }
}

function validateBudget(input: RequestBudgetInput, policy: RequestBudgetPolicy) {
  if (!/^[a-z0-9_.:-]{1,100}$/i.test(input.bucket) || !Number.isInteger(policy.limit) || policy.limit < 1 ||
      !Number.isInteger(policy.windowSeconds) || policy.windowSeconds < 1 || policy.windowSeconds > 86_400) {
    throw new AppError(500, 'REQUEST_BUDGET_INVALID', 'Configuracao de seguranca invalida.');
  }
}

const databaseStore: RequestBudgetStore = async (identifier, limit, windowSeconds) => {
  const { reserveListenerRequest } = await import('../listener-account-service.js');
  return reserveListenerRequest(identifier, limit, windowSeconds);
};

export async function enforceNamedRequestBudget(identifier: string, limit: number, windowSeconds: number): Promise<void> {
  let result: Awaited<ReturnType<RequestBudgetStore>>;
  try {
    result = await databaseStore(identifier, limit, windowSeconds);
  } catch {
    throw new RequestBudgetUnavailable();
  }
  if (!result || typeof result.allowed !== 'boolean' || !Number.isFinite(result.retryAfterSeconds)) {
    throw new RequestBudgetUnavailable();
  }
  if (!result.allowed) throw new RequestBudgetExceeded(Math.max(1, Math.ceil(result.retryAfterSeconds)));
}

export function createRequestBudgetEnforcer(store: RequestBudgetStore = databaseStore) {
  const reserve = async (input: RequestBudgetInput, dimension: 'ip' | 'principal', key: string, policy: RequestBudgetPolicy) => {
    validateBudget(input, policy);
    if (typeof key !== 'string' || key.length < 1 || key.length > 512) {
      throw new AppError(500, 'REQUEST_BUDGET_INVALID', 'Configuracao de seguranca invalida.');
    }
    let result: Awaited<ReturnType<RequestBudgetStore>>;
    try {
      result = await store(`request-budget:v1:${input.bucket}:${dimension}:${key}`, policy.limit, policy.windowSeconds);
    } catch {
      throw new RequestBudgetUnavailable();
    }
    if (!result || typeof result.allowed !== 'boolean' || !Number.isFinite(result.retryAfterSeconds)) {
      throw new RequestBudgetUnavailable();
    }
    if (!result.allowed) throw new RequestBudgetExceeded(Math.max(1, Math.ceil(result.retryAfterSeconds)));
  };

  const enforceIp = async (input: RequestBudgetInput): Promise<void> => {
    if (!input.ip || !input.ipKey) throw new AppError(500, 'REQUEST_BUDGET_INVALID', 'Configuracao de seguranca invalida.');
    await reserve(input, 'ip', input.ipKey, input.ip);
  };
  const enforcePrincipal = async (input: RequestBudgetInput): Promise<void> => {
    if (!input.principal) return;
    await reserve(input, 'principal', input.principal.key, input.principal);
  };
  const enforce = async (input: RequestBudgetInput): Promise<void> => {
    await enforceIp(input);
    await enforcePrincipal(input);
  };
  return { enforce, enforceIp, enforcePrincipal };
}
